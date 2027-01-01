/**
 * Explanations of sentences (Explain button after an answer). Written by Claude, stored per level in
 * public/deck/explain/level-NN.json and loaded when the button is first tapped.
 * Trial: only the levels in EXPLAINED have them.
 */
export interface Explanation {
  /** why the missing word (and its form) is right here; *German in italics*, **key ending in bold** */
  why: string;
  /** how the word is built: "*Meer* (sea) + *Spiegel* (mirror, level)" */
  parts?: string;
  /** one more thing worth knowing about the rest of the sentence */
  extra?: string;
}

export const EXPLAINED: ReadonlySet<number> = new Set([10]);

const base = import.meta.env.BASE_URL;
const cache = new Map<number, Promise<Record<string, Explanation>>>();

export function loadExplanations(lv: number): Promise<Record<string, Explanation>> {
  let p = cache.get(lv);
  if (!p) {
    p = fetch(`${base}deck/explain/level-${String(lv).padStart(2, '0')}.json`).then((r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`explain ${lv}: HTTP ${r.status}`);
      return r.json() as Promise<Record<string, Explanation>>;
    });
    p.catch(() => cache.delete(lv));
    cache.set(lv, p);
  }
  return p;
}

export interface Piece {
  text: string;
  style?: 'de' | 'key';
}

/** "*den Hund* is …" → pieces; * marks German, ** the key ending (also inside a German part). */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let de = false;
  let key = false;
  for (const part of text.split(/(\*\*|\*)/)) {
    if (part === '**') key = !key;
    else if (part === '*') de = !de;
    else if (part) out.push({ text: part, style: key ? 'key' : de ? 'de' : undefined });
  }
  return out;
}
