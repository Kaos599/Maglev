import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useReduceMotion } from '../motion/useReduceMotion';
import { ThemeColors, motion, spacing, type } from '../../constants/theme';
import { MIN_PINNED_HEIGHT } from '../ui/Screen';
import { useNarrowText } from '../ui/useNarrowText';

export interface StepLayoutProps {
  /** Illustration slot (brand mark or icon tile). */
  hero: React.ReactNode;
  title: string;
  body: string;
  /** Optional smaller line under the body. */
  detail?: string;
  /** Optional extra content under the body (folder row, caption). */
  extra?: React.ReactNode;
  /** Buttons, pinned under the text: quieter ones first, then the row with the main action. */
  actions: React.ReactNode;
}

/** One chunk fades in and rises 8dp; chunks are staggered by 70ms. Remount (key) replays it. */
function Chunk({ delay, style, children }: { delay: number; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // Reduce motion: a quick fade, no rise, no stagger.
    const anim = Animated.timing(v, {
      toValue: 1,
      duration: reduce ? motion.duration.exit : motion.duration.base,
      delay: reduce ? 0 : delay,
      easing: Easing.bezier(0.2, 0, 0, 1), // a steeper ease-out than the cubic: the rise lands softly and stops dead
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [v, delay, reduce]);
  return (
    <Animated.View
      style={[
        style,
        { opacity: v },
        // Reduce motion holds the rise at 0 and keeps it in the style: Android would hold a rise that had already begun.
        { transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : 8, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export function StepLayout({ hero, title, body, detail, extra, actions }: StepLayoutProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // A very low window (landscape) or narrow large-text viewport has no room for both, so there the buttons end the scrolling content.
  const narrow = useNarrowText();
  const pinned = useWindowDimensions().height >= MIN_PINNED_HEIGHT && !narrow;
  const buttons = (
    <Chunk delay={extra ? 210 : 140}>
      <View style={[styles.actions, pinned && styles.pinned]}>{actions}</View>
    </Chunk>
  );
  return (
    <View style={styles.fill}>
    <ScrollView style={styles.fill} contentContainerStyle={[styles.wrap, narrow && styles.wrapNarrow]}>
      <View style={styles.main}>
        <Chunk delay={0}>
          <View style={styles.hero}>{hero}</View>
        </Chunk>
        <Chunk delay={70}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.body}>{body}</Text>
          {detail ? <Text style={styles.detail}>{detail}</Text> : null}
        </Chunk>
        {/* The main column centres its children, so this wrapper must take the full width itself:
            otherwise it shrinks to its content and rows inside that stretch collapse to a sliver. */}
        {extra ? <Chunk delay={140} style={styles.extra}>{extra}</Chunk> : null}
      </View>
      {pinned ? null : buttons}
    </ScrollView>
    {pinned ? buttons : null}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    wrap: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.xl, paddingHorizontal: spacing.xxl, paddingBottom: spacing.xxl },
    wrapNarrow: { paddingHorizontal: spacing.lg },
    main: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
    hero: { alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xxl },
    extra: { alignSelf: 'stretch' },
    title: { ...type.bodyStrong, fontSize: type.size.xxl, lineHeight: 28, color: c.text, textAlign: 'center' },
    body: {
      ...type.body,
      fontSize: type.size.lg,
      lineHeight: 22,
      color: c.textMuted,
      textAlign: 'center',
      marginTop: spacing.md,
      maxWidth: 320,
      alignSelf: 'center',
    },
    detail: {
      ...type.body,
      fontSize: type.size.base,
      lineHeight: 20,
      color: c.textMuted,
      textAlign: 'center',
      marginTop: spacing.sm,
      maxWidth: 300,
      alignSelf: 'center',
    },
    actions: { gap: spacing.sm },
    pinned: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: c.border },
  });
