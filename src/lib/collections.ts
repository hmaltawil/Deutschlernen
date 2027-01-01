/**
 * Extra collections besides the 30 levels (built by scripts/build_collections.py into public/deck/collections/):
 *
 * - A1–B2 and topics are lists of deck sentences. Playing one is the same as playing it in its level.
 * - Grammar topics have their own exercises: a deck sentence with the gap on an article, a verb form, …
 *   Each topic is stored and synced like an extra level (numbers from 101), so it has its own progress.
 */
import type { Ref } from './lists';
import type { Progress } from './srs';

/** Numbers of the grammar topics (also in collections/index.json; collections.test.ts compares them). */
export const GRAMMAR_LEVELS: number[] = Array.from({ length: 20 }, (_, i) => 101 + i);
export const isGrammarLevel = (lv: number) => lv > 100;

/** Everything progress is filed under: the deck's levels and the grammar topics. */
export const progressLevels = (levels: { n: number }[]): number[] => [...levels.map((l) => l.n), ...GRAMMAR_LEVELS];

export type SetGroup = 'grammar' | 'topics' | 'cefr';

export interface SetInfo {
  /** used in links: #/set/food, #/play?kind=mixed&set=food */
  id: string;
  title: string;
  count: number;
  /** grammar topics: number, estimated level, one-line explanation */
  n?: number;
  level?: string;
  about?: string;
}

export type SetIndex = Record<SetGroup, SetInfo[]>;

/** sentence ids per deck level */
type ByLevel = Record<string, number[]>;

const base = import.meta.env.BASE_URL;
const files = new Map<string, Promise<unknown>>();

function load<T>(name: string): Promise<T> {
  let p = files.get(name) as Promise<T> | undefined;
  if (!p) {
    p = fetch(`${base}deck/collections/${name}.json`).then((r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json() as Promise<T>;
    });
    p.catch(() => files.delete(name));
    files.set(name, p);
  }
  return p;
}

export const loadSetIndex = () => load<SetIndex>('index');
export const loadGrammar = <T>(n: number) => load<T[]>(`grammar-${n}`);

export function findSet(index: SetIndex, id: string): { group: SetGroup; info: SetInfo } | null {
  for (const group of ['grammar', 'topics', 'cefr'] as const) {
    const info = index[group].find((s) => s.id === id);
    if (info) return { group, info };
  }
  return null;
}

/** All sentences of a collection, easiest first. */
export async function setRefs(id: string): Promise<Ref[]> {
  const found = findSet(await loadSetIndex(), id);
  if (!found) throw new Error(`no collection "${id}"`);
  if (found.group === 'grammar') {
    const lv = found.info.n!;
    return (await loadGrammar<{ id: number }>(lv)).map((x) => ({ id: x.id, lv }));
  }
  return flatten((await load<Record<string, ByLevel>>(found.group))[id]);
}

export const flatten = (byLevel: ByLevel): Ref[] => Object.entries(byLevel).flatMap(([lv, ids]) => ids.map((id) => ({ id, lv: Number(lv) })));

/** How many sentences of each topic or A1–B2 level you have played. */
export async function playedPerSet(group: 'topics' | 'cefr', progress: { has(id: number): boolean }): Promise<Map<string, number>> {
  const all = await load<Record<string, ByLevel>>(group);
  return new Map(Object.entries(all).map(([id, lvs]) => [id, Object.values(lvs).reduce((s, ids) => s + ids.filter((x) => progress.has(x)).length, 0)]));
}

export interface SetStat {
  played: number;
  mastered: number;
  due: number;
}

/** Progress records of a collection's sentences. */
export function setProgress(refs: Ref[], progress: Map<number, Progress>): Progress[] {
  return refs.map((r) => progress.get(r.id)).filter((p): p is Progress => !!p);
}

/** The next unplayed sentences, in the collection's order. */
export function nextInSet(refs: Ref[], played: { has(id: number): boolean }, n: number): Ref[] {
  const out: Ref[] = [];
  for (const r of refs) {
    if (out.length >= n) break;
    if (!played.has(r.id)) out.push(r);
  }
  return out;
}

/** Recently played collections, newest first. */
export const withRecent = (recent: string[] | undefined, id: string): string[] => [id, ...(recent ?? []).filter((x) => x !== id)].slice(0, 3);
