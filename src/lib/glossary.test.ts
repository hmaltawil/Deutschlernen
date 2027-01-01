import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lookUp, type Glossary } from './glossary';

// the real file: these sentences are also a check of the built data
const g = JSON.parse(readFileSync('public/deck/glossary.json', 'utf8')) as Glossary;
const look = (de: string, word: string, en: string, hidden?: number) => lookUp(g, word, { de, en, start: de.indexOf(word), hidden });
const first = (...a: Parameters<typeof look>) => look(...a).readings[0];

describe('meaning of a tapped word', () => {
  it('small words and capitals at the start of a sentence', () => {
    expect(first('Mit wem sprichst du?', 'Mit', 'Who are you talking to?').l).toBe('mit');
    expect(first('Jeder weiß das.', 'Jeder', 'Everyone knows that.')).toMatchObject({ l: 'jeder', p: 'determiner' });
  });
  it('picks the reading that fits the sentence', () => {
    expect(first('Ist das sein Hund?', 'sein', 'Is that his dog?').p).toBe('determiner');
    expect(first('Es kann nicht wahr sein.', 'sein', 'It cannot be true.').p).toBe('verb');
    expect(first('Ich weiß es nicht.', 'weiß', "I don't know.").l).toBe('wissen');
    expect(first('Der Schnee ist weiß.', 'weiß', 'The snow is white.').p).toBe('adjective');
    expect(first('Der Mann, der dort steht, ist mein Vater.', 'der', 'The man who is standing there is my father.').p).toBe('pronoun');
    expect(first('Das Leben ist schön.', 'Leben', 'Life is beautiful.').p).toBe('noun');
  });
  it('separable verbs: both parts lead to the whole verb', () => {
    const de = 'Er holt sie heute ab.';
    const m = look(de, 'holt', 'He is picking her up today.');
    expect(m.readings[0].l).toBe('abholen');
    expect(m.split).toBe('holt … ab');
    expect(look(de, 'ab', 'He is picking her up today.').readings[0].l).toBe('abholen');
    expect(first('Er holt Wasser.', 'holt', 'He is getting water.').l).toBe('holen');
    expect(first('Ich gehe nach Hause.', 'gehe', 'I am going home.').l).toBe('gehen');
  });
  it("doesn't give away the gap before the answer", () => {
    const de = 'Er holt sie heute ab.';
    expect(look(de, 'holt', '', de.indexOf('ab')).readings[0].l).toBe('holen');
    expect(look(de, 'ab', '', de.indexOf('holt')).split).toBeUndefined();
  });
  it('names, unknown words and a word without a sentence', () => {
    expect(look('Boston ist schön.', 'Boston', 'Boston is beautiful.')).toMatchObject({ readings: [], name: true });
    expect(look('Das ist Xqwertz.', 'Xqwertz', 'That is something.')).toMatchObject({ readings: [], name: false });
    expect(lookUp(g, 'constructor').readings).toEqual([]);
    expect(lookUp(g, 'Hunde').readings[0]).toMatchObject({ l: 'Hund', f: 'plural' });
  });
});
