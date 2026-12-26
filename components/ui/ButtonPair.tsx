import React, { useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View, useWindowDimensions } from 'react-native';
import { spacing } from '../../constants/theme';

export interface ButtonPairProps {
  /** Two `Button`s, the main one first (it is drawn on the right, or at the bottom), then Cancel or Close. */
  children: React.ReactNode;
  /** Keep the written order: the first child on the left, and on top once stacked. For two equal actions with no main one. */
  keepOrder?: boolean;
  /** When two halves are too narrow for the labels, let each button take the width of its own label first: they stack only if the two together are wider than the row. */
  hug?: boolean;
}

/** The narrowest a half gets, in points at the default font size, before the two buttons stack. */
const MIN_HALF = 132;

/**
 * Two short actions side by side in one row, each half the width: the main action on the right, Cancel on the left.
 * Buttons use tight side padding so a short label such as "Stay signed in" stays on one line at 360 dp.
 * When half the row is too narrow for a label (a small screen or a large font, or a label that measures as two
 * lines), the two wrap into a full-width stack with Cancel on top and the main action at the bottom, where the thumb
 * expects it. The buttons are drawn in the order they are seen, so TalkBack and keyboard focus meet Cancel, then the
 * main action, in both layouts.
 */
export function ButtonPair({ children, keepOrder = false, hug = false }: ButtonPairProps) {
  const { fontScale, width: windowWidth } = useWindowDimensions();
  // The report carries the font size it was made for, so it goes stale by itself when that changes. A reset in an effect
  // would also run after the first layout and throw away a report that had just come in.
  const [wrappedAt, setWrappedAt] = useState<number | null>(null);
  const stack = wrappedAt === fontScale;
  // Until the row is measured the window stands in for it, so large text doesn't draw a stack first and then a row.
  const [rowWidth, setRowWidth] = useState(windowWidth);
  const half = MIN_HALF * Math.max(1, fontScale);
  const hugging = hug && (stack || rowWidth < 2 * half + spacing.sm);
  const basis = hugging ? 'auto' : stack ? '100%' : half;
  const wrap = () => setWrappedAt(fontScale);
  // The row keeps its width whether stacked or not, so a new width (rotation, split screen) is the cue to measure the labels again.
  const width = useRef(0);
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (stack && width.current && w !== width.current) setWrappedAt(null);
    width.current = w;
    if (hug) setRowWidth(w);
  };
  // Callers write the main action first; it is drawn last. Reversing the children, not the flex direction, keeps the
  // focus order the same as what is on screen.
  const buttons = React.Children.toArray(children);
  if (!keepOrder) buttons.reverse();
  return (
    <View style={styles.row} onLayout={onLayout}>
      {React.Children.map(buttons, (child) => (child ? <View style={[styles.half, { flexBasis: basis }]}>{React.isValidElement(child) ? React.cloneElement(child as React.ReactElement<any>, { compact: hugging || !stack, onLabelWrap: wrap, inPair: true }) : child}</View> : null))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // Never wider than the row: at large text the least width can be more than a narrow dialog has.
  half: { flexGrow: 1, maxWidth: '100%' },
});
