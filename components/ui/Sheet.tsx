import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, LayoutChangeEvent, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, backdropOpacity, motion, radius, sheetDragOffset, shouldDismissSheet, spacing, type } from '../../constants/theme';
import { useMotion } from './useMotion';
import { useKeyboardInset } from '../assistant/useKeyboardInset';
import { useOverlayTracking } from '../../utils/overlayTracker';
import { OverlayScope } from '../../utils/debug/debugControls';
import { focusTarget, overlayOpened, recentlyPressed, returnFocusTo } from '../../utils/lastPressed';
import { commonCopy } from '../../constants/commonCopy.ts';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /**
   * Let the subtitle (a file name) break after . - _ [ ] ( ) + and fill each line, up to 3 lines. Without it, a long name
   * with no spaces wraps at only about half the width. TalkBack still reads the plain text.
   */
  subtitleBreakAnywhere?: boolean;
  /**
   * Keep the sheet from getting shorter while it is open. A sheet is anchored to the bottom, so any change in its
   * height moves its top, and with it every control: a tap aimed a moment before lands on the wrong place. With this
   * on, the sheet's height only ratchets up for the session and resets when it closes.
   */
  stableHeight?: boolean;
  /**
   * The sheet takes the greatest height it may have from the start, and keeps it: a list that grows while it is open
   * fills the room below its rows, where `stableHeight` would still push them up. Not for the `full` variant.
   */
  fixedHeight?: boolean;
  /**
   * For a subtitle that changes while the sheet is open: the title keeps to one line and the subtitle to two, with room
   * for both from the start, so new words move nothing under them. Text that needs more room is drawn smaller.
   */
  steadyHeader?: boolean;
  /**
   * Little room for the content (large text, a low window): a docked sheet may use all the height there is, and with
   * `steadyHeader` only the title keeps its place. Leave `subtitle` out and let the owner scroll those words with the content.
   */
  tight?: boolean;
  /** Hide the title and subtitle. The title stays as the TalkBack heading on the drag handle. */
  hideTitle?: boolean;
  /** Icon buttons at the end of the title row. */
  headerActions?: React.ReactNode;
  /** Show header controls on their own line when the title needs the full width. */
  stackHeaderActions?: boolean;
  /** Takes the place of the title row (a search field). The title stays as the TalkBack heading on the drag handle. */
  titleSlot?: React.ReactNode;
  /** Back was pressed. Return true when it closed something inside the sheet; otherwise the sheet closes. */
  onBack?: () => boolean;
  children?: React.ReactNode;
  testID?: string;
  /**
   * The control that opened the sheet. TalkBack focus goes back to it after the sheet closes. Optional: without it focus
   * returns to the shared control that was pressed just before the sheet opened. Pass null for a sheet that opens by itself
   * (not from a press), or whose opener leaves the screen: focus then goes nowhere in particular.
   */
  returnFocusRef?: React.RefObject<any> | null;
  /**
   * Wrap the content in a vertical ScrollView so a tall sheet can be scrolled to its last row (default true).
   * A sheet whose content fits looks the same. Pass false when the content has its own ScrollView or FlatList,
   * so one vertical scroller is never nested in another.
   */
  scroll?: boolean;
  /**
   * Called once per open, after the Modal window is on screen and the slide-in has finished (at once when motion is
   * reduced). The place to focus a field: focusing earlier raises no keyboard on Android.
   */
  onOpened?: () => void;
  /**
   * Sheet layout:
   * - `docked` (default): anchored to the bottom edge with rounded top corners.
   * - `floating`: compact inset card with `spacing.lg` margins and `radius.xl` corners on all sides.
   * - `full`: full viewport height with header drag dismissal isolated from body gestures.
   */
  variant?: 'docked' | 'floating' | 'full';
  /**
   * The subtitle gets a line of its own under the title and its buttons, the full width of the sheet. For a header with
   * so many buttons that a subtitle beside them would be squeezed.
   */
  wideSubtitle?: boolean;
  /** Pinned below the body. In a scrolling full sheet the actions scroll into reach if the header and footer overflow. */
  footer?: React.ReactNode;
}

const MAX_NAME = 120;
/** Milliseconds, a few frames: the scroll bar has been switched on by then and can be shown. */
const AFTER_BAR_IS_ON = 50;
/** One line of title, and with it two of subtitle, at the default text size, in the font style with the tallest lines. */
const STEADY_TITLE_DP = 26;
const STEADY_TEXT_DP = STEADY_TITLE_DP + 2 * 17;
const fitLines = (lines: number) => ({ numberOfLines: lines, adjustsFontSizeToFit: true });

/**
 * A file name with a zero-width space after . - _ [ ] ( ) + so a line can end anywhere in it, and cut in the middle
 * past about three lines (Android does not ellipsize the middle of a multi-line text). Letters stay joined, so scripts
 * that connect letters still shape.
 */
export function breakable(name: string): string {
  const chars = Array.from(name);
  const cut = chars.length > MAX_NAME ? `${chars.slice(0, MAX_NAME / 2 - 1).join('')}…${chars.slice(chars.length - MAX_NAME / 2).join('')}` : name;
  return cut.replace(/([.\-_\[\]()+])(?!\u200B)/g, '$1\u200B');
}

/**
 * Bottom sheet. Slides up and fades its backdrop in (220 ms ease-out), slides out the same way,
 * and can be dragged down by its handle and title: a fling or a drag past 30% of its height
 * (at most 160 points) closes it, anything less springs back. Back, the backdrop ("Close") and the
 * caller's own buttons still close it. With reduce motion it appears and disappears at once; the
 * drag still follows the finger, and the release settles without animation.
 *
 * A Modal is its own native window on Android, outside the app's root gesture view, so the sheet
 * brings its own GestureHandlerRootView.
 */
export function Sheet(props: SheetProps) {
  const { visible } = props;
  // The Modal stays mounted while the sheet slides out.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  // Every close ends this copy of the content. Opened again before that has rendered, the sheet would otherwise keep
  // the old copy, parked off screen, and wait for a first layout that never comes.
  const [epoch, setEpoch] = useState(0);

  const handleUnmounted = useCallback(() => {
    setMounted(false);
    setEpoch((n) => n + 1);
  }, []);

  if (!mounted) return null;

  return <SheetContent key={epoch} {...props} onUnmounted={handleUnmounted} />;
}

function SheetContent({
  visible,
  onClose,
  title,
  subtitle,
  subtitleBreakAnywhere,
  stableHeight,
  fixedHeight = false,
  steadyHeader,
  wideSubtitle = false,
  tight = false,
  hideTitle,
  headerActions,
  stackHeaderActions = false,
  titleSlot,
  onBack,
  children,
  testID,
  scroll = true,
  onOpened,
  returnFocusRef,
  variant = 'docked',
  footer,
  onUnmounted,
}: SheetProps & { onUnmounted: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const m = useMotion();
  const isFloating = variant === 'floating';
  const isFull = variant === 'full';
  const scrollFrame = scroll && (isFloating || isFull);
  // Android with edge-to-edge does not resize the window for the keyboard, and KeyboardAvoidingView is unreliable
  // in a Modal: pad by how much the keyboard actually covers the sheet's window. iOS keeps KeyboardAvoidingView.
  const { ref: kbRef, inset } = useKeyboardInset(Platform.OS === 'android');
  const kb = Platform.OS === 'android' ? inset : 0;
  // The keyboard event arrives once the keyboard is already up, so ease the padding in instead of jumping.
  const kbPad = useSharedValue(0);
  useEffect(() => {
    if (m.disabled) kbPad.value = kb;
    else kbPad.value = withTiming(kb, { duration: m.fast, easing: m.easing });
  }, [kb, m, kbPad]);
  const kbPadStyle = useAnimatedStyle(() => ({ paddingBottom: kbPad.value }));
  useOverlayTracking(visible, 'sheet', testID);

  // Floating cards sit above the bottom edge, so slide-in/out must travel past that gap to clear the screen.
  const bottomMargin = isFloating ? (kb > 0 ? spacing.lg : Math.max(insets.bottom, spacing.lg)) : 0;
  const bottomMarginSV = useSharedValue(bottomMargin);
  useEffect(() => {
    bottomMarginSV.value = bottomMargin;
  }, [bottomMargin, bottomMarginSV]);

  // Points below the resting place. Starts off screen; the first layout slides it in.
  const offset = useSharedValue(height);
  const closing = useSharedValue(!visible);
  const sheetH = useSharedValue(0);
  const pendingOpen = useRef(true);
  const [lockedH, setLockedH] = useState(0);
  // Only a sheet with rows hidden below has a scrollbar. It shows on opening and while scrolling, then fades, so it never stays over a button.
  const [viewH, setViewH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const overflows = contentH > viewH + 1;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const titleRef = useRef<any>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapBackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  // True while the Modal window exists, so an unmount that skips the slide-out still hands focus back.
  const windowUp = useRef(true);
  // onOpened waits for two things that can arrive in either order: the Modal window showing and the slide ending.
  const windowShown = useRef(false);
  const slideDone = useRef(false);
  const openedSent = useRef(false);
  // Android shows a scroll bar by itself only at the first layout, before this sheet knows that it needs one.
  const barShown = useRef(false);
  const overflowsRef = useRef(overflows);
  overflowsRef.current = overflows;
  const flashBar = useCallback(() => {
    if (barShown.current || !overflowsRef.current || !slideDone.current || !visibleRef.current || !scrollRef.current) return;
    barShown.current = true;
    scrollRef.current.flashScrollIndicators();
  }, []);
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;
  const sendOpened = useCallback(() => {
    if (openedSent.current || !windowShown.current || !slideDone.current || !visibleRef.current) return;
    openedSent.current = true;
    onOpenedRef.current?.();
  }, []);
  const markSlideDone = useCallback(() => {
    slideDone.current = true;
    flashBar();
    sendOpened();
  }, [sendOpened, flashBar]);
  // Rows that arrive after the sheet opened can make it overflow later. Android runs a command before the props of the
  // same frame, so a flash sent at once would meet a bar that is still off.
  useEffect(() => {
    if (!overflows) return undefined;
    const t = setTimeout(flashBar, AFTER_BAR_IS_ON);
    return () => clearTimeout(t);
  }, [overflows, flashBar]);
  const markWindowShown = useCallback(() => {
    windowShown.current = true;
    sendOpened();
  }, [sendOpened]);
  const returnRef = useRef(returnFocusRef);
  returnRef.current = returnFocusRef;
  // Without a returnFocusRef, focus goes back to the control pressed just before the sheet opened.
  const openerRef = useRef<React.RefObject<any> | null>(null);
  // This sheet's place among open overlays, so its late focus hand-back never takes focus from one opened after it.
  const overlayRef = useRef<number | null>(null);

  const focusNode = useCallback((node: unknown, delay: number) => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => {
      const tag = node ? findNodeHandle(node as never) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, delay);
  }, []);
  useEffect(() => () => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    if (snapBackTimer.current) clearTimeout(snapBackTimer.current);
    // The owner removed the sheet while its window was up (no slide-out ran): hand focus back now.
    if (windowUp.current) returnFocusTo(focusTarget(returnRef.current, openerRef.current), overlayRef.current);
    // Removed before its window ever came up: it took no focus, but it must not count as open for good.
    else if (overlayRef.current !== null) returnFocusTo(false, overlayRef.current);
  }, []);

  const open = useCallback(() => {
    cancelAnimation(offset);
    slideDone.current = false;
    openedSent.current = false;
    barShown.current = false;
    if (m.disabled) {
      offset.value = 0;
      markSlideDone();
    } else {
      offset.value = withTiming(0, { duration: m.base, easing: m.easing }, (finished) => {
        if (finished) scheduleOnRN(markSlideDone);
      });
    }
    // Move TalkBack focus to the title once the sheet has settled.
    focusNode(titleRef.current, m.disabled ? 100 : m.base + 100);
  }, [m, offset, focusNode, markSlideDone]);

  // If the title changes while the sheet is already open (e.g. moving to the next Cloudflare check), re-focus it.
  const prevTitle = useRef(title);
  useEffect(() => {
    if (title === prevTitle.current) return;
    prevTitle.current = title;
    if (visible && !pendingOpen.current) {
      focusNode(titleRef.current, 100);
    }
  }, [title, visible, focusNode]);

  // The next mount measures again and slides in from there.
  const unmount = useCallback(() => {
    pendingOpen.current = true;
    setLockedH(0);
    windowShown.current = false;
    slideDone.current = false;
    openedSent.current = false;
    // Hand TalkBack focus back to the opener once the sheet is gone.
    windowUp.current = false;
    returnFocusTo(focusTarget(returnRef.current, openerRef.current), overlayRef.current);
    overlayRef.current = null;
    onUnmounted();
  }, [onUnmounted]);

  useEffect(() => {
    // A gesture already in flight can outlive its enabled flag and interrupt the exit animation.
    closing.value = !visible;
    if (visible) {
      openerRef.current = recentlyPressed();
      if (overlayRef.current === null) overlayRef.current = overlayOpened();
      if (!pendingOpen.current) {
        // Opened again while sliding out.
        open();
      }
      return;
    }
    if (focusTimer.current) {
      clearTimeout(focusTimer.current);
      focusTimer.current = null;
    }
    if (snapBackTimer.current) {
      clearTimeout(snapBackTimer.current);
      snapBackTimer.current = null;
    }
    cancelAnimation(offset);
    const to = sheetH.value > 0 ? sheetH.value + bottomMargin : height;
    if (m.disabled) {
      offset.value = to;
      unmount();
      return;
    }
    offset.value = withTiming(to, { duration: m.base, easing: m.easing }, (finished) => {
      if (finished) scheduleOnRN(unmount);
    });
    // Only the visible edge drives this; the rest is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const onSheetLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      sheetH.value = h;
      if (stableHeight) setLockedH((p) => (h > p ? h : p));
      if (pendingOpen.current && visible) {
        pendingOpen.current = false;
        offset.value = h + bottomMargin;
        open();
      }
    },
    [open, offset, sheetH, visible, stableHeight, bottomMargin],
  );

  const reduce = m.disabled;
  const base = m.base;
  const easing = m.easing;
  // A sheet whose owner ignores onClose while busy must not be left invisible over a live Modal; wait out the slide-out first.
  const requestCloseFromDrag = useCallback(() => {
    if (!visibleRef.current) return;
    onClose();
    if (snapBackTimer.current) clearTimeout(snapBackTimer.current);
    snapBackTimer.current = setTimeout(() => {
      snapBackTimer.current = null;
      if (visibleRef.current) {
        cancelAnimation(offset);
        offset.value = reduce ? 0 : withSpring(0, { duration: motion.duration.base, dampingRatio: 1 });
      }
    }, reduce ? 150 : base + 150);
  }, [onClose, offset, reduce, base]);

  // Only the handle and title can dismiss. A canceled swipe must settle back even past the threshold.
  const pan = usePanGesture({
    enabled: visible,
    // A tall title can fill the scroll area. Leave upward swipes there to the scroller.
    activeOffsetY: scrollFrame ? 8 : [-8, 8],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      if (closing.value) return;
      offset.value = sheetDragOffset(e.translationY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (closing.value) return;
      const h = sheetH.value;
      if (!e.canceled && shouldDismissSheet(offset.value, e.velocityY, h)) {
        const to = h > 0 ? h + bottomMarginSV.value : height;
        offset.value = reduce ? to : withTiming(to, { duration: base, easing });
        scheduleOnRN(requestCloseFromDrag);
        return;
      }
      offset.value = reduce
        ? 0
        : withSpring(0, { duration: motion.duration.base, dampingRatio: 1, velocity: e.velocityY });
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(-motion.sheet.overdrag, offset.value) }] }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: sheetH.value > 0 ? backdropOpacity(offset.value, sheetH.value + bottomMarginSV.value) : 0,
  }));

  const available = height - kb - insets.top - spacing.lg - bottomMargin;
  const maxSheetH = Math.max(0, Math.min(height * (isFloating ? 0.8 : tight ? 1 : 0.85), available));
  const contentStyle = [
    styles.content,
    tight && styles.contentTight,
    hideTitle && styles.contentNoTitle,
    // The footer stays at the bottom.
    fixedHeight ? styles.contentGrow : null,
    isFull && styles.contentFull,
  ];
  const sheetVariantStyle = isFull ? styles.sheetFull : isFloating ? styles.sheetFloating : styles.sheet;
  const sheetDynamicStyle = isFull
    ? { paddingTop: insets.top + spacing.sm, paddingBottom: kb > 0 ? spacing.md : Math.max(insets.bottom, spacing.md) }
    : isFloating
      ? {
          maxHeight: maxSheetH,
          ...(stableHeight && lockedH > 0 ? { minHeight: Math.min(lockedH, maxSheetH) } : null),
          ...(fixedHeight ? { height: maxSheetH } : null),
          marginBottom: bottomMargin,
        }
      : {
          maxHeight: maxSheetH,
          ...(stableHeight && lockedH > 0 ? { minHeight: Math.min(lockedH, maxSheetH) } : null),
          ...(fixedHeight ? { height: maxSheetH } : null),
          paddingBottom: kb > 0 ? spacing.lg : Math.max(insets.bottom, spacing.lg),
        };
  const dragAreaStyle = isFull ? styles.dragAreaFull : isFloating ? styles.dragAreaFloating : styles.dragArea;

  // A large title alone can fill a floating card above the keyboard. Let it scroll with the body.
  // A full sheet grows its body to pin the actions until even the header and actions no longer fit.
  const actions = footer ? <View style={isFull ? styles.footerFull : styles.footer}>{footer}</View> : null;
  const header = (
    <GestureDetector gesture={pan}>
      <View style={dragAreaStyle}>
        {hideTitle || titleSlot ? (
          <>
            <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={title} style={styles.grabberOnly}>
              <View style={[styles.grabber, styles.grabberNoMargin]} />
            </View>
            {titleSlot}
          </>
        ) : (
          <>
            <View style={styles.grabber} />
            <View style={[headerActions && !stackHeaderActions ? styles.titleRow : undefined, !stackHeaderActions && (tight || wideSubtitle) && styles.titleRowTight]}>
              <View
                style={[headerActions && !stackHeaderActions ? styles.titleText : undefined, (tight || wideSubtitle) && styles.titleTextTight, steadyHeader ? { minHeight: Math.ceil((tight || wideSubtitle ? STEADY_TITLE_DP : STEADY_TEXT_DP) * fontScale) + spacing.xs } : undefined]}
              >
                <Text ref={titleRef} style={styles.title} accessibilityRole="header" {...(steadyHeader && !stackHeaderActions ? fitLines(1) : null)}>
                  {title}
                </Text>
                {subtitle && !wideSubtitle ? (
                  subtitleBreakAnywhere ? (
                    // "simple" fills each line before wrapping; the default balances lines, which leaves them half empty.
                    <Text style={styles.subtitle} numberOfLines={3} ellipsizeMode="middle" textBreakStrategy="simple" accessibilityLabel={subtitle}>
                      {breakable(subtitle)}
                    </Text>
                  ) : (
                    <Text style={styles.subtitle} {...(steadyHeader ? fitLines(2) : null)}>{subtitle}</Text>
                  )
                ) : null}
              </View>
              {stackHeaderActions ? null : headerActions}
            </View>
            {stackHeaderActions ? headerActions : null}
            {wideSubtitle && !tight ? (
              // Its room is kept while it is empty, and it has two lines only with large text, so nothing under it moves.
              <View style={{ minHeight: Math.ceil(17 * (fontScale > 1.15 ? 2 : 1) * fontScale) + spacing.xs }}>
                {subtitle ? <Text style={styles.subtitle} {...fitLines(fontScale > 1.15 ? 2 : 1)}>{subtitle}</Text> : null}
              </View>
            ) : null}
          </>
        )}
      </View>
    </GestureDetector>
  );

  return (
    <OverlayScope.Provider value>
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={() => {
        if (!onBack?.()) onClose();
      }}
      onShow={markWindowShown}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <GestureHandlerRootView style={styles.root}>
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View ref={kbRef} style={styles.fill}>
          <Animated.View style={[styles.fill, isFloating && styles.fillFloating, kbPadStyle]}>
          <Animated.View style={[styles.backdrop, backdropStyle]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={commonCopy.actions.close}
            />
          </Animated.View>
          <Animated.View
            testID={testID}
            accessibilityViewIsModal
            onLayout={onSheetLayout}
            style={[sheetVariantStyle, sheetDynamicStyle, sheetStyle]}
          >
            {!scrollFrame ? header : null}
            {scroll ? (
              <ScrollView
                ref={scrollRef}
                style={scrollFrame ? styles.frameScroll : contentStyle}
                contentContainerStyle={isFull ? styles.fullContainer : undefined}
                keyboardShouldPersistTaps="handled"
                bounces={false}
                showsVerticalScrollIndicator={overflows}
                onLayout={(e) => setViewH(e.nativeEvent.layout.height)}
                onContentSizeChange={(_w, h) => setContentH(h)}
              >
                {scrollFrame ? header : null}
                {scrollFrame ? (
                  <View style={isFull ? styles.fullBody : contentStyle}>{children}</View>
                ) : children}
                {isFull ? actions : null}
              </ScrollView>
            ) : (
              <View style={contentStyle}>{children}</View>
            )}
            {!scroll || !isFull ? actions : null}
          </Animated.View>
          </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
    </OverlayScope.Provider>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1 },
    fill: { flex: 1, justifyContent: 'flex-end' },
    fillFloating: { paddingHorizontal: spacing.lg },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: c.overlay },
    sheet: {
      backgroundColor: c.surface,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderColor: c.border,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.sm,
    },
    sheetFloating: {
      backgroundColor: c.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: c.border,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.lg,
      overflow: 'hidden',
    },
    sheetFull: {
      flex: 1,
      backgroundColor: c.bg,
    },
    // The drag target: handle, title and subtitle. It reaches the sheet's side edges so it is easy to grab.
    dragArea: { marginHorizontal: -spacing.xl, paddingHorizontal: spacing.xl, paddingBottom: spacing.xs },
    dragAreaFloating: { marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg, paddingBottom: spacing.xs },
    dragAreaFull: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
    // Title hidden: a 20 dp box holds the 4 dp handle (8 dp above and below). With dragArea's 4 dp and
    // contentNoTitle's 4 dp, the handle sits 16 dp above the content, like handle to title on a titled sheet.
    // Not a tap target (the title is its TalkBack label), so the 44 dp rule does not apply.
    grabberOnly: { height: 20, justifyContent: 'center' },
    grabberNoMargin: { marginBottom: 0 },
    grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: radius.pill, backgroundColor: c.borderStrong, marginBottom: spacing.lg },
    title: { ...type.heading, fontSize: type.size.xl, color: c.text },
    subtitle: { ...type.body, fontSize: type.size.md, color: c.textMuted, marginTop: spacing.xs },
    content: { marginTop: spacing.lg, flexShrink: 1 },
    contentTight: { marginTop: spacing.xs },
    contentGrow: { flexGrow: 1 },
    titleRow: { flexDirection: 'row', alignItems: 'flex-start' },
    titleText: { flex: 1, minWidth: 0 },
    // The title stands alone beside the icons, so it is centred on them, also when it is drawn smaller to fit.
    titleRowTight: { alignItems: 'center' },
    titleTextTight: { justifyContent: 'center' },
    contentNoTitle: { marginTop: spacing.xs },
    contentFull: { marginTop: 0, flex: 1 },
    frameScroll: { flexShrink: 1 },
    fullContainer: { flexGrow: 1 },
    fullBody: { flexGrow: 1, minHeight: 88 },
    footer: { paddingTop: spacing.md },
    footerFull: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  });
