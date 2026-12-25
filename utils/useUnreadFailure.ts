import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { linksArrived } from './linkArrivals';

/** Maglev in front this long with no new link: what the screen says has been read. */
const READ_MS = 1000;

/**
 * Keeps a failure that came while another app was in front. Its words wait on the screen for the person, but a link they
 * bring back with them can clear or cover that screen first, and then `say` tells it in the app's notice. A notice sent
 * at the moment of the failure would be over before anyone looks.
 *
 * `shows` is what the screen has been opened for. Call the result with `say` when an add fails, and with null when the
 * screen moves on by itself.
 */
export function useUnreadFailure(shows: string | null): (say: (() => void) | null) => void {
  const unread = useRef<{ say: () => void; links: number } | null>(null);
  useFocusEffect(
    useCallback(
      () => () => {
        const kept = unread.current;
        unread.current = null;
        kept?.say();
      },
      // Another link on the same screen ends the effect too.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [shows],
    ),
  );
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = AppState.addEventListener('change', (next) => {
      clearTimeout(timer);
      if (next !== 'active') return;
      const look = () => {
        const kept = unread.current;
        if (!kept) return;
        if (kept.links === linksArrived()) {
          unread.current = null;
          return;
        }
        // A link that came since may still be on its way to the screen. One that changes nothing there ends in the next look.
        kept.links = linksArrived();
        timer = setTimeout(look, READ_MS);
      };
      timer = setTimeout(look, READ_MS);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return useCallback((say) => {
    unread.current = say && AppState.currentState === 'background' ? { say, links: linksArrived() } : null;
  }, []);
}
