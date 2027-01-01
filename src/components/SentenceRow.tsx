import type { Item } from '../lib/deck';
import { mastery, shownStage } from '../lib/srs';
import { useStore } from '../store';
import { HideMenu } from './HideMenu';
import { IconStar } from './Icons';

const STAGE_COLOR = ['var(--m0)', 'var(--m1)', 'var(--m2)', 'var(--m3)', 'var(--m4)'];

/** One sentence in a list: mastery dot, sentence with the word in bold, translation, star, hide. */
export function SentenceRow({ item, showLevel = false }: { item: Item; showLevel?: boolean }) {
  const { progress, setKnown, favoriteIds, toggleFavorite, hiddenIds, setHidden } = useStore();
  const p = progress.get(item.id);
  const fav = favoriteIds.has(item.id);
  const hidden = hiddenIds.has(item.id);
  return (
    <div className={`sent-row${hidden ? ' is-hidden' : ''}`} data-id={item.id}>
      <span
        className="dot"
        style={{ background: p ? STAGE_COLOR[shownStage(p)] : 'transparent', border: p ? 0 : '1.5px solid var(--line)' }}
        title={p ? (p.known ? 'Known' : `${mastery(p.stage)}% mastered`) : 'Not played yet'}
      />
      <div>
        <div className="de" lang="de">
          {item.de.slice(0, item.c[0])}
          <b>{item.a}</b>
          {item.de.slice(item.c[1])}
        </div>
        <div className="small muted">
          {item.en}
          {showLevel ? ` · Level ${item.lv}` : ''}
          {item.au ? ' · native audio' : ''}
          {p && p.wrong > 0 ? ` · wrong ${p.wrong}×` : ''}
        </div>
        {hidden && (
          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <span className="badge">hidden</span>
            <button className="btn ghost" style={{ minHeight: 0, padding: '2px 8px' }} onClick={() => setHidden([item], false)}>
              Show again
            </button>
          </div>
        )}
        {p?.known && !hidden && (
          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <span className="badge">known · not reviewed</span>
            <button className="btn ghost" style={{ minHeight: 0, padding: '2px 8px' }} onClick={() => setKnown(item.id, false)}>
              Review again
            </button>
          </div>
        )}
      </div>
      <div className="row-actions">
      <button
        type="button"
        className={`star-toggle${fav ? ' on' : ''}`}
        aria-pressed={fav}
        aria-label={fav ? 'Remove from favourites' : 'Add to favourites'}
        onClick={() => toggleFavorite(item.id, item.lv)}
      >
        <IconStar size={20} filled={fav} />
      </button>
      {!hidden && <HideMenu item={item} onHide={(items, word) => setHidden(items, true, word)} />}
      </div>
    </div>
  );
}
