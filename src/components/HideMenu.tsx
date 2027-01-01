import { useEffect, useRef, useState, type RefObject } from 'react';
import { isGrammarLevel } from '../lib/collections';
import { loadDeck, type Item } from '../lib/deck';
import { sameWord } from '../lib/hidden';
import { IconHide, IconMore } from './Icons';

/** Close an open menu on a tap outside it or on Escape. */
export function useDismiss(open: boolean, wrap: RefObject<HTMLElement>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && closeRef.current();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open, wrap]);
}

/**
 * "⋯" on a sentence: hide it, or every sentence with the same missing word.
 * `secret`: the word isn't answered yet, so the menu must not name it.
 */
export function HideMenu({ item, secret = false, onHide }: { item: Item; secret?: boolean; onHide(items: Item[], word?: string): void }) {
  const [open, setOpen] = useState(false);
  const [same, setSame] = useState<Item[]>([]);
  const wrap = useRef<HTMLDivElement>(null);
  useDismiss(open, wrap, () => setOpen(false));
  useEffect(() => {
    if (!open || isGrammarLevel(item.lv)) return; // grammar: the gap is a form like "der", not a word to hide
    let on = true;
    loadDeck()
      .then((all) => on && setSame(all.filter((x) => sameWord(item, x))))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [open, item]);
  const hide = (items: Item[], word?: string) => {
    setOpen(false);
    onHide(items, word);
  };
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className="btn ghost icon-btn"
        aria-label="More options"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <IconMore />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" onClick={() => hide([item])}>
            <IconHide size={18} /> Hide this sentence
          </button>
          {same.length > 1 && (
            <button type="button" role="menuitem" onClick={() => hide(same, item.a)}>
              <IconHide size={18} />
              <span>
                Hide all {same.length} sentences with {secret ? 'this missing word' : <span lang="de">“{item.a}”</span>}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
