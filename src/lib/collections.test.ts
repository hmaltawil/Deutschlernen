import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { flatten, GRAMMAR_LEVELS, nextInSet, progressLevels, setProgress, withRecent, type SetIndex } from './collections';
import type { Item } from './deck';
import { progressChunk } from './sync/core';
import { newProgress } from './srs';

const read = <T>(f: string) => JSON.parse(readFileSync(`public/deck/${f}.json`, 'utf8')) as T;
const index = read<SetIndex>('collections/index');
const deck = new Map<number, { it: Item; lv: number }>();
for (let n = 1; n <= 30; n++) for (const it of read<Item[]>(`level-${String(n).padStart(2, '0')}`)) deck.set(it.id, { it, lv: n });

// If these fail after a deck change: run python3 scripts/build_collections.py again.
describe('collection files fit the deck', () => {
  it('grammar topic numbers match the app, and ids are unique', () => {
    expect(index.grammar.map((g) => g.n)).toEqual(GRAMMAR_LEVELS);
    const ids = [...index.grammar, ...index.topics, ...index.cefr].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('topics and A1–B2 list deck sentences under their level', () => {
    for (const group of ['topics', 'cefr'] as const) {
      const all = read<Record<string, Record<string, number[]>>>(`collections/${group}`);
      for (const s of index[group]) {
        const refs = flatten(all[s.id]);
        expect(refs.length).toBe(s.count);
        expect(refs.every((r) => deck.get(r.id)?.lv === r.lv)).toBe(true);
      }
    }
  });

  it('grammar exercises: gap, choices, and recording of the deck sentence', () => {
    const bad: unknown[] = [];
    const seen = new Set<number>();
    for (const g of index.grammar) {
      const rows = read<Item[]>(`collections/grammar-${g.n}`);
      expect(rows.length).toBe(g.count);
      for (const r of rows) {
        const src = deck.get(r.sid!);
        const options = new Set([r.a, ...r.d].map((x) => x.toLowerCase()));
        const same = src && src.it.de === r.de && src.lv === r.al && JSON.stringify([src.it.au, src.it.ap]) === JSON.stringify([r.au, r.ap]);
        if (!same || r.de.slice(...r.c) !== r.a || options.size !== 4 || !r.n || seen.has(r.id) || deck.has(r.id)) bad.push(r);
        seen.add(r.id);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('playing a collection', () => {
  const refs = [1, 2, 3, 4].map((id) => ({ id, lv: id }));
  const progress = new Map([2, 9].map((id) => [id, newProgress(id, id, 0)]));
  it('takes the next unplayed sentences in order', () => {
    expect(nextInSet(refs, progress, 2).map((r) => r.id)).toEqual([1, 3]);
    expect(nextInSet(refs, progress, 9).map((r) => r.id)).toEqual([1, 3, 4]);
  });
  it('reviews only its own sentences', () => {
    expect(setProgress(refs, progress).map((p) => p.id)).toEqual([2]);
  });
  it('remembers the last three', () => {
    expect(withRecent(undefined, 'a')).toEqual(['a']);
    expect(withRecent(['a', 'b', 'c'], 'd')).toEqual(['d', 'a', 'b']);
    expect(withRecent(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
  });
});

it('grammar topics sync as extra levels, with chunk names the Firestore rules allow', () => {
  const levels = progressLevels([{ n: 1 }, { n: 2 }]);
  expect(levels.slice(0, 3)).toEqual([1, 2, 101]);
  for (const lv of levels) expect(progressChunk(lv, 2)).toMatch(/^[a-z0-9]{1,12}$/);
});
