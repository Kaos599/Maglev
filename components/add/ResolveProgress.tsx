import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { maglevEngine, type ResolveActivity } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { useForegroundPoll } from '../../utils/useForegroundPoll';
import { sameFields } from '../transfers/snapshots';
import { Button, ButtonPair, ProgressBar } from '../ui';
import { PixelIcon } from '../PixelIcon';
import { addCopy } from '../../constants/addCopy.ts';
import { formatGroupedNumber } from '../../utils/i18n/locale.ts';

/** The secondary action appears after this long. */
const START_NOW_AFTER_MS = 5000;
const POLL_MS = 1000;

interface Props {
  /** 40-char info-hash of the magnet being resolved, or null for sources that show no activity. */
  infoHash: string | null;
  discoveryHint?: string;
  /** True once the user tapped Start now and the cancel plus add are running. */
  starting: boolean;
  onStartNow: () => void;
  onCancel: () => void;
  /** Shown while sort-by-type waits for file metadata ("Folder: picked when it starts"). */
  sortNote?: string | null;
}

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

type ActivitySnapshot = Pick<ResolveActivity, 'peersFound' | 'dht'>;

/** Resolving block of the Add screen. Polls what the engine can see, never guesses. */
export function ResolveProgress({ infoHash, discoveryHint, starting, onStartNow, onCancel, sortNote }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const focused = useIsFocused();
  const [activity, setActivity] = useState<ActivitySnapshot | null | undefined>(undefined);
  const [elapsed, setElapsed] = useState(0);
  const startedAtRef = useRef(Date.now());

  useEffect(() => {
    startedAtRef.current = Date.now();
    setElapsed(0);
    setActivity(undefined);
  }, [infoHash]);

  const updateClock = useCallback(() => {
    setElapsed(Date.now() - startedAtRef.current);
  }, []);

  const pollActivity = useCallback(
    async (isAlive: () => boolean) => {
      if (!infoHash) return;
      try {
        const res = await maglevEngine.getResolveActivity(infoHash);
        if (!isAlive()) return;
        const next: ActivitySnapshot | null = res.ok ? { peersFound: res.peersFound, dht: res.dht } : null;
        setActivity((prev) => {
          if (prev === next) return prev;
          if (prev && next && sameFields(prev, next)) return prev;
          return next;
        });
      } catch {
        if (!isAlive()) return;
        setActivity((prev) => (prev === null ? prev : null));
      }
    },
    [infoHash],
  );

  useForegroundPoll(updateClock, { enabled: focused, intervalMs: POLL_MS, resetKey: infoHash });
  useForegroundPoll(pollActivity, { enabled: focused && !!infoHash, intervalMs: POLL_MS, resetKey: infoHash });

  let line: string | null = null;
  const hint = activity && !activity.dht && !activity.peersFound ? discoveryHint : undefined;
  if (infoHash && activity !== undefined && !hint) {
    line = activity && activity.dht
      ? activity.peersFound > 0
        ? addCopy.tryingAddresses(activity.peersFound, { count: formatGroupedNumber(activity.peersFound) })
        : addCopy.peopleSharing
      : addCopy.askingTrackers;
  }
  const showStartNow = !!infoHash && elapsed >= START_NOW_AFTER_MS;

  return (
    <View style={styles.centered} accessibilityLiveRegion="polite">
      <Text style={styles.heading}>{addCopy.gettingTorrent}</Text>
      <View style={styles.loadingBar}>
        <ProgressBar indeterminate decorative />
      </View>
      {line ? (
        <View style={styles.row}>
          <PixelIcon name={activity && activity.dht ? 'peers' : 'network'} size={16} color={colors.textMuted} />
          <Text style={styles.body}>{line}</Text>
        </View>
      ) : null}
      <View style={styles.row}>
        <PixelIcon name="clock" size={16} color={colors.textMuted} />
        <Text style={styles.timer} accessibilityLabel={addCopy.seconds({ seconds: Math.floor(elapsed / 1000) })}>{clock(elapsed)}</Text>
      </View>
      <Text style={styles.body}>{hint ?? addCopy.magnetWait}</Text>
      {sortNote ? <Text style={styles.body}>{sortNote}</Text> : null}
      {showStartNow ? (
        <View style={styles.actions}>
          <ButtonPair keepOrder>
            <Button label={addCopy.startLater} variant="secondary" loading={starting} fullWidth onPress={onStartNow} />
            <Button label={addCopy.cancel} variant="ghost" disabled={starting} fullWidth onPress={onCancel} />
          </ButtonPair>
        </View>
      ) : (
        <Button label={addCopy.cancel} variant="ghost" disabled={starting} onPress={onCancel} />
      )}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    centered: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxxl, paddingVertical: spacing.lg },
    heading: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text, textAlign: 'center' },
    loadingBar: { width: '70%' },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, maxWidth: '100%' },
    body: { ...type.body, fontSize: type.size.md, color: c.textMuted, textAlign: 'center', flexShrink: 1 },
    timer: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    actions: { alignSelf: 'stretch' },
  });
