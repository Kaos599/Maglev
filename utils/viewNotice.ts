/**
 * The brief notice ("Added to Transfers." View): how long it stays and when a swipe throws it away. Pure.
 */
import { undoWindowMs } from './undoWindow.ts';

export const VIEW_NOTICE_MS = 3000;
/** TalkBack needs time to read the words and move to the notice before it can be opened. */
export const VIEW_NOTICE_READER_MS = 10000;

/** `recommended` is Android's accessibility timeout, which is longer when the person asked for more time. */
export function viewNoticeMs(recommended: number | null | undefined, screenReader: boolean): number {
  return undoWindowMs(recommended, screenReader ? VIEW_NOTICE_READER_MS : VIEW_NOTICE_MS);
}

/** How far (dp), or how fast (dp/s), a sideways swipe has to go to dismiss. */
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 600;

/** `dx` and `vx` as the finger lifts. A flick back towards the start keeps the notice. */
export function swipeDismisses(dx: number, vx: number): boolean {
  if (dx * vx < 0 && Math.abs(vx) > SWIPE_VELOCITY) return false;
  return Math.abs(dx) > SWIPE_DISTANCE || Math.abs(vx) > SWIPE_VELOCITY;
}
