import React, { useMemo, useRef } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Chip } from '../ui';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = ['00', '15', '30', '45'];

interface TimePickerProps {
  /** "HH:MM" */
  value: string;
  onChange: (value: string) => void;
}

/** Hour and minute chips: no native picker dependency, and every target is 44 px. */
export function TimePicker({ value, onChange }: TimePickerProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const hour = value.slice(0, 2);
  const minute = value.slice(3, 5);

  // A minute that is not on the 15-minute grid (older data) is still shown and selectable.
  const original = useRef(minute).current;
  const minutes = useMemo(() => {
    const extra = [original, minute].filter((m) => !MINUTES.includes(m));
    return extra.length ? [...new Set([...MINUTES, ...extra])].sort() : MINUTES;
  }, [original, minute]);

  return (
    <>
      <Text style={styles.label}>{settingsBCopy.timePicker.hour}</Text>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={settingsBCopy.timePicker.hour}>
        {HOURS.map((h) => (
          <Chip key={h} label={h} role="radio" selected={h === hour} onPress={() => onChange(`${h}:${minute}`)} />
        ))}
      </View>
      <Text style={styles.label}>{settingsBCopy.timePicker.minute}</Text>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={settingsBCopy.timePicker.minute}>
        {minutes.map((m) => (
          <Chip key={m} label={m} role="radio" selected={m === minute} onPress={() => onChange(`${hour}:${m}`)} />
        ))}
      </View>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    label: { ...type.body, fontSize: type.size.md, color: c.textMuted, marginBottom: spacing.sm, marginTop: spacing.xs },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  });
