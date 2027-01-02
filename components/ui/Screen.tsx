import React, { createContext, useContext, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View, ViewStyle, StyleProp, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { IconButton } from './IconButton';
import { commonCopy } from '../../constants/commonCopy.ts';
import { ScreenTitleTrace } from '../debug/UiTraceHost';
import { uiTraceOn } from '../../utils/debug/uiTrace';
import { useKeyboardPad } from './useKeyboardPad';

export interface ScreenProps {
  /** Leave it out to keep back and actions with no title, when the screen shows its own heading. */
  title?: string;
  /** What a screen reader says for the title, when it should say more than the title shows (a name and a state). */
  titleAccessibilityLabel?: string;
  onBack?: () => void;
  /** Right-side header actions (IconButtons). */
  actions?: React.ReactNode;
  scroll?: boolean;
  /**
   * Safe-area edges to pad. Default: all four, so a pushed screen's last buttons clear the system navigation bar
   * (the app draws edge-to-edge, so the bar overlaps the bottom of the window). Tab screens and screens that pad the bottom
   * themselves pass EDGES_NO_BOTTOM.
   */
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  contentStyle?: StyleProp<ViewStyle>;
  /**
   * The page's buttons, pinned to the bottom edge above the keyboard: `FooterExtras`, then a `ButtonPair` or one main
   * button. Only with `scroll`. In a very low window (landscape) they end the scrolling content instead.
   */
  footer?: React.ReactNode;
  /** The scrolling part, for a page that has to bring a message into view. Only with `scroll`. */
  scrollRef?: React.Ref<ScrollViewInstance>;
  children?: React.ReactNode;
  testID?: string;
}

/** A window lower than this has no room for pinned buttons and content at the same time. */
export const MIN_PINNED_HEIGHT = 480;

const KeyboardUp = createContext(false);

/** What sits above the last row of a `footer`: a line of text and the quieter buttons. It leaves while the keyboard is open. */
export function FooterExtras({ children }: { children?: React.ReactNode }) {
  return useContext(KeyboardUp) ? null : <>{children}</>;
}

/** The tab bar owns the bottom inset, so a tab screen leaves that edge out. */
export const EDGES_NO_BOTTOM: NonNullable<ScreenProps['edges']> = ['top', 'left', 'right'];
const EDGES_ALL: NonNullable<ScreenProps['edges']> = ['top', 'left', 'right', 'bottom'];

/**
 * Bottom padding for a bar or list end that a screen draws itself (the screen leaves the bottom edge out). The inset is the
 * height of the system navigation bar, so padding by it alone leaves the last control touching the bar; the extra
 * keeps it clear. The window reaches under that bar on every Android version, and Android 8.1 reports the bar's height
 * like any other, so one rule serves them all.
 */
export function useBottomBarPadding(): number {
  return useSafeAreaInsets().bottom + spacing.sm;
}

export function Screen({
  title,
  titleAccessibilityLabel,
  onBack,
  actions,
  scroll = false,
  edges = EDGES_ALL,
  contentStyle,
  footer,
  scrollRef,
  children,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const hasHeader = !!title || !!onBack || !!actions;
  return (
    <SafeAreaView style={styles.root} edges={edges} testID={testID}>
      {uiTraceOn() ? <ScreenTitleTrace title={title} /> : null}
      {hasHeader ? (
        <View style={styles.header}>
          {onBack ? <IconButton icon="back" onPress={onBack} accessibilityLabel={commonCopy.actions.goBack} /> : null}
          {title ? (
            <Text style={[styles.title, !onBack && styles.titleNoBack]} numberOfLines={1} accessibilityRole="header" accessibilityLabel={titleAccessibilityLabel}>
              {title}
            </Text>
          ) : (
            // No title: the screen draws its own heading below (a detail screen's name), and an empty
            // heading here would be a stop with nothing to read. The spacer keeps the actions on the right.
            <View style={styles.spacer} />
          )}
          <View style={styles.actions}>{actions}</View>
        </View>
      ) : null}
      {scroll ? (
        <ScrollBody scrollRef={scrollRef} contentStyle={contentStyle} footer={footer ? <View style={styles.footer}>{footer}</View> : null}>{children}</ScrollBody>
      ) : (
        <View style={[styles.fill, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/** Edge-to-edge Android does not resize for the keyboard, so the list shrinks by what it covers: its last field and button stay reachable. */
function ScrollBody({ contentStyle, footer, scrollRef, children }: Pick<ScreenProps, 'contentStyle' | 'footer' | 'scrollRef' | 'children'>) {
  const { ref: kbRef, style: kbPadStyle, open } = useKeyboardPad();
  const pinned = useWindowDimensions().height >= MIN_PINNED_HEIGHT;
  return (
    <KeyboardUp.Provider value={open}>
    <View ref={kbRef} style={scrollFill}>
      <Animated.View style={[scrollFill, kbPadStyle]}>
        <ScrollView ref={scrollRef} style={scrollFill} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">
          {children}
          {pinned ? null : footer}
        </ScrollView>
        {pinned ? footer : null}
      </Animated.View>
    </View>
    </KeyboardUp.Provider>
  );
}

const scrollFill: StyleProp<ViewStyle> = { flex: 1 };

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    fill: { flex: 1 },
    header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm },
    title: { ...type.heading, fontSize: type.size.xl, color: c.text, flex: 1, marginLeft: spacing.xs },
    titleNoBack: { marginLeft: spacing.sm },
    spacer: { flex: 1 },
    actions: { flexDirection: 'row', alignItems: 'center' },
    footer: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.bg },
  }),
);
