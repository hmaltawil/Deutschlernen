import { describe, expect, it } from 'vitest';
import { acceptEntry, migrateAccepted, otherWords } from './accepted';
import { checkWords } from './answer';
import type { Item } from './deck';

const item = { id: 7, de: 'Warum muss ich das machen?', c: [19, 25], a: 'machen', en: 'Why do I have to do that?', d: [], r: 1, lv: 2, also: ['tun'] } as Item;

describe('other right answers', () => {
  it('accepts the deck’s words and your own, for this sentence only', () => {
    const mine = acceptEntry(item, ' Erledigen ', true, 5);
    expect(mine).toEqual({ '7:erledigen': [1, 5, 2] });
    expect(otherWords(item, mine)).toEqual(['tun', 'erledigen']);
    expect(otherWords({ ...item, id: 77, also: undefined }, mine)).toEqual([]);
    expect(otherWords(item, acceptEntry(item, 'erledigen', false, 6))).toEqual(['tun']);
  });
  it('checks against all of them', () => {
    const check = (w: string) => checkWords(w, item.a, ['tun', 'erledigen']);
    expect(check('machen')).toEqual({ verdict: 'correct', match: 'machen' });
    expect(check('Tun')).toEqual({ verdict: 'correct', match: 'tun' });
    expect(check('erledigem')).toEqual({ verdict: 'close', match: 'erledigen' });
    expect(check('machn')).toEqual({ verdict: 'close', match: 'machen' });
    expect(check('gehen')).toEqual({ verdict: 'wrong', match: 'machen' });
  });
  it('follows a deck update', () => {
    expect(migrateAccepted({ '7:erledigen': [1, 5, 2], '8:x': [1, 5, 2] }, new Map([[7, 4]]))).toEqual({ '7:erledigen': [1, 5, 4] });
  });
});
