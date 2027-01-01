import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { loadGlossary, lookUp, WORD_RE, type LookupContext, type Meaning } from '../lib/glossary';
import { wiktionaryUrl, wordLines, type WordInfo } from '../lib/words';
import { IconX } from './Icons';

export interface Tapped {
  word: string;
  el: HTMLElement;
  ctx: LookupContext;
  /** already known: the sentence's own word info for the missing word */
  info?: WordInfo;
  /** unanswered grammar exercise: gender, verb forms and case would give the answer away */
  meaningOnly?: boolean;
}

/** German text in which every word can be tapped. `offset` is where `text` starts in the sentence. */
export function TapText({ text, offset, onTap, className }: {
  text: string;
  offset: number;
  onTap(word: string, start: number, el: HTMLElement): void;
  className?(index: number): string;
}) {
  const parts: JSX.Element[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(WORD_RE)) {
    const at = m.index!;
    if (at > last) parts.push(<span key={`s${last}`}>{text.slice(last, at)}</span>);
    parts.push(
      <TapWord key={at} className={className?.(k)} onTap={(el) => onTap(m[0], offset + at, el)}>
        {m[0]}
      </TapWord>,
    );
    k++;
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(<span key={`s${last}`}>{text.slice(last)}</span>);
  return <>{parts}</>;
}

/** A span, not a <button>: a button can't break across lines, and long German words must. */
export function TapWord({ children, className, onTap }: { children: string; className?: string; onTap(el: HTMLElement): void }) {
  return (
    <span
      className={`tap-word${className ? ` ${className}` : ''}`}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      onClick={(e) => onTap(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation(); // Enter would also go to the next sentence
          onTap(e.currentTarget);
        }
      }}
    >
      {children}
    </span>
  );
}

/** The meaning of the tapped word, in a small box next to it. */
export function WordPopover({ tapped, card, onClose }: { tapped: Tapped; card: RefObject<HTMLElement>; onClose(): void }) {
  const [m, setM] = useState<Meaning | null>(null);
  const [failed, setFailed] = useState(false);
  const [top, setTop] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const { word, el, ctx, info, meaningOnly } = tapped;

  useEffect(() => {
    let on = true;
    setFailed(false);
    if (info) setM({ word, readings: [info] });
    else {
      setM(null);
      loadGlossary()
        .then((g) => on && setM(lookUp(g, word, ctx)))
        .catch(() => on && setFailed(true));
    }
    return () => {
      on = false;
    };
  }, [tapped]);

  // under the word, or above it when there is no room below (the Next button covers the bottom on phones)
  useLayoutEffect(() => {
    if (!box.current || !card.current) return;
    const frame = card.current.getBoundingClientRect();
    // for an answer choice: clear of all four, so they can be tapped one after another
    const anchor = el.closest('.choices') ?? el;
    const rects = anchor.getClientRects();
    const line = rects[rects.length - 1] ?? anchor.getBoundingClientRect();
    const h = box.current.offsetHeight;
    const below = line.bottom + 8;
    const fits = below + h < window.innerHeight - 84 || rects[0].top - 8 - h < 60;
    setTop((fits ? below : rects[0].top - 8 - h) - frame.top);
  }, [m, failed, tapped]);

  useEffect(() => {
    el.classList.add('tapped');
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !el.contains(t)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      el.classList.remove('tapped');
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [el, onClose]);

  const [best, ...rest] = m?.readings ?? [];
  const lines = best && wordLines(meaningOnly ? { l: best.l, p: best.p, m: best.m } : best, m!.split ?? word);
  return (
    <div
      ref={box}
      className="word-pop"
      role="dialog"
      aria-label={`Meaning of ${word}`}
      data-testid="word-pop"
      style={{ top: top ?? 0, visibility: top === null ? 'hidden' : undefined }}
    >
      <button type="button" className="btn ghost icon-btn word-pop-close" aria-label="Close" onClick={onClose}>
        <IconX size={18} />
      </button>
      {failed ? (
        <div className="small">The meanings couldn’t be loaded. Connect to the internet and try again.</div>
      ) : !m ? (
        <div className="small muted">Looking up {word}…</div>
      ) : lines ? (
        <>
          <div>
            <strong className="word-head" lang="de">
              {lines.head}
            </strong>{' '}
            <span className="word-pos">{lines.pos}</span>
          </div>
          {lines.meaning && <div className="word-meaning">{lines.meaning}</div>}
          {lines.parts && <div className="small">{lines.parts}</div>}
          {lines.form && <div className="small muted">{lines.form}</div>}
          {rest.slice(0, 2).map((r) => (
            <div key={`${r.l}-${r.p}`} className="small word-also">
              Can also be <span lang="de">{r.l}</span> ({r.p}){r.m ? `: ${r.m}` : ''}
            </div>
          ))}
          {best.p !== 'name' && (
            <a className="tiny word-link" href={wiktionaryUrl(best)} target="_blank" rel="noreferrer">
              More on Wiktionary
            </a>
          )}
        </>
      ) : (
        <>
          <strong className="word-head" lang="de">
            {word}
          </strong>
          {m.name ? (
            <div className="small">A name, or the same word in English.</div>
          ) : (
            <>
              <div className="small">No meaning stored for this word.</div>
              <a className="tiny word-link" href={wiktionaryUrl({ l: word, p: '' })} target="_blank" rel="noreferrer">
                Look it up on Wiktionary
              </a>
            </>
          )}
        </>
      )}
    </div>
  );
}
