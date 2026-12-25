import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngineActions, useEngineNotice } from '../../context/EngineContext';
import { spacing } from '../../constants/theme';
import { useTabBarHeight } from '../tabBarStyle';
import { tabBarHeight } from '../tabs/tabPrefs';
import { Banner } from './Banner';

/** Screens opened over the tabs keep the full gap whatever the bar's height: it clears the main button at their bottom. */
const OVER_TABS_CLEARANCE = tabBarHeight(true);

/** Full-screen lists that have no tab bar under them: the notice sits at the bottom edge instead of floating over a row. */
const NO_TAB_BAR_SCREENS = new Set(['browser-history', 'browser-bookmarks']);

/**
 * The one place engine notices ("Added to Transfers.", "Link copied.", Undo after a remove) show.
 * It sits at the app root so every screen and sheet can raise one. It is a one-line snackbar: the message, then its
 * action (Undo, Retry…) inline, kept until the engine times it out, or a dismiss button for a plain one.
 */
export function NoticeHost() {
  const { notice } = useEngineNotice();
  const { dismissNotice } = useEngineActions();
  const insets = useSafeAreaInsets();
  const barHeight = useTabBarHeight();
  const screen: string = useSegments()[0];
  if (!notice) return null;
  const clearance = NO_TAB_BAR_SCREENS.has(screen) ? 0 : screen === '(tabs)' ? barHeight : OVER_TABS_CLEARANCE;
  return (
    <View style={[styles.wrap, { bottom: insets.bottom + spacing.lg + clearance }]} pointerEvents="box-none">
      <Banner
        tone="neutral"
        compact
        title={notice.message}
        actionLabel={notice.actionLabel}
        onAction={notice.onAction}
        onDismiss={notice.actionLabel ? undefined : dismissNotice}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.lg, right: spacing.lg },
});
