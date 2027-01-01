import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, motion, radius, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { PixelIcon, PixelIconName } from '../PixelIcon';
import { PressableScale } from './PressableScale';
import { useReduceMotion } from '../motion';
import { fromTouch, tooSoon } from './pressGuard';
import { useScreenReader } from './useScreenReader';
import { useDebugButton } from '../../utils/debug/debugControls';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'ghostDanger' | 'danger' | 'dangerFilled';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: PixelIconName;
  loading?: boolean;
  disabled?: boolean;
  /** Can't be pressed for a moment, and looks as it did: for a wait too short to be worth showing. */
  held?: boolean;
  /**
   * Ignore a finger that comes down in the first half second after the button appears, and again each time this value
   * changes. For a red button, or one that takes the place of another, so a double tap can't press what it hasn't seen.
   * TalkBack, switch and keyboard users never wait. Not the label: a size in it changes while a transfer downloads.
   */
  guardKey?: string;
  fullWidth?: boolean;
  /** Raise the touch target to match another measured control. */
  minHeight?: number;
  /** Icon above a smaller label, for two or three equal buttons in one row where a side-by-side label would wrap. */
  stacked?: boolean;
  /** Tighter side padding, for a half-width button in a `ButtonPair`. The label stays on one line, and `onLabelWrap` fires if it still needs two. */
  compact?: boolean;
  onLabelWrap?: () => void;
  /** Set by `ButtonPair`: 48 dp tall, side by side or stacked, since the last row is what a thumb aims at. */
  inPair?: boolean;
  accessibilityLabel?: string;
  expanded?: boolean;
  /** False for a button that is only the picture of a control around it, so neither a keyboard nor a screen reader stops at it. */
  focusable?: boolean;
  testID?: string;
  /** Ref to the button, e.g. to return screen reader focus to it. */
  buttonRef?: React.Ref<any>;
}

const dotsRow = { flexDirection: 'row', gap: 3 } as const; // design-exception: loading dots are 4 px, a 3 px gap matches the pixel grid

/** Three square dots blinking in sequence; subtle, no pulsing of the whole control. With reduce motion on, they hold still. */
export function LoadingDots({ color }: { color: string }) {
  const reduce = useReduceMotion();
  const vals = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    if (reduce) {
      vals.forEach((v) => v.setValue(1));
      return;
    }
    const loops = vals.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * motion.loop.dotStep),
          Animated.timing(v, { toValue: 1, duration: motion.duration.base, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.3, duration: motion.duration.base, useNativeDriver: true }),
          Animated.delay((2 - i) * motion.loop.dotStep),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [vals, reduce]);
  return (
    <View style={dotsRow}>
      {vals.map((v, i) => (
        <Animated.View key={i} style={{ width: 4, height: 4, backgroundColor: color, opacity: v }} />
      ))}
    </View>
  );
}

export function Button({
  label,
  onPress: act,
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  disabled = false,
  held = false,
  guardKey,
  fullWidth = false,
  minHeight,
  stacked = false,
  compact = false,
  onLabelWrap,
  inPair = false,
  accessibilityLabel,
  expanded,
  focusable,
  testID,
  buttonRef,
}: ButtonProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const inactive = disabled || held || loading;
  const sizeStyle = size === 'lg' ? styles.lg : inPair ? styles.pair : styles.md;
  const reader = useScreenReader();
  const shownAt = useRef(0);
  const early = useRef(false);
  useLayoutEffect(() => {
    shownAt.current = performance.now();
  }, [guardKey]);
  const guarded = guardKey !== undefined && !reader;
  const onPress = guarded
    ? (e?: GestureResponderEvent) => {
        if (!early.current || !fromTouch(e)) act?.();
      }
    : act;
  useDebugButton(label, inactive ? undefined : onPress);

  const fg =
    variant === 'primary' || variant === 'dangerFilled'
      ? colors.onAccent
      : variant === 'danger' || variant === 'ghostDanger'
        ? colors.danger
        : variant === 'ghost'
          ? colors.accentText
          : colors.text;

  return (
    <PressableScale
      onPress={inactive ? undefined : onPress}
      disabled={inactive}
      onPressIn={guarded ? () => { early.current = tooSoon(shownAt.current, performance.now()); } : undefined}
      focusable={focusable}
      accessible={focusable}
      testID={testID}
      pressableRef={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading, expanded }}
      style={(pressed) => [
        styles.base,
        sizeStyle,
        fullWidth && styles.full,
        minHeight !== undefined && { minHeight: Math.max(minHeight, sizeStyle.minHeight) },
        stacked && styles.stacked,
        compact && styles.compact,
        styles[variant],
        pressed && !inactive && styles[`${variant}Pressed` as const],
        disabled && styles.disabled,
      ]}
    >
      {loading ? (stacked ? <View style={styles.dotsBox}><LoadingDots color={fg} /></View> : <LoadingDots color={fg} />) : icon ? <PixelIcon name={icon} size={20} color={fg} /> : null}
      <Text style={[styles.label, stacked && styles.stackedLabel, { color: fg }]} numberOfLines={stacked ? 1 : undefined}
        onTextLayout={compact && onLabelWrap ? (e) => e.nativeEvent.lines.length > 1 && onLabelWrap() : undefined}
        // onTextLayout can report one line on the first pass; the measured height is the second witness (two lines are at least 2.4 x the font size).
        onLayout={compact && onLabelWrap ? (e) => e.nativeEvent.layout.height > type.size.lg * fontScale * 1.9 && onLabelWrap() : undefined}
      >
        {label}
      </Text>
    </PressableScale>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: 'transparent',
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.xs,
    },
    md: { minHeight: touch.min },
    pair: { minHeight: 48 },
    lg: { minHeight: 52 },
    full: { alignSelf: 'stretch' },
    compact: { paddingHorizontal: spacing.md },
    stacked: { flexDirection: 'column', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
    stackedLabel: { fontSize: type.size.base },
    dotsBox: { height: 20, justifyContent: 'center' },
    label: { ...type.bodyStrong, fontSize: type.size.lg, flexShrink: 1, textAlign: 'center' },
    primary: { backgroundColor: c.accent, borderColor: c.accent },
    primaryPressed: { backgroundColor: c.accent, opacity: 0.88 },
    secondary: { backgroundColor: c.surface, borderColor: c.borderStrong },
    secondaryPressed: { backgroundColor: c.surfaceRaised, borderColor: c.borderStrong },
    ghost: { backgroundColor: 'transparent' },
    ghostPressed: { backgroundColor: c.surfaceRaised },
    ghostDanger: { backgroundColor: 'transparent' },
    ghostDangerPressed: { backgroundColor: c.surfaceRaised },
    danger: { backgroundColor: 'transparent', borderColor: c.danger },
    dangerPressed: { backgroundColor: c.surfaceRaised, borderColor: c.danger },
    dangerFilled: { backgroundColor: c.danger, borderColor: c.danger },
    dangerFilledPressed: { backgroundColor: c.danger, opacity: 0.88 },
    disabled: { opacity: 0.4 },
  }),
);
