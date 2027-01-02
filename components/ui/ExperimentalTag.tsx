import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { commonCopy } from '../../constants/commonCopy.ts';

/** Small text badge for a feature that is experimental (the Assistant, a debrid service). Plain, no icon. */
export function ExperimentalTag() {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={s.tag} accessible accessibilityLabel={commonCopy.experimental}>
      <Text style={s.text}>{commonCopy.experimental}</Text>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    tag: {
      alignSelf: 'flex-start',
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    text: { ...type.bodyStrong, fontSize: type.size.xs, color: c.textMuted },
  });
