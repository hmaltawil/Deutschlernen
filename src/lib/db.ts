/** IndexedDB persistence: per-sentence progress, daily stats, settings, sync bookkeeping. */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Progress } from './srs';
import { emptyDay, type DayStat } from './scoring';
import { DEFAULT_SETTINGS, deviceSettings, isDeviceKey, type Settings } from './settings';
import { migrateHidden, type Hidden } from './hidden';
import { migrateAccepted, type Accepted } from './accepted';
import type { Item } from './deck';
import { mergeFavorites, mergeSettings, newer, progressChunk, sameProgress, settingsTimesOf, sumDays, type Favorites, type SettingsTimes, type SyncResult } from './sync/core';
import { tellTabs } from './tabs';

interface LueckeDB extends DBSchema {
  progress: { key: number; value: Progress; indexes: { due: number } };
  /** this device's own daily stats */
  days: { key: string; value: DayStat };
  /**
   * settings, device (id), settingsUpdated (ms), settingsTimes (setting → ms), resetAt (ms), levelResets (chunk id → ms),
   * otherDays (other devices' daily stats, from sync), sync (sync config), syncDirty
   */
  kv: { key: string; value: unknown };
}

export interface Backup {
  app: 'luecke';
  version: 1;
  exported: string;
  progress: Progress[];
  days: DayStat[];
  /** other devices' daily stats (only when sync was on) */
  otherDays?: Record<string, DayStat[]>;
  settings: Settings;
  /** favourite sentences (added later; older backups have none) */
  favorites?: Favorites;
  /** hidden sentences (added later too) */
  hidden?: Hidden;
  /** other answers you accepted (added later too) */
  accepted?: Accepted;
}

export interface LocalData {
  progress: Progress[];
  days: DayStat[];
  otherDays: Record<string, DayStat[]>;
  settings: Settings;
  settingsUpdated: number;
  /** when each shared setting last changed */
  settingsTimes: SettingsTimes;
  resetAt: number;
  /** "Reset level" times, by progress chunk id (see sync/core.ts) */
  levelResets: Record<string, number>;
  favorites: Favorites;
  hidden: Hidden;
  accepted: Accepted;
}

let dbp: Promise<IDBPDatabase<LueckeDB>> | null = null;

export function db(): Promise<IDBPDatabase<LueckeDB>> {
  if (!dbp) {
    const opening = openDB<LueckeDB>('luecke', 1, {
      upgrade(d) {
        const p = d.createObjectStore('progress', { keyPath: 'id' });
        p.createIndex('due', 'due');
        d.createObjectStore('days', { keyPath: 'date' });
        d.createObjectStore('kv');
      },
      // the browser closed the connection (iOS does this to apps left in the background)
      terminated() {
        if (dbp === opening) dbp = null;
      },
    });
    opening.catch(() => {
      if (dbp === opening) dbp = null;
    });
    dbp = opening;
  }
  return dbp;
}

/**
 * Safari on iPhone sometimes drops the database connection of an app that sat in the
 * background ("Connection to Indexed Database server lost"), and every later request on
 * it fails. Recognise that and reconnect.
 */
export function isConnectionLost(e: unknown): boolean {
  const err = e as { name?: string; message?: string } | null;
  if (!err) return false;
  return (
    err.name === 'UnknownError' ||
    err.name === 'InvalidStateError' ||
    /connection|server lost|closing|closed/i.test(err.message ?? '')
  );
}

/** Run a database operation; if the connection was lost, reopen it and try once more. */
async function withDb<T>(fn: (d: IDBPDatabase<LueckeDB>) => Promise<T>): Promise<T> {
  const first = await db();
  try {
    return await fn(first);
  } catch (e) {
    if (!isConnectionLost(e)) throw e;
    if (dbp && (await dbp.catch(() => null)) === first) dbp = null;
    try {
      first.close();
    } catch {
      /* already closed */
    }
    return fn(await db());
  }
}

export async function getKv<T>(key: string): Promise<T | undefined> {
  return (await withDb((d) => d.get('kv', key))) as T | undefined;
}

export async function setKv(key: string, value: unknown): Promise<void> {
  await withDb((d) => d.put('kv', value, key));
}

export async function delKv(key: string): Promise<void> {
  await withDb((d) => d.delete('kv', key));
}

/** A random id for this browser, used to keep each device's daily stats apart when syncing. */
export async function deviceId(): Promise<string> {
  let id = await getKv<string>('device');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    await setKv('device', id);
  }
  return id;
}

export async function loadAll(): Promise<LocalData> {
  return withDb(async (d) => {
    const [progress, days, settings, otherDays, settingsUpdated, settingsTimes, resetAt, levelResets, favorites, hidden, accepted] = await Promise.all([
      d.getAll('progress'),
      d.getAll('days'),
      d.get('kv', 'settings') as Promise<Partial<Settings> | undefined>,
      d.get('kv', 'otherDays') as Promise<Record<string, DayStat[]> | undefined>,
      d.get('kv', 'settingsUpdated') as Promise<number | undefined>,
      d.get('kv', 'settingsTimes') as Promise<SettingsTimes | undefined>,
      d.get('kv', 'resetAt') as Promise<number | undefined>,
      d.get('kv', 'levelResets') as Promise<Record<string, number> | undefined>,
      d.get('kv', 'favorites') as Promise<Favorites | undefined>,
      d.get('kv', 'hidden') as Promise<Hidden | undefined>,
      d.get('kv', 'accepted') as Promise<Accepted | undefined>,
    ]);
    return {
      progress,
      days,
      otherDays: otherDays ?? {},
      settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}) },
      settingsUpdated: settingsUpdated ?? 0,
      settingsTimes: settingsTimesOf(settingsTimes, settingsUpdated ?? 0),
      resetAt: resetAt ?? 0,
      levelResets: levelResets ?? {},
      favorites: favorites ?? {},
      hidden: hidden ?? {},
      accepted: accepted ?? {},
    };
  });
}

/** Stats of answers whose save failed: added with the next answer, so their points aren't lost. */
let unsaved: DayStat[] = [];

/**
 * Save one answer atomically: the sentence's progress, and what it adds to the day's stats
 * (added to the stored total, so answers from two open tabs both count). Returns the day's new total.
 */
export async function saveAnswer(p: Progress, add: DayStat): Promise<DayStat> {
  const adds = sumDays([unsaved, [add]]);
  unsaved = [];
  try {
    const day = await withDb(async (d) => {
      const tx = d.transaction(['progress', 'days'], 'readwrite');
      const progress = tx.objectStore('progress');
      const days = tx.objectStore('days');
      const cur = await progress.get(p.id);
      // already there: the connection was lost just after saving, and this is the second try
      if (!cur || !sameProgress(cur, p)) {
        progress.put(p);
        for (const a of adds) days.put(sumDays([[(await days.get(a.date)) ?? emptyDay(a.date), a]])[0]);
      }
      const total = (await days.get(add.date)) ?? add;
      await tx.done;
      return total;
    });
    tellTabs({ type: 'progress', progress: p, day });
    return day;
  } catch (e) {
    unsaved = sumDays([unsaved, adds]);
    throw e;
  }
}

/** Star or unstar a sentence. */
export async function saveFavorite(id: number, on: boolean, lv: number, at = Date.now()): Promise<Favorites> {
  return withDb(async (d) => {
    const tx = d.transaction('kv', 'readwrite');
    const changed: Favorites = { [id]: [on ? 1 : 0, at, lv] };
    const favs = { ...(((await tx.store.get('favorites')) ?? {}) as Favorites), ...changed };
    await tx.store.put(favs, 'favorites');
    await tx.done;
    tellTabs({ type: 'favorites', favorites: changed });
    return favs;
  });
}

/** Hide sentences or show them again (entries from hideEntries). */
export async function saveHidden(entries: Hidden): Promise<void> {
  await withDb(async (d) => {
    const tx = d.transaction('kv', 'readwrite');
    await tx.store.put(mergeFavorites(((await tx.store.get('hidden')) ?? {}) as Hidden, entries), 'hidden');
    await tx.done;
  });
  tellTabs({ type: 'hidden', hidden: entries });
}

/** Accept another word for a sentence, or stop accepting it (entry from acceptEntry). */
export async function saveAccepted(entry: Accepted): Promise<void> {
  await withDb(async (d) => {
    const tx = d.transaction('kv', 'readwrite');
    await tx.store.put(mergeFavorites(((await tx.store.get('accepted')) ?? {}) as Accepted, entry), 'accepted');
    await tx.done;
  });
  tellTabs({ type: 'accepted', accepted: entry });
}

export async function saveProgress(p: Progress): Promise<void> {
  await withDb((d) => d.put('progress', p));
  tellTabs({ type: 'progress', progress: p });
}

/** Save changed settings; `at` (when shared settings in it changed, for sync) only if given. */
export async function saveSettings(patch: Partial<Settings>, at?: number): Promise<void> {
  await withDb(async (d) => {
    const tx = d.transaction('kv', 'readwrite');
    const cur = ((await tx.store.get('settings')) ?? {}) as Partial<Settings>;
    await tx.store.put({ ...DEFAULT_SETTINGS, ...cur, ...patch }, 'settings');
    if (at !== undefined) {
      const updated = ((await tx.store.get('settingsUpdated')) as number | undefined) ?? 0;
      const times = { ...settingsTimesOf((await tx.store.get('settingsTimes')) as SettingsTimes | undefined, updated) };
      // (later than the value it replaces, even if another device's clock runs ahead)
      for (const k of Object.keys(patch)) if (!isDeviceKey(k)) times[k] = Math.max(at, (times[k] ?? times['*'] ?? 0) + 1);
      await tx.store.put(times, 'settingsTimes');
      await tx.store.put(Math.max(updated, ...Object.values(times)), 'settingsUpdated');
    }
    await tx.done;
  });
  tellTabs({ type: 'settings', patch });
}

/**
 * Apply what a sync brought in. Guards against overwriting answers made on this
 * device while the sync was running. Returns the settings as stored afterwards.
 */
export async function applySync(r: SyncResult, deck?: number): Promise<Settings> {
  const { settings, changed } = await withDb(async (d) => {
    const tx = d.transaction(['progress', 'days', 'kv'], 'readwrite');
    const progress = tx.objectStore('progress');
    const kv = tx.objectStore('kv');
    // a "Reset level" made on this device while the sync was running
    const localResets = ((await kv.get('levelResets')) ?? {}) as Record<string, number>;
    for (const id of r.progressDelete) {
      const cur = await progress.get(id);
      if (cur && cur.last < Math.max(r.resetAt, r.dropBefore[cur.lv] ?? 0)) await progress.delete(id);
    }
    for (const p of r.progressPut) {
      if (p.last < (localResets[progressChunk(p.lv, deck)] ?? 0)) continue;
      const cur = await progress.get(p.id);
      if (!cur || !newer(cur, p)) await progress.put(p);
    }
    if (r.ownDays) {
      await tx.objectStore('days').clear();
      for (const day of r.ownDays) await tx.objectStore('days').put(day);
    }
    const sameStats = JSON.stringify((await kv.get('otherDays')) ?? {}) === JSON.stringify(r.otherDays);
    await kv.put(r.otherDays, 'otherDays');
    await kv.put(r.resetAt, 'resetAt');
    const merged = { ...r.levelResets };
    for (const [c, t] of Object.entries(localResets)) if (t > (merged[c] ?? 0)) merged[c] = t;
    await kv.put(merged, 'levelResets');
    if (r.favorites) await kv.put(mergeFavorites(((await kv.get('favorites')) ?? {}) as Favorites, r.favorites), 'favorites');
    let settings = { ...DEFAULT_SETTINGS, ...(((await kv.get('settings')) ?? {}) as Partial<Settings>) };
    if (r.hidden) await kv.put(mergeFavorites(((await kv.get('hidden')) ?? {}) as Hidden, r.hidden), 'hidden');
    if (r.accepted) await kv.put(mergeFavorites(((await kv.get('accepted')) ?? {}) as Accepted, r.accepted), 'accepted');
    if (r.settings) {
      // merged again with the settings as they are now: they may have changed during the sync
      const updated = ((await kv.get('settingsUpdated')) as number | undefined) ?? 0;
      const times = settingsTimesOf((await kv.get('settingsTimes')) as SettingsTimes | undefined, updated);
      const m = mergeSettings({ value: settings, times }, r.settings);
      settings = { ...DEFAULT_SETTINGS, ...m.value };
      await kv.put(settings, 'settings');
      await kv.put(m.times, 'settingsTimes');
      await kv.put(m.updated, 'settingsUpdated');
    }
    await tx.done;
    return { settings, changed: !!(r.progressPut.length || r.progressDelete.length || r.ownDays || r.settings || r.favorites || r.hidden || r.accepted || !sameStats) };
  });
  if (changed) tellTabs({ type: 'reload' });
  return settings;
}

export async function exportBackup(): Promise<Backup> {
  const { progress, days, otherDays, settings, favorites, hidden, accepted } = await loadAll();
  return { app: 'luecke', version: 1, exported: new Date().toISOString(), progress, days, otherDays, settings, favorites, hidden, accepted };
}

export function validateBackup(x: unknown): Backup {
  const b = x as Backup;
  if (!b || b.app !== 'luecke' || b.version !== 1 || !Array.isArray(b.progress) || !Array.isArray(b.days)) {
    throw new Error('This file is not a Lücke backup.');
  }
  for (const p of b.progress) {
    if (typeof p.id !== 'number' || typeof p.stage !== 'number' || typeof p.due !== 'number') {
      throw new Error('Backup contains invalid progress entries.');
    }
  }
  return b;
}

export interface ImportResult {
  restored: number;
  /** sentences in the backup that are no longer in the deck */
  dropped: number;
}

/**
 * Replace all data on this device with the backup's contents.
 *
 * - `levelOf` (sentence id → level in the current deck) re-files every sentence under its
 *   current level, so a backup made before a deck update fits the new levels; sentences
 *   that left the deck are left out.
 * - If progress was reset after the backup was made, sync would delete everything older
 *   than the reset again. Restoring is the newer decision, so restored records count from
 *   just after the reset (answers made since then on other devices still win), and the
 *   other devices' daily stats from the backup are kept as this device's own.
 * - This device's own settings (voice, theme, auto-save) stay as they are.
 */
export async function importBackup(raw: unknown, levelOf?: Map<number, number>, deck?: number): Promise<ImportResult> {
  const b = validateBackup(raw);
  unsaved = [];
  const result = await withDb(async (d) => {
    const tx = d.transaction(['progress', 'days', 'kv'], 'readwrite');
    const kv = tx.objectStore('kv');
    const resetAt = ((await kv.get('resetAt')) as number | undefined) ?? 0;
    const levelResets = ((await kv.get('levelResets')) ?? {}) as Record<string, number>;
    const cur = ((await kv.get('settings')) ?? {}) as Partial<Settings>;
    await Promise.all([tx.objectStore('progress').clear(), tx.objectStore('days').clear()]);
    let restored = 0;
    let dropped = 0;
    for (const p of b.progress) {
      const lv = levelOf ? levelOf.get(p.id) : p.lv;
      if (lv === undefined) {
        dropped++;
        continue;
      }
      const before = Math.max(resetAt, levelResets[progressChunk(lv, deck)] ?? 0); // also "Reset level"
      const last = (p.last ?? 0) < before ? before + 1 : p.last;
      tx.objectStore('progress').put({ ...p, lv, last });
      restored++;
    }
    const resetSinceBackup = resetAt > (Date.parse(b.exported) || 0);
    const own = resetSinceBackup ? sumDays([b.days, ...Object.values(b.otherDays ?? {})]) : b.days;
    for (const day of own) tx.objectStore('days').put(day);
    kv.put({ ...DEFAULT_SETTINGS, ...b.settings, ...deviceSettings(cur) }, 'settings');
    kv.put(Date.now(), 'settingsUpdated');
    kv.put({ '*': Date.now() }, 'settingsTimes');
    kv.put(resetSinceBackup ? {} : (b.otherDays ?? {}), 'otherDays');
    if (b.favorites) kv.put(mergeFavorites(((await kv.get('favorites')) ?? {}) as Favorites, b.favorites), 'favorites');
    if (b.hidden) kv.put(mergeFavorites(((await kv.get('hidden')) ?? {}) as Hidden, b.hidden), 'hidden');
    if (b.accepted) kv.put(mergeFavorites(((await kv.get('accepted')) ?? {}) as Accepted, b.accepted), 'accepted');
    await tx.done;
    return { restored, dropped };
  });
  tellTabs({ type: 'reload' });
  return result;
}

/** Delete all progress, points and streaks. With sync on, the reset reaches every device. */
export async function resetProgress(): Promise<void> {
  unsaved = [];
  await withDb(async (d) => {
    const tx = d.transaction(['progress', 'days', 'kv'], 'readwrite');
    await Promise.all([
      tx.objectStore('progress').clear(),
      tx.objectStore('days').clear(),
      tx.objectStore('kv').put({}, 'otherDays'),
      tx.objectStore('kv').put(Date.now(), 'resetAt'),
      tx.done,
    ]);
  });
  tellTabs({ type: 'reload' });
}

/**
 * "Reset level": delete this device's progress on every sentence of level `lv` and remember
 * when (under the level's sync chunk id), so sync drops the older answers on every device.
 * Points and streaks stay. Returns how many sentences were reset.
 */
export async function resetLevel(lv: number, chunk: string, at = Date.now()): Promise<number> {
  const result = await withDb(async (d) => {
    const tx = d.transaction(['progress', 'kv'], 'readwrite');
    let removed = 0;
    for (const p of await tx.objectStore('progress').getAll()) {
      if (p.lv !== lv) continue;
      await tx.objectStore('progress').delete(p.id);
      removed++;
    }
    const kv = tx.objectStore('kv');
    const levelResets = ((await kv.get('levelResets')) ?? {}) as Record<string, number>;
    await kv.put({ ...levelResets, [chunk]: at }, 'levelResets');
    await tx.done;
    return removed;
  });
  tellTabs({ type: 'reload' });
  return result;
}

/**
 * After a deck update, sentences may have moved to other levels or left the deck.
 * Re-file every progress record under its new level and drop the ones that are gone.
 * Returns how many records changed.
 */
export async function migrateProgress(levelOf: Map<number, number>, deck: Item[] = []): Promise<number> {
  return withDb(async (d) => {
    const tx = d.transaction(['progress', 'kv'], 'readwrite');
    const store = tx.objectStore('progress');
    let changed = 0;
    for (const p of await store.getAll()) {
      const lv = levelOf.get(p.id);
      if (lv === undefined) {
        await store.delete(p.id);
        changed++;
      } else if (lv !== p.lv) {
        await store.put({ ...p, lv });
        changed++;
      }
    }
    // favourites remember their level too
    const favs = ((await tx.objectStore('kv').get('favorites')) ?? {}) as Favorites;
    const moved: Favorites = {};
    for (const [id, [on, t]] of Object.entries(favs)) {
      const lv = levelOf.get(Number(id));
      if (lv !== undefined) moved[id] = [on, t, lv];
    }
    await tx.objectStore('kv').put(moved, 'favorites');
    const hidden = (await tx.objectStore('kv').get('hidden')) as Hidden | undefined;
    if (hidden) await tx.objectStore('kv').put(migrateHidden(hidden, deck), 'hidden');
    const accepted = (await tx.objectStore('kv').get('accepted')) as Accepted | undefined;
    if (accepted) await tx.objectStore('kv').put(migrateAccepted(accepted, levelOf), 'accepted');
    await tx.done;
    return changed;
  });
}
