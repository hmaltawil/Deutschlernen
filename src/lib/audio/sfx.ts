/**
 * Short sound effects, made with Web Audio (no files to load). They use their own audio output, so
 * they never interrupt the sentence player or its iPhone unlock.
 */
export type Sfx = 'right' | 'wrong' | 'done';

/** [frequency in Hz, start in s, length in s] */
const NOTES: Record<Sfx, [number, number, number][]> = {
  right: [
    [659, 0, 0.1],
    [988, 0.08, 0.18],
  ],
  wrong: [
    [233, 0, 0.12],
    [185, 0.1, 0.2],
  ],
  done: [
    [523, 0, 0.14],
    [659, 0.11, 0.14],
    [784, 0.22, 0.14],
    [1047, 0.33, 0.35],
  ],
};

/** How long the spoken sentence waits so it doesn't start on top of the sound. */
export const SFX_MS = 280;

let ctx: AudioContext | null = null;

/** Call it right in a tap or key press: iPhone only lets sound start then. */
export function playSfx(kind: Sfx) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') ctx.resume().catch(() => {}); // suspended, or interrupted in the background
    const t0 = ctx.currentTime + 0.01;
    for (const [freq, at, len] of NOTES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'wrong' ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(0.18, t0 + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch {
    /* no Web Audio: no sound effects */
  }
}
