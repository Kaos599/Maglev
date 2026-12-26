import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { ThemeColors, spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Screen } from '../ui';
import { useKeyboardPad } from '../ui/useKeyboardPad';

/** A password page: a scrolling body and, below it and above the keyboard, the buttons. `fill` for a body that scrolls itself. */
export function PasswordPage({ title, footer, onBack, fill = false, children }: {
  title: string;
  footer?: React.ReactNode;
  onBack?(): void;
  fill?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { ref, style } = useKeyboardPad();
  return (
    <Screen title={title} onBack={onBack ?? (() => router.back())}>
      <View ref={ref} collapsable={false} style={styles.fill}>
        <Animated.View style={[styles.fill, style]}>
          {fill ? <View style={styles.fill}>{children}</View> : (
            <ScrollView style={styles.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          )}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </Animated.View>
      </View>
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    body: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl },
    footer: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.bg },
  });
