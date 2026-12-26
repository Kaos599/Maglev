import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { PixelIcon } from '../PixelIcon';
import { Sheet } from '../ui/Sheet';
import { overlayComing } from '../../utils/lastPressed';

export interface FloatingSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
  testID?: string;
  /** Pinned under the scrolling body, so a tall card never pushes its actions out of reach. */
  footer?: React.ReactNode;
  /**
   * The control that opened the card. TalkBack focus goes back to it once the card is gone. Optional: without it focus
   * returns to the shared control that was pressed just before the card opened. Pass null for a card that opens by itself
   * (not from a press), or whose opener leaves the screen: focus then goes nowhere in particular.
   */
  returnFocusRef?: React.RefObject<any> | null;
  /** Pass false when the content is a list that scrolls by itself. */
  scroll?: boolean;
}

/**
 * A compact card that floats above the bottom edge, inset from the sides, over a dimmed scrim.
 * Delegates modal lifecycle, keyboard avoidance, drag dismissal, reduce motion, overlay tracking,
 * and TalkBack focus return to the shared `Sheet` (`variant="floating"`).
 */
export function FloatingSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  testID,
  footer,
  returnFocusRef,
  scroll = true,
}: FloatingSheetProps) {
  return (
    <Sheet
      variant="floating"
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      testID={testID}
      footer={footer}
      returnFocusRef={returnFocusRef}
      scroll={scroll}
    >
      {children}
    </Sheet>
  );
}

/** A quiet line for information that is not a problem: a small icon and muted text, no tinted fill. */
export function NoteRow({ text, warn = false }: { text: string; warn?: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.note} accessible accessibilityLiveRegion="polite">
      <PixelIcon name={warn ? 'warning' : 'about'} size={16} color={warn ? colors.warning : colors.textMuted} />
      <Text style={[styles.noteText, warn && { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    note: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.xs },
    noteText: { ...type.body, fontSize: type.size.md, lineHeight: 18, color: c.textMuted, flex: 1 },
  });

/** A little longer than the slide-out (motion `base`), so the Modal's window is gone before `fn` runs. */
const AFTER_CLOSE_MS = 360;

/**
 * Runs `fn` once a FloatingSheet that was just closed has left the screen. A sheet is a Modal, its own window on
 * Android, so a notice raised while it is still up sits under it and can expire unseen.
 */
export function afterSheetCloses(fn: () => void): void {
  // `fn` may open another sheet. The closing one hands TalkBack focus back before that, so ask it to wait.
  overlayComing(AFTER_CLOSE_MS + 150);
  setTimeout(fn, AFTER_CLOSE_MS);
}
