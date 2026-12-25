import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { lowMemory } from 'maglev-engine';
import { useEngineStatus } from '../../context/EngineContext';
import type { TabId } from './tabPrefs';

/**
 * Built ahead of their first tap, one after the other. Never the Browser tab: that would start a WebView nobody asked for.
 */
const AHEAD: readonly TabId[] = ['settings', 'search'];

/** Time for the first list, a link waiting to be opened and the first taps, before each tab. */
const SETTLE_MS = 1000;

interface PrepareTabsProps {
  /** The tabs on the bar. */
  shown: readonly TabId[];
  /** Whether the router has the tab already. */
  isOpen: (tab: TabId) => boolean;
}

/**
 * Builds the Settings and Search screens once, while the app is idle, so their first tap only has to show them. The
 * router renders a prefetched tab in a transition, which gives way to taps, and leaves the open tab alone. Until a tab
 * is opened none of its effects run (see UntilOpened), so nothing is read, asked for or said. Renders nothing.
 *
 * It waits while the downloader starts, while another screen is over the tabs (a link, share or notification opened one),
 * and while the app is not in front. The router must be asked from the tabs: over another screen it would prepare a
 * second tab bar instead.
 */
export function PrepareTabs({ shown, isOpen }: PrepareTabsProps) {
  const router = useRouter();
  const ready = useEngineStatus().engineStatus.kind === 'ready';
  const left = useRef<TabId[] | null>(null);
  const tabs = useRef({ shown, isOpen });
  tabs.current = { shown, isOpen };

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let idle: ReturnType<typeof requestIdleCallback> | undefined;
      const stop = () => {
        if (timer !== undefined) clearTimeout(timer);
        if (idle !== undefined) cancelIdleCallback(idle);
        timer = idle = undefined;
      };
      const next = () => {
        stop();
        if (left.current?.length === 0 || AppState.currentState !== 'active') return;
        timer = setTimeout(() => {
          idle = requestIdleCallback(() => {
            // A phone with little memory keeps building each tab on its first tap.
            left.current ??= lowMemory() ? [] : [...AHEAD];
            const tab = left.current.shift();
            // One that is open keeps what was asked of it (a search from a notification): asking again would clear that.
            if (tab && tabs.current.shown.includes(tab) && !tabs.current.isOpen(tab)) router.prefetch(`/${tab}` as never);
            next();
          });
        }, SETTLE_MS);
      };
      next();
      const sub = AppState.addEventListener('change', next);
      return () => {
        stop();
        sub.remove();
      };
    }, [ready, router]),
  );
  return null;
}
