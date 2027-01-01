import type { GoalHistory } from './scoring';
import type { Mode, RoundReviews } from './session';
import { DEFAULT_INTERVALS } from './srs';

export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge';

export interface Settings {
  roundSize: number;
  /** Play: most reviews in one round ('half' the round, a number, or 0 = no limit) */
  reviewsPerRound: RoundReviews;
  /** Play: most reviews in one day (0 = no limit) */
  reviewsPerDay: number;
  dailyGoal: number;
  /** earlier daily goals, so a goal change doesn't rewrite past streak days (set when the goal changes) */
  goalHistory?: GoalHistory;
  mode: Mode;
  showHint: boolean;
  autoplay: boolean;
  rate: number;
  voice: string;
  intervals: number[];
  theme: Theme;
  /** stronger colours and borders, in light and dark */
  highContrast: boolean;
  textSize: TextSize;
  /** a short sound for right and wrong answers and at the end of a round */
  sounds: boolean;
  /** download a level's recording bundle when you start playing it */
  autoSaveRecordings: boolean;
  /** the level you chose last; Home and Play continue from here */
  currentLevel?: number;
  /** levels shown on Home (unset: every level you have played, plus the current one) */
  pinnedLevels?: number[];
  /** grammar topics, topics and A1–B2 levels played last, newest first (shown on Home) */
  recentSets?: string[];
  /** Choose/Type: the speaker button works before answering (hearing the sentence gives the word away) */
  audioBeforeAnswer: boolean;
  /** Type/Listen: the box turns green/red while typing, depending on whether it matches so far */
  typingColor: boolean;
  /** Type/Listen: the box is as wide as the missing word (off: same size for every word) */
  fitBox: boolean;
  /** Type/Listen: ä, ö, ü, ß must be typed (ae, oe, ue, ss are not accepted) */
  strictUmlauts: boolean;
  /** Type/Listen: one more try when the answer is one letter off or misses umlaut dots */
  secondTry: boolean;
  /** Type/Listen: buttons for ä, ö, ü, ß under the sentence (for keyboards without them; per device) */
  umlautButtons: boolean;
  /** after answering: base form, der/die/das, plural and meaning of the missing word (Wiktionary) */
  wordInfo: boolean;
  /** repeat the sentence with a short pause until you go on (for speaking along) */
  loopAudio: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  roundSize: 10,
  reviewsPerRound: 'half',
  reviewsPerDay: 0,
  dailyGoal: 200,
  mode: 'mc',
  showHint: true,
  autoplay: true,
  rate: 1,
  voice: 'de_DE-thorsten-medium',
  intervals: [...DEFAULT_INTERVALS],
  theme: 'system',
  highContrast: false,
  textSize: 'normal',
  sounds: false,
  autoSaveRecordings: true,
  audioBeforeAnswer: false,
  typingColor: false,
  fitBox: true,
  strictUmlauts: false,
  secondTry: false,
  umlautButtons: false,
  wordInfo: true,
  loopAudio: false,
};

/**
 * Settings that belong to one device and are never taken from another one: the neural voice (it has to be
 * downloaded on each device), the look (theme, contrast, text size), sound effects, whether recordings
 * are saved automatically, and the ä/ö/ü/ß buttons (a phone keyboard has these letters, a computer keyboard often not).
 */
export const DEVICE_SETTINGS = ['voice', 'theme', 'highContrast', 'textSize', 'sounds', 'autoSaveRecordings', 'umlautButtons'] as const satisfies readonly (keyof Settings)[];
export const isDeviceKey = (k: string) => (DEVICE_SETTINGS as readonly string[]).includes(k);

/** Only the device-only settings. */
export function deviceSettings(s: Partial<Settings>): Partial<Settings> {
  return Object.fromEntries(Object.entries(s).filter(([k, v]) => isDeviceKey(k) && v !== undefined)) as Partial<Settings>;
}

/** True if a change touches only device-only settings (nothing to sync). */
export function onlyDeviceSettings(patch: Partial<Settings>): boolean {
  return Object.keys(patch).every(isDeviceKey);
}

export interface VoiceOption {
  id: string;
  label: string;
  mb: number;
}

export const VOICES: VoiceOption[] = [
  { id: 'de_DE-thorsten-medium', label: 'Thorsten (male) — recommended', mb: 63 },
  { id: 'de_DE-thorsten-high', label: 'Thorsten HD (male, best quality, slower)', mb: 114 },
  { id: 'de_DE-kerstin-low', label: 'Kerstin (female)', mb: 63 },
  { id: 'de_DE-ramona-low', label: 'Ramona (female)', mb: 63 },
  { id: 'de_DE-eva_k-x_low', label: 'Eva (female, small download)', mb: 21 },
];
