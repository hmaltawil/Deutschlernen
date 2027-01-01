import { useEffect, useMemo, useState } from 'react';
import { getItems, type Item } from '../lib/deck';
import { hiddenRefs } from '../lib/hidden';
import { favoriteRefs, oftenMissed } from '../lib/lists';
import { useStore } from '../store';
import { IconArrowLeft, IconHide, IconPlay, IconStar, IconX } from './Icons';
import { SentenceRow } from './SentenceRow';
import { count } from '../lib/text';

export type ListKind = 'fav' | 'missed' | 'hidden';

const TITLE: Record<ListKind, string> = { fav: 'Favourites', missed: 'Often missed', hidden: 'Hidden' };
const ABOUT: Record<ListKind, string> = {
  fav: 'Sentences you starred. Tap the star on a card, or on a sentence in a level, to add or remove one.',
  missed: 'Sentences you got wrong at least twice. They leave the list once you reach 75% on them.',
  hidden: 'Sentences you hid. They are never played or reviewed. Your progress on them is kept, so “Show again” brings them back where they were.',
};

/** "Your lists" on Home: favourites and often missed, each with Play; hidden sentences if there are any. */
export function ListsCard() {
  const { favoriteIds, missedCount, hiddenIds } = useStore();
  const rows: [ListKind, number][] = [
    ['fav', favoriteIds.size],
    ['missed', missedCount],
  ];
  if (hiddenIds.size) rows.push(['hidden', hiddenIds.size]);
  return (
    <section className="card" data-testid="your-lists" style={{ paddingTop: 12, paddingBottom: 12 }}>
      {rows.map(([kind, n]) => (
        <div key={kind} className="list-row" data-list={kind}>
          <span className={`list-icon ${kind}`} aria-hidden="true">
            {kind === 'fav' ? <IconStar size={18} filled /> : kind === 'missed' ? <IconX size={18} /> : <IconHide size={18} />}
          </span>
          <a href={`#/list/${kind}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <strong>{TITLE[kind]}</strong>
            <span className="small muted" style={{ display: 'block' }}>
              {count(n, 'sentence')}
            </span>
          </a>
          {kind === 'hidden' ? (
            <a className="btn" href="#/list/hidden" aria-label="View hidden sentences">
              View
            </a>
          ) : (
            <a
              className="btn"
              href={n ? `#/play?kind=${kind}` : undefined}
              aria-disabled={n === 0}
              onClick={(e) => n === 0 && e.preventDefault()}
              aria-label={`Play ${TITLE[kind]}`}
            >
              <IconPlay size={14} /> Play
            </a>
          )}
        </div>
      ))}
    </section>
  );
}

/** A practice list: all its sentences, with Play. */
export function ListPage({ kind }: { kind: ListKind }) {
  const { progress, favorites, hidden, hiddenIds } = useStore();
  const refs = useMemo(
    () =>
      kind === 'hidden'
        ? hiddenRefs(hidden)
        : (kind === 'fav' ? favoriteRefs(favorites, progress) : oftenMissed(progress.values())).filter((r) => !hiddenIds.has(r.id)),
    [kind, favorites, progress, hidden, hiddenIds],
  );
  const [items, setItems] = useState<Item[] | null>(null);
  const [limit, setLimit] = useState(60);
  useEffect(() => {
    let on = true;
    getItems(refs.slice(0, limit))
      .then((x) => on && setItems(x))
      .catch(() => on && setItems([]));
    return () => {
      on = false;
    };
  }, [refs, limit]);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <a href="#/" className="btn ghost" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
        <IconArrowLeft size={18} /> Home
      </a>
      <div className="spread">
        <div>
          <h1>{TITLE[kind]}</h1>
          <div className="small muted">{count(refs.length, 'sentence')}</div>
        </div>
        {refs.length > 0 && kind !== 'hidden' && (
          <a className="btn primary" href={`#/play?kind=${kind}`}>
            <IconPlay size={16} /> Play
          </a>
        )}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {ABOUT[kind]}
      </p>
      <section className="card" style={{ padding: '4px 16px' }}>
        {!items ? (
          <div className="spinner" />
        ) : items.length === 0 ? (
          <p className="muted">Nothing here yet.</p>
        ) : (
          items.map((it) => <SentenceRow key={it.id} item={it} />)
        )}
      </section>
      {refs.length > limit && (
        <button className="btn" onClick={() => setLimit((l) => l + 100)}>
          Show more ({refs.length - limit} left)
        </button>
      )}
    </div>
  );
}
