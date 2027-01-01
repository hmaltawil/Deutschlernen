/** Sentence deck: types and lazy loading of level files from /deck. */
import { GRAMMAR_LEVELS, isGrammarLevel, loadGrammar } from './collections';

export type AudioLicense = 'BY' | 'BY-NC';

export interface Item {
  /** Tatoeba sentence id */
  id: number;
  /** full German sentence */
  de: string;
  /** [start, end) character offsets of the cloze word in `de` */
  c: [number, number];
  /** the cloze word exactly as written in the sentence */
  a: string;
  /** English translation */
  en: string;
  /** other words that are just as right in the gap (accepted when typing) */
  also?: string[];
  /** three multiple-choice distractors */
  d: string[];
  /** frequency rank of the cloze word (1 = most common) */
  r: number;
  /** native-speaker recording: [audioId, speaker, licence] */
  au?: [number, string, AudioLicense];
  /** where the recording sits in its level bundle (audio/level-NN.pack): [offset, length] */
  ap?: [number, number];
  /** deck level this item belongs to, or the number of its grammar topic (added on load) */
  lv: number;
  /** grammar exercises: the sentence's Tatoeba id (`id` is the exercise's own) */
  sid?: number;
  /** grammar exercises: the deck level whose bundle has the recording */
  al?: number;
  /** grammar exercises: which rule applies, shown after the answer */
  n?: string;
  /** grammar exercises: base word ("gut", "gehen"), shown when you have to type the form */
  b?: string;
}

export interface LevelInfo {
  n: number;
  file: string;
  count: number;
  audio: number;
  minRank: number;
  maxRank: number;
  /** typical (median) frequency rank of the missing words */
  medianRank?: number;
  /** average words per sentence */
  avgWords?: number;
  /** share of sentences with complex grammar (clauses, Konjunktiv, passive, …) */
  complex?: number;
  /** bundle of this level's recordings, and its size */
  pack?: string;
  packBytes?: number;
}

export interface Manifest {
  version: number;
  total: number;
  audio: number;
  words: number;
  /** total size of the stored recordings (set by scripts/fetch_audio.py) */
  audioBytes?: number;
  levels: LevelInfo[];
  /** sentences taken out of the deck after they were published: their progress stays stored but counts nowhere */
  retired?: number[];
  credits: { sentences: string; audio: string };
}

const base = import.meta.env.BASE_URL;
let manifestPromise: Promise<Manifest> | null = null;
const levelCache = new Map<number, Promise<Item[]>>();
const byId = new Map<number, Item>();

export function loadManifest(): Promise<Manifest> {
  manifestPromise ??= fetch(`${base}deck/manifest.json`).then((r) => {
    if (!r.ok) throw new Error(`manifest: HTTP ${r.status}`);
    return r.json();
  });
  return manifestPromise;
}

export function loadLevel(n: number): Promise<Item[]> {
  let p = levelCache.get(n);
  if (!p) {
    const raw = isGrammarLevel(n) ? loadGrammar<RawItem>(n).then((x) => x.map((it) => ({ ...it, r: 0 }))) : loadDeckLevel(n);
    p = raw.then((list) => {
      const items = list.map((it) => ({ ...it, lv: n }) as Item);
      for (const it of items) byId.set(it.id, it);
      return items;
    });
    p.catch(() => levelCache.delete(n));
    levelCache.set(n, p);
  }
  return p;
}

type RawItem = Omit<Item, 'lv'>;

function loadDeckLevel(n: number): Promise<RawItem[]> {
  return loadManifest()
      .then((m) => {
        const info = m.levels.find((l) => l.n === n);
        if (!info) throw new Error(`no level ${n}`);
        return fetch(`${base}deck/${info.file}`);
      })
      .then((r) => {
        if (!r.ok) throw new Error(`level ${n}: HTTP ${r.status}`);
        return r.json() as Promise<RawItem[]>;
      });
}

/** Every sentence of the deck, in level order (loads all level files). No grammar exercises. */
export async function loadDeck(): Promise<Item[]> {
  const m = await loadManifest();
  return (await Promise.all(m.levels.map((l) => loadLevel(l.n)))).flat();
}

/** Every grammar exercise (loads all grammar files). */
export const loadAllGrammar = async (): Promise<Item[]> => (await Promise.all(GRAMMAR_LEVELS.map(loadLevel))).flat();

/** Which level every sentence of the current deck is in, and every grammar exercise's topic (loads all files). */
export async function levelIndex(): Promise<Map<number, number>> {
  return new Map([...(await loadDeck()), ...(await loadAllGrammar())].map((it) => [it.id, it.lv]));
}

/** Load the given items (grouped by level) and return them in the requested order. */
export async function getItems(refs: { id: number; lv: number }[]): Promise<Item[]> {
  const levels = [...new Set(refs.map((r) => r.lv))];
  await Promise.all(levels.map(loadLevel));
  return refs.map((r) => byId.get(r.id)).filter((x): x is Item => !!x);
}

/** A recording bundle on the website (name from the manifest; it includes a content fingerprint). */
export function packUrl(name: string): string {
  return `${base}audio/${name}`;
}

export interface BundleInfo {
  name: string;
  size: number;
}

/** Recording bundle of each level, from the manifest. */
export async function bundles(): Promise<Map<number, BundleInfo>> {
  const m = await loadManifest();
  return new Map(m.levels.filter((l) => l.pack && l.packBytes).map((l) => [l.n, { name: l.pack!, size: l.packBytes! }]));
}

/** The original on tatoeba.org — fallback if the local copy is missing. */
export function remoteAudioUrl(au: NonNullable<Item['au']>): string {
  return `https://tatoeba.org/en/audio/download/${au[0]}`;
}

/** The sentence's id on Tatoeba. */
export const sentenceId = (it: Item): number => it.sid ?? it.id;

export function tatoebaUrl(id: number): string {
  return `https://tatoeba.org/en/sentences/show/${id}`;
}

/** Short description of a level's difficulty, e.g. "typical word #1,200 · ~6 words · 9% complex grammar". */
export function levelSummary(l: LevelInfo): string {
  const parts: string[] = [];
  if (l.medianRank) parts.push(`typical word #${l.medianRank.toLocaleString()}`);
  if (l.avgWords) parts.push(`~${Math.round(l.avgWords)} words per sentence`);
  if (l.complex !== undefined && l.complex >= 0.05) parts.push(`${Math.round(l.complex * 100)}% complex grammar`);
  return parts.length ? parts.join(' · ') : `words #${l.minRank.toLocaleString()}–${l.maxRank.toLocaleString()}`;
}
