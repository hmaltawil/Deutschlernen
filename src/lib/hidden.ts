/**
 * Sentences you hid: never played or reviewed, until you show them again. Their progress stays.
 * Stored like favourites ({id: [on, changed, level]}); hiding every sentence with a missing word
 * also stores "w:<word>", so sentences a later deck adds for that word get hidden too.
 */
import { isGrammarLevel } from './collections';
import type { Item } from './deck';
import type { Ref } from './lists';
import type { Progress } from './srs';
import type { Favorites } from './sync/core';

export type Hidden = Favorites;

const WORD = 'w:';
const sentences = (h: Hidden) => Object.entries(h).filter(([k, v]) => v[0] === 1 && !k.startsWith(WORD));

export function hiddenIds(h: Hidden): Set<number> {
  return new Set(sentences(h).map(([id]) => Number(id)));
}

/** Hidden sentences, the ones you hid last first. */
export function hiddenRefs(h: Hidden): Ref[] {
  return sentences(h)
    .sort((a, b) => b[1][1] - a[1][1])
    .map(([id, v]) => ({ id: Number(id), lv: v[2] }));
}

/** Sentences you are done with, per level: played ones plus hidden ones you never played. */
export function donePerLevel(playedPerLevel: Map<number, number>, h: Hidden, progress: { has(id: number): boolean }): Map<number, number> {
  const out = new Map(playedPerLevel);
  for (const [id, v] of sentences(h)) if (!progress.has(Number(id))) out.set(v[2], (out.get(v[2]) ?? 0) + 1);
  return out;
}

const startsSentence = (it: Item) => !/\p{L}/u.test(it.de.slice(0, it.c[0]));

/**
 * The same missing word. Capitals count (Weg "path" / weg "away"), except at the start of a
 * sentence, where every word has one.
 */
export function sameWord(a: Item, b: Item): boolean {
  return a.a === b.a || ((startsSentence(a) || startsSentence(b)) && a.a.toLowerCase() === b.a.toLowerCase());
}

/** The entries to store when hiding (or showing again) sentences. Showing one also lifts "hide this word". */
export function hideEntries(items: Item[], on: boolean, at: number, word?: string): Hidden {
  const out: Hidden = {};
  for (const it of items) {
    out[it.id] = [on ? 1 : 0, at, it.lv];
    if (!on && !isGrammarLevel(it.lv)) out[WORD + it.a] = [0, at, 0];
  }
  if (word) out[WORD + word] = [on ? 1 : 0, at, 0];
  return out;
}

/** After a deck update: re-file hidden sentences under their new levels, and hide new sentences of hidden words. */
export function migrateHidden(h: Hidden, deck: Item[]): Hidden {
  const out: Hidden = {};
  const words = new Map<string, number>();
  for (const [k, v] of Object.entries(h)) {
    if (!k.startsWith(WORD)) continue;
    out[k] = v;
    if (v[0] === 1) words.set(k.slice(WORD.length), v[1]);
  }
  for (const it of deck) {
    const old = h[it.id];
    const since = isGrammarLevel(it.lv) ? undefined : words.get(it.a); // "der" in a grammar exercise isn't a hidden word
    if (old) out[it.id] = [old[0], old[1], it.lv];
    else if (since !== undefined) out[it.id] = [1, since, it.lv];
  }
  return out;
}

/** Reviews without the hidden sentences. */
export function withoutHidden(progress: Iterable<Progress>, hidden: Set<number>): Progress[] {
  return [...progress].filter((p) => !hidden.has(p.id));
}
