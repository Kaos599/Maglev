import React, { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { formatBytes } from '../../constants/format';
import { PixelIcon, type PixelIconName } from '../PixelIcon';
import { MEDIA_WORD, mediaKind, type MediaKind } from '../../utils/search/mediaType';
import { IconButton, LoadingDots, PressableScale, useNarrowText } from '../ui';
import { haptic } from '../../constants/haptics';
import { useSearchPrefs } from '../../utils/prefs/search';
import { formatGroupedNumber } from '../../utils/i18n/locale.ts';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { joinList } from '../../constants/joinedListCopy.ts';
import { resultsCopy } from '../../constants/resultsCopy.ts';
import { directMediaKind } from './resultKinds';
import { sharingBadge } from './sharing';

export interface ResultRowProps {
  name: string;
  fileType: string | null;
  hasPage: boolean;
  /** The search category the result came from, when known. */
  category?: string;
  sizeBytes?: number;
  /** undefined = the source gives no counts; shown as a dash. */
  seeders?: number;
  leechers?: number;
  /** Age written out, e.g. "3 months ago". Empty when unknown. */
  age: string;
  via: string;
  /** Names of the flagged sources when every source is known for fake or harmful uploads. */
  risky?: string[] | null;
  added: boolean;
  busy?: boolean;
  onAdd: () => void;
  /** Tapping or holding the row opens the preview, which has Add, Share, Copy and Open in browser. */
  onOpen: () => void;
  /** Set only for TV and anime episodes or season packs. */
  onFollow?: () => void;
}

const count = (n: number | undefined) => (n === undefined ? '—' : formatGroupedNumber(n));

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

function ResultRowImpl({ name, fileType, hasPage, category, sizeBytes, seeders, leechers, age, via, risky, added, busy, onAdd, onOpen, onFollow }: ResultRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [{ resultNameLines }] = useSearchPrefs();
  // Large text: the counts and the source wrap to a next line instead of running under the Add button.
  const narrow = useNarrowText();
  const size = sizeBytes ? formatBytes(sizeBytes) : '—';
  const direct = fileType !== null;
  const kind = direct ? directMediaKind(name, category) : mediaKind({ name, category });
  const seedWords = seeders === undefined ? discoveryCopy.search.seedersUnknown : discoveryCopy.search.seeders({ count: formatGroupedNumber(seeders) });
  const leechWords = leechers === undefined ? discoveryCopy.search.downloadersUnknown : discoveryCopy.search.downloaders({ count: formatGroupedNumber(leechers) });
  const action = fileType ?? resultsCopy.preview.torrent;
  const details = { action, kind: MEDIA_WORD[kind], size, via };
  const torrent = { ...details, seeders: seedWords, downloaders: leechWords };
  const base = direct
    ? age ? discoveryCopy.search.fileDetailsWithAge({ ...details, age }) : discoveryCopy.search.fileDetails(details)
    : age ? discoveryCopy.search.mediaDetailsWithAge({ ...torrent, age }) : discoveryCopy.search.mediaDetails(torrent);
  const label = hasPage ? discoveryCopy.search.detailsWithPage({ details: base }) : base;
  const badge = direct ? null : sharingBadge(seeders);
  // The whole card lights up while a finger is on it (same colour as a pressed ListRow), and stays lit while held.
  const [pressed, setPressed] = useState(false);
  return (
    <View style={[styles.row, pressed && styles.pressed]}>
      <PressableScale
        style={styles.main}
        onPress={onOpen}
        onLongPress={() => {
          haptic('select');
          onOpen();
        }}
        accessibilityHint={discoveryCopy.search.pressHoldDetails}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        accessibilityRole="button"
        accessibilityLabel={discoveryCopy.search.resultDetails({ name, label })}
      >
        <View style={styles.tile} importantForAccessibility="no-hide-descendants">
          <PixelIcon name={KIND_ICON[kind]} size={20} color={colors.text} />
        </View>
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={resultNameLines === 0 ? undefined : resultNameLines}>
            {name}
          </Text>
          <View style={[styles.meta, styles.metaWrap]}>
            <Text style={styles.metaText}>{action} · {size}</Text>
            {!direct ? (
              <>
                <View style={styles.stat}>
                  <PixelIcon name="upload" size={16} color={colors.accentText} />
                  <Text style={styles.metaText}>{count(seeders)}</Text>
                </View>
                <View style={styles.stat}>
                  <PixelIcon name="download" size={16} color={colors.textMuted} />
                  <Text style={styles.metaText}>{count(leechers)}</Text>
                </View>
              </>
            ) : null}
          </View>
          <View style={[styles.meta, narrow && styles.metaWrap]}>
            {age ? (
              <View style={styles.stat}>
                <PixelIcon name="clock" size={16} color={colors.textMuted} />
                <Text style={styles.age}>{age}</Text>
              </View>
            ) : null}
            {hasPage ? <PixelIcon name="network" size={16} color={colors.textMuted} /> : null}
            <Text style={[styles.age, styles.via]} numberOfLines={1}>
              {age && !narrow && !hasPage ? '· ' : ''}
              {via}
            </Text>
          </View>
          {badge ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge}</Text>
            </View>
          ) : null}
          {risky ? (
            <View style={styles.risk} accessible accessibilityLabel={discoveryCopy.search.riskySource({ sources: joinList(risky) })}>
              <PixelIcon name="warning" size={16} color={colors.warning} />
              <Text style={styles.riskText} numberOfLines={1}>
                {discoveryCopy.search.riskySource({ sources: joinList(risky) })}
              </Text>
            </View>
          ) : null}
        </View>
      </PressableScale>
      {onFollow ? <IconButton icon="bell" color={colors.textMuted} accessibilityLabel={discoveryCopy.search.followItem({ name })} onPress={onFollow} /> : null}
      {added ? (
        <IconButton icon="check" color={colors.accentText} accessibilityLabel={discoveryCopy.search.addedResult({ name })} disabled />
      ) : busy ? (
        // The add is in flight. Same 44 dp slot as the button, so the row does not shift.
        <View style={styles.adding} accessible accessibilityRole="progressbar" accessibilityLabel={discoveryCopy.search.addingResult({ name })} accessibilityState={{ busy: true }}>
          <LoadingDots color={colors.download} />
        </View>
      ) : (
        <IconButton icon="download" color={colors.accentText} accessibilityLabel={discoveryCopy.search.addResult({ name })} onPress={onAdd} />
      )}
    </View>
  );
}

export const ResultRow = memo(ResultRowImpl);

const makeStyles = perTheme((c: ThemeColors) =>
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
    metaWrap: { flexWrap: 'wrap', rowGap: spacing.xs },
    stat: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    metaText: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    age: { ...type.body, fontVariant: ['tabular-nums'], fontSize: type.size.xs, color: c.textMuted },
    via: { flexShrink: 1 },
    risk: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    riskText: { ...type.body, fontSize: type.size.sm, color: c.warning, flexShrink: 1 },
  }));
