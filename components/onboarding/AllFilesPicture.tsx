import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../brand/AppIcon';
import { useReduceMotion } from '../motion/useReduceMotion';
import { PressableScale } from '../ui/PressableScale';
import { TogglePicture } from '../ui/Toggle';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { onboarding } from '../../constants/copy';

const copy = onboarding.allFiles;

/** Long enough to see the switch off first. */
const SLIDE_AFTER_MS = 900;
const ICON = 36;

/**
 * What to look for on Android's page: Maglev's name and the one switch, which slides on once and rests. A picture, so
 * screen readers and the keyboard pass it by; the text and the button under it say the same. A finger may take it for
 * the switch itself, so a tap opens Android's page like the button does.
 */
export function AllFilesPicture({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduce = useReduceMotion();
  const [slid, setSlid] = useState(reduce);

  useEffect(() => {
    if (slid) return;
    if (reduce) {
      setSlid(true);
      return;
    }
    const timer = setTimeout(() => setSlid(true), SLIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [slid, reduce]);

  return (
    <PressableScale
      onPress={onPress}
      accessible={false}
      focusable={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={(pressed) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.row}>
        <AppIcon size={ICON} />
        <Text style={styles.app}>{copy.pictureApp}</Text>
      </View>
      <View style={[styles.row, styles.line]}>
        <Text style={styles.label}>{copy.pictureSwitch}</Text>
        <TogglePicture value={slid || reduce} />
      </View>
    </PressableScale>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    card: {
      width: '100%',
      maxWidth: 360, // in a wide window the switch stays near its words
      marginBottom: spacing.sm,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.lg,
    },
    pressed: { backgroundColor: c.surfaceRaised },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    line: { borderTopWidth: 1, borderTopColor: c.border },
    app: { ...type.bodyStrong, fontSize: type.size.lg, lineHeight: 21, color: c.text, flex: 1 },
    label: { ...type.body, fontSize: type.size.base, lineHeight: 20, color: c.text, flex: 1 },
  });
