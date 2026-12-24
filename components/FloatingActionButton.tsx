import React, { useMemo, useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { ThemeColors, radius, spacing } from '../constants/theme';
import { PixelIcon } from './PixelIcon';
import { PressableScale } from './ui';
import { noticeObstaclesChanged, useNoticeObstacle } from './ui/noticeObstacles';

export interface FloatingActionButtonProps {
  onPress: () => void;
  accessibilityLabel?: string;
  buttonRef?: React.Ref<any>;
}

export function FloatingActionButton({ onPress, accessibilityLabel = 'Add a link or torrent', buttonRef }: FloatingActionButtonProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  useNoticeObstacle(anchor, (y, h) => ({ top: y, bottom: y + h }), '');
  return (
    <View ref={anchor} collapsable={false} onLayout={noticeObstaclesChanged} style={styles.anchor} pointerEvents="box-none">
      <PressableScale pressableRef={buttonRef} onPress={onPress} haptic="tap" accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={styles.fab}>
        <PixelIcon name="plus" size={24} color={colors.onAccent} />
      </PressableScale>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    anchor: { position: 'absolute', right: spacing.lg, bottom: spacing.lg },
    fab: {
      width: 56,
      height: 56,
      borderRadius: radius.lg,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
