import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, motion } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { animateTo, useReduceMotion } from '../motion';
import { haptic } from '../../constants/haptics';
import { useDebugSwitch } from '../../utils/debug/debugControls';
import { useFocusRing } from './useFocusRing';

export interface ToggleProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  /** Skip the built-in buzz, for a switch that decides itself whether to buzz (Vibration). */
  silent?: boolean;
  testID?: string;
}

const W = 44;
const H = 26;
const KNOB = 18;
const PAD = 4;

/** The square in the track. It slides when the value changes, and is in its place at once with reduce motion on. */
function Knob({ value }: { value: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduce = useReduceMotion();
  const x = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    animateTo(x, value ? 1 : 0, motion.duration.fast, reduce);
  }, [value, x, reduce]);
  return (
    <Animated.View
      style={[
        styles.knob,
        { backgroundColor: value ? colors.onAccent : colors.textMuted },
        { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, W - KNOB - PAD * 2 - 2] }) }] },
      ]}
    />
  );
}

/** A switch to look at, for a picture of a screen: no role, no press. Hide the picture around it from screen readers. */
export function TogglePicture({ value }: { value: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={[styles.track, value ? styles.on : styles.off]}>
      <Knob value={value} />
    </View>
  );
}

export function Toggle({ value, onValueChange, accessibilityLabel, disabled = false, silent = false, testID }: ToggleProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { focusStyle, onFocus, onBlur } = useFocusRing({ disabled, borderRadius: 6 });
  useDebugSwitch(accessibilityLabel, value, onValueChange, disabled);

  return (
    <Pressable
      onPress={() => {
        if (!silent) haptic('select');
        onValueChange(!value);
      }}
      disabled={disabled}
      focusable={!disabled}
      onFocus={onFocus}
      onBlur={onBlur}
      testID={testID}
      hitSlop={{ top: 9, bottom: 9, left: 0, right: 0 }}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      style={[styles.track, value ? styles.on : styles.off, disabled && styles.disabled, focusStyle]}
    >
      <Knob value={value} />
    </Pressable>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    track: { width: W, height: H, borderRadius: 6, borderWidth: 1, justifyContent: 'center', paddingHorizontal: PAD - 1 },
    on: { backgroundColor: c.accent, borderColor: c.accent },
    off: { backgroundColor: c.surfaceRaised, borderColor: c.borderStrong },
    disabled: { opacity: 0.4 },
    knob: { width: KNOB, height: KNOB, borderRadius: 4 },
  }),
);
