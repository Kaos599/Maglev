import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, motion, radius, spacing, touch, type } from '../../constants/theme';
import { swipeDismisses } from '../../utils/viewNotice';
import { PressableScale } from './PressableScale';
import { useMotion } from './useMotion';

/** Wide enough for the longest of these notices on one line; narrower screens and large fonts wrap. */
const MAX_WIDTH = 360;
/** Far enough to be off any phone screen. */
const OFF_SCREEN = 500;

export interface ViewNoticeProps {
  message: string;
  actionLabel: string;
  onAction: () => void;
  onDismiss: () => void;
}

/**
 * A notice that only says something worked and offers a look: as wide as its words, the whole of it opens, and a
 * sideways swipe throws it away. It covers much less of the screen than the full-width snackbar.
 */
export function ViewNotice({ message, actionLabel, onAction, onDismiss }: ViewNoticeProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { disabled, base, easing } = useMotion();
  const x = useSharedValue(0);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A newer notice replaces this one: the pending dismiss must not take the newer one down.
  useEffect(() => () => { if (leaving.current) clearTimeout(leaving.current); }, []);

  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-20, 20],
    onUpdate: (e) => { x.value = e.translationX; },
    onDeactivate: (e) => {
      // A drag Android takes over (a system gesture, a sheet opening) is no swipe, however far it went.
      if (e.canceled || !swipeDismisses(e.translationX, e.velocityX)) {
        x.value = disabled ? 0 : withTiming(0, { duration: base, easing });
      } else if (disabled) {
        onDismiss();
      } else {
        x.value = withTiming(Math.sign(e.translationX) * OFF_SCREEN, { duration: motion.duration.exit, easing });
        leaving.current = setTimeout(onDismiss, motion.duration.exit);
      }
    },
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const open = () => {
    onDismiss();
    onAction();
  };

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.wrap, style]}>
        <View accessibilityLiveRegion="polite">
          <PressableScale
            style={styles.pill}
            onPress={open}
            accessibilityRole="button"
            accessibilityLabel={`${message} ${actionLabel}`}
            accessibilityActions={[{ name: 'dismiss', label: 'Dismiss' }]}
            onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'dismiss') onDismiss(); }}
          >
            <Text style={styles.message}>{message}</Text>
            <Text style={styles.action}>{actionLabel}</Text>
          </PressableScale>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    wrap: { alignSelf: 'center', maxWidth: MAX_WIDTH },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: touch.min,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      backgroundColor: c.surface,
      borderColor: c.border,
    },
    message: { ...type.bodyStrong, fontSize: type.size.base, color: c.text, flexShrink: 1 },
    action: { ...type.bodyStrong, fontSize: type.size.base, color: c.accentText },
  });
