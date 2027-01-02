import { commonCopy } from '../constants/commonCopy.ts';
import React, { useMemo, useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useTheme } from '../context/ThemeContext';
import { ThemeColors, radius, spacing } from '../constants/theme';
import { PixelIcon } from './PixelIcon';
import { PressableScale } from './ui';
import { useNoticeLift } from './ui/noticeObstacles';

export interface FloatingActionButtonProps {
  onPress: () => void;
  accessibilityLabel?: string;
  buttonRef?: React.Ref<any>;
}

export function FloatingActionButton({ onPress, accessibilityLabel = commonCopy.actions.addLinkOrTorrent, buttonRef }: FloatingActionButtonProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const lift = useNoticeLift(anchor, (y, h) => ({ top: y, bottom: y + h }), '');
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  return (
    <>
    {/* Marks where the button rests, so its place can be read while it is moving. */}
    <View ref={anchor} collapsable={false} style={[styles.anchor, styles.size]} pointerEvents="none" />
    <Animated.View style={[styles.anchor, lifted]} pointerEvents="box-none">
      <PressableScale pressableRef={buttonRef} onPress={onPress} haptic="tap" accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={styles.fab}>
        <PixelIcon name="plus" size={24} color={colors.onAccent} />
      </PressableScale>
    </Animated.View>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    anchor: { position: 'absolute', right: spacing.lg, bottom: spacing.lg },
    size: { width: 56, height: 56 },
    fab: {
      width: 56,
      height: 56,
      borderRadius: radius.lg,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
