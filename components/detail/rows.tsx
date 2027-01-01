import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { DetailPeer, DetailTracker } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { formatSpeed } from '../../constants/format';
import { IconButton } from '../ui';
import { transfersCopy } from '../../constants/transfersCopy';


export const PeerRow = memo(function PeerRow({ peer }: { peer: DetailPeer }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.listItem} accessible accessibilityLabel={transfersCopy.detailRows.peerAccessibility({ address: peer.addr, client: peer.client || transfersCopy.detailRows.unknownClientSpoken })}>
      <Text style={styles.name} numberOfLines={1}>{peer.addr}</Text>
      <Text style={styles.meta} numberOfLines={1}>{peer.client || transfersCopy.detailRows.unknownClient}</Text>
      <View style={styles.speeds}>
        <Text style={[styles.speed, { color: colors.download }]}>↓ {formatSpeed(peer.downBps)}</Text>
        <Text style={[styles.speed, { color: colors.upload }]}>↑ {formatSpeed(peer.upBps)}</Text>
      </View>
    </View>
  );
});

export const TrackerRow = memo(function TrackerRow({ tracker, onRemove }: { tracker: DetailTracker; onRemove?: (tracker: DetailTracker) => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.trackerItem}>
      <Text style={styles.trackerUrl} selectable>{tracker.url}</Text>
      {onRemove ? (
        <IconButton
          icon="trash"
          color={colors.danger}
          accessibilityLabel={transfersCopy.detailRows.removeTracker({ url: tracker.url })}
          onPress={() => onRemove(tracker)}
        />
      ) : null}
    </View>
  );
});

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      marginBottom: spacing.sm,
      paddingLeft: spacing.xs,
    },
    press: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingRight: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm },
    body: { flex: 1 },
    name: { ...type.mono, fontSize: type.size.md, color: c.text },
    skipped: { color: c.textMuted },
    meta: { ...type.mono, fontSize: type.size.xs, color: c.textMuted, marginTop: 2 },
    bar: { marginTop: spacing.sm },
    listItem: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    trackerItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      marginBottom: spacing.sm,
      paddingLeft: spacing.md,
      paddingRight: spacing.xs,
      minHeight: 56,
    },
    trackerUrl: { ...type.mono, fontSize: type.size.md, color: c.text, flex: 1, paddingVertical: spacing.sm },
    speeds: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.xs },
    speed: { ...type.mono, fontSize: type.size.sm },
  }));
