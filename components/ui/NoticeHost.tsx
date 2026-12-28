import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngineActions, useEngineNotice } from '../../context/EngineContext';
import { spacing, touch } from '../../constants/theme';
import { empty, RESTART_MAGLEV } from '../../constants/copy';
import { NOTICE_LOOK_MS, keepSpans, noticeBottom, noticeLooks, type NoticeSpan } from '../../utils/viewNotice';
import { noticeIsAt, onNoticeObstaclesChanged, noticeObstacleReads } from './noticeObstacles';
import { useTabBarHeight } from '../tabBarStyle';
import { tabBarHeight } from '../tabs/tabPrefs';
import { Banner } from './Banner';
import { ViewNotice } from './ViewNotice';
import { SwipeNotice, noticeDismissAccessibility } from './SwipeNotice';

/** Screens opened over the tabs keep the full gap whatever the bar's height: it clears the main button at their bottom. */
const OVER_TABS_CLEARANCE = tabBarHeight(true);

/** Full-screen lists that have no tab bar under them: the notice sits at the bottom edge instead of floating over a row. */
const NO_TAB_BAR_SCREENS = new Set(['browser-history', 'browser-bookmarks']);

/**
 * The one place engine notices ("Added to Transfers.", "Link copied.", Undo after a remove) show.
 * It sits at the app root so every screen and sheet can raise one. It is a one-line snackbar: the message, then its
 * action (Undo, Retry…) inline, kept until the engine times it out, or a dismiss button for a plain one. A brief one
 * ("Added to Transfers." View) is a small pill instead: tap to open, swipe to dismiss. Everything here sits above a
 * bar at its height, and a floating button moves up out of its way (noticeObstacles.ts).
 *
 * [stuckStart] is set while the downloader hasn't started after a long wait. Its restart stays above the notices, with no
 * time limit and no dismiss, until the start answers. It is placed the same way, but never hidden while it is measured.
 */
export function NoticeHost({ stuckStart }: { stuckStart?: { failed: boolean; onRestart: () => void } }) {
  const { notice } = useEngineNotice();
  const { dismissNotice, acceptNoticeDismissal } = useEngineActions();
  const insets = useSafeAreaInsets();
  const barHeight = useTabBarHeight();
  const screen: string = useSegments()[0];
  const window = useWindowDimensions();
  const host = useRef<ComponentRef<typeof View>>(null);
  const [height, setHeight] = useState<number>(touch.min);
  const [spans, setSpans] = useState<NoticeSpan[]>([]);
  const id = notice?.id;
  const dismiss = () => dismissNotice(id);
  const accept = () => { if (id !== undefined) acceptNoticeDismissal(id); };
  const shown = id !== undefined || !!stuckStart;

  // The id of the notice whose place is known. Until then it is not seen, for NOTICE_LOOK_MS at most.
  const [placed, setPlaced] = useState<number | string>();
  const current = useRef(id);
  current.current = id;
  const [looks] = useState(() =>
    noticeLooks(
      (next) => {
        setSpans((prev) => keepSpans(prev, next));
        setPlaced(current.current);
      },
      (fn, ms) => setTimeout(fn, ms),
    ),
  );

  const look = useCallback(() => {
    const ask = looks();
    host.current?.measureInWindow((_x, y, _w, h) => {
      const floor = y + h;
      ask(noticeObstacleReads().map((read) => (report) => read((e) => report(e && { low: floor - e.bottom, high: floor - e.top }))));
    });
  }, [looks]);
  useLayoutEffect(() => {
    if (!shown) return;
    look();
    return onNoticeObstaclesChanged(look);
  }, [shown, id, window.width, window.height, look]);
  useEffect(() => {
    if (id === undefined) return;
    const limit = setTimeout(() => setPlaced(id), NOTICE_LOOK_MS);
    return () => clearTimeout(limit);
  }, [id]);

  const clearance = NO_TAB_BAR_SCREENS.has(screen) ? 0 : screen === '(tabs)' ? barHeight : OVER_TABS_CLEARANCE;
  const bottom = noticeBottom(insets.bottom + spacing.lg + clearance, height, spans, spacing.sm, window.height - insets.top);

  // Floating buttons move once the place is final, not while it is still being worked out.
  const settled = id === undefined || placed === id;
  useEffect(() => {
    if (!shown) return noticeIsAt(null);
    if (!settled) return;
    let latest = true;
    host.current?.measureInWindow((_x, y, _w, h) => {
      if (latest) noticeIsAt({ top: y + h - bottom - height, bottom: y + h - bottom });
    });
    return () => { latest = false; };
  }, [shown, settled, bottom, height, window.height]);
  useEffect(() => () => noticeIsAt(null), []);

  if (!notice && !stuckStart) return null;
  return (
    <View ref={host} style={StyleSheet.absoluteFill} pointerEvents="box-none" collapsable={false} onLayout={look}>
      <View style={[styles.wrap, { bottom }]} pointerEvents="box-none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {stuckStart ? (
          <Banner
            tone="neutral"
            title={stuckStart.failed ? empty.engineStuck.restartFailed : empty.engineStuck.title}
            actionLabel={RESTART_MAGLEV}
            onAction={stuckStart.onRestart}
            testID="engine-stuck-banner"
          />
        ) : null}
        {notice ? (
          <View style={placed !== id && styles.unplaced} pointerEvents="box-none" collapsable={false}>
            {notice.brief && notice.onAction && notice.actionLabel ? (
              <ViewNotice key={notice.id} identity={notice} message={notice.message} actionLabel={notice.actionLabel} onAction={notice.onAction} onDismiss={dismiss} onAccept={accept} />
            ) : (
              <SwipeNotice identity={notice} onDismiss={dismiss} onAccept={accept}>
                {(guard, dismissNow) => (
                  <Banner
                    tone="neutral"
                    compact
                    title={notice.message}
                    actionLabel={notice.actionLabel}
                    onAction={notice.onAction && guard(notice.onAction)}
                    onDismiss={notice.actionLabel ? undefined : dismissNow}
                    titleAccessibility={noticeDismissAccessibility(dismissNow)}
                  />
                )}
              </SwipeNotice>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.lg, right: spacing.lg, gap: spacing.sm },
  // Not 0: Android hides a fully clear view from TalkBack, and the notice has to be announced.
  unplaced: { opacity: 0.01 },
});
