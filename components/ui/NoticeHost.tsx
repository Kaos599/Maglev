import React, { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngineActions, useEngineNotice } from '../../context/EngineContext';
import { spacing, touch } from '../../constants/theme';
import { noticeBottom, type NoticeSpan } from '../../utils/viewNotice';
import { onNoticeObstaclesChanged, readNoticeObstacles } from './noticeObstacles';
import { Banner } from './Banner';
import { ViewNotice } from './ViewNotice';

/** Bottom of the tab bar (56) plus a gap. Matches where Transfers used to place its own notice. */
const TAB_BAR_CLEARANCE = 56 + spacing.sm;

/** Full-screen lists that have no tab bar under them: the notice sits at the bottom edge instead of floating over a row. */
const NO_TAB_BAR_SCREENS = new Set(['browser-history', 'browser-bookmarks']);

/**
 * The one place engine notices ("Added to Transfers.", "Link copied.", Undo after a remove) show.
 * It sits at the app root so every screen and sheet can raise one. It is a one-line snackbar: the message, then its
 * action (Undo, Retry…) inline, kept until the engine times it out, or a dismiss button for a plain one. A brief one
 * ("Added to Transfers." View) is a small pill instead: tap to open, swipe to dismiss. Either one sits above whatever
 * floats at its height (noticeObstacles.ts).
 */
export function NoticeHost() {
  const { notice } = useEngineNotice();
  const { dismissNotice } = useEngineActions();
  const insets = useSafeAreaInsets();
  const screen = useSegments()[0];
  const window = useWindowDimensions();
  const host = useRef<ComponentRef<typeof View>>(null);
  const [height, setHeight] = useState<number>(touch.min);
  const [spans, setSpans] = useState<NoticeSpan[]>([]);
  const id = notice?.id;

  const look = useCallback(() => {
    host.current?.measureInWindow((_x, y, _w, h) => {
      const found: NoticeSpan[] = [];
      setSpans([]);
      readNoticeObstacles((e) => {
        found.push({ low: y + h - e.bottom, high: y + h - e.top });
        setSpans([...found]);
      });
    });
  }, []);
  useLayoutEffect(() => {
    if (id === undefined) return;
    look();
    return onNoticeObstaclesChanged(look);
  }, [id, window.width, window.height, look]);

  if (!notice) return null;
  const clearance = NO_TAB_BAR_SCREENS.has(screen) ? 0 : TAB_BAR_CLEARANCE;
  const bottom = noticeBottom(insets.bottom + spacing.lg + clearance, height, spans, spacing.sm);
  return (
    <View ref={host} style={StyleSheet.absoluteFill} pointerEvents="box-none" collapsable={false} onLayout={look}>
      <View style={[styles.wrap, { bottom }]} pointerEvents="box-none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {notice.brief && notice.onAction && notice.actionLabel ? (
          <ViewNotice key={notice.id} message={notice.message} actionLabel={notice.actionLabel} onAction={notice.onAction} onDismiss={dismissNotice} />
        ) : (
          <Banner
            tone="neutral"
            compact
            title={notice.message}
            actionLabel={notice.actionLabel}
            onAction={notice.onAction}
            onDismiss={notice.actionLabel ? undefined : dismissNotice}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.lg, right: spacing.lg },
});
