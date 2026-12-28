import { SwipeNotice, noticeDismissAccessibility } from '../ui/SwipeNotice';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type, touch } from '../../constants/theme';
import { foundTray } from '../../constants/copy';
import { Chip, PressableScale } from '../ui';
import type { FileType } from './foundList';

export interface FoundChipsProps {
  types: readonly FileType[];
  /** Files of each type that the other filters let through. */
  counts: ReadonlyMap<FileType, number>;
  all: number;
  chosen: ReadonlySet<FileType>;
  onChange: (types: ReadonlySet<FileType>) => void;
}

/** The type chips. Several can be on at once; "All" is none of them. */
export function FoundChips({ types, counts, all, chosen, onChange }: FoundChipsProps) {
  const chip = (key: FileType | 'all', count: number, selected: boolean, next: () => ReadonlySet<FileType>) => (
    <Chip key={key} role="checkbox" label={foundTray.types[key]} count={count} spoken={foundTray.typeSpoken(foundTray.types[key], count)} selected={selected} onPress={() => onChange(next())} />
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.chips}>
      {chip('all', all, chosen.size === 0, () => new Set())}
      {types.map((t) => chip(t, counts.get(t) ?? 0, chosen.has(t), () => (chosen.has(t) ? new Set([...chosen].filter((x) => x !== t)) : new Set([...chosen, t]))))}
    </ScrollView>
  );
}

export interface LineAction {
  label: string;
  onPress: () => void;
  spoken?: string;
  nodeRef?: React.Ref<any>;
}

export interface FoundLineProps {
  /** What the line says. A press on it runs `onText`. */
  text?: string;
  onText?: LineAction;
  /** A button on the left instead of words. */
  start?: LineAction;
  /** The button on the right. */
  end?: LineAction | null;
  /** A second one after it, in select mode. The buttons wrap onto a second row where they don't fit in one. */
  more?: LineAction | null;
  /** The words are a message that must be read whole, however many lines it takes. */
  whole?: boolean;
  /** Read out when it appears. */
  live?: boolean;
  dismiss?: { identity: object; onDismiss: () => void; onAccessibilityDismiss: () => void };
}

/**
 * The one line under the chips. Every message takes its turn here, so nothing pushes the rows down. It never gets
 * shorter while it is on screen: with large text a message can need two lines and the next one only one.
 */
export function FoundLine({ text, onText, start, end, more, whole = false, live = false, dismiss, covered }: FoundLineProps & { covered: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [tallest, setTallest] = useState<number>(touch.min);
  const button = (a: LineAction) => (
    <PressableScale pressableRef={a.nodeRef} disabled={covered} onPress={covered ? undefined : a.onPress} haptic="select" accessibilityRole="button" accessibilityLabel={a.spoken ?? a.label} style={styles.button}>
      <Text style={styles.action}>{a.label}</Text>
    </PressableScale>
  );
  const row = (guard = (action: () => void) => action, dismissNow?: () => void) => (
    <View
      style={[styles.line, start ? styles.wrap : null, { minHeight: tallest }]}
      accessibilityLiveRegion={live ? 'polite' : 'none'}
      onLayout={(e) => {
        // A long message gives its room back when it goes.
        if (whole) return;
        const h = Math.ceil(e.nativeEvent.layout.height);
        setTallest((last) => (h > last ? h : last));
      }}
    >
      {start ? button(start) : null}
      {onText ? (
        <PressableScale pressableRef={onText.nodeRef} disabled={covered} onPress={covered ? undefined : onText.onPress} haptic="select" accessibilityRole="button" accessibilityLabel={onText.spoken ?? text} containerStyle={styles.words} style={styles.wordsBox}>
          <Text style={styles.text} numberOfLines={2}>{text}</Text>
        </PressableScale>
      ) : (
        <Text style={[styles.text, start ? styles.gap : styles.words, whole ? styles.message : null]} numberOfLines={whole ? undefined : 2} {...noticeDismissAccessibility(dismissNow)}>{text ?? ''}</Text>
      )}
      {end ? button({ ...end, onPress: guard(end.onPress) }) : null}
      {more ? button(more) : null}
    </View>
  );
  return dismiss ? <SwipeNotice {...dismiss}>{row}</SwipeNotice> : row();
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 0 },
  chips: { flexDirection: 'row', gap: spacing.sm },
});

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
    wrap: { flexWrap: 'wrap' },
    gap: { flexGrow: 1 },
    message: { color: c.text },
    // The words give way first and wrap; the button wraps too, but never past half the line.
    words: { flex: 1, minWidth: 0 },
    wordsBox: { minHeight: touch.min, justifyContent: 'center' },
    text: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    button: { minWidth: touch.min, minHeight: touch.min, maxWidth: '55%', alignItems: 'center', justifyContent: 'center' },
    action: { ...type.mono, fontSize: type.size.md, color: c.accentText },
  });
