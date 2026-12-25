import { useCallback, useEffect, useRef } from 'react';
import { unstable_useIsNavigating as useIsNavigating, useNavigation, useRoute } from 'expo-router';
import { linksArrived, sinceLastLink } from './linkArrivals';
import { useUnreadFailure } from './useUnreadFailure';

/** How long a link may take to reach the router. Not every link does, and no screen may wait for one of those for good. */
const LINK_MS = 1000;
/** How many times as long a router that is still busy gets. */
const BUSY_TURNS = 5;

/** Everything an add screen can be opened for. Two values that differ are two different things to add. */
const OPENED_FOR = ['repick', 'file', 'batch', 'queue'];

function openedFor(params: unknown): string {
  const all = (params ?? {}) as Record<string, unknown>;
  // A link goes by several names, and the screens read the first one there is: the same link stays the same thing to add.
  const link = String(all.url || all.source || all.uri || all.magnet || '').trim();
  return JSON.stringify([link, ...OPENED_FOR.map((k) => all[k] ?? null)]);
}
const NOTHING = openedFor(null);

interface Closing {
  /** What the screen was open for when it was asked to close. */
  link: string;
  /** The router has done what it was asked: look again. */
  look: () => void;
  drop: () => void;
}

/**
 * How an add screen closes itself, so it never closes on a link another app hands over at the same time.
 *
 * The router reuses the open add screen for a link of the same kind and puts another kind on top, and it does what it is
 * asked in order. "Close" asked right after "show this link" would take the new link away without a word. So while a link
 * is on its way the screen waits until the router is done, and then:
 * - the screen now shows the new link: it stays;
 * - another screen is on top: only this one goes, from under it;
 * - nothing new to add (the same link again, or an address with no screen): it closes as asked.
 *
 * `leave(go, stays)` calls `go` when closing is right. Use the `leave` of the draw in which the person tapped: it knows the link
 * they saw. A screen that stays gets its new link from its own effect; `stays` undoes what closing has set.
 *
 * `inFront()` is false when what this screen says will not be read: it is closing, another screen is over it, or a link is
 * on its way to it. With Maglev itself in the back it is true, as the words wait on the screen; `say` then tells them if
 * a new link takes the screen before the person has read them.
 */
export function useLeaveScreen(): { leave: (go: () => void, stays?: () => void) => void; inFront: (say?: () => void) => boolean } {
  const navigation = useNavigation();
  const { key, params } = useRoute();
  // True from the moment the router is asked for something until the screens have changed.
  const navigating = useIsNavigating();
  const busy = useRef(navigating);
  // How many links had come in when the router last got done with them, and when it began what it does now. A link is
  // counted right before the router hears of it, so for a moment only the count knows about it.
  const landed = useRef(linksArrived());
  const inHand = useRef(landed.current);
  const closing = useRef<Closing | null>(null);
  const keepUnread = useUnreadFailure(openedFor(params));
  useEffect(() => {
    busy.current = navigating;
    if (navigating) {
      inHand.current = linksArrived();
      return;
    }
    landed.current = Math.max(landed.current, inHand.current);
    closing.current?.look();
  }, [navigating]);

  // Of two links in one breath the second is counted when the router is already at work, so it can stand open here after
  // both have landed. With the router at rest it is only waited for as long as any link.
  const settled = useCallback(() => !busy.current && (linksArrived() === landed.current || sinceLastLink() >= LINK_MS), []);

  const leave = useCallback(
    (go: () => void, stays?: () => void) => {
      const link = openedFor(params);
      keepUnread(null);
      // Asked twice, it closes once: the second close would take the screen behind this one.
      if (closing.current?.link === link) return;
      closing.current?.drop();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let seen = linksArrived();
      let turns = 0;
      let asked = false;
      const drop = () => {
        clearTimeout(timer);
        closing.current = null;
      };
      const close = () => {
        const state = navigation.getState();
        const at = state?.routes.findIndex((r) => r.key === key) ?? -1;
        const now = state && at >= 0 ? openedFor(state.routes[at].params) : null;
        if (!state || (now !== link && now !== NOTHING)) {
          drop();
          if (now !== null) stays?.();
          return;
        }
        asked = true;
        turns = 0;
        if (at < state.index) navigation.dispatch({ type: 'POP', payload: { count: 1 }, source: key, target: state.key });
        else go();
      };
      const look = () => {
        if (!settled()) return;
        if (asked) drop();
        else close();
      };
      const lookLater = () => {
        timer = setTimeout(() => {
          if (seen !== linksArrived()) {
            seen = linksArrived();
            turns = 0;
          } else if (!busy.current || ++turns >= BUSY_TURNS) {
            landed.current = seen;
            if (asked) {
              drop();
              return;
            }
            close();
            if (!asked) return;
          }
          lookLater();
        }, LINK_MS);
      };
      closing.current = { link, look, drop };
      lookLater();
      look();
    },
    [navigation, key, params, settled, keepUnread],
  );

  const inFront = useCallback(
    (say?: () => void) => {
      if (closing.current || !settled() || !navigation.isFocused()) return false;
      if (say) keepUnread(say);
      return true;
    },
    [navigation, settled, keepUnread],
  );

  return { leave, inFront };
}
