/** Sentence search over the whole deck, in German and English. */
import type { Item } from './deck';

export type SearchIn = 'both' | 'de' | 'en';

interface Entry {
  item: Item;
  /** German, lowercase, ß as ss */
  de: string;
  /** the same without umlaut dots */
  plain: string;
  en: string;
  word: string;
  /** base form of the missing word (gehen for "ging"), if word info is loaded */
  base: string;
}

export type SearchIndex = Entry[];

const lower = (s: string) => s.normalize('NFC').toLowerCase().replace(/ß/g, 'ss').replace(/[’‘]/g, "'");
const DOTS: Record<string, string> = { ä: 'a', ö: 'o', ü: 'u' };
const plain = (s: string) => s.replace(/[äöü]/g, (c) => DOTS[c]);
/** "schoen" → "schön", for keyboards without umlauts */
const withUmlauts = (s: string) => s.replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü');

/** `baseOf` gives the base form of a sentence's missing word. */
export function buildIndex(items: Item[], baseOf: (it: Item) => string | undefined = () => undefined): SearchIndex {
  return items.map((item) => {
    const de = lower(item.de);
    return { item, de, plain: plain(de), en: lower(item.en), word: lower(item.a), base: lower(baseOf(item) ?? '') };
  });
}

const isLetter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** 3 = whole word, 2 = start of a word, 1 = inside a word, 0 = not there */
function matchKind(text: string, term: string): number {
  let best = 0;
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + 1)) {
    const kind = isLetter(text[i - 1]) ? 1 : isLetter(text[i + term.length]) ? 2 : 3;
    if (kind > best) best = kind;
    if (best === 3) break;
  }
  return best;
}

const TERM = /[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu;

/** How well one term fits the German side (0 = not at all). */
function scoreDe(e: Entry, term: string): number {
  if (e.word === term) return 10;
  if (e.base === term) return 9;
  const exact = matchKind(e.de, term);
  if (exact === 3) return 8;
  let kind = exact;
  let dotted = exact > 0;
  // typed without umlauts: "schon" also finds "schön" (after the exact ones), and so does "schoen"
  if (!/[äöü]/.test(term)) {
    const alt = withUmlauts(term);
    if (alt !== term && (e.word === alt || e.base === alt)) return 7;
    const loose = Math.max(matchKind(e.plain, term), alt !== term ? matchKind(e.de, alt) : 0);
    if (loose > kind) {
      kind = loose;
      dotted = false;
    }
  }
  if (kind === 3) return 6;
  if (kind === 2) return dotted ? 5 : 4;
  // inside a word (compounds): only for longer terms, short ones would match everything
  return kind === 1 && term.length >= 4 ? 2 : 0;
}

function scoreEn(e: Entry, term: string): number {
  const kind = matchKind(e.en, term);
  return kind === 3 ? 7 : kind === 2 && term.length >= 3 ? 3 : 0;
}

/** Sentences with every term in the same language; best matches first, then easier levels first. */
export function search(index: SearchIndex, query: string, where: SearchIn = 'both'): Item[] {
  const terms = lower(query).match(TERM);
  if (!terms) return [];
  const sum = (score: (t: string) => number) => {
    let total = 0;
    for (const t of terms) {
      const s = score(t);
      if (!s) return 0;
      total += s;
    }
    return total;
  };
  const hits: { item: Item; score: number }[] = [];
  for (const e of index) {
    const de = where === 'en' ? 0 : sum((t) => scoreDe(e, t));
    const en = where === 'de' ? 0 : sum((t) => scoreEn(e, t));
    const score = Math.max(de, en);
    if (score) hits.push({ item: e.item, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.item.lv - b.item.lv).map((h) => h.item);
}
