import { useEffect, useMemo, useState } from 'react';
import { findSet, loadSetIndex, playedPerSet, setProgress, setRefs, type SetGroup, type SetIndex, type SetInfo } from '../lib/collections';
import { getItems, type Item } from '../lib/deck';
import type { Ref } from '../lib/lists';
import { isDue, isMastered } from '../lib/srs';
import { count } from '../lib/text';
import { useStore } from '../store';
import { IconArrowLeft, IconPlay } from './Icons';
import { SentenceRow } from './SentenceRow';

const GROUPS: { id: SetGroup; label: string; about: string }[] = [
  { id: 'grammar', label: 'Grammar', about: 'The gap is an article, an ending, a verb form or a preposition. After each answer you see which rule applies.' },
  { id: 'topics', label: 'Topics', about: 'Sentences whose missing word belongs to a topic, easiest first. They count for the 30 levels too.' },
  {
    id: 'cefr',
    label: 'A1–B2',
    about: 'The same sentences as in the 30 levels, sorted by course level. This is an estimate from how common the word is, sentence length and grammar, not an official list.',
  },
];
const CEFR_ABOUT: Record<string, string> = {
  a1: 'The most common words in short, simple sentences.',
  a2: 'Everyday words, simple past, and sentences with weil, dass or wenn.',
  b1: 'A wider vocabulary, relative clauses, the passive and Konjunktiv II.',
  b2: 'Less common words and long, complex sentences.',
};

/** Switch between the 30 levels, grammar, topics and A1–B2. */
export function PracticeTabs({ current }: { current: SetGroup | 'levels' }) {
  const tabs = [{ id: 'levels', label: '30 levels', to: '#/levels' }, ...GROUPS.map((g) => ({ id: g.id, label: g.label, to: `#/practice/${g.id}` }))];
  return (
    <nav className="seg practice-tabs" aria-label="Kinds of practice">
      {tabs.map((t) => (
        <a key={t.id} href={t.to} aria-current={t.id === current ? 'page' : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}

function useSetIndex(): SetIndex | null | 'error' {
  const [index, setIndex] = useState<SetIndex | null | 'error'>(null);
  useEffect(() => {
    let on = true;
    loadSetIndex().then(
      (x) => on && setIndex(x),
      () => on && setIndex('error'),
    );
    return () => {
      on = false;
    };
  }, []);
  return index;
}

const LoadError = () => <div className="card">Could not load this. Check your internet connection and try again.</div>;

/** One kind of collection: all grammar topics, all topics, or A1–B2. */
export function SetsPage({ group }: { group: SetGroup }) {
  const { progress, levelStats } = useStore();
  const index = useSetIndex();
  const [played, setPlayed] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (group === 'grammar') return;
    let on = true;
    playedPerSet(group, progress).then((m) => on && setPlayed(m), () => {});
    return () => {
      on = false;
    };
  }, [group, progress]);
  const g = GROUPS.find((x) => x.id === group)!;
  const playedIn = (s: SetInfo) => (s.n ? (levelStats.get(s.n)?.played ?? 0) : (played.get(s.id) ?? 0));
  return (
    <div className="stack" style={{ gap: 16 }}>
      <PracticeTabs current={group} />
      <div>
        <h1>{g.label}</h1>
        <p className="muted small" style={{ margin: '4px 0 0' }}>
          {g.about}
        </p>
      </div>
      {index === 'error' ? (
        <LoadError />
      ) : !index ? (
        <div className="spinner" aria-label="Loading" />
      ) : (
        <section className="card" style={{ padding: '6px 16px' }}>
          {index[group].map((s) => {
            const n = playedIn(s);
            return (
              <a key={s.id} className="set-row" href={`#/set/${s.id}`} data-set={s.id}>
                <span className="set-name">
                  <strong>{s.title}</strong>
                  {s.level && <span className="badge">{s.level}</span>}
                </span>
                <span className="small muted set-count">
                  {n.toLocaleString()}/{s.count.toLocaleString()}
                </span>
                {(s.about ?? CEFR_ABOUT[s.id]) && <span className="small muted set-about">{s.about ?? CEFR_ABOUT[s.id]}</span>}
                <span className="meter thin set-meter" aria-hidden="true">
                  <span style={{ width: `${(n / s.count) * 100}%` }} />
                </span>
              </a>
            );
          })}
        </section>
      )}
    </div>
  );
}

/** One collection: what it is, Play, Review, and its sentences. */
export function SetPage({ id }: { id: string }) {
  const { progress, now, hiddenIds } = useStore();
  const index = useSetIndex();
  const [refs, setRefList] = useState<Ref[] | null | 'error'>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [limit, setLimit] = useState(60);
  useEffect(() => {
    let on = true;
    setRefs(id).then(
      (r) => on && setRefList(r),
      () => on && setRefList('error'),
    );
    return () => {
      on = false;
    };
  }, [id]);
  useEffect(() => {
    if (!Array.isArray(refs)) return;
    let on = true;
    getItems(refs.slice(0, limit)).then(
      (x) => on && setItems(x),
      () => on && setRefList('error'),
    );
    return () => {
      on = false;
    };
  }, [refs, limit]);
  const stat = useMemo(() => {
    const ps = Array.isArray(refs) ? setProgress(refs, progress) : [];
    return { played: ps.length, mastered: ps.filter(isMastered).length, due: ps.filter((p) => isDue(p, now) && !hiddenIds.has(p.id)).length };
  }, [refs, progress, now, hiddenIds]);

  if (index === 'error' || refs === 'error') return <LoadError />;
  if (!index || !refs) return <div className="spinner" aria-label="Loading" />;
  const found = findSet(index, id);
  if (!found) return <div className="card">No such collection.</div>;
  const { group, info } = found;
  const about = info.about ?? CEFR_ABOUT[id] ?? GROUPS.find((g) => g.id === group)!.about;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <a href={`#/practice/${group}`} className="btn ghost" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
        <IconArrowLeft size={18} /> {GROUPS.find((g) => g.id === group)!.label}
      </a>
      <div>
        <h1>
          {info.title} {info.level && <span className="badge">{info.level}</span>}
        </h1>
        <p className="small muted" style={{ margin: '4px 0 0' }}>
          {about}
        </p>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <div className="meter thin" aria-hidden="true">
          <span className="m-done" style={{ width: `${(stat.mastered / refs.length) * 100}%` }} />
          <span style={{ width: `${((stat.played - stat.mastered) / refs.length) * 100}%` }} />
        </div>
        <span className="small muted" data-testid="set-progress">
          {stat.played.toLocaleString()} of {count(refs.length, 'sentence')} played · {stat.mastered.toLocaleString()} mastered
        </span>
      </div>
      <div className="level-actions">
        <a className="btn primary" href={`#/play?kind=mixed&set=${id}`}>
          <IconPlay size={16} /> Play
        </a>
        <a
          className="btn"
          href={stat.due > 0 ? `#/play?kind=review&set=${id}` : undefined}
          aria-disabled={stat.due === 0}
          onClick={(e) => stat.due === 0 && e.preventDefault()}
        >
          Review ({stat.due.toLocaleString()})
        </a>
      </div>
      <section className="card" style={{ padding: '4px 16px' }}>
        {!items ? <div className="spinner" /> : items.map((it) => <SentenceRow key={it.id} item={it} />)}
      </section>
      {refs.length > limit && (
        <button className="btn" onClick={() => setLimit((l) => l + 100)}>
          Show more ({(refs.length - limit).toLocaleString()} left)
        </button>
      )}
    </div>
  );
}

/** "More practice" on Home: the collections you played last, and the three kinds. */
export function PracticeCard() {
  const { settings } = useStore();
  const index = useSetIndex();
  if (!index || index === 'error') return null;
  const recent = (settings.recentSets ?? []).map((id) => findSet(index, id)).filter((x) => !!x);
  return (
    <section className="card" data-testid="more-practice" style={{ paddingTop: 12, paddingBottom: 12 }}>
      {recent.map(({ group, info }) => (
        <div key={info.id} className="list-row no-icon" data-recent={info.id}>
          <a href={`#/set/${info.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <strong>{info.title}</strong>
            <span className="small muted" style={{ display: 'block' }}>
              {GROUPS.find((g) => g.id === group)!.label}
            </span>
          </a>
          <a className="btn" href={`#/play?kind=mixed&set=${info.id}`} aria-label={`Play ${info.title}`}>
            <IconPlay size={14} /> Play
          </a>
        </div>
      ))}
      <div className="practice-links">
        {GROUPS.map((g) => (
          <a key={g.id} className="btn" href={`#/practice/${g.id}`}>
            {g.label}
          </a>
        ))}
      </div>
    </section>
  );
}
