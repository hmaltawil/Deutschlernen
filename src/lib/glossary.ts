/**
 * The meaning of any word in a sentence (tap a word). Data: public/deck/glossary.json, built by
 * scripts/build_glossary.py and loaded the first time a word is tapped.
 */
import type { WordInfo } from './words';

export interface Glossary {
  /** entries: base form, part of speech, meaning, … */
  e: WordInfo[];
  /** word form → readings: [index into e, description of the form] */
  f: Record<string, [number, string?][]>;
}

/** One word as the scripts and the app split it ("E-Mail" is one word). Same as WORD in build_glossary.py. */
export const WORD_RE = /\p{L}+(?:[-'’]\p{L}+)*/gu;

export interface Meaning {
  /** the word as tapped */
  word: string;
  /** readings, the most likely one first (with the description of the form in `f`) */
  readings: WordInfo[];
  /** separable verb: both parts as they stand in the sentence ("holt … ab") */
  split?: string;
  /** no entry, but the same word is in the English sentence (Tom, Boston) */
  name?: boolean;
}

const base = import.meta.env.BASE_URL;
let promise: Promise<Glossary> | null = null;

export function loadGlossary(): Promise<Glossary> {
  if (!promise) {
    promise = fetch(`${base}deck/glossary.json`).then((r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`glossary: HTTP ${r.status}`);
      return r.json() as Promise<Glossary>;
    });
    promise.catch(() => (promise = null));
  }
  return promise;
}

const lower = (w: string) => w[0].toLowerCase() + w.slice(1);
const isUpper = (w: string) => w[0] !== w[0].toLowerCase();

/** "holte ab" → "ab": the part of a separable verb that moves to the end. */
function particleOf(w: WordInfo): string | null {
  if (w.p !== 'verb' || !w.vf) return null;
  const at = w.vf[0].lastIndexOf(' ');
  const part = at < 0 ? '' : w.vf[0].slice(at + 1);
  return part && w.l.startsWith(part) ? part : null;
}

const LITTLE = new Set(['a', 'an', 'the', 'to', 'of', 'or', 'and', 'be', 'in', 'on', 'at', 'it', 'is', 'one', 'sb', 'sth', 'something', 'someone']);
function stems(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (LITTLE.has(w)) continue;
    const s = w.length > 4 ? w.replace(/(?:ing|ed|es|s|e)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w;
    out.add(s);
  }
  return out;
}

interface Token {
  text: string;
  start: number;
  end: number;
}

/** The words around `start` up to the next comma or full stop on each side. */
function clauseOf(de: string, start: number): { words: Token[]; at: number } {
  const breaks = /[.,;:!?…–„“”"()]/;
  let from = start;
  while (from > 0 && !breaks.test(de[from - 1])) from--;
  let to = start;
  while (to < de.length && !breaks.test(de[to])) to++;
  const words = [...de.slice(from, to).matchAll(WORD_RE)].map((m) => ({ text: m[0], start: from + m.index!, end: from + m.index! + m[0].length }));
  return { words, at: words.findIndex((w) => w.start === start) };
}

export interface LookupContext {
  /** the German sentence and where the word starts in it (leave out for a word on its own) */
  de?: string;
  start?: number;
  en?: string;
  /** start of the gap while it is unanswered, so that nothing about the missing word is given away */
  hidden?: number;
}

/** What `word` can mean, best match for the sentence first. */
export function lookUp(g: Glossary, word: string, ctx: LookupContext = {}): Meaning {
  const { de, start, en, hidden } = ctx;
  const inSentence = de !== undefined && start !== undefined;
  const before = inSentence ? de.slice(0, start) : '';
  const after = inSentence ? de.slice(start + word.length) : '';
  const first = !inSentence || /^[^\p{L}]*$/u.test(before) || /[.!?:…„“"][^\p{L}]*$/u.test(before);
  const upper = isUpper(word);

  const read = (form: string): WordInfo[] =>
    (Object.hasOwn(g.f, form) ? g.f[form] : []).map(([i, f]) => (f ? { ...g.e[i], f } : g.e[i]));
  // at the start of a sentence a capital says nothing: "Mit" is "mit", "Hunde" is "Hunde"
  let all = upper && inSentence && first ? [...read(lower(word)), ...read(word)] : read(word);
  if (!all.length && upper) all = read(lower(word));

  // separable verbs: "Er holt sie ab" → holt means abholen here, and so does ab
  let split: string | undefined;
  let sep: WordInfo | undefined;
  if (inSentence) {
    const { words, at } = clauseOf(de, start);
    const last = words[words.length - 1];
    const gapIn = (t?: Token) => hidden !== undefined && t?.start === hidden;
    const verb = (plain: WordInfo, part: string): WordInfo | undefined => {
      if (plain.p !== 'verb' || plain.l.startsWith(part)) return undefined;
      const own = particleOf(plain);
      const stem = own ? plain.l.slice(own.length) : plain.l;
      const hit = read(part + stem).find((x) => x.p === 'verb' && particleOf(x) === part);
      return hit && { ...hit, f: plain.f };
    };
    if (at >= 0 && words.length > 1 && !gapIn(last)) {
      if (at < words.length - 1) {
        sep = all.map((x) => (x.f ? verb(x, last.text) : undefined)).find(Boolean);
        if (sep) split = `${word} … ${last.text}`;
      } else {
        for (const t of words.slice(0, at).reverse()) {
          if (gapIn(t)) continue;
          const plain = read(isUpper(t.text) ? lower(t.text) : t.text);
          sep = plain.map((x) => (x.f ? verb(x, word) : undefined)).find(Boolean);
          if (sep) {
            split = `${t.text} … ${word}`;
            break;
          }
        }
      }
    }
  }
  // without its second part in the sentence, "holt" isn't a form of abholen
  const plain = all.filter((x) => {
    const part = particleOf(x);
    return !part || lower(word).startsWith(part) || lower(word) === x.l;
  });
  if (plain.length || sep) all = plain;

  const english = stems(en ?? '');
  const score = (x: WordInfo, i: number) => {
    let s = -0.6 * i;
    for (const w of stems(x.m ?? '')) if (english.has(w)) s += 1.2;
    if (!inSentence) return s;
    const noun = x.p === 'noun' || x.p === 'name';
    if (upper && !first) s += noun || x.l === word ? 4 : 0;
    if (!upper) s -= noun ? 4 : 0;
    const followed = /^\s+\p{L}/u.test(after); // another word right after it
    if (x.p === 'article' || x.p === 'determiner') s += followed ? 1.5 : -3;
    // ", der …" starts a relative clause
    if (x.p === 'pronoun' && /,\s*(?:\p{Ll}{2,5}\s)?$/u.test(before) && /^de[rmn]$|^die$|^das$/.test(word)) s += 3;
    return s;
  };
  const ranked = all
    .map((x, i) => ({ x, s: score(x, i) }))
    .sort((a, b) => b.s - a.s)
    .map((r) => r.x)
    // "hoffe": present tense · ich and nothing new in a second reading with the same meaning
    .filter((x, i, a) => a.findIndex((y) => y.l === x.l && y.p === x.p && y.m === x.m) === i);
  const readings = sep ? [sep, ...ranked.filter((x) => x.l !== sep!.l)] : ranked;
  const inEnglish = !!en && new RegExp(`(?<!\\p{L})${word.replace(/s$/, '')}`, 'u').test(en);
  return { word, readings, split, name: !readings.length && upper && inEnglish };
}
