import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleProp, StyleSheet, View, findNodeHandle, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { SharedValue, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, motion, radius, spacing, type } from '../../constants/theme';
import { PixelIcon, PixelIconName } from '../PixelIcon';
import { useKeyboardPad } from './useKeyboardPad';
import { useMotion } from './useMotion';
import { MIN_PINNED_HEIGHT } from './Screen';
import { useOverlayTracking } from '../../utils/overlayTracker';
import { OverlayScope } from '../../utils/debug/debugControls';
import { DIALOG_MIN_HEIGHT, dialogMaxHeight } from '../../utils/dialogLayout';
import { focusTarget, overlayOpened, recentlyPressed, returnFocusTo } from '../../utils/lastPressed';
import { commonCopy } from '../../constants/commonCopy.ts';

export interface DialogProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** Change when a new step replaces the body or actions without changing the title. */
  phaseKey?: string;
  /** Pixelarticons name, shown in a tinted square above the title. */
  icon?: PixelIconName;
  children?: React.ReactNode;
  /** Buttons, stacked full width at the bottom. */
  actions?: React.ReactNode;
  testID?: string;
  /** Content above the icon and title, at the card's edges (it takes the card's padding as a negative margin). */
  hero?: React.ReactNode;
  /** Extra, animatable style for the title, e.g. to fade it in. */
  titleStyle?: StyleProp<any>;
  /**
   * A scripted entrance driven by a shared clock (ms since the dialog opened) instead of the built-in fade and
   * scale. `card` gives the card's opacity, scale and how far below its place it is (in `unit` points);
   * `scrim` the backdrop's opacity. Closing still fades and scales down over `exitMs`.
   */
  intro?: DialogIntro;
  /** How long closing takes (default 180 ms). */
  exitMs?: number;
  /** Called once the closing animation is done and the dialog is gone. */
  onExited?: () => void;
  /**
   * The control that opened the dialog. TalkBack focus goes back to it once the dialog is gone. Optional: without it
   * focus returns to the shared control that was pressed just before the dialog opened. Pass null for a dialog that opens by itself
   * (not from a press), or whose opener leaves the screen: focus then goes nowhere in particular.
   */
  returnFocusRef?: React.RefObject<any> | null;
}

export interface DialogIntro {
  clock: SharedValue<number>;
  unit: number;
  card: (ms: number) => { opacity: number; scale: number; rise: number };
  scrim: (ms: number) => number;
}

/** The widest the card gets, and the margin kept on each side of it, in points. */
export const DIALOG_MAX_WIDTH = 360;
export const DIALOG_GUTTER = spacing.lg;

const START_SCALE = 0.94;
const MAX_WIDTH = DIALOG_MAX_WIDTH;

/**
 * Centred dialog for a temporary message that sits above the app and goes away. The card fades in and
 * scales from 0.94 to 1 (180 ms ease-out) while the backdrop fades; closing plays it in reverse. Back
 * and a tap on the backdrop close it. With reduce motion it appears and disappears at once, no scale.
 */
export function Dialog(props: DialogProps) {
  const { visible, onExited } = props;
  // The Modal stays mounted while the dialog fades out.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  const exited = useRef(onExited);
  exited.current = onExited;
  const handleUnmounted = useCallback(() => {
    setMounted(false);
    exited.current?.();
  }, []);

  if (!mounted) return null;

  return <DialogContent {...props} onUnmounted={handleUnmounted} />;
}

function DialogContent({
  visible,
  onClose,
  title,
  phaseKey,
  icon,
  children,
  actions,
  testID,
  hero,
  titleStyle,
  intro,
  exitMs = motion.duration.exit,
  returnFocusRef,
  onUnmounted,
}: DialogProps & { onUnmounted: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const m = useMotion();
  useOverlayTracking(visible, 'dialog', testID);
  // A tall dialog (large font on a small phone) scrolls inside itself; the hero stays on top.
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Android does not resize the window for the keyboard. Without this it covers the buttons of a dialog with text fields.
  const keyboard = useKeyboardPad();
  const maxHeight = keyboard.open
    ? dialogMaxHeight(windowHeight - keyboard.inset, insets.top, 0, spacing.lg, 0)
    : dialogMaxHeight(windowHeight, insets.top, insets.bottom, spacing.lg);

  // The buttons stay under the text instead of scrolling away with it, unless there is too little height for both. Large
  // text makes the buttons taller, so it takes that much more height.
  const pinned = windowHeight >= MIN_PINNED_HEIGHT && maxHeight >= DIALOG_MIN_HEIGHT * Math.max(1, fontScale);
  const buttons = actions ? <View style={styles.actions}>{actions}</View> : null;

  const progress = useSharedValue(0);
  const titleRef = useRef<any>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const returnRef = useRef(returnFocusRef);
  returnRef.current = returnFocusRef;
  const openerRef = useRef<React.RefObject<any> | null>(null);
  const overlayRef = useRef<number | null>(null);
  // True while the Modal window exists, so an owner that removes the dialog without the fade still gets focus back.
  const windowUp = useRef(true);
  const giveFocusBack = useCallback(() => {
    windowUp.current = false;
    returnFocusTo(focusTarget(returnRef.current, openerRef.current), overlayRef.current);
    overlayRef.current = null;
  }, []);

  useEffect(() => () => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    if (windowUp.current) giveFocusBack();
  }, [giveFocusBack]);

  const focusTitle = useCallback((delay: number, keyboardFocus = false) => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => {
      if (keyboardFocus) titleRef.current?.focus?.();
      const tag = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, delay);
  }, []);

  // Only a step change should move keyboard focus. Ordinary rerenders and typing must leave it alone.
  const previous = useRef({ title, phaseKey });
  useEffect(() => {
    const changed = previous.current.title !== title || previous.current.phaseKey !== phaseKey;
    previous.current = { title, phaseKey };
    if (visible && changed) focusTitle(100, true);
  }, [title, phaseKey, visible, focusTitle]);

  // Hand TalkBack focus back to the opener once the dialog is gone.
  const unmount = useCallback(() => {
    giveFocusBack();
    onUnmounted();
  }, [giveFocusBack, onUnmounted]);

  useEffect(() => {
    cancelAnimation(progress);
    if (visible) {
      openerRef.current = recentlyPressed() ?? openerRef.current;
      if (overlayRef.current === null) overlayRef.current = overlayOpened();
      windowUp.current = true;
      if (m.disabled || intro) progress.value = 1;
      else progress.value = withTiming(1, { duration: motion.duration.focus, easing: m.easing });
      focusTitle(m.disabled ? 100 : motion.duration.focus + 100);
      return;
    }
    if (focusTimer.current) clearTimeout(focusTimer.current); // closing: no accessibility focus after it
    if (m.disabled) {
      progress.value = 0;
      unmount();
      return;
    }
    progress.value = withTiming(0, { duration: exitMs, easing: m.easing }, (finished) => {
      if (finished) scheduleOnRN(unmount);
    });
    // Only the visible edge drives this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const reduce = m.disabled;
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value * (intro ? intro.scrim(intro.clock.value) : 1) }));
  const cardStyle = useAnimatedStyle(() => {
    const k = intro ? intro.card(intro.clock.value) : null;
    const scale = (k ? k.scale : 1) * (START_SCALE + (1 - START_SCALE) * progress.value);
    return {
      opacity: progress.value * (k ? k.opacity : 1),
      transform: reduce ? [] : [{ translateY: k ? k.rise * intro!.unit : 0 }, { scale }],
    };
  });

  return (
    <OverlayScope.Provider value>
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View ref={keyboard.ref} style={styles.fill}>
      <Animated.View style={[styles.root, keyboard.style]}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={commonCopy.actions.close} />
        </Animated.View>
        <Animated.View testID={testID} accessibilityViewIsModal style={[styles.card, { maxHeight }, cardStyle]}>
          {hero}
          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false}>
            {icon ? (
              <View style={styles.tile}>
                <PixelIcon name={icon} size={24} color={colors.accentText} />
              </View>
            ) : null}
            <View ref={titleRef} accessible focusable accessibilityLabel={title} accessibilityRole="header">
              <Animated.Text style={[styles.title, titleStyle]}>{title}</Animated.Text>
            </View>
            {children ? <View style={styles.content}>{children}</View> : null}
            {pinned ? null : buttons}
          </ScrollView>
          {pinned ? buttons : null}
        </Animated.View>
      </Animated.View>
      </View>
    </Modal>
    </OverlayScope.Provider>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: c.overlay },
    card: {
      width: '100%',
      maxWidth: MAX_WIDTH,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.xl,
      padding: spacing.xl,
    },
    scroll: { flexShrink: 1, flexGrow: 0 },
    tile: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      backgroundColor: c.surfaceRaised,
      marginBottom: spacing.md,
    },
    title: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text },
    content: { marginTop: spacing.sm },
    actions: { marginTop: spacing.lg, gap: spacing.sm },
  });
