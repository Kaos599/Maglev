import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { I18nManager, LayoutChangeEvent, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, alpha, radius, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { PixelIcon, type PixelIconName } from '../PixelIcon';
import { PressableScale } from './PressableScale';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  accessibilityLabel?: string;
  /** Optional count beside an underlined section label. */
  count?: number;
  /** Restore accessibility focus when a sheet closes. */
  pressableRef?: React.Ref<React.ComponentRef<typeof View>>;
  /** A 20 dp Pixelarticons icon before the label. */
  icon?: PixelIconName;
  /**
   * A second tap target at the end of the segment, at least 44 dp wide, with a chevron-down. The label part still picks
   * the segment; this part runs `onPress` (for example, to open a list of choices) and never changes the value.
   */
  trailing?: { onPress: () => void; accessibilityLabel: string };
}

export interface SegmentedControlProps<T extends string> {
  /** Text-only section tabs scroll when needed. Omit for a choice between settings. */
  variant?: 'underline';
  /** 2 to 5 options in the default control. When a label does not fit its segment, the options stack in full-width rows of at least 44 dp. */
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  /** The tab bar's dark tint for the selected segment instead of the solid accent, for a switch at the top of a screen. */
  quiet?: boolean;
  testID?: string;
}

export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  return props.variant === 'underline' ? <UnderlineTabs {...props} /> : <ChoiceSegments {...props} />;
}

/** Keep measured positions in physical coordinates, including on Android with mirrored labels. */
function UnderlineTabs<T extends string>({ options, value, onChange, accessibilityLabel, testID }: SegmentedControlProps<T>) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const content = useRef(0);
  const positions = useRef(new Map<T, { x: number; width: number }>());
  const reveal = useCallback(() => {
    const item = positions.current.get(value);
    const width = viewport.current;
    if (!item || !width || !content.current) return;
    const extra = item.width - width;
    const target = item.x + (extra <= 0 ? extra / 2 : I18nManager.isRTL ? extra : 0);
    const x = Math.max(0, Math.min(target, content.current - width));
    scroll.current?.scrollTo({ x, animated: false });
  }, [value]);
  useLayoutEffect(reveal, [reveal]);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.tabScroll}
      contentContainerStyle={styles.tabRow}
      onLayout={e => { viewport.current = e.nativeEvent.layout.width; reveal(); }}
      onContentSizeChange={width => { content.current = width; reveal(); }}
    >
      {options.map(o => {
        const selected = value === o.value;
        return (
          <PressableScale
            key={o.value}
            pressableRef={o.pressableRef}
            accessibilityRole="tab"
            accessibilityLabel={o.accessibilityLabel ?? (o.count == null ? o.label : `${o.label}, ${o.count}`)}
            accessibilityState={{ selected }}
            onPress={() => !selected && onChange(o.value)}
            haptic={selected ? false : 'select'}
            focusRingOffset={-2}
            containerStyle={styles.tabOuter}
            style={pressed => [styles.tabFace, pressed && styles.pressed]}
            onLayout={e => {
              positions.current.set(o.value, e.nativeEvent.layout);
              if (selected) reveal();
            }}
          >
            <Text style={[styles.tabLabel, { color: selected ? colors.text : colors.textMuted }]}>
              {o.label}{o.count == null ? null : <Text style={styles.tabCount}>{` ${o.count}`}</Text>}
            </Text>
            {selected ? <View style={styles.underline} /> : null}
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

/** Radio choices stack when their labels no longer fit. */
function ChoiceSegments<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  quiet,
  testID,
}: SegmentedControlProps<T>) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { fontScale } = useWindowDimensions();
  // Side by side while every label fits its segment; one full-width row per option once any label would wrap.
  // The report carries the font size and labels it was made for, so it goes stale by itself when those change. A reset
  // in an effect would also run after the first layout and throw away a report that had just come in.
  const labelsKey = `${fontScale}|${options.map((o) => o.label).join('|')}`;
  const [wrappedAt, setWrappedAt] = useState<string | null>(null);
  const stack = wrappedAt === labelsKey;
  const wrap = () => setWrappedAt(labelsKey);
  // A stacked control keeps the width it was given, so a new width is the cue to try the row again. Side by side the
  // labels report by themselves.
  const width = useRef<number | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (stack && width.current !== null && w !== width.current) setWrappedAt(null);
    width.current = w;
  };
  return (
    <View style={[styles.wrap, stack && styles.wrapStack]} onLayout={onLayout} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} testID={testID}>
      {options.map((o) => {
        const active = o.value === value;
        const color = !active ? colors.textMuted : quiet ? colors.text : colors.onAccent;
        const chosen = quiet ? styles.activeQuiet : styles.active;
        const face = (
          <>
            {o.icon ? <PixelIcon name={o.icon} size={20} color={active && quiet ? colors.accentText : color} /> : null}
            <Text
              style={[styles.label, { color }]}
              // Side by side a label that needs a second line (or breaks inside a word) is the cue to stack. onTextLayout
              // can report one line on the first pass, so the measured height is the second witness.
              onTextLayout={stack ? undefined : (e) => e.nativeEvent.lines.length > 1 && wrap()}
              onLayout={stack ? undefined : (e) => e.nativeEvent.layout.height > type.size.md * fontScale * 1.9 && wrap()}
            >
              {o.label}
            </Text>
          </>
        );
        const main = (
          <PressableScale
            onPress={() => !active && onChange(o.value)}
            haptic={active ? false : 'select'}
            accessibilityRole="radio"
            accessibilityLabel={o.accessibilityLabel ?? o.label}
            accessibilityState={{ selected: active, checked: active }}
            // Clipped inside styles.seg (overflow: 'hidden') when trailing is present; inset by 2 dp to stay unclipped.
            focusRingOffset={o.trailing ? -2 : 0}
            containerStyle={o.trailing ? styles.mainOuter : stack ? styles.segOuterStack : styles.segOuter}
            style={(pressed) => [styles.face, !o.trailing && (active ? chosen : pressed && styles.pressed)]}
          >
            {face}
          </PressableScale>
        );
        if (!o.trailing) return <React.Fragment key={o.value}>{main}</React.Fragment>;
        // The segment's background sits on a wrapper so the label and the chevron read as one selected shape.
        // collapsable={false} keeps Android from flattening the wrapper while it draws nothing: re-creating it on
        // selection could drop its corner radius, so the selected Debrid side showed square corners.
        return (
          <View key={o.value} collapsable={false} style={[styles.seg, stack && styles.segStack, active && chosen]}>
            {main}
            <PressableScale
              onPress={o.trailing.onPress}
              haptic="select"
              accessibilityRole="button"
              accessibilityLabel={o.trailing.accessibilityLabel}
              focusRingOffset={-2}
              containerStyle={styles.trailingOuter}
              style={styles.face}
            >
              <PixelIcon name="chevron-down" size={24} color={color} />
            </PressableScale>
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    tabScroll: { direction: 'ltr', flexGrow: 0, minHeight: touch.min },
    tabRow: { direction: 'ltr', flexDirection: I18nManager.isRTL ? 'row-reverse' : 'row', flexGrow: 1 },
    tabOuter: { flexGrow: 1, minWidth: touch.min, minHeight: touch.min, direction: I18nManager.isRTL ? 'rtl' : 'ltr' },
    tabFace: { justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
    tabLabel: { ...type.bodyStrong, fontSize: type.size.base },
    tabCount: { ...type.mono, fontSize: type.size.sm },
    underline: { position: 'absolute', bottom: 0, left: spacing.sm, right: spacing.sm, height: 2, backgroundColor: c.accent },
    wrap: {
      flexDirection: 'row',
      minHeight: touch.min,
      padding: 3, // design-exception: track inset 3 gives the active segment an even optical border with its radius
      gap: 3, // design-exception: track inset 3 gives the active segment an even optical border with its radius
      borderRadius: radius.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.borderStrong,
    },
    seg: { flex: 1, flexDirection: 'row', alignItems: 'center', borderRadius: radius.sm + 1, overflow: 'hidden', backgroundColor: 'transparent' },
    wrapStack: { flexDirection: 'column' },
    segOuter: { flex: 1 },
    segOuterStack: { alignSelf: 'stretch', minHeight: touch.min },
    segStack: { flex: 0, alignSelf: 'stretch', minHeight: touch.min },
    mainOuter: { flex: 1, alignSelf: 'stretch' },
    trailingOuter: { width: touch.min, alignSelf: 'stretch' },
    face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radius.sm + 1 }, // design-exception: icon-to-label gap tighter than spacing.sm so the Debrid segment fits a narrow phone
    active: { backgroundColor: c.accent },
    activeQuiet: { backgroundColor: alpha(c.accent, 0.16) },
    pressed: { backgroundColor: c.surfaceRaised },
    label: { ...type.bodyStrong, fontSize: type.size.md, flexShrink: 1 },
  }),
);
