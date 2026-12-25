import { useCallback, useEffect, useRef } from 'react';
import { useNavigation, useRoute } from 'expo-router';
import { linksArrived } from './linkArrivals';

/** How long a link that just came in gets to reach its screen. The router needs a few draws for it, on a slow phone too. */
const LANDING_MS = 1000;

/** Everything an add screen can be opened for. Two values that differ are two different things to add. */
const OPENED_FOR = ['url', 'source', 'uri', 'magnet', 'repick', 'file', 'batch', 'queue'];

function openedFor(params: unknown): string {
  const all = (params ?? {}) as Record<string, unknown>;
  return JSON.stringify(OPENED_FOR.map((k) => all[k] ?? null));
}

/**
 * How an add screen closes itself, so it never closes on a link another app hands over at the same time.
 *
 * The router reuses the open add screen for a link of the same kind and puts another kind on top, and it does what it is
 * asked in order. "Close" asked right after "show this link" would take the new link away without a word. So while a link
 * is on its way the screen waits for it to land, and then:
 * - the screen now shows the new link: it stays;
 * - another screen is on top: only this one goes, from under it;
 * - nothing changed (the same link again, or an address with no screen): it closes as asked.
 *
 * `leave(go)` calls `go` when closing is right. Use the `leave` of the draw in which the person tapped: it knows the link
 * they saw. A screen that stays gets its new link from its own effect, which must also undo what closing has set.
 */
export function useLeaveScreen(): (go: () => void) => void {
  const navigation = useNavigation();
  const { key, params } = useRoute();
  // The links that had come in when this screen last got its own, or was last in front: those have landed.
  const landed = useRef(linksArrived());
  useEffect(() => {
    landed.current = linksArrived();
  }, [params]);
  useEffect(
    () => navigation.addListener('focus' as never, () => {
      landed.current = linksArrived();
    }),
    [navigation],
  );

  return useCallback(
    (go) => {
      const link = openedFor(params);
      const close = () => {
        landed.current = linksArrived();
        const state = navigation.getState();
        const at = state?.routes.findIndex((r) => r.key === key) ?? -1;
        if (!state || at < 0 || openedFor(state.routes[at].params) !== link) return;
        if (at < state.index) navigation.dispatch({ type: 'POP', payload: { count: 1 }, source: key, target: state.key });
        else go();
      };
      const whenLanded = () => {
        const seen = linksArrived();
        setTimeout(() => (seen === linksArrived() ? close() : whenLanded()), LANDING_MS);
      };
      if (linksArrived() === landed.current) close();
      else whenLanded();
    },
    [navigation, key, params],
  );
}
