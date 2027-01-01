/**
 * Spaced repetition.
 * stage 0 = new / failed (0%), stages 1–4 = 25/50/75/100% mastery.
 * A correct answer moves up one stage and schedules the next review after
 * intervals[stage-1] days; at 100% it keeps being reviewed every last interval.
 * A wrong answer drops to stage 0 and is due again immediately.
 * Reviews come due by the day: a sentence is due from midnight of its review day.
 * Practising a sentence before it is due (favourites, Often missed) doesn't move it up.
 */

export const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_INTERVALS: [number, number, number, number] = [1, 7, 30, 120];
export const MAX_STAGE = 4;

export interface Progress {
  id: number;
  /** deck level of the sentence */
  lv: number;
  stage: number;
  /** epoch ms when the sentence is due for review */
  due: number;
  correct: number;
  wrong: number;
  first: number;
  last: number;
  /** marked "known" by the learner: counts as mastered and is never reviewed */
  known?: boolean;
}

export function newProgress(id: number, lv: number, now: number): Progress {
  return { id, lv, stage: 0, due: now, correct: 0, wrong: 0, first: now, last: now };
}

export function review(
  p: Progress,
  correct: boolean,
  now: number,
  intervals: readonly number[] = DEFAULT_INTERVALS,
): Progress {
  const counted = { ...p, correct: p.correct + (correct ? 1 : 0), wrong: p.wrong + (correct ? 0 : 1), last: now };
  // known stays known until you choose "Review again"
  if (p.known) return counted;
  if (!correct) return { ...counted, stage: 0, due: now };
  // extra practice before the review day: the schedule stays as it is
  if (!isDue(p, now)) return counted;
  const stage = Math.min(p.stage + 1, MAX_STAGE);
  const days = intervals[stage - 1] ?? intervals[intervals.length - 1];
  return { ...counted, stage, due: addDays(now, days) };
}

/** The same time of day `n` calendar days later (also when the clocks change in between). */
function addDays(ts: number, n: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

const startOfDay = (ts: number) => new Date(ts).setHours(0, 0, 0, 0);

/** Calendar days from `from` until the sentence is due (0 = that same day or earlier). */
export function daysUntilDue(p: Progress, from: number): number {
  return Math.max(0, Math.round((startOfDay(p.due) - startOfDay(from)) / DAY));
}

/** Far enough in the future that a known sentence never comes due (and still fits a Date). */
const NEVER = 100 * 365 * DAY;

/**
 * Mark a sentence as known: counts as 100% mastered and is never reviewed.
 * Its own stage is kept, so "Review again" brings it back where it was.
 */
export function markKnown(p: Progress, now: number): Progress {
  return { ...p, known: true, due: now + NEVER, last: now };
}

/** Put a known sentence back into reviews (due now) at the stage it had before. */
export function unmarkKnown(p: Progress, now: number): Progress {
  const { known: _drop, ...rest } = p;
  void _drop;
  return { ...rest, due: now, last: now };
}

/** The stage shown to the learner: known sentences count as 100%. */
export function shownStage(p: Progress): number {
  return p.known ? MAX_STAGE : p.stage;
}

export function isMastered(p: Progress): boolean {
  return shownStage(p) >= MAX_STAGE;
}

export function mastery(stage: number): number {
  return Math.round((Math.max(0, Math.min(stage, MAX_STAGE)) / MAX_STAGE) * 100);
}

// isDue runs over all progress with the same `now`: work out the end of that day only once
let cutoffFor = NaN;
let cutoff = 0;
function endOfDay(now: number): number {
  if (now !== cutoffFor) {
    cutoff = new Date(now).setHours(24, 0, 0, 0);
    cutoffFor = now;
  }
  return cutoff;
}

/** Due today or earlier (by the day, not by the hour). */
export function isDue(p: Progress, now: number): boolean {
  return !p.known && p.due < endOfDay(now);
}

export function dueList(all: Iterable<Progress>, now: number): Progress[] {
  const out: Progress[] = [];
  for (const p of all) if (isDue(p, now)) out.push(p);
  return out.sort((a, b) => a.due - b.due || a.id - b.id);
}
