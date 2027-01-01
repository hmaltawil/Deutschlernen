/**
 * Keeps several open tabs/windows of the app in step: each tab holds its own copy of the progress,
 * so a change saved in one is announced to the others. (Nothing leaves the browser.)
 */
import type { Accepted } from './accepted';
import type { Hidden } from './hidden';
import type { DayStat } from './scoring';
import type { Settings } from './settings';
import type { Progress } from './srs';
import type { Favorites } from './sync/core';

export type TabMessage =
  /** an answer or a "known" mark was saved; `day` is the stored total of that day */
  | { type: 'progress'; progress: Progress; day?: DayStat }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'favorites'; favorites: Favorites }
  | { type: 'hidden'; hidden: Hidden }
  | { type: 'accepted'; accepted: Accepted }
  /** something bigger changed (reset, import, sync): read everything again */
  | { type: 'reload' };

const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('luecke') : null;

export function tellTabs(m: TabMessage) {
  try {
    channel?.postMessage(m);
  } catch {
    /* the other tabs catch up when they are reloaded */
  }
}

export function onTabMessage(fn: (m: TabMessage) => void): () => void {
  const on = (e: MessageEvent<TabMessage>) => fn(e.data);
  channel?.addEventListener('message', on);
  return () => channel?.removeEventListener('message', on);
}
