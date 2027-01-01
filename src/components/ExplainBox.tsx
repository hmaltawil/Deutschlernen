import { useCallback, useEffect, useRef, useState } from 'react';
import type { Item } from '../lib/deck';
import { EXPLAINED, loadExplanations, pieces, type Explanation } from '../lib/explain';

/** German and key endings set apart from the English around them. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {pieces(text).map((p, i) =>
        p.style === 'key' ? (
          <strong key={i} lang="de" className="ex-key">
            {p.text}
          </strong>
        ) : p.style === 'de' ? (
          <em key={i} lang="de">
            {p.text}
          </em>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** After an answer: a button that opens the explanation of this sentence (E key). */
export function ExplainBox({ item }: { item: Item }) {
  const [state, setState] = useState<'closed' | 'loading' | 'open' | 'none' | 'error'>('closed');
  const [ex, setEx] = useState<Explanation | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useCallback(() => {
    if (state === 'loading') return;
    if (state === 'open' || state === 'none') return setState('closed');
    setState('loading');
    loadExplanations(item.lv)
      .then((all) => {
        const e = all[String(item.id)] ?? null;
        setEx(e);
        setState(e ? 'open' : 'none');
      })
      .catch(() => setState('error'));
  }, [state, item]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  // bring the text out from behind the Next button (styles.css: scroll-margin-bottom)
  useEffect(() => {
    if (state === 'open') box.current?.scrollIntoView({ block: 'nearest' });
  }, [state]);

  if (!EXPLAINED.has(item.lv)) return null;
  const open = state === 'open' || state === 'none';
  return (
    <div className="explain" data-testid="explain">
      <button type="button" className="btn" onClick={toggle} aria-expanded={open}>
        {open ? 'Hide explanation' : state === 'loading' ? 'Loading…' : 'Explain'} <span className="kbd">E</span>
      </button>
      {state === 'error' && (
        <div className="small" role="alert">
          The explanation couldn’t be loaded. Connect to the internet and try again.
        </div>
      )}
      {state === 'none' && <div className="small muted">There is no explanation for this sentence yet.</div>}
      {state === 'open' && ex && (
        <div className="explain-box" ref={box}>
          <p>
            <Rich text={ex.why} />
          </p>
          {ex.parts && (
            <p>
              <span className="muted">Built from: </span>
              <Rich text={ex.parts} />
            </p>
          )}
          {ex.extra && (
            <p>
              <span className="muted">Also: </span>
              <Rich text={ex.extra} />
            </p>
          )}
          <p className="tiny muted">Written by AI (Claude), so it can contain mistakes.</p>
        </div>
      )}
    </div>
  );
}
