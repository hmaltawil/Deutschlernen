import { describe, expect, it } from 'vitest';
import type { Item } from './deck';
import { buildIndex, search } from './search';

let n = 0;
const item = (de: string, a: string, en: string, lv = 1): Item => ({ id: ++n, de, a, en, c: [de.indexOf(a), de.indexOf(a) + a.length], d: [], r: 1, lv });
const items = [
  item('Er ging nach Hause.', 'ging', 'He went home.', 3),
  item('Wir gehen jetzt.', 'jetzt', 'We are going now.', 2),
  item('Das Wetter ist schön.', 'schön', 'The weather is nice.'),
  item('Bist du schon da?', 'da', 'Are you already there?'),
  item('Die Straße ist größer.', 'größer', 'The street is bigger.'),
  item('Die Haustür ist offen.', 'offen', 'The front door is open.'),
  item('Das ist neu.', 'neu', 'This is new.'),
  item('Sie hat kein Haus.', 'kein', "She doesn't have a house."),
];
const index = buildIndex(items, (it) => (it.a === 'ging' ? 'gehen' : undefined));
const find = (q: string, where?: 'both' | 'de' | 'en') => search(index, q, where).map((x) => x.a);

describe('search', () => {
  it('finds the base form of the missing word first, then other sentences with the word', () => {
    expect(find('gehen')).toEqual(['ging', 'jetzt']);
  });
  it('umlauts: as typed first, dots and ß may be left out, ae/oe/ue work', () => {
    expect(find('schon')).toEqual(['da', 'schön']);
    expect(find('schön')).toEqual(['schön']);
    expect(find('schoen')).toEqual(['schön']);
    expect(find('strasse')).toEqual(['größer']);
    expect(find('groesser')).toEqual(['größer']);
    expect(find('neue')).toEqual([]);
  });
  it('whole words before words that only start with it', () => {
    expect(find('haus', 'de')).toEqual(['kein', 'offen', 'ging']);
  });
  it('English, several words, and the language choice', () => {
    expect(find('front door')).toEqual(['offen']);
    expect(find('front tür')).toEqual([]);
    expect(find("doesn't")).toEqual(['kein']);
    expect(find('went', 'de')).toEqual([]);
    expect(find('ging', 'en')).toEqual([]);
  });
  it('nothing for an empty search or only punctuation', () => {
    expect(find(' ?! ')).toEqual([]);
  });
});
