import React, { useMemo, useRef, type ComponentRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useEngineTelemetry } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { sessionCopy, signInCopy } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { downloadProgress, downloadStatus, isIndeterminate } from '../../utils/downloadCopy';
import { CompactLine } from '../detail/CompactLine';
import { PixelIcon } from '../PixelIcon';
import { Button, ProgressBar } from '../ui';
import { useNoticeObstacle } from '../ui/noticeObstacles';
import type { SessionPage } from './useSessionHandOff';

function stripText(p: SessionPage): string {
  if (p.phase === 'taken') return p.paused ? sessionCopy.takenPaused(p.name) : sessionCopy.taken(p.name);
  if (p.phase === 'over') return sessionCopy.stripOver;
  return p.phase === 'stopped' ? sessionCopy.stopped : sessionCopy.strip[p.why];
}

/**
 * The flat strip under the address bar on the page of a download the site stopped: what to do here, and then what came
 * of it. It takes its own room, so a page's heading never draws over it.
 */
export function SessionStrip({ page, privateOn }: { page: SessionPage; privateOn: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const good = page.phase === 'taken';
  const bad = page.phase === 'over' || page.phase === 'stopped';
  return (
    <View style={styles.strip} accessibilityLiveRegion="polite" testID="session-strip">
      <PixelIcon name={good ? 'check' : bad ? 'warning' : 'download'} size={20} color={good ? colors.success : bad ? colors.danger : colors.textMuted} />
      <View style={styles.stripText}>
        <Text style={styles.line}>{stripText(page)}</Text>
        {page.phase === 'waiting' ? <Text style={styles.quiet}>{sessionCopy.stuck}</Text> : null}
        {privateOn && page.phase === 'waiting' ? <Text style={styles.quiet}>{signInCopy.tabNotPrivate}</Text> : null}
      </View>
    </View>
  );
}

/**
 * The tray at the bottom of that page once the download goes on. It reads the list itself, so its ticks never redraw
 * the browser around it.
 */
export function SessionTray({ id, onBack }: { id: string; onBack: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bar = useRef<ComponentRef<typeof View>>(null);
  useNoticeObstacle(bar, (y, h) => ({ top: y, bottom: y + h }), '');
  const { downloads } = useEngineTelemetry();
  const d = downloads.find((x) => x.id === id);
  if (!d) return null;
  return (
    <View ref={bar} collapsable={false} style={styles.tray} testID="session-tray">
      <Text style={styles.name} numberOfLines={2}>
        {d.name}
      </Text>
      <ProgressBar progress={downloadProgress(d)} indeterminate={isIndeterminate(d)} tone={d.state === 'finished' ? 'seed' : d.state === 'paused' ? 'paused' : 'download'} resetKey={d.id} accessibilityLabel="Download progress" />
      {d.state === 'downloading' ? <CompactLine down={d.downBps} etaSecs={d.eta >= 0 ? d.eta : undefined} /> : <Text style={styles.quiet}>{downloadStatus(d).lead}</Text>}
      <Button
        label={sessionCopy.back}
        fullWidth
        onPress={() => {
          haptic('tap');
          onBack();
        }}
        testID="session-back"
      />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: c.surface,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    stripText: { flex: 1, gap: spacing.xs },
    line: { ...type.body, fontSize: type.size.md, color: c.text },
    quiet: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    tray: {
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    name: { ...type.mono, fontSize: type.size.md, color: c.text },
  });
