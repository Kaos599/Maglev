import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, alpha, radius, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { PressableScale } from './PressableScale';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  count?: number;
  disabled?: boolean;
  testID?: string;
  /** `radio` for a single-choice group and `checkbox` for one where several can be on: both report a checked state. `tab` for a bar that switches sections. Default `button`. */
  role?: 'button' | 'radio' | 'checkbox' | 'tab';
  /** What a screen reader says instead of "label, count". */
  spoken?: string;
  /** Ref to the chip's pressable, so a sheet it opens can return screen reader focus to it. */
  pressableRef?: React.Ref<any>;
}

export function Chip({ label, selected = false, onPress, count, disabled = false, testID, role = 'button', spoken, pressableRef }: ChipProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const hasCount = typeof count === 'number';
  return (
    <PressableScale
      pressableRef={pressableRef}
      onPress={onPress}
      haptic="select"
      disabled={disabled}
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={spoken ?? (hasCount ? `${label}, ${count}` : label)}
      accessibilityState={role === 'radio' || role === 'checkbox' ? { checked: selected, disabled } : { selected, disabled }}
      style={(pressed) => [
        styles.chip,
        selected ? styles.selected : pressed ? styles.pressed : styles.idle,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.label, { color: colors.text }]}>
        {label}
      </Text>
      {hasCount ? (
        <View style={styles.count}>
          <Text style={[styles.countText, { color: selected ? colors.text : colors.textMuted }]}>{count}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    chip: {
      minHeight: touch.min,
      minWidth: touch.min,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      borderWidth: 1,
    },
    idle: { backgroundColor: c.surface, borderColor: c.borderStrong },
    pressed: { backgroundColor: c.surfaceRaised, borderColor: c.borderStrong },
    selected: { backgroundColor: alpha(c.accent, 0.15), borderColor: c.accent },
    disabled: { opacity: 0.4 },
    label: { ...type.bodyStrong, fontSize: type.size.md, flexShrink: 1 },
    count: {
      minWidth: 20,
      minHeight: 20, // grows with the text at a large font scale, so the number is never clipped
      paddingHorizontal: 5, // design-exception: small chip tuned to its 20 dp minimum; side padding 5
      borderRadius: 4, // design-exception: small chip radius 4 sits under half its height
      backgroundColor: c.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
    },
    countText: { ...type.mono, fontSize: type.size.xs },
  }),
);
