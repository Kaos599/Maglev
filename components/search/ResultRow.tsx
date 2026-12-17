import React, { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type, touch } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { PixelIcon, type PixelIconName } from '../PixelIcon';
import { MEDIA_WORD, mediaKind, type MediaKind } from '../../utils/search/mediaType';
import type { MergedResult } from '../../utils/search/types';
import type { FollowTarget } from '../../utils/follow';
import { IconButton, LoadingDots } from '../ui';
import { haptic } from '../../constants/haptics';
import { useSearchPrefs } from '../../utils/prefs/search';
import { isLowShare, sharingBadge } from './sharing';

export interface ResultRowProps {
  item: MergedResult;
  name: string;
  /** The search category the result came from, when known. */
  category?: string;
  sizeBytes?: number;
  /** undefined = the source gives no counts; shown as a dash. */
  seeders?: number;
  leechers?: number;
  /** Age written out, e.g. "3 months ago". Empty when unknown. */
  age: string;
  via: string;
  /** Comma-joined names of flagged sources when every source is known for fake or harmful uploads. */
  risky?: string | null;
  added: boolean;
  busy?: boolean;
  onAdd: (item: MergedResult) => void;
  /** Tapping or holding the row opens the preview, which has Add, Share, Copy and Open in browser. */
  onOpen: (item: MergedResult) => void;
  /** Set only for TV and anime episodes or season packs. */
  followTarget?: FollowTarget | null;
  onFollow?: (target: FollowTarget) => void;
}

const count = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString('en-US'));

const KIND_ICON: Record<MediaKind, PixelIconName> = {
  video: 'file-video',
  audio: 'file-audio',
  book: 'file-doc',
  app: 'file-app',
  game: 'file-disc',
  archive: 'file-archive',
  image: 'file-image',
  unknown: 'file',
};

function ResultRowImpl({ item, name, category, sizeBytes, seeders, leechers, age, via, risky, added, busy, onAdd, onOpen, followTarget, onFollow }: ResultRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [{ resultNameLines }] = useSearchPrefs();
  const size = sizeBytes ? formatBytes(sizeBytes) : '—';
  const kind = mediaKind({ name, category });
  const seedWords = seeders === undefined ? 'seeders unknown' : `${seeders.toLocaleString('en-US')} seeding`;
  const leechWords = leechers === undefined ? 'downloaders unknown' : `${leechers.toLocaleString('en-US')} downloading`;
  const label = `${MEDIA_WORD[kind]}, ${size}, ${seedWords}, ${leechWords}${age ? `, uploaded ${age}` : ''}, via ${via}`;
  const badge = sharingBadge(seeders);
  // The whole card lights up while a finger is on it (same colour as a pressed ListRow), and stays lit while held.
  const [pressed, setPressed] = useState(false);
  const handleOpen = useCallback(() => onOpen(item), [onOpen, item]);
  const handleLongPress = useCallback(() => {
    haptic('select');
    onOpen(item);
  }, [onOpen, item]);
  const handleAdd = useCallback(() => onAdd(item), [onAdd, item]);
  const handleFollow = useCallback(() => {
    if (followTarget && onFollow) onFollow(followTarget);
  }, [followTarget, onFollow]);
  return (
    <View style={[styles.row, pressed && styles.pressed, isLowShare(seeders) && !added && styles.dim]}>
      <Pressable
        style={styles.main}
        onPress={handleOpen}
        onLongPress={handleLongPress}
        accessibilityHint="Press and hold for the same details"
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        accessibilityRole="button"
        accessibilityLabel={`${name}. ${label}. Show details`}
      >
        <View style={styles.tile} importantForAccessibility="no-hide-descendants">
          <PixelIcon name={KIND_ICON[kind]} size={20} color={colors.text} />
        </View>
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={resultNameLines === 0 ? undefined : resultNameLines}>
            {name}
          </Text>
          <View style={styles.meta}>
            <Text style={styles.metaText}>{size}</Text>
            <View style={styles.stat}>
              <PixelIcon name="upload" size={16} color={colors.accentText} />
              <Text style={styles.metaText}>{count(seeders)}</Text>
            </View>
            <View style={styles.stat}>
              <PixelIcon name="download" size={16} color={colors.textMuted} />
              <Text style={styles.metaText}>{count(leechers)}</Text>
            </View>
          </View>
          <View style={styles.meta}>
            {age ? (
              <View style={styles.stat}>
                <PixelIcon name="clock" size={16} color={colors.textMuted} />
                <Text style={styles.age}>{age}</Text>
              </View>
            ) : null}
            <Text style={[styles.age, styles.via]} numberOfLines={1}>
              {age ? '· ' : ''}
              {via}
            </Text>
          </View>
          {badge ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge}</Text>
            </View>
          ) : null}
          {risky ? (
            <View style={styles.risk} accessible accessibilityLabel={`Risky source: ${risky}`}>
              <PixelIcon name="warning" size={16} color={colors.warning} />
              <Text style={styles.riskText} numberOfLines={1}>
                Risky source: {risky}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      {followTarget && onFollow ? <IconButton icon="bell" color={colors.textMuted} accessibilityLabel={`Follow ${name}`} onPress={handleFollow} /> : null}
      {added ? (
        <IconButton icon="check" color={colors.accentText} accessibilityLabel={`${name}, added`} disabled />
      ) : busy ? (
        // The add is in flight. Same 44 dp slot as the button, so the row does not shift.
        <View style={styles.adding} accessible accessibilityRole="progressbar" accessibilityLabel={`Adding ${name}`} accessibilityState={{ busy: true }}>
          <LoadingDots color={colors.download} />
        </View>
      ) : (
        <IconButton icon="download" color={colors.accentText} accessibilityLabel={`Add ${name}`} onPress={handleAdd} />
      )}
    </View>
  );
}

export const ResultRow = memo(ResultRowImpl);

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 72,
      paddingVertical: spacing.md,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
      marginBottom: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    pressed: { backgroundColor: c.surfaceRaised, borderColor: c.borderStrong },
    dim: { opacity: 0.6 },
    adding: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    badge: { alignSelf: 'flex-start', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.sm, borderWidth: 1, borderColor: c.border },
    badgeText: { ...type.body, fontSize: type.size.xs, color: c.textMuted },
    main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touch.min },
    tile: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceRaised,
    },
    text: { flex: 1, gap: spacing.xs, justifyContent: 'center' },
    name: { ...type.mono, fontSize: type.size.md, lineHeight: 18, color: c.text },
    meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    stat: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    metaText: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    age: { ...type.body, fontVariant: ['tabular-nums'], fontSize: type.size.xs, color: c.textMuted },
    via: { flexShrink: 1 },
    risk: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    riskText: { ...type.body, fontSize: type.size.sm, color: c.warning, flexShrink: 1 },
  });
