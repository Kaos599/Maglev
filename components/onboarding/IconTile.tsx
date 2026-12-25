import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { PixelIcon, type PixelIconName } from '../PixelIcon';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius } from '../../constants/theme';

/** The picture of a setup page: one icon on a raised tile. */
export function IconTile({ name }: { name: PixelIconName }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.tile}>
      <PixelIcon name={name} size={24} color={colors.accentText} />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    tile: {
      width: 56,
      height: 56,
      borderRadius: radius.lg,
      backgroundColor: c.surfaceRaised,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
