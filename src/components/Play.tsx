import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { checkDictation, checkWords, DICT_WORD, onTrack, type DictationResult, type DictWord, type Verdict } from '../lib/answer';
import { nextInSet, setProgress, setRefs } from '../lib/collections';
import { getItems, loadLevel, sentenceId, tatoebaUrl, type Item } from '../lib/deck';
import { pointsFor } from '../lib/scoring';
import { choices, currentLevel, makeCards, pickNew, pickReviews, requeue, reviewedToday, reviewLimits, type Card, type Mode, type RoundKind } from '../lib/session';
import { daysUntilDue, mastery, type Progress } from '../lib/srs';
import { piper, play, preload, stop, plannedSource, type Source } from '../lib/audio';
import { playSfx, SFX_MS } from '../lib/audio/sfx';
import { VOICES, type Settings } from '../lib/settings';
import { useStore } from '../store';
import { go } from '../router';
import { IconCheck, IconPlay, IconStar, IconVolume, IconX } from './Icons';
import { Ring } from './Ring';
import { syncSoon } from '../lib/sync/engine';
import { applyUpdateIfReady, ensureLevelSaved } from '../lib/offline';
import { loadWords, type WordInfo } from '../lib/words';
import { count } from '../lib/text';
import { favoriteRefs, oftenMissed } from '../lib/lists';
import { withoutHidden } from '../lib/hidden';
import { otherWords } from '../lib/accepted';
import { HideMenu } from './HideMenu';
import { WordBox } from './WordBox';
import { ExplainBox } from './ExplainBox';
import { TapText, TapWord, WordPopover, type Tapped } from './WordTap';

interface Outcome {
  points: number;
  before: Progress | null;
  after: Progress | null;
  /** settles once the answer is stored on the device */
  saved: Promise<void>;
}

interface Result extends Outcome {
  item: Item;
  correct: boolean;
  isNew: boolean;
  retry: boolean;
  given: string;
}

/** Levels whose word info the cards need (grammar exercises bring their own explanation). */
const wordLevels = (cards: Card[]) => new Set(cards.filter((c) => !c.item.sid).map((c) => c.item.lv));

type Phase = 'loading' | 'playing' | 'done' | 'empty' | 'error';

/** `level`: only that level. `set`: only that collection (grammar topic, topic or A1–B2 level). */
export function Play({ kind, level, set }: { kind: RoundKind; level?: number; set?: string }) {
  const store = useStore();
  const { manifest, settings } = store;
  const progressRef = useRef(store.progress);
  progressRef.current = store.progress;
  const [round, setRound] = useState(0);
  const [mode, setMode] = useState<Mode>(settings.mode);
  const [cards, setCards] = useState<Card[]>([]);
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const [results, setResults] = useState<Result[]>([]);
  const [combo, setCombo] = useState(0);
  const [err, setErr] = useState('');

  // playing a level (from its card or the Levels page) makes it your current level;
  // reviewing one doesn't
  useEffect(() => {
    if (level && kind !== 'review' && level !== settings.currentLevel) store.updateSettings({ currentLevel: level });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level]);

  // build a round
  useEffect(() => {
    if (!manifest) return;
    let cancelled = false;
    setPhase('loading');
    setMode(settings.mode);
    (async () => {
      const now = Date.now();
      const prog = progressRef.current;
      if (kind === 'fav' || kind === 'missed') {
        // a practice list: its sentences, least recently played first
        const refs = (kind === 'fav' ? favoriteRefs(store.favorites, prog) : oftenMissed(prog.values())).filter((r) => !store.hiddenIds.has(r.id));
        const items = await getItems(refs.slice(0, settings.roundSize));
        if (cancelled) return;
        const c = items.map((item) => ({ item, isNew: !prog.has(item.id), retry: false }));
        setCards(c);
        setIdx(0);
        setResults([]);
        setCombo(0);
        setPhase(c.length ? 'playing' : 'empty');
        piper.warm(settings.voice);
        if (settings.wordInfo) for (const lv of wordLevels(c)) loadWords(lv).catch(() => {});
        return;
      }
      // with a level or collection: only its reviews and new sentences
      const hidden = store.hiddenIds;
      const refs = set ? await setRefs(set) : null;
      const pool = withoutHidden(refs ? setProgress(refs, prog) : prog.values(), hidden).filter((p) => !level || p.lv === level);
      const due = pickReviews(pool, now, settings.roundSize, kind);
      // Play mixes reviews with new sentences: limits keep a pile of reviews from filling every round
      const limits =
        kind === 'mixed'
          ? reviewLimits(settings.roundSize, settings.reviewsPerRound, settings.reviewsPerDay, reviewedToday(prog.values(), now))
          : { round: due.length, fill: due.length };
      let reviewItems = await getItems(due.slice(0, limits.round));
      const need = kind === 'review' ? 0 : settings.roundSize - reviewItems.length;
      const from = level ?? currentLevel(store.donePerLevel, manifest.levels, settings.currentLevel);
      const skip = { has: (id: number) => prog.has(id) || hidden.has(id) };
      const fresh = need <= 0 ? [] : refs ? await getItems(nextInSet(refs, skip, need)) : await pickNew(skip, need, from, level ?? manifest.levels.length, loadLevel);
      // no new sentences left to fill the round: more reviews instead
      const more = due.slice(limits.round, Math.min(limits.fill, settings.roundSize - fresh.length));
      if (more.length) reviewItems = [...reviewItems, ...(await getItems(more))];
      if (cancelled) return;
      if (set) store.startSet(set);
      else store.pinLevels([...new Set(fresh.map((x) => x.lv))], true); // levels you play show on Home
      const c = makeCards(reviewItems, fresh);
      setCards(c);
      setIdx(0);
      setResults([]);
      setCombo(0);
      setPhase(c.length ? 'playing' : 'empty');
      piper.warm(settings.voice);
      // word info for these levels, ready by the time you answer
      if (settings.wordInfo) for (const lv of wordLevels(c)) loadWords(lv).catch(() => {});
      // keep this level's recordings on the device for offline use (a collection spans many levels)
      if (!set && settings.autoSaveRecordings) for (const lv of new Set(fresh.map((x) => x.lv))) ensureLevelSaved(lv);
    })().catch((e) => {
      if (!cancelled) {
        setErr((e as Error).message);
        setPhase('error');
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, round, kind, level, set]);

  useEffect(() => () => stop(), []);

  // preload the next card's audio
  useEffect(() => {
    const next = cards[idx + 1];
    if (next) preload(next.item, settings.voice);
  }, [cards, idx, settings.voice]);

  const onAnswer = useCallback(
    (correct: boolean, given: string, hint: boolean, usedMode: Mode): Outcome => {
      const card = cards[idx];
      const earns = card.retry ? 0 : pointsFor(usedMode, combo, hint);
      const points = correct ? earns : 0;
      answerRef.current = { combo, points: earns };
      const { before, after, saved } = store.recordAnswer({ item: card.item, correct, points, isNew: card.isNew, retry: card.retry });
      if (!card.retry) setCombo((c) => (correct ? c + 1 : 0));
      setCards((cs) => requeue(cs, idx, correct));
      setResults((rs) => [...rs, { item: card.item, correct, points, isNew: card.isNew, retry: card.retry, given, before, after, saved }]);
      return { points, before, after, saved };
    },
    [cards, idx, combo, store],
  );

  // "My answer was right": count the answer just given as right (or undo that)
  const answerRef = useRef({ combo: 0, points: 0 });
  const onOverrule = useCallback(
    (right: boolean, given: string): Outcome => {
      const card = cards[idx];
      const r = results[results.length - 1]; // (this card's answer)
      const points = right && !card.retry ? answerRef.current.points : 0;
      store.setAccepted(card.item, given, right);
      const done = card.retry ? { after: null, saved: Promise.resolve() } : store.correctAnswer(r.before, card.item.id, right, answerRef.current.points);
      const outcome: Outcome = { points, before: r.before, ...done };
      if (!card.retry) setCombo(right ? answerRef.current.combo + 1 : 0);
      setCards((cs) => (right ? cs.filter((c, i) => i <= idx || !c.retry || c.item.id !== card.item.id) : requeue(cs, idx, false)));
      setResults((rs) => [...rs.slice(0, -1), { ...r, ...outcome, correct: right }]);
      return outcome;
    },
    [cards, idx, results, store],
  );

  const [knownIds, setKnownIds] = useState<Set<number>>(new Set());
  const onKnown = useCallback(
    async (known: boolean, restore: Progress | null): Promise<Progress | null> => {
      const id = cards[idx].item.id;
      const prev = store.progress.get(id) ?? null;
      await store.setKnown(id, known, restore);
      setKnownIds((s) => {
        const n = new Set(s);
        if (known) n.add(id);
        else n.delete(id);
        return n;
      });
      // a known sentence doesn't need its "practice again" repeat at the end of the round
      if (known) setCards((cs) => cs.filter((c, i) => i <= idx || c.item.id !== id));
      return prev;
    },
    [cards, idx, store],
  );

  // the next card that wasn't hidden meanwhile (-1: none left)
  const nextIdx = cards.findIndex((c, i) => i > idx && !store.hiddenIds.has(c.item.id));
  const onNext = useCallback(() => {
    stop();
    if (nextIdx >= 0) setIdx(nextIdx);
    else {
      if (settings.sounds) playSfx('done');
      setPhase('done');
    }
  }, [nextIdx, settings.sounds]);

  if (phase === 'loading') return <div className="spinner" aria-label="Loading" />;
  if (phase === 'error') return <div className="card">Could not load sentences: {err}</div>;
  if (phase === 'empty' && (kind === 'fav' || kind === 'missed')) {
    return (
      <div className="card stack center">
        <h2>{kind === 'fav' ? 'No favourites yet' : 'Nothing often missed'}</h2>
        <p className="muted">
          {kind === 'fav'
            ? 'Tap the star on a sentence to save it here.'
            : 'Sentences you get wrong at least twice show up here until you reach 75% on them.'}
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <a className="btn" href="#/">
            Home
          </a>
        </div>
      </div>
    );
  }
  if (phase === 'empty' && set) {
    return (
      <div className="card stack center">
        <h2>{kind === 'review' ? 'Nothing to review here right now' : 'You have played all of these!'}</h2>
        <p className="muted">Reviews come back as their intervals run out.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <a className="btn" href="#/">
            Home
          </a>
          <a className="btn primary" href={`#/set/${set}`}>
            Back to the collection
          </a>
        </div>
      </div>
    );
  }
  if (phase === 'empty') {
    const where = level ? ` in Level ${level}` : '';
    const due = level ? (store.levelStats.get(level)?.due ?? 0) : 0;
    const last = manifest ? manifest.levels.length : 30;
    return (
      <div className="card stack center">
        <h2>{kind === 'review' ? `Nothing to review${where} right now` : level ? `You have played every sentence in Level ${level}!` : 'You have played every sentence!'}</h2>
        <p className="muted">
          {kind === 'review' ? 'Reviews come back as their intervals run out.' : 'Keep reviewing to reach 100% mastery.'}
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <a className="btn" href="#/">
            Home
          </a>
          {kind === 'review' && (
            <a className="btn primary" href={level ? `#/play?kind=new&level=${level}` : '#/play?kind=new'}>
              {level ? `Play Level ${level}` : 'Learn new sentences'}
            </a>
          )}
          {kind !== 'review' && level && due > 0 && (
            <a className="btn primary" href={`#/play?kind=review&level=${level}`}>
              Review ({due})
            </a>
          )}
          {kind !== 'review' && level && level < last && (
            <a className="btn" href={`#/play?kind=new&level=${level + 1}`}>
              Play Level {level + 1}
            </a>
          )}
        </div>
      </div>
    );
  }
  if (phase === 'done') return <Summary results={results} known={knownIds} onAgain={() => applyUpdateIfReady() || setRound((r) => r + 1)} />;

  const card = cards[idx];
  const roundPoints = results.reduce((s, r) => s + r.points, 0);
  return (
    <div>
      <div className="play-head">
        <button className="btn ghost icon-btn" onClick={() => go('/')} aria-label="Quit round" title="Quit (progress is saved)">
          <IconX />
        </button>
        <div className="meter" role="progressbar" aria-valuenow={idx} aria-valuemax={cards.length} aria-label="Round progress">
          <span style={{ width: `${(idx / cards.length) * 100}%` }} />
        </div>
        <span className="combo" aria-live="polite">
          {combo >= 2 ? `×${combo}` : ''}
        </span>
        <span className="play-points" aria-label="Points this round">
          {roundPoints} pts
        </span>
      </div>
      <ClozeCard
        key={`${round}-${idx}`}
        card={card}
        mode={mode}
        settings={settings}
        onAnswer={onAnswer}
        others={otherWords(card.item, store.accepted)}
        onOverrule={onOverrule}
        onKnown={onKnown}
        onNext={onNext}
        isLast={nextIdx < 0}
        stage={store.progress.get(card.item.id)?.stage ?? 0}
        wasKnown={!!store.progress.get(card.item.id)?.known}
        fav={store.favoriteIds.has(card.item.id)}
        onFav={() => store.toggleFavorite(card.item.id, card.item.lv)}
        hidden={store.hiddenIds.has(card.item.id)}
        onHide={store.setHidden}
      />
    </div>
  );
}

/* ------------------------------------------------------------------------ */

const WORD = /[^\s.,;:!?…"„“”‚‘'()«»\-–—]+/g;

function Masked({ text }: { text: string }) {
  const parts: JSX.Element[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    if (m.index! > last) parts.push(<span key={`s${last}`}>{text.slice(last, m.index)}</span>);
    parts.push(<span key={m.index} className="mask-word" style={{ width: `${m[0].length * 0.5}em` }} />);
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(<span key={`s${last}`}>{text.slice(last)}</span>);
  return <>{parts}</>;
}

const TAP_HINT = 'luecke-tap-hint';
function tapHintSeen(): boolean {
  try {
    return localStorage.getItem(TAP_HINT) === '1';
  } catch {
    return true;
  }
}
function markTapHintSeen() {
  try {
    localStorage.setItem(TAP_HINT, '1');
  } catch {
    /* private mode: the hint just stays */
  }
}

/** The sentence after a dictation: words you got right as usual, missed ones in red. */
function DictSentence({ text, words, onTap }: { text: string; words: DictWord[]; onTap(word: string, start: number, el: HTMLElement): void }) {
  const parts: JSX.Element[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(DICT_WORD)) {
    const at = m.index!;
    if (at > last) parts.push(<span key={`s${last}`}>{text.slice(last, at)}</span>);
    parts.push(
      <TapWord key={at} className={words[k]?.ok ? 'dict-ok' : 'dict-bad'} onTap={(el) => onTap(m[0], at, el)}>
        {m[0]}
      </TapWord>,
    );
    k++;
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(<span key={`s${last}`}>{text.slice(last)}</span>);
  return <>{parts}</>;
}

function sourceLabel(src: Source | null, item: Item, voice: string) {
  if (src === 'human' && item.au) {
    return (
      <>
        Native speaker <strong>{item.au[1]}</strong> · CC {item.au[2]}
      </>
    );
  }
  if (src === 'neural') return <>Neural voice · {(VOICES.find((v) => v.id === voice)?.label ?? voice).split(' —')[0]}</>;
  if (src === 'system') return <>Browser voice (download the natural voice in Settings)</>;
  return null;
}

function nextReviewText(p: Progress): string {
  const days = daysUntilDue(p, p.last);
  if (days <= 0) return 'You’ll see it again soon.';
  return `Next review in ${days} day${days === 1 ? '' : 's'}.`;
}

interface CardProps {
  card: Card;
  mode: Mode;
  settings: Settings;
  isLast: boolean;
  stage: number;
  /** marked "known" on an earlier day (it can still come up in Favourites) */
  wasKnown: boolean;
  onAnswer(correct: boolean, given: string, hint: boolean, usedMode: Mode): Outcome;
  /** other words that count as right here when typing */
  others: string[];
  /** count the wrong answer just given as right, and accept it from now on (or undo) */
  onOverrule(right: boolean, given: string): Outcome;
  /** mark as known (or undo); resolves with the record from before the change */
  onKnown(known: boolean, restore: Progress | null): Promise<Progress | null>;
  onNext(): void;
  /** this sentence is a favourite */
  fav: boolean;
  onFav(): void;
  /** this sentence is hidden (just now, from this card) */
  hidden: boolean;
  onHide(items: Item[], on: boolean, word?: string): void;
}

function ClozeCard({ card, mode, settings, isLast, stage, wasKnown, onAnswer, others, onOverrule, onKnown, onNext, fav, onFav, hidden, onHide }: CardProps) {
  const { item } = card;
  const [startStage] = useState(stage);
  const [given, setGiven] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [hint, setHint] = useState(false);
  const dictation = mode === 'dictation';
  const [revealed, setRevealed] = useState(mode !== 'listen' && !dictation);
  const [dict, setDict] = useState<DictationResult | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [revealedEarly, setRevealedEarly] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [blocked, setBlocked] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const answeredAt = useRef(0);
  const answered = verdict !== null;
  const [known, setKnown] = useState(wasKnown);
  const [startKnown] = useState(wasKnown);
  const [beforeKnown, setBeforeKnown] = useState<Progress | null>(null);
  const answerSaved = useRef<Promise<unknown> | null>(null);
  const [saveError, setSaveError] = useState(false);
  /** a near-miss was typed and the learner may fix it once (setting "second try") */
  const [secondChance, setSecondChance] = useState(false);
  const knownBusy = useRef(false);
  const toggleKnown = useCallback(async () => {
    if (knownBusy.current) return;
    knownBusy.current = true;
    nextRef.current?.focus({ preventScroll: true }); // Enter goes on, it doesn't undo this
    try {
      await answerSaved.current; // keep the order: the answer is stored before the "known" mark
      if (!known) {
        setKnown(true);
        setBeforeKnown(await onKnown(true, null));
      } else {
        setKnown(false);
        await onKnown(false, beforeKnown);
      }
    } catch {
      setSaveError(true);
    } finally {
      knownBusy.current = false;
    }
  }, [known, beforeKnown, onKnown]);
  /** the other word (not the sentence's own) the typed answer was, or nearly was */
  const [matched, setMatched] = useState('');
  /** you said your answer was right */
  const [overruled, setOverruled] = useState(false);
  const overruleBusy = useRef(false);
  /** the verdict before that, for Undo */
  const judged = useRef<{ verdict: Verdict; matched: string }>({ verdict: 'wrong', matched: '' });
  const overrule = async () => {
    if (overruleBusy.current) return;
    overruleBusy.current = true;
    nextRef.current?.focus({ preventScroll: true }); // Enter goes on, it doesn't undo this
    await answerSaved.current; // keep the order: the answer is stored before its correction
    if (alive.current) {
      const res = onOverrule(!overruled, given);
      setOutcome(res);
      if (!overruled) judged.current = { verdict: verdict!, matched };
      setVerdict(overruled ? judged.current.verdict : 'correct');
      setMatched(overruled ? judged.current.matched : given.trim());
      setOverruled(!overruled);
      answerSaved.current = res.saved.catch(() => setSaveError(true));
    }
    overruleBusy.current = false;
  };
  const opts = useMemo(() => choices(item), [item]);
  const before = item.de.slice(0, item.c[0]);
  const after = item.de.slice(item.c[1]);
  const typing = mode === 'text' || mode === 'listen';
  // Choose/Type: hearing the sentence before answering gives the missing word away (setting)
  const canHear = answered || mode === 'listen' || dictation || settings.audioBeforeAnswer;
  const strict = settings.strictUmlauts;

  // tap a word of the sentence (or, after answering, one of the choices) to see its meaning
  const cardRef = useRef<HTMLFormElement>(null);
  const [tapped, setTapped] = useState<Tapped | null>(null);
  const [tapHint, setTapHint] = useState(() => !tapHintSeen());
  const closeWord = useCallback(() => setTapped(null), []);
  const show = (t: Tapped) => {
    setTapped((cur) => (cur?.el === t.el ? null : t)); // the same word again closes it
    if (tapHint) {
      setTapHint(false);
      markTapHintSeen();
    }
  };
  const tapWord = (word: string, start: number, el: HTMLElement) =>
    show({ word, el, ctx: { de: item.de, en: item.en, start, hidden: answered ? undefined : item.c[0] }, meaningOnly: !!item.sid && !answered });
  // the missing word: the word info made for this very sentence, if there is one
  const tapAnswer = (el: HTMLElement) =>
    (item.sid ? Promise.resolve<Record<string, WordInfo>>({}) : loadWords(item.lv))
      .then((all) => all[String(item.id)], () => undefined)
      .then((info) => {
        if (info) show({ word: item.a, el, ctx: {}, info });
        else tapWord(item.a, item.c[0], el);
      });
  useEffect(() => setTapped(null), [answered]);

  // "Loop audio": after the sentence ends, play it again after a pause until you go on or stop
  const loopGen = useRef(0);
  const alive = useRef(true);
  const canHearRef = useRef(canHear);
  canHearRef.current = canHear;
  const [looping, setLooping] = useState(false);
  useEffect(
    () => () => {
      alive.current = false;
      loopGen.current++;
    },
    [],
  );
  const speakRef = useRef<() => void>(() => {});
  const speak = useCallback(async () => {
    const gen = ++loopGen.current;
    try {
      const src = await play(item, settings.rate, settings.voice, setSource);
      if (src) setSource(src);
      setBlocked(false);
      if (src && settings.loopAudio && alive.current && gen === loopGen.current && canHearRef.current) {
        setLooping(true);
        setTimeout(() => alive.current && gen === loopGen.current && speakRef.current(), 1200);
      }
    } catch {
      setBlocked(true); // autoplay was blocked: show a big play button
    }
  }, [item, settings.rate, settings.voice, settings.loopAudio]);
  speakRef.current = speak;
  const stopLoop = () => {
    loopGen.current++;
    stop();
    setLooping(false);
  };

  // hide this sentence (or all with its missing word); Undo brings back exactly what was hidden
  const [hid, setHid] = useState<{ items: Item[]; word?: string }>({ items: [item] });
  const hide = (items: Item[], word?: string) => {
    stopLoop();
    setHid({ items, word });
    onHide(items, true, word);
  };
  const toggleHidden = () => (hidden ? onHide(hid.items, false, hid.word) : hide([item]));

  useEffect(() => {
    if (mode === 'listen' || dictation) speak();
    else setSource(plannedSource(item));
    if (typing) inputRef.current?.focus({ preventScroll: true });
    if (dictation) areaRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = useCallback(
    async (value: string, fromChoice: boolean, giveUp = false) => {
      if (verdict || hidden) return;
      const d = dictation ? checkDictation(value, item.de, { strict }) : null;
      const w = d || fromChoice ? null : checkWords(value, item.a, others, { strict });
      const v: Verdict = d ? d.verdict : w ? w.verdict : value === item.a ? 'correct' : 'wrong';
      if (v === 'close' && !giveUp && settings.secondTry && !secondChance) {
        setSecondChance(true); // one letter off: let them fix it (counts as right for half points)
        (dictation ? areaRef.current : inputRef.current)?.focus();
        return;
      }
      setDict(d);
      if (w && w.match !== item.a) setMatched(w.match);
      answeredAt.current = performance.now();
      setVerdict(v);
      setRevealed(true);
      if (fromChoice) setChosen(value);
      const used: Mode = mode === 'listen' && revealedEarly ? 'text' : mode;
      // play first, while the tap is fresh (iPhone only lets sound start right after a tap)
      if (settings.sounds) playSfx(v === 'correct' ? 'right' : 'wrong');
      if (settings.autoplay) {
        if (settings.sounds) {
          stop();
          const gen = ++loopGen.current; // (not if it is stopped or hidden meanwhile)
          setTimeout(() => gen === loopGen.current && speak(), SFX_MS);
        } else speak();
      }
      const res = onAnswer(v === 'correct', value, hint || secondChance, used);
      setOutcome(res);
      answerSaved.current = res.saved.catch(() => {});
      res.saved.catch(() => setSaveError(true));
    },
    [verdict, hidden, item.a, item.de, others, mode, dictation, revealedEarly, hint, onAnswer, settings.autoplay, settings.sounds, settings.secondTry, speak, strict, secondChance],
  );

  useEffect(() => {
    if (answered || hidden) nextRef.current?.focus({ preventScroll: true });
  }, [answered, hidden]);

  // keyboard: 1–4 choose, Enter next, R replay
  const keyState = useRef({ answered, hidden, opts, submit, onNext, speak, mode, toggleKnown, toggleHidden, outcome, canHear, onFav });
  keyState.current = { answered, hidden, opts, submit, onNext, speak, mode, toggleKnown, toggleHidden, outcome, canHear, onFav };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = keyState.current;
      const tag = (e.target as HTMLElement)?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (!s.answered && s.mode === 'mc' && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        s.submit(s.opts[Number(e.key) - 1], true);
      } else if ((s.answered || s.hidden) && e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        if (performance.now() - answeredAt.current < 350) return;
        e.preventDefault();
        s.onNext();
      } else if (!inField && s.canHear && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        s.speak();
      } else if (!inField && s.answered && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        s.toggleKnown();
      } else if (!inField && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        s.onFav();
      } else if (!inField && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        s.toggleHidden();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const insert = (ch: string) => {
    const el = dictation ? areaRef.current : inputRef.current;
    if (!el || answered) return;
    const start = el.selectionStart ?? given.length;
    const end = el.selectionEnd ?? given.length;
    const next = given.slice(0, start) + ch + given.slice(end);
    setGiven(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + ch.length, start + ch.length);
    });
  };

  const onSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    if (!answered && given.trim()) submit(given, false);
  };

  const useHint = () => {
    setHint(true);
    if (!given) setGiven(item.a[0]);
    inputRef.current?.focus();
  };

  const track = settings.typingColor && given.trim() ? ([item.a, ...others].some((w) => onTrack(given, w, { strict })) ? ' on-track' : ' off-track') : '';
  // The box takes the real width of the text, measured by invisible copies in the same spot
  // (counting letters doesn't work: "m" is three times as wide as "l"). fitBox: as wide as the
  // missing word; otherwise the same size for every word. Either way it grows while you type.
  const gap = answered ? (
    <TapWord className={`filled ${verdict === 'correct' ? 'ok' : 'bad'}`} onTap={(el) => tapAnswer(el)}>
      {item.a}
    </TapWord>
  ) : typing ? (
    <span className={`blank-wrap${settings.fitBox ? '' : ' same-size'}`}>
      <input
        ref={inputRef}
        className={`blank-input${track}`}
        size={1}
        value={given}
        onChange={(e) => setGiven(e.target.value)}
        aria-label="Missing word"
        disabled={hidden}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        placeholder={hint ? `${item.a[0]}…` : ''}
      />
      {settings.fitBox && (
        <span className="blank-sizer" aria-hidden="true">
          {item.a}
        </span>
      )}
      <span className="blank-sizer" aria-hidden="true">
        {given || (hint ? `${item.a[0]}…` : '')}
        {'​'}
      </span>
    </span>
  ) : (
    <span className="blank" style={{ width: '5ch' }} aria-label="blank">
      &nbsp;
    </span>
  );

  return (
    <form ref={cardRef} className="card cloze-card" onSubmit={onSubmitForm} data-id={item.id}>
      <div className="spread">
        <div className="row" style={{ gap: 6 }}>
          {card.retry ? (
            <span className="badge">Practice again</span>
          ) : card.isNew ? (
            <span className="badge new">New</span>
          ) : (
            <span className="badge review">Review · {mastery(startStage)}%</span>
          )}
          {item.sid ? (
            <span className="badge">Grammar</span>
          ) : (
            <span className="badge" title="Frequency rank of the missing word">
              #{item.r.toLocaleString()}
            </span>
          )}
        </div>
        <div className="row" style={{ gap: 2 }}>
        <button
          type="button"
          className="btn ghost icon-btn"
          onClick={speak}
          aria-label="Play sentence audio (R)"
          title="Play audio (R)"
          disabled={!canHear}
          aria-hidden={!canHear}
          style={canHear ? undefined : { visibility: 'hidden' }}
        >
          <IconVolume />
        </button>
        <button
          type="button"
          className={`btn ghost icon-btn star-btn${fav ? ' on' : ''}`}
          onClick={onFav}
          aria-pressed={fav}
          aria-label={fav ? 'Remove from favourites (F)' : 'Add to favourites (F)'}
          title={fav ? 'Favourite (F)' : 'Add to favourites (F)'}
        >
          <IconStar filled={fav} />
        </button>
        {!hidden && <HideMenu item={item} secret={!answered} onHide={hide} />}
        </div>
      </div>

      {hidden && (
        <div className="hidden-note" role="status">
          <span className="small">
            {hid.items.length > 1 ? `Hidden: all ${hid.items.length} sentences with this missing word.` : 'Hidden. This sentence won’t come back.'}
          </span>
          <button type="button" className="btn ghost" onClick={toggleHidden}>
            Undo
          </button>
        </div>
      )}

      <div className="sentence" lang="de">
        {dictation ? (
          answered && dict ? (
            <DictSentence text={item.de} words={dict.expected} onTap={tapWord} />
          ) : (
            <Masked text={item.de} />
          )
        ) : (
          <>
            {revealed ? <TapText text={before} offset={0} onTap={tapWord} /> : <Masked text={before} />}
            {gap}
            {revealed ? <TapText text={after} offset={item.c[1]} onTap={tapWord} /> : <Masked text={after} />}
          </>
        )}
      </div>

      {(settings.showHint || answered) && <div className="translation">{item.en}</div>}
      {typing && !answered && item.b && (
        <div className="small muted" data-testid="base-word">
          Base word: <strong lang="de">{item.b}</strong>
        </div>
      )}
      {tapHint && revealed && <div className="tiny muted tap-hint">Tap any word to see its meaning.</div>}

      {(mode === 'listen' || dictation) && !answered && !hidden && (
        <div className="row" style={{ marginTop: 14 }}>
          {blocked ? (
            <button type="button" className="btn primary" onClick={speak}>
              <IconPlay size={16} /> Play sentence
            </button>
          ) : (
            <button type="button" className="btn" onClick={speak}>
              <IconVolume size={18} /> Replay
            </button>
          )}
          {looping && (
            <button type="button" className="btn ghost" onClick={stopLoop}>
              Stop
            </button>
          )}
          {!revealed && !dictation && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setRevealed(true);
                setRevealedEarly(true);
                inputRef.current?.focus();
              }}
            >
              Show text (8 pts)
            </button>
          )}
        </div>
      )}

      {mode === 'mc' && (
        <div className={`choices ${Math.max(...opts.map((o) => o.length)) >= 11 ? 'long' : ''}`} role="group" aria-label="Choices">
          {opts.map((o, i) => {
            const cls = !answered ? (hidden ? 'dim' : '') : o === item.a ? 'ok' : o === chosen ? 'bad' : 'dim';
            return (
              <button key={o} type="button" disabled={hidden && !answered} className={`choice ${cls}`} onClick={(e) => (answered ? show({ word: o, el: e.currentTarget, ctx: {} }) : submit(o, true))} title={answered ? 'Show the meaning' : undefined} lang="de">
                <span className="kbd">{i + 1}</span>
                <span className="choice-word">{o}</span>
              </button>
            );
          })}
        </div>
      )}

      {(typing || dictation) && !answered && !hidden && (
        <div className="stack" style={{ marginTop: 18, gap: 12 }}>
          {dictation && (
            <textarea
              ref={areaRef}
              className="dict-input"
              rows={3}
              value={given}
              onChange={(e) => setGiven(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (given.trim()) submit(given, false);
                }
              }}
              placeholder="Write the sentence you hear"
              aria-label="The sentence"
              lang="de"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
            />
          )}
          {secondChance && (
            <div className="try-again small" role="status">
              Almost! Check the spelling and try again.
            </div>
          )}
          <div className="spread">
            {settings.umlautButtons && (
              <div className="umlauts" aria-label="Insert special characters">
                {['ä', 'ö', 'ü', 'ß'].map((c) => (
                  <button type="button" key={c} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c)}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            <div className="row" style={{ gap: 6 }}>
              {!dictation && (
                <button type="button" className="btn ghost" onClick={useHint} disabled={hint}>
                  Hint
                </button>
              )}
              <button type="button" className="btn ghost" onClick={() => submit(given, false, true)}>
                Don’t know
              </button>
            </div>
          </div>
          <button type="submit" className="btn primary block" disabled={!given.trim()}>
            Check <span className="kbd" style={{ color: 'inherit', borderColor: 'currentColor' }}>Enter</span>
          </button>
        </div>
      )}

      {answered && (
        <div className="feedback stack" style={{ gap: 10 }} aria-live="polite">
          <div className="spread">
            {verdict === 'correct' ? (
              <span className="verdict ok">
                <IconCheck /> Richtig!
              </span>
            ) : dictation ? (
              <span className="verdict bad">
                <IconX /> {verdict === 'close' ? 'Almost — one word is misspelled' : given ? 'Not quite — the words in red were missed' : 'This is the sentence'}
              </span>
            ) : (
              <span className="verdict bad">
                <IconX /> {verdict === 'close' ? 'Almost — check the spelling:' : given || chosen ? 'Not quite — it’s' : 'The answer is'}{' '}
                <span lang="de">“{(verdict === 'close' && matched) || item.a}”</span>
              </span>
            )}
            {outcome && outcome.points > 0 && <span className="pts-pop">+{outcome.points}</span>}
          </div>
          {typing && verdict === 'correct' && matched && (
            <div className="small" data-testid="also-right">
              {overruled ? 'Accepted from now on: ' : 'Also right here: '}
              <strong lang="de">{matched}</strong>. This sentence has <strong lang="de">{item.a}</strong>.
            </div>
          )}
          {item.n ? (
            <div className="word-box" data-testid="grammar-note">
              {item.n}
            </div>
          ) : (
            settings.wordInfo && <WordBox item={item} />
          )}
          <ExplainBox item={item} />
          {typing && given && verdict !== 'correct' && (
            <div className="small">
              You wrote <span className="struck">{given}</span>
            </div>
          )}
          {typing && given.trim() && outcome && known === startKnown && !hidden && (verdict !== 'correct' || overruled) && (
            <div>
              <button type="button" className="btn" onClick={overrule} data-testid="overrule">
                {overruled ? 'Undo: count it as wrong' : 'My answer was right'}
              </button>
            </div>
          )}
          {dictation && dict && given && verdict !== 'correct' && (
            <div className="small" lang="de">
              You wrote{' '}
              {dict.typed.map((w, i) => (
                <span key={i}>
                  {i > 0 && ' '}
                  <span className={w.ok ? undefined : 'struck'}>{w.text}</span>
                </span>
              ))}
            </div>
          )}
          {outcome && !card.retry && outcome.after && !known && !outcome.after.known && (
            <div className="small muted">
              {outcome.before && outcome.after.stage === outcome.before.stage && outcome.after.due === outcome.before.due ? (
                <>Extra practice: your review schedule stays the same. </>
              ) : verdict === 'correct' ? (
                <>
                  Mastery {mastery(outcome.before?.stage ?? 0)}% → <strong>{mastery(outcome.after.stage)}%</strong> ·{' '}
                </>
              ) : (
                <>Mastery {(outcome.before?.stage ?? 0) > 0 ? 'back to' : 'stays at'} 0% · </>
              )}
              {nextReviewText(outcome.after)}
            </div>
          )}
          {card.retry && <div className="small muted">Practice round — no points, schedule unchanged.</div>}
          {saveError && (
            <div className="small" role="alert" style={{ color: 'var(--bad)' }}>
              This answer couldn’t be saved on your device. Close the app completely and open it again.
            </div>
          )}
          <div className="audio-row">
            <button type="button" className="btn" onClick={speak}>
              <IconVolume size={18} /> Listen <span className="kbd">R</span>
            </button>
            {looping && (
              <button type="button" className="btn ghost" onClick={stopLoop}>
                Stop loop
              </button>
            )}
            <span className="source">{sourceLabel(source, item, settings.voice)}</span>
          </div>
          <div className="small">
            <a href={tatoebaUrl(sentenceId(item))} target="_blank" rel="noreferrer">
              Sentence #{sentenceId(item)} on Tatoeba
            </a>
          </div>
          <div className="known-row" aria-live="polite">
            {known && (
              <span className="small">
                <IconCheck size={16} /> Marked as known — it won’t come back in reviews.
              </span>
            )}
          </div>
        </div>
      )}

      {tapped && <WordPopover tapped={tapped} card={cardRef} onClose={closeWord} />}

      {(answered || hidden) && (
        <div className="next-bar">
          {outcome &&
            !hidden &&
            (known ? (
              <button type="button" className="btn big" onClick={toggleKnown} data-testid="unknown">
                {startKnown ? 'Review again' : 'Undo known'}
              </button>
            ) : (
              <button type="button" className="btn big" onClick={toggleKnown} data-testid="known" title="Too easy? It won’t come back in reviews.">
                I know this <span className="kbd">K</span>
              </button>
            ))}
          <button type="button" ref={nextRef} className="btn primary big" onClick={onNext}>
            {isLast ? 'Finish' : 'Next'} <span className="kbd" style={{ color: 'inherit', borderColor: 'currentColor' }}>Enter</span>
          </button>
        </div>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------------ */

function Summary({ results, known, onAgain }: { results: Result[]; known: Set<number>; onAgain(): void }) {
  const { settings, days, today } = useStore();
  useEffect(() => syncSoon(500), []);
  const first = results.filter((r) => !r.retry);
  const points = results.reduce((s, r) => s + r.points, 0);
  const correct = first.filter((r) => r.correct).length;
  const fresh = first.filter((r) => r.isNew).length;
  const todayPts = days.get(today)?.points ?? 0;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <section className="card hero">
        <Ring value={todayPts} max={settings.dailyGoal}>
          <strong>{todayPts}</strong>
          <span className="tiny muted">/ {settings.dailyGoal}</span>
        </Ring>
        <div className="stack" style={{ gap: 4 }}>
          <h1>Runde geschafft!</h1>
          <div className="muted">
            +{count(points, 'point')} · {correct}/{first.length}{'\u00a0'}correct · {fresh}{'\u00a0'}new · {count(first.length - fresh, 'review')}
          </div>
          {todayPts >= settings.dailyGoal && <div className="small">Daily goal reached — streak extended.</div>}
        </div>
      </section>
      <div className="row">
        <button className="btn primary big" style={{ flex: 1 }} onClick={onAgain} autoFocus>
          Next round
        </button>
        <a className="btn big" href="#/" style={{ flex: 1 }}>
          Home
        </a>
      </div>
      <section className="card">
        <h2 style={{ marginBottom: 6 }}>This round</h2>
        <ul className="summary-list">
          {first.map((r) => (
            <li key={r.item.id}>
              <span className={r.correct ? 'mark-ok' : 'mark-bad'} aria-label={r.correct ? 'correct' : 'wrong'}>
                {r.correct ? <IconCheck size={18} /> : <IconX size={18} />}
              </span>
              <div>
                <div lang="de" style={{ fontFamily: 'var(--serif)', fontSize: '1.05rem' }}>
                  {r.item.de.slice(0, r.item.c[0])}
                  <strong style={{ color: 'var(--accent)' }}>{r.item.a}</strong>
                  {r.item.de.slice(r.item.c[1])}
                </div>
                <div className="small muted">
                  {r.item.en}
                  {known.has(r.item.id) && <span className="badge" style={{ marginLeft: 6 }}>known</span>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
