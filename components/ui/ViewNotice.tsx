import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { PressableScale } from './PressableScale';
import { SwipeNotice, noticeDismissAccessibility } from './SwipeNotice';

/** Wide enough for the longest of these notices on one line; narrower screens and large fonts wrap. */
const MAX_WIDTH = 360;

export interface ViewNoticeProps {
  identity: object;
  message: string;
  actionLabel: string;
  onAction: () => void;
  onDismiss: () => void;
  onAccept?: () => void;
}

/**
 * A notice that only says something worked and offers a look: as wide as its words, the whole of it opens, and a
 * sideways swipe throws it away. It covers much less of the screen than the full-width snackbar.
 */
export function ViewNotice({ identity, message, actionLabel, onAction, onDismiss, onAccept }: ViewNoticeProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <SwipeNotice identity={identity} onDismiss={onDismiss} onAccept={onAccept} style={styles.wrap}>
      {(guard, dismissNow) => (
        <View accessibilityLiveRegion="polite">
          <PressableScale
            style={styles.pill}
            onPress={guard(onAction)}
            accessibilityRole="button"
            accessibilityLabel={`${message} ${actionLabel}`}
            {...noticeDismissAccessibility(dismissNow)}
          >
            <Text style={styles.message}>{message}</Text>
            <Text style={styles.action}>{actionLabel}</Text>
          </PressableScale>
        </View>
      )}
    </SwipeNotice>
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
      borderColor: c.borderStrong,
    },
    message: { ...type.bodyStrong, fontSize: type.size.base, color: c.text, flexShrink: 1 },
    action: { ...type.bodyStrong, fontSize: type.size.base, color: c.accentText },
  });
