/**
 * Other words that count as right for a sentence when typing: the deck's own (`also`) and the ones
 * you accepted with "My answer was right". Yours are stored like favourites: {"<id>:<word>": [on, changed, level]}.
 */
import { normalize } from './answer';
import type { Item } from './deck';
import type { Favorites } from './sync/core';

export type Accepted = Favorites;

const keyOf = (id: number, word: string) => `${id}:${normalize(word)}`;
const idOf = (key: string) => Number(key.slice(0, key.indexOf(':')));

export function acceptEntry(item: Item, word: string, on: boolean, at: number): Accepted {
  return { [keyOf(item.id, word)]: [on ? 1 : 0, at, item.lv] };
}

/** Every other word that counts as right for this sentence. */
export function otherWords(item: Item, accepted: Accepted): string[] {
  const own = Object.entries(accepted)
    .filter(([k, v]) => v[0] === 1 && k.startsWith(`${item.id}:`))
    .map(([k]) => k.slice(k.indexOf(':') + 1));
  return [...(item.also ?? []), ...own];
}

/** After a deck update: re-file under the new levels; words of sentences that left the deck go. */
export function migrateAccepted(a: Accepted, levelOf: Map<number, number>): Accepted {
  const out: Accepted = {};
  for (const [k, [on, t]] of Object.entries(a)) {
    const lv = levelOf.get(idOf(k));
    if (lv !== undefined) out[k] = [on, t, lv];
  }
  return out;
}
