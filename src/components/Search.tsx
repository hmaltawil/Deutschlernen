import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { loadDeck, loadManifest } from '../lib/deck';
import { buildIndex, search, type SearchIn, type SearchIndex } from '../lib/search';
import { count } from '../lib/text';
import { loadWords } from '../lib/words';
import { IconArrowLeft } from './Icons';
import { SentenceRow } from './SentenceRow';

// kept while the app is open, so coming back to the page is instant
let cached: Promise<SearchIndex> | null = null;

async function makeIndex(): Promise<SearchIndex> {
  const [items, m] = await Promise.all([loadDeck(), loadManifest()]);
  // base forms, so "gehen" finds a missing "ging"; search works without them too
  const words = new Map(await Promise.all(m.levels.map(async (l) => [l.n, await loadWords(l.n).catch(() => null)] as const)));
  return buildIndex(items, (it) => words.get(it.lv)?.[String(it.id)]?.l);
}

function loadIndex() {
  cached ??= makeIndex();
  cached.catch(() => (cached = null));
  return cached;
}

const IN: [SearchIn, string][] = [
  ['both', 'German + English'],
  ['de', 'German'],
  ['en', 'English'],
];

export function SearchPage({ initial, initialIn }: { initial: string; initialIn: string | null }) {
  const [q, setQ] = useState(initial);
  const [where, setWhere] = useState<SearchIn>(IN.some(([k]) => k === initialIn) ? (initialIn as SearchIn) : 'both');
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(60);
  const query = useDeferredValue(q.trim());

  useEffect(() => {
    let on = true;
    loadIndex().then(
      (x) => on && setIndex(x),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, []);
  // keep the search in the address, so the back button returns to it
  useEffect(() => {
    const p = new URLSearchParams();
    if (query) p.set('q', query);
    if (where !== 'both') p.set('in', where);
    history.replaceState(history.state, '', `#/search${p.size ? `?${p}` : ''}`);
    setLimit(60);
  }, [query, where]);

  const found = useMemo(() => (index && query ? search(index, query, where) : []), [index, query, where]);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <a href="#/levels" className="btn ghost" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
        <IconArrowLeft size={18} /> Levels
      </a>
      <h1>Search sentences</h1>
      <form
        role="search"
        className="stack"
        style={{ gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur(); // closes the phone keyboard
        }}
      >
        <input
          type="search"
          className="search-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="A German or English word"
          aria-label="Search sentences"
          autoFocus={!initial}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        <div className="seg" role="group" aria-label="Search in" style={{ alignSelf: 'flex-start' }}>
          {IN.map(([k, label]) => (
            <button type="button" key={k} aria-pressed={where === k} onClick={() => setWhere(k)}>
              {label}
            </button>
          ))}
        </div>
      </form>
      {failed ? (
        <div className="card">Could not load the sentences. Check your internet connection and open this page again.</div>
      ) : !query ? (
        <p className="small muted" style={{ margin: 0 }}>
          Searches every level. You can leave out umlaut dots, and a base form such as <i lang="de">gehen</i> also finds sentences
          where the missing word is <i lang="de">ging</i>.
        </p>
      ) : !index ? (
        <div className="spinner" aria-label="Loading" />
      ) : (
        <>
          <div className="small muted" role="status">
            {found.length ? count(found.length, 'sentence') : 'No sentences found. Try a shorter word or its base form.'}
          </div>
          {found.length > 0 && (
            <section className="card" style={{ padding: '4px 16px' }}>
              {found.slice(0, limit).map((it) => (
                <SentenceRow key={it.id} item={it} showLevel />
              ))}
            </section>
          )}
          {found.length > limit && (
            <button className="btn" onClick={() => setLimit((l) => l + 100)}>
              Show more ({(found.length - limit).toLocaleString()} left)
            </button>
          )}
        </>
      )}
    </div>
  );
}
