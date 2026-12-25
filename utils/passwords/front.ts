type Ears = { addEventListener(type: 'change', fn: (state: string) => void): { remove(): void } };
type App = Ears & { currentState?: string | null };
type WindowFocus = (fn: (focused: boolean) => void) => () => void;

/**
 * Calls back when a password on screen has to go: another app is in front, or its window lost the focus. The app state
 * is not enough. The recent apps of newer Android versions keep Maglev running in its card, still "active", for as long
 * as they are open. The phone's unlock, the notification shade and a dialog take the focus as well. Gives the way to stop.
 */
export function onLeave(app: Ears, left: () => void, onWindowFocus: WindowFocus): () => void {
  const sub = app.addEventListener('change', (state) => {
    if (state !== 'active') left();
  });
  const stop = onWindowFocus((focused) => {
    if (!focused) left();
  });
  return () => {
    sub.remove();
    stop();
  };
}

/** How long the phone's own unlock screen may take to go away after it was answered. */
const BACK_MS = 2000;

/**
 * Whether Maglev is in front, for an answer with a password in it. On Android 10 and older the unlock is a screen of the
 * phone, and its answer can come a moment before Maglev is in front again, so that moment is waited for. False when the
 * person went somewhere else: the answer is out of date once they are back.
 */
export function backInFront(app: App, now: () => number = Date.now): Promise<boolean> {
  if (app.currentState === 'active') return Promise.resolve(true);
  const since = now();
  return new Promise((resolve) => {
    // No timer: Android stops them while Maglev is behind.
    const sub = app.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sub.remove();
      resolve(now() - since < BACK_MS);
    });
  });
}
