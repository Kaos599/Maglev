import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

/*
 * One app-wide screen reader flag. Every Button reads it, so it is a single shared subscription and one question to
 * Android, not one of each per button on every page that opens.
 */
let on = false;
let started = false;
const listeners = new Set<() => void>();

function publish(next: boolean) {
  if (next === on) return;
  on = next;
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  // A change that arrives while the first answer is on its way is the newer word, so the answer must not undo it.
  let changed = false;
  // Lives for the whole app; never removed.
  AccessibilityInfo.addEventListener('screenReaderChanged', (next) => {
    changed = true;
    publish(next);
  });
  AccessibilityInfo.isScreenReaderEnabled()
    .then((v) => {
      if (!changed) publish(v);
    })
    .catch(() => {});
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => on;

/** Whether a screen reader (TalkBack) is on, kept current while the app runs. */
export function useScreenReader(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
