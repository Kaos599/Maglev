import { useMemo } from 'react';
import type { ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { tabBarHeight } from './tabs/tabPrefs';
import { useTabPrefs } from './tabs/tabPrefsStore';

/** The bar's height without the system navigation inset. It changes live with Settings > Appearance > Show tab names. */
export function useTabBarHeight(): number {
  return tabBarHeight(useTabPrefs().showNames);
}

/** Shared bottom tab bar style, so a screen can hide the bar and restore it exactly. */
export function useTabBarStyle(): ViewStyle {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const barHeight = useTabBarHeight();
  return useMemo(
    () => ({
      backgroundColor: colors.bg,
      // No top line: the navigator's default hairline is switched off. The design rules forbid shadow and elevation
      // keys, so none is set and none can come back.
      borderTopWidth: 0,
      height: barHeight + insets.bottom,
      paddingBottom: insets.bottom,
      paddingTop: 0,
    }),
    [colors, insets.bottom, barHeight],
  );
}
