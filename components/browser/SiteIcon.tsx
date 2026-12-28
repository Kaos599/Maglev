import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { PixelIcon, type PixelIconName } from '../PixelIcon';
import { needsTile } from '../../utils/browser/siteIconTone';

/** The letter of a tile: the first letter or digit of the site, upper case. */
export const siteInitial = (host: string) => ((host ?? '').replace(/^www\./i, '').match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();

interface SiteIconProps {
  host: string;
  uri?: string;
  compact?: boolean;
  /** A tab with no host, such as a blank or private tab. */
  fallback?: PixelIconName;
}

/** Only local icons can be drawn. Changing source also discards the previous image's load callbacks. */
export function SiteIcon(props: SiteIconProps) {
  const uri = props.uri;
  const local = typeof uri === 'string' && (uri.startsWith('file:///') || uri.startsWith('data:image/png;base64,'));
  // An empty tone means the image had no visible pixels. Older files have no tone field at all.
  const source = local && !uri.endsWith('?tone=') && !uri.endsWith('&tone=') ? uri : undefined;
  return <IconTile key={source} {...props} uri={source} />;
}

function IconTile({ host, uri, compact = false, fallback }: SiteIconProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors, compact), [colors, compact]);
  const [shown, setShown] = useState(false);
  // A file keeps its version query. The PNG decoder must receive only the bytes before the tone hint.
  const source = uri?.startsWith('data:') ? uri.split('?')[0] : uri;
  return (
    <View style={styles.box} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {shown ? null : !host && fallback ? (
        <PixelIcon name={fallback} color={colors.textMuted} />
      ) : (
        <Text style={styles.letter} numberOfLines={1} adjustsFontSizeToFit>{siteInitial(host)}</Text>
      )}
      {shown && needsTile(uri, colors.bg) ? <View style={styles.tile} /> : null}
      {source ? (
        <Image
          source={{ uri: source }}
          style={[styles.icon, !shown && styles.waiting]}
          fadeDuration={0}
          onLoad={() => setShown(true)}
          onError={() => setShown(false)}
        />
      ) : null}
    </View>
  );
}

const makeStyles = (c: ThemeColors, compact: boolean) => {
  const size = compact ? spacing.xxxl : touch.min;
  const icon = compact ? 20 : 28;
  const tile = icon + spacing.sm;
  return StyleSheet.create({
    box: { width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg, borderRadius: radius.sm },
    letter: { ...type.heading, fontSize: compact ? type.size.base : type.size.xl, color: c.accentText },
    // The text colour is the one that stands out from the page in every theme.
    tile: { position: 'absolute', width: tile, height: tile, borderRadius: radius.sm, backgroundColor: c.text },
    icon: { position: 'absolute', width: icon, height: icon },
    waiting: { opacity: 0 },
  });
};
