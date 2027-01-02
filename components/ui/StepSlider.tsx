import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View, useWindowDimensions, type AccessibilityActionEvent } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import { haptic } from '../../constants/haptics';
import { monoSlotWidth, touch, type, type ThemeColors } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { useMotion } from './useMotion';
import { uiLocale } from '../../utils/i18n/locale';

export interface StepSliderProps {
  /** How many stops the track has (at least 2). */
  steps: number;
  /** Stop index of the thumb. A fraction rests the thumb between two stops, for a saved value that is not a stop. */
  index: number;
  /** The stop named as current (lit label, screen reader value) when `index` is a fraction. Defaults to the rounded index. */
  nearestIndex?: number;
  onChange: (index: number) => void;
  /** Screen reader name and spoken value. */
  label: string;
  valueText: (index: number) => string;
  /**
   * Short words printed under each stop ("Off", "5 min"). Give one per stop when there are few stops; leave it out for
   * a long track, which then has no labels. In a translation, names that don't fit are left out, never the first or last.
   */
  stopLabels?: readonly string[];
}

const TRACK_H = 4;
const THUMB = 20;
/** Least room between two stop names of different widths. */
const LABEL_GAP = 6;

/**
 * Where each stop's name goes when one is wider than its cell: the first and last always show, moved in from the edge if
 * they must, and a name between them shows when it fits its cell and touches no neighbour. Null when not even the two
 * ends fit side by side.
 */
function placeLabels(widths: readonly number[], cell: number, centre: (i: number) => number, strip: number) {
  const end = widths.length - 1;
  const firstLeft = Math.max(centre(0) - widths[0] / 2, 0);
  const lastLeft = Math.min(centre(end) + widths[end] / 2, strip) - widths[end];
  let right = firstLeft + widths[0];
  if (right + LABEL_GAP > lastLeft) return null;
  const placed = [{ i: 0, left: firstLeft, width: widths[0] }];
  for (let i = 1; i < end; i++) {
    const left = centre(i) - widths[i] / 2;
    if (widths[i] > cell || left < right + LABEL_GAP || left + widths[i] + LABEL_GAP > lastLeft) continue;
    placed.push({ i, left, width: widths[i] });
    right = left + widths[i];
  }
  placed.push({ i: end, left: lastLeft, width: widths[end] });
  return placed;
}

/**
 * One thumb on one track, snapping firmly to evenly spaced stops, drawn like RangeSlider: the part of the track up to
 * the thumb is lime. A light tick buzzes on every stop change (it follows the Vibration setting) and the thumb glides
 * between stops and grows a little while a finger is down. With `stopLabels` each stop is
 * named under the track. The whole strip is the grab area, at least 44 dp tall. The setting above always shows the current value.
 */
export function StepSlider({ steps, index, nearestIndex, onChange, label, valueText, stopLabels }: StepSliderProps) {
  const { colors } = useTheme();
  const motion = useMotion();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [width, setWidth] = useState(0);
  const last = Math.max(steps - 1, 1);
  // Room at each end so a thumb at the edge keeps its whole touch target on screen.
  const inset = touch.min / 2;
  const trackW = Math.max(width - inset * 2, 0);
  const { fontScale } = useWindowDimensions();
  // Equal cells keep the labels under the stops. Each end has only half a touch target to spare.
  const labelW = Math.min(touch.min, trackW / last - 2);
  const widths = stopLabels?.length === steps
    ? stopLabels.map(text => monoSlotWidth(text.length, type.size.xs, fontScale, type.slotAdvance) + 2)
    : null;
  const labelled = !!widths?.every(w => w <= labelW);
  // A translated "Auto" or "Off" can be longer than its cell. English names are written to fit, and hide at large text.
  const placed = widths && !labelled && trackW > 0 && uiLocale() !== 'en'
    ? placeLabels(widths, labelW, i => inset + (i / last) * trackW, width)
    : null;
  const trackCy = labelled || placed ? 16 : touch.min / 2;
  const height = touch.min;

  // Gesture callbacks run on the JS thread and read the latest values through a ref.
  const live = useRef({ index, nearest: Math.round(index), last, trackW, inset, onChange });
  live.current.last = last;
  live.current.trackW = trackW;
  live.current.onChange = onChange;
  live.current.index = index;
  const nearest = nearestIndex ?? Math.round(index);
  live.current.nearest = nearest;

  // The thumb's centre in dp, and how pressed the slider is (0 to 1). Both drive animated styles only.
  const pos = useSharedValue(inset + (index / last) * trackW);
  const active = useSharedValue(0);
  useEffect(() => {
    const target = inset + (index / last) * trackW;
    pos.value = motion.disabled || trackW === 0 ? target : withTiming(target, { duration: motion.fast, easing: motion.easing });
  }, [index, last, trackW, inset, motion, pos]);

  const setActive = useCallback(
    (on: boolean) => {
      active.value = motion.disabled ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: on ? motion.press : motion.fast, easing: motion.easing });
    },
    [active, motion],
  );

  // `stepping` is a screen reader increment or decrement: it always lands on the next stop, even from a value resting
  // between two stops, so the guard below (meant for a touch on the thumb) must not swallow it.
  const move = useCallback((idx: number, stepping = false) => {
    const l = live.current;
    const next = Math.max(0, Math.min(idx, l.last));
    if (next === l.index) return;
    // A thumb resting between two stops stands for a saved value that is not a stop. Touching the thumb (or a drag that
    // has not left its nearest stop) must not snap that value onto the stop.
    if (!stepping && !Number.isInteger(l.index) && next === l.nearest) return;
    haptic('select');
    l.index = next;
    l.onChange(next);
  }, []);

  const indexAt = (x: number) => {
    const l = live.current;
    if (l.trackW <= 0) return 0;
    return Math.round(Math.min(Math.max((x - l.inset) / l.trackW, 0), 1) * l.last);
  };

  // A horizontal drag from the first 8 dp moves the thumb; a vertical move of 12 dp fails it so the page scrolls.
  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onBegin: () => setActive(true),
    onActivate: (e) => move(indexAt(e.x)),
    onUpdate: (e) => move(indexAt(e.x)),
    onFinalize: () => setActive(false),
  });
  // No begin/finalize here: when the pan takes over a touch, the tap fails and its finalize would release the thumb
  // while the finger is still down. The pan's own begin and finalize cover both a tap and a drag.
  const tap = useTapGesture({ runOnJS: true, onActivate: (e) => move(indexAt(e.x)) });
  const gesture = useExclusiveGestures(pan, tap);

  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') move(Math.floor(live.current.index) + 1, true);
    if (e.nativeEvent.actionName === 'decrement') move(Math.ceil(live.current.index) - 1, true);
  };

  const fillStyle = useAnimatedStyle(() => ({ width: Math.max(pos.value - inset, 0) }));
  const hitStyle = useAnimatedStyle(() => ({ left: pos.value - touch.min / 2 }));
  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.2 * active.value }] }));

  const trackTop = trackCy - TRACK_H / 2;
  return (
    <GestureDetector gesture={gesture}>
      <View style={[styles.root, { minHeight: height }]} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        <View style={[styles.track, { top: trackTop, left: inset, width: trackW }]} />
        <Animated.View style={[styles.selected, { top: trackTop, left: inset }, fillStyle]} />
        <Animated.View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: last, now: nearest, text: valueText(nearest) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={onAction}
          style={[styles.hit, { top: trackCy - touch.min / 2 }, hitStyle]}
        >
          <Animated.View style={[styles.thumb, thumbStyle]} />
        </Animated.View>
        {labelled && stopLabels ? (
          <View style={[styles.labels, { marginTop: trackCy + THUMB / 2 + 2, marginHorizontal: inset - labelW / 2 }]}>
            {stopLabels.map((text, i) => (
              <Text key={i} importantForAccessibility="no"
                style={[styles.stopLabel, { width: labelW }, i === nearest && styles.stopLabelOn]}>
                {text}
              </Text>
            ))}
          </View>
        ) : placed && stopLabels ? (
          <View style={[styles.labels, { marginTop: trackCy + THUMB / 2 + 2 }]}>
            {/* Holds the row's height, since the names themselves are placed freely. */}
            <Text importantForAccessibility="no" style={styles.stopLabel}>{' '}</Text>
            {placed.map(({ i, left, width: w }) => (
              <Text key={i} importantForAccessibility="no" numberOfLines={1}
                style={[styles.stopLabel, styles.placed, { left, width: w }, i === nearest && styles.stopLabelOn]}>
                {stopLabels[i]}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    root: { justifyContent: 'flex-start', overflow: 'visible' },
    track: { position: 'absolute', height: TRACK_H, borderRadius: TRACK_H / 2, backgroundColor: c.borderStrong },
    selected: { position: 'absolute', height: TRACK_H, borderRadius: TRACK_H / 2, backgroundColor: c.accent },
    hit: { position: 'absolute', width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: c.accent, borderWidth: 2, borderColor: c.bg },
    labels: { flexDirection: 'row', justifyContent: 'space-between' },
    stopLabel: { textAlign: 'center', ...type.mono, fontSize: type.size.xs, color: c.textMuted },
    placed: { position: 'absolute', top: 0 },
    stopLabelOn: { color: c.text },
  }),
);
