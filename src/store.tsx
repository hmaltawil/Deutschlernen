import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { levelIndex, loadAllGrammar, loadDeck, loadManifest, type Item, type Manifest } from './lib/deck';
import { getKv, loadAll, migrateProgress, resetLevel as resetLevelDb, saveAccepted, saveAnswer, saveFavorite, saveHidden, saveProgress, saveSettings, setKv } from './lib/db';
import { defaultPinned, homeLevels as homeLevelsOf, levelStats as levelStatsOf, withPinned, type LevelStat } from './lib/levels';
import { currentLevel as currentLevelOf } from './lib/session';
import { dayKey, withGoalChange, type DayStat } from './lib/scoring';
import { isDue, isMastered, markKnown, newProgress, review, unmarkKnown, type Progress } from './lib/srs';
import { DEFAULT_SETTINGS, onlyDeviceSettings, type Settings } from './lib/settings';
import { piper } from './lib/audio';
import { allChunkIds, mergeFavorites, newer, progressChunk, sumDays, type Favorites } from './lib/sync/core';
import { isGrammarLevel, progressLevels, withRecent } from './lib/collections';
import { favoriteIds as favoriteIdsOf, isOftenMissed } from './lib/lists';
import { onTabMessage } from './lib/tabs';
import { donePerLevel as doneOf, hiddenIds as hiddenIdsOf, hideEntries, type Hidden } from './lib/hidden';
import { acceptEntry, type Accepted } from './lib/accepted';
import { initSync, markDirty, onSyncApplied } from './lib/sync/engine';
import { afterFirstScreen, mark } from './lib/startup';

export interface AnswerInput {
  item: Item;
  correct: boolean;
  points: number;
  isNew: boolean;
  retry: boolean;
}

interface Store {
  ready: boolean;
  error: string | null;
  manifest: Manifest | null;
  progress: Map<number, Progress>;
  days: Map<string, DayStat>;
  settings: Settings;
  now: number;
  today: string;
  dueCount: number;
  playedPerLevel: Map<number, number>;
  masteredPerLevel: Map<number, number>;
  /** sentences of the 30 levels played and mastered (without grammar exercises) */
  playedCount: number;
  masteredCount: number;
  /** per-level numbers for the level cards */
  levelStats: Map<number, LevelStat>;
  /** the level you are on (Home "Play" continues here) */
  currentLevel: number;
  /** levels shown on Home, in level order */
  homeLevels: number[];
  /** show or hide levels on Home */
  pinLevels(levels: number[], on: boolean): void;
  /** remember a collection as played last; its sentences come from many levels, which don't get cards on Home */
  startSet(id: string): void;
  /** "Reset level": delete the progress of every sentence in the level (on all synced devices). Returns how many. */
  resetLevel(lv: number): Promise<number>;
  /** favourite sentences (with when they changed, for sync) */
  favorites: Favorites;
  favoriteIds: Set<number>;
  toggleFavorite(id: number, lv: number): void;
  /** hidden sentences: never played or reviewed until shown again */
  hidden: Hidden;
  hiddenIds: Set<number>;
  /** Hide sentences or show them again; `word` when it's every sentence with that missing word. */
  setHidden(items: Item[], on: boolean, word?: string): void;
  /** per level: sentences played, or hidden before they were played */
  donePerLevel: Map<number, number>;
  /** how many sentences are in "Often missed" */
  missedCount: number;
  /**
   * Record an answer. The new state is returned right away; `saved` settles when it is
   * stored on the device (the card never waits for it).
   */
  recordAnswer(a: AnswerInput): { before: Progress | null; after: Progress | null; saved: Promise<void> };
  /** Other answers you accepted ("My answer was right"); see lib/accepted.ts. */
  accepted: Accepted;
  /** Accept `word` in this sentence from now on, or stop accepting it. */
  setAccepted(item: Item, word: string, on: boolean): void;
  /**
   * Count the answer just given as right after all, or as wrong again (undo). `before` is the record from
   * before that answer, `points` what a right answer earns. Call it once the answer is saved.
   */
  correctAnswer(before: Progress | null, id: number, right: boolean, points: number): { after: Progress; saved: Promise<void> };
  /**
   * Mark a played sentence as known (never reviewed) or put it back into reviews.
   * `restore` brings back an earlier state (undo right after marking).
   */
  setKnown(id: number, known: boolean, restore?: Progress | null): Promise<Progress | null>;
  updateSettings(patch: Partial<Settings>): void;
  reload(): Promise<void>;
}

const Ctx = createContext<Store | null>(null);

/** Entries of `a` that are newer than in `b` (so a reset made during a sync isn't forgotten). */
function newerResets(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(a).filter(([c, t]) => t > (b[c] ?? 0)));
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [progress, setProgress] = useState<Map<number, Progress>>(new Map());
  /** this device's daily stats; `days` below adds the other synced devices */
  const [ownDays, setOwnDays] = useState<Map<string, DayStat>>(new Map());
  const [otherDays, setOtherDays] = useState<Record<string, DayStat[]>>({});
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [favorites, setFavorites] = useState<Favorites>({});
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const [hidden, setHiddenState] = useState<Hidden>({});
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const [accepted, setAcceptedState] = useState<Accepted>({});
  const acceptedRef = useRef(accepted);
  acceptedRef.current = accepted;
  const [now, setNow] = useState(() => Date.now());
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const daysRef = useRef(ownDays);
  daysRef.current = ownDays;
  const deckVersionRef = useRef(1);
  /** "Reset level" times known on this device (progress chunk id → ms) */
  const levelResetsRef = useRef<Record<string, number>>({});
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  /** settings changed here whose save hasn't finished (a sync finishing meanwhile must not undo them) */
  const savingSettings = useRef<{ patch: Partial<Settings>; n: number }>({ patch: {}, n: 0 });
  /** saves under way, and how many there were: reading everything again waits for them */
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const saveCount = useRef(0);
  const track = useCallback(<T,>(p: Promise<T>): Promise<T> => {
    saveCount.current++;
    saves.current = Promise.allSettled([saves.current, p]);
    return p;
  }, []);

  const reload = useCallback(async () => {
    try {
      const readAll = async () => {
        for (;;) {
          await saves.current;
          const n = saveCount.current;
          const d = await loadAll();
          if (n === saveCount.current) return d; // else something was answered meanwhile: read again
        }
      };
      let [m, data] = await Promise.all([
        loadManifest().then((x) => (mark('sentences'), x)),
        readAll().then((x) => (mark('progress'), x)),
      ]);
      // deck updated since last time: re-file progress under the new levels (one time)
      const seen = (await getKv<number>('deckVersion')) ?? 1;
      if (seen !== m.version) {
        if (data.progress.length || Object.keys(data.favorites).length || Object.keys(data.hidden).length || Object.keys(data.accepted).length) {
          await migrateProgress(await levelIndex(), [...(await loadDeck()), ...(await loadAllGrammar())]);
          data = await loadAll();
          markDirty(allChunkIds(progressLevels(m.levels), m.version));
        }
        await setKv('deckVersion', m.version);
      }
      deckVersionRef.current = m.version;
      levelResetsRef.current = data.levelResets;
      setManifest(m);
      setProgress(new Map(data.progress.map((p) => [p.id, p])));
      setOwnDays(new Map(data.days.map((d) => [d.date, d])));
      setOtherDays(data.otherDays);
      setSettings(data.settings);
      setFavorites(data.favorites);
      setHiddenState(data.hidden);
      setAcceptedState(data.accepted);
      setReady(true);
      // not needed for the first screen: check the voice once it is up
      afterFirstScreen(() => piper.check(data.settings.voice).then(() => mark('voice')));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    reload().then(() => afterFirstScreen(() => initSync(), 900));
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [reload]);

  // follow changes that a sync brought in from other devices
  useEffect(
    () =>
      onSyncApplied((r) => {
        if (r.progressPut.length || r.progressDelete.length) {
          const p = new Map(progressRef.current);
          for (const id of r.progressDelete) {
            const cur = p.get(id);
            if (cur && cur.last < Math.max(r.resetAt, r.dropBefore[cur.lv] ?? 0)) p.delete(id);
          }
          for (const x of r.progressPut) {
            const cur = p.get(x.id);
            if (x.last < (levelResetsRef.current[progressChunk(x.lv, deckVersionRef.current)] ?? 0)) continue; // reset meanwhile
            if (!cur || !newer(cur, x)) p.set(x.id, x);
          }
          progressRef.current = p;
          setProgress(p);
        }
        levelResetsRef.current = { ...r.levelResets, ...newerResets(levelResetsRef.current, r.levelResets) };
        if (r.ownDays) {
          const ds = new Map(r.ownDays.map((d) => [d.date, d]));
          daysRef.current = ds;
          setOwnDays(ds);
        }
        setOtherDays(r.otherDays);
        if (r.favorites) {
          const f = mergeFavorites(favoritesRef.current, r.favorites);
          favoritesRef.current = f;
          setFavorites(f);
        }
        if (r.hidden) {
          const h = mergeFavorites(hiddenRef.current, r.hidden);
          hiddenRef.current = h;
          setHiddenState(h);
        }
        if (r.accepted) {
          const a = mergeFavorites(acceptedRef.current, r.accepted);
          acceptedRef.current = a;
          setAcceptedState(a);
        }
        if (r.settings) {
          const next = { ...DEFAULT_SETTINGS, ...r.settings.value, ...savingSettings.current.patch };
          settingsRef.current = next;
          setSettings(next);
        }
        setNow(Date.now());
      }),
    [],
  );

  /**
   * the day's stored total, unless we already count more answers (one of ours still being saved).
   * The same number of answers can have other points: one was corrected.
   */
  const adoptDay = useCallback((day: DayStat) => {
    const cur = daysRef.current.get(day.date);
    if (cur && cur.correct + cur.wrong > day.correct + day.wrong) return;
    const ds = new Map(daysRef.current).set(day.date, day);
    daysRef.current = ds;
    setOwnDays(ds);
  }, []);

  // follow changes made in another open tab
  useEffect(
    () =>
      onTabMessage((msg) => {
        if (msg.type === 'reload') return void reload();
        if (msg.type === 'progress') {
          const cur = progressRef.current.get(msg.progress.id);
          if (!cur || !newer(cur, msg.progress)) {
            const p = new Map(progressRef.current).set(msg.progress.id, msg.progress);
            progressRef.current = p;
            setProgress(p);
          }
          if (msg.day) adoptDay(msg.day);
          setNow(Date.now());
        } else if (msg.type === 'settings') {
          const next = { ...settingsRef.current, ...msg.patch };
          settingsRef.current = next;
          setSettings(next);
        } else if (msg.type === 'hidden') {
          const h = mergeFavorites(hiddenRef.current, msg.hidden);
          hiddenRef.current = h;
          setHiddenState(h);
        } else if (msg.type === 'accepted') {
          const a = mergeFavorites(acceptedRef.current, msg.accepted);
          acceptedRef.current = a;
          setAcceptedState(a);
        } else {
          const f = mergeFavorites(favoritesRef.current, msg.favorites);
          favoritesRef.current = f;
          setFavorites(f);
        }
      }),
    [reload, adoptDay],
  );

  // look: theme, contrast, text size
  useEffect(() => {
    const { dataset } = document.documentElement;
    if (settings.theme === 'system') delete dataset.theme;
    else dataset.theme = settings.theme;
    if (settings.highContrast) dataset.contrast = 'high';
    else delete dataset.contrast;
    if (settings.textSize === 'normal') delete dataset.text;
    else dataset.text = settings.textSize;
  }, [settings.theme, settings.highContrast, settings.textSize]);

  const recordAnswer = useCallback((a: AnswerInput) => {
    if (a.retry) return { before: progressRef.current.get(a.item.id) ?? null, after: null, saved: Promise.resolve() };
    const t = Date.now();
    const today = dayKey(t);
    const before = progressRef.current.get(a.item.id) ?? null;
    const after = review(before ?? newProgress(a.item.id, a.item.lv, t), a.correct, t, settingsRef.current.intervals);
    const add: DayStat = {
      date: today,
      points: a.points,
      correct: a.correct ? 1 : 0,
      wrong: a.correct ? 0 : 1,
      learned: a.isNew ? 1 : 0,
      reviewed: a.isNew ? 0 : 1,
    };
    const d0 = daysRef.current.get(today);
    const day = d0 ? sumDays([[d0, add]])[0] : add;
    const p = new Map(progressRef.current).set(after.id, after);
    const ds = new Map(daysRef.current).set(today, day);
    progressRef.current = p;
    daysRef.current = ds;
    setProgress(p);
    setOwnDays(ds);
    setNow(t);
    const saved = track(saveAnswer(after, add)).then((total) => {
      adoptDay(total);
      markDirty([progressChunk(after.lv, deckVersionRef.current), 'days']);
    });
    return { before, after, saved };
  }, [track, adoptDay]);

  const correctAnswer = useCallback((before: Progress | null, id: number, right: boolean, points: number) => {
    const cur = progressRef.current.get(id)!;
    // later than the record it replaces, or sync and other tabs would keep that one
    const t = Math.max(Date.now(), cur.last + 1);
    const after = review(before ?? newProgress(id, cur.lv, cur.first), right, t, settingsRef.current.intervals);
    const sign = right ? 1 : -1;
    const add: DayStat = { date: dayKey(cur.last), points: sign * points, correct: sign, wrong: -sign, learned: 0, reviewed: 0 };
    const d0 = daysRef.current.get(add.date);
    const p = new Map(progressRef.current).set(id, after);
    progressRef.current = p;
    setProgress(p);
    if (d0) {
      const ds = new Map(daysRef.current).set(add.date, sumDays([[d0, add]])[0]);
      daysRef.current = ds;
      setOwnDays(ds);
    }
    setNow(t);
    const saved = track(saveAnswer(after, add)).then((total) => {
      adoptDay(total);
      markDirty([progressChunk(after.lv, deckVersionRef.current), 'days']);
    });
    return { after, saved };
  }, [track, adoptDay]);

  const setAccepted = useCallback((item: Item, word: string, on: boolean) => {
    const entry = acceptEntry(item, word, on, Date.now());
    const a = { ...acceptedRef.current, ...entry };
    acceptedRef.current = a;
    setAcceptedState(a);
    track(saveAccepted(entry)).then(() => markDirty(['accepted']), () => {});
  }, [track]);

  const setKnown = useCallback(async (id: number, known: boolean, restore?: Progress | null) => {
    const cur = progressRef.current.get(id);
    if (!cur) return null;
    const t = Date.now();
    // back into reviews: the exact earlier record (undo), else due now at its own stage
    const next = known ? markKnown(cur, t) : restore ? { ...unmarkKnown(restore, t), due: restore.due } : unmarkKnown(cur, t);
    const p = new Map(progressRef.current).set(id, next);
    progressRef.current = p;
    setProgress(p);
    setNow(t);
    await track(saveProgress(next));
    markDirty([progressChunk(next.lv, deckVersionRef.current)]);
    return next;
  }, [track]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    const cur = settingsRef.current;
    if (patch.dailyGoal !== undefined && patch.dailyGoal !== cur.dailyGoal) {
      patch = { ...patch, goalHistory: withGoalChange(cur.goalHistory, cur.dailyGoal, patch.dailyGoal, dayKey(Date.now())) };
    }
    const next = { ...cur, ...patch };
    settingsRef.current = next;
    setSettings(next);
    const saving = savingSettings.current;
    saving.patch = { ...saving.patch, ...patch };
    saving.n++;
    // voice, look and auto-save stay on this device: nothing to sync
    const shared = !onlyDeviceSettings(patch);
    track(saveSettings(patch, shared ? Date.now() : undefined))
      .then(() => shared && markDirty(['settings']), () => {})
      .finally(() => {
        if (--saving.n === 0) saving.patch = {};
      });
  }, [track]);

  const resetLevel = useCallback(async (lv: number) => {
    const chunk = progressChunk(lv, deckVersionRef.current);
    const t = Date.now();
    const p = new Map(progressRef.current);
    for (const [id, x] of p) if (x.lv === lv) p.delete(id);
    progressRef.current = p;
    levelResetsRef.current = { ...levelResetsRef.current, [chunk]: t };
    setProgress(p);
    setNow(t);
    const removed = await track(resetLevelDb(lv, chunk, t));
    markDirty([chunk]);
    return removed;
  }, [track]);

  const toggleFavorite = useCallback((id: number, lv: number) => {
    const on = favoritesRef.current[id]?.[0] !== 1;
    const t = Date.now();
    const f: Favorites = { ...favoritesRef.current, [id]: [on ? 1 : 0, t, lv] };
    favoritesRef.current = f;
    setFavorites(f);
    track(saveFavorite(id, on, lv, t)).then(() => markDirty(['favs']), () => {});
  }, [track]);
  const favoriteIds = useMemo(() => {
    const ids = favoriteIdsOf(favorites);
    for (const id of manifest?.retired ?? []) ids.delete(id);
    return ids;
  }, [favorites, manifest]);

  const setHidden = useCallback((items: Item[], on: boolean, word?: string) => {
    const entries = hideEntries(items, on, Date.now(), word);
    const h = { ...hiddenRef.current, ...entries };
    hiddenRef.current = h;
    setHiddenState(h);
    track(saveHidden(entries)).then(() => markDirty(['hidden']), () => {});
  }, [track]);
  const hiddenIds = useMemo(() => hiddenIdsOf(hidden), [hidden]);

  const days = useMemo(() => {
    const all = sumDays([[...ownDays.values()], ...Object.values(otherDays)]);
    return new Map(all.map((d) => [d.date, d]));
  }, [ownDays, otherDays]);

  // sentences that were taken out of the deck keep their record, but the app doesn't count or play them
  const shownProgress = useMemo(() => {
    const retired = manifest?.retired?.filter((id) => progress.has(id)) ?? [];
    if (!retired.length) return progress;
    const p = new Map(progress);
    for (const id of retired) p.delete(id);
    return p;
  }, [progress, manifest]);

  const derived = useMemo(() => {
    let dueCount = 0;
    let missedCount = 0;
    let playedCount = 0;
    let masteredCount = 0;
    const playedPerLevel = new Map<number, number>();
    const masteredPerLevel = new Map<number, number>();
    for (const p of shownProgress.values()) {
      const shown = !hiddenIds.has(p.id);
      if (shown && isDue(p, now)) dueCount++;
      if (shown && isOftenMissed(p)) missedCount++;
      if (!isGrammarLevel(p.lv)) {
        playedCount++;
        if (isMastered(p)) masteredCount++;
      }
      playedPerLevel.set(p.lv, (playedPerLevel.get(p.lv) ?? 0) + 1);
      if (isMastered(p)) masteredPerLevel.set(p.lv, (masteredPerLevel.get(p.lv) ?? 0) + 1);
    }
    return {
      dueCount,
      missedCount,
      playedCount,
      masteredCount,
      playedPerLevel,
      masteredPerLevel,
      donePerLevel: doneOf(playedPerLevel, hidden, shownProgress),
      levelStats: levelStatsOf(shownProgress.values(), now, hiddenIds),
    };
  }, [shownProgress, now, hidden, hiddenIds]);

  const levelCount = manifest?.levels.length ?? 0;
  const current = manifest ? currentLevelOf(derived.donePerLevel, manifest.levels, settings.currentLevel) : 1;
  const homeLevels = useMemo(
    () => homeLevelsOf(settings.pinnedLevels, derived.levelStats, current, levelCount),
    [settings.pinnedLevels, derived.levelStats, current, levelCount],
  );
  const fallbackPinned = useRef<number[]>([]);
  fallbackPinned.current = defaultPinned(derived.levelStats, current);
  const pinLevels = useCallback(
    (levels: number[], on: boolean) => {
      const next = withPinned(settingsRef.current.pinnedLevels, fallbackPinned.current, levels, on);
      if (next) updateSettings({ pinnedLevels: next });
    },
    [updateSettings],
  );
  const homeRef = useRef(homeLevels);
  homeRef.current = homeLevels;
  const startSet = useCallback(
    (id: string) => {
      const cur = settingsRef.current;
      if (cur.recentSets?.[0] === id && cur.pinnedLevels) return;
      updateSettings({ recentSets: withRecent(cur.recentSets, id), pinnedLevels: cur.pinnedLevels ?? homeRef.current });
    },
    [updateSettings],
  );

  const value: Store = {
    ready,
    error,
    manifest,
    progress: shownProgress,
    days,
    settings,
    now,
    today: dayKey(now),
    ...derived,
    recordAnswer,
    setKnown,
    updateSettings,
    currentLevel: current,
    homeLevels,
    pinLevels,
    startSet,
    resetLevel,
    favorites,
    favoriteIds,
    toggleFavorite,
    hidden,
    hiddenIds,
    setHidden,
    accepted,
    setAccepted,
    correctAnswer,
    reload,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
