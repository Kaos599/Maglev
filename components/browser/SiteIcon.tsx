import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, touch, type } from '../../constants/theme';

/** The letter of a tile: the first letter or digit of the site, upper case. */
export const siteInitial = (host: string) => ((host ?? '').replace(/^www\./i, '').match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();

const ICON_SIZE = 28;

/**
 * The square at the start of a bookmark or site tile: the saved icon, or the letter until there is one and if the file
 * can't be read. The box is one size either way, so nothing moves when the icon arrives. Decorative: the row says the name.
 */
export function SiteIcon({ host, uri }: { host: string; uri?: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const shown = !!uri && loaded === uri;
  return (
    <View style={styles.box} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {shown ? null : <Text style={styles.letter}>{siteInitial(host)}</Text>}
      {uri ? (
        <Image
          source={{ uri }}
          style={[styles.icon, !shown && styles.waiting]}
          fadeDuration={0}
          onLoad={() => setLoaded(uri)}
          onError={() => setLoaded(null)}
        />
      ) : null}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    box: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg, borderRadius: radius.sm },
    letter: { ...type.heading, fontSize: type.size.xl, color: c.accentText },
    icon: { position: 'absolute', width: ICON_SIZE, height: ICON_SIZE },
    waiting: { opacity: 0 },
  });
