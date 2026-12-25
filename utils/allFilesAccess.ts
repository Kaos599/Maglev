import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { allFilesState, type AllFilesState } from '../modules/maglev-engine/src/MaglevAllFiles';
import { keepPendingShare } from '../modules/maglev-engine/src/MaglevQuickShare';

/**
 * Whether Android lets Maglev write in every folder, for the screens. Always Android's own answer, never a saved one: it
 * is read before the first frame and each time Maglev comes to the front, since the switch is on a page of Android.
 */
let state: AllFilesState | null = null;
const readers = new Set<() => void>();
const returns = new Set<(now: AllFilesState) => void>();

/** Asks Android again and tells the screens. */
export function readAllFilesAccess(): AllFilesState {
  const now = allFilesState();
  // A link stored while the access was on and not opened yet must not run out of time while the question is up.
  if (now === 'off') keepPendingShare();
  if (now !== state) {
    state = now;
    readers.forEach((fn) => fn());
  }
  return now;
}

function back() {
  const now = readAllFilesAccess();
  returns.forEach((fn) => fn(now));
}

function subscribe(fn: () => void) {
  if (readers.size === 0) {
    const change = AppState.addEventListener('change', (next) => {
      if (next === 'active') back();
    });
    // In split screen Maglev stays active beside Android's settings, and only the focus moves.
    const focus = AppState.addEventListener('focus', back);
    stop = () => {
      change.remove();
      focus.remove();
    };
  }
  readers.add(fn);
  // A screen that starts asks Android: the access can have changed while no screen was there to hear of it.
  readAllFilesAccess();
  return () => {
    readers.delete(fn);
    if (readers.size > 0) return;
    stop();
    state = null;
  };
}
let stop = () => {};

export function useAllFilesAccess(): AllFilesState {
  return useSyncExternalStore(subscribe, () => state ?? readAllFilesAccess());
}

/** Calls [fn] with the answer each time Maglev comes back to the front. Returns the way to stop. */
export function onReturnToFront(fn: (now: AllFilesState) => void): () => void {
  returns.add(fn);
  return () => {
    returns.delete(fn);
  };
}
