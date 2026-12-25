type App = { currentState?: string | null; addEventListener(type: 'change', fn: (state: string) => void): { remove(): void } };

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
