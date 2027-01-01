import { describe, expect, it } from 'vitest';
import type { Item } from './deck';
import { donePerLevel, hiddenIds, hiddenRefs, hideEntries, migrateHidden, sameWord } from './hidden';

const item = (id: number, de: string, a: string, lv = 1): Item => ({ id, de, a, en: '', c: [de.indexOf(a), de.indexOf(a) + a.length], d: [], r: 1, lv });
const path = item(1, 'Der Weg ist lang.', 'Weg', 2);
const away = item(2, 'Er ist weg.', 'weg', 3);
const today = item(3, 'Ich komme heute.', 'heute', 1);
const todayFirst = item(4, '„Heute nicht.“', 'Heute', 1);

describe('hidden sentences', () => {
  it('same missing word: capitals count except at the start of a sentence', () => {
    expect(sameWord(path, away)).toBe(false);
    expect(sameWord(today, todayFirst)).toBe(true);
  });
  it('hide, show again, newest first', () => {
    const h = { ...hideEntries([path], true, 10), ...hideEntries([today, todayFirst], true, 20, 'heute') };
    expect([...hiddenIds(h)].sort()).toEqual([1, 3, 4]);
    expect(hiddenRefs(h)[2]).toEqual({ id: 1, lv: 2 });
    const back = { ...h, ...hideEntries([today], false, 30) };
    expect([...hiddenIds(back)].sort()).toEqual([1, 4]);
    expect(back['w:heute']).toEqual([0, 30, 0]); // the word is no longer hidden as a whole
  });
  it('a hidden sentence you never played counts as done in its level', () => {
    const h = hideEntries([path, today], true, 10);
    expect(donePerLevel(new Map([[2, 5]]), h, new Set([1]))).toEqual(new Map([[2, 5], [1, 1]]));
  });
  it('deck update: new levels, sentences gone, new sentences of a hidden word', () => {
    const h = { ...hideEntries([path, today], true, 10, 'Weg'), 99: [1, 10, 4] as [1, number, number] };
    const deck = [{ ...path, lv: 7 }, item(50, 'Ein Weg.', 'Weg', 8), away];
    expect(migrateHidden(h, deck)).toEqual({ 'w:Weg': [1, 10, 0], 1: [1, 10, 7], 50: [1, 10, 8] });
  });
  it('grammar exercises: kept on a deck update, and not hidden because of their word', () => {
    const der = item(101000000001, 'Der Weg ist lang.', 'Der', 101);
    const other = item(101000000002, 'Der Zug kommt.', 'Der', 101);
    const h = { ...hideEntries([der], true, 10), 'w:Der': [1, 10, 0] as [1, number, number] };
    expect(migrateHidden(h, [der, other])).toEqual({ 'w:Der': [1, 10, 0], [der.id]: [1, 10, 101] });
    expect(hideEntries([der], false, 20)).toEqual({ [der.id]: [0, 20, 101] });
  });
});
