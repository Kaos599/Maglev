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

/** A part of the screen the notice must not cover, in dp above the bottom of the window. */
export interface NoticeSpan {
  low: number;
  high: number;
}

/** How long one look waits for views that have not answered, and the notice for its first look. */
export const NOTICE_LOOK_MS = 100;

/** Asks one floating view where it is; it answers once, with null when it draws nothing, or never when it is gone. */
export type NoticeSpanRead = (report: (span: NoticeSpan | null) => void) => void;

/**
 * Gathers the answers and hands them over together. Calling the result starts a look, which makes every earlier one
 * stale; the function it returns asks the views. Silent views are left out after NOTICE_LOOK_MS.
 */
export function noticeLooks(done: (spans: NoticeSpan[]) => void, after: (fn: () => void, ms: number) => void) {
  let latest = 0;
  return () => {
    const mine = ++latest;
    return (reads: readonly NoticeSpanRead[]) => {
      if (mine !== latest) return;
      const found: NoticeSpan[] = [];
      let waiting = reads.length;
      let late = false;
      const hand = () => {
        if (mine === latest) done([...found].sort((a, b) => a.low - b.low || a.high - b.high));
      };
      if (!waiting) return hand();
      after(() => {
        if (!waiting) return;
        late = true;
        hand();
      }, NOTICE_LOOK_MS);
      for (const read of reads) {
        read((span) => {
          if (span) found.push(span);
          waiting -= 1;
          if (!waiting || late) hand();
        });
      }
    };
  };
}

/** `prev` itself when nothing moved, so no state update follows. Both are in the order noticeLooks hands them over. */
export function keepSpans(prev: NoticeSpan[], next: NoticeSpan[]): NoticeSpan[] {
  const same = prev.length === next.length && prev.every((s, i) => s.low === next[i].low && s.high === next[i].high);
  return same ? prev : next;
}

/**
 * How far up the notice sits: its usual `bottom`, or `gap` above whatever is at its height, however many are stacked
 * there. Only heights count, so it holds for either side of the screen and both text directions. Its top never passes
 * `top`: in a window too short for both, covering is better than leaving the screen.
 */
export function noticeBottom(bottom: number, height: number, spans: readonly NoticeSpan[], gap: number, top = Infinity): number {
  let at = bottom;
  for (const s of [...spans].sort((a, b) => a.low - b.low)) {
    if (at < s.high + gap && at + height + gap > s.low) at = s.high + gap;
  }
  return Math.min(at, Math.max(0, top - height));
}

/**
 * How far a floating button moves up so the notice can keep its place: its bottom edge goes `gap` above the notice.
 * 0 when the two are apart. Edges are in window coordinates, which grow downwards. It never passes `top`.
 */
export function liftOverNotice(
  button: { top: number; bottom: number },
  notice: { top: number; bottom: number } | null,
  gap: number,
  top = -Infinity,
): number {
  if (!notice || button.bottom + gap <= notice.top || button.top >= notice.bottom + gap) return 0;
  return Math.max(0, Math.min(button.bottom + gap - notice.top, button.top - top));
}

/** How far (dp), or how fast (dp/s), a sideways swipe has to go to dismiss. */
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 600;

/** `dx` and `vx` as the finger lifts. A flick back towards the start keeps the notice. */
export function swipeDismisses(dx: number, vx: number): boolean {
  if (dx * vx < 0 && Math.abs(vx) > SWIPE_VELOCITY) return false;
  return Math.abs(dx) > SWIPE_DISTANCE || Math.abs(vx) > SWIPE_VELOCITY;
}
