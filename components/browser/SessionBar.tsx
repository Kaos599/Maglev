import React, { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { browserCopy as bc } from '../../constants/browserCopy';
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
  if (p.phase === 'stopped') return sessionCopy.stopped;
  if (p.tap && typeof p.tap === 'object') return sessionCopy.stripWait(p.tap.wait);
  if (p.tap === 'no' || p.phase === 'over') return sessionCopy.stripOver;
  // Opened after the last no, on another site than the link's: only the file on the page helps.
  if (p.why === 'find') return sessionCopy.stripOver;
  return sessionCopy.strip[p.why];
}

/**
 * The flat strip under the address bar on the page of a download the site stopped: what to do here, and then what came
 * of it. While the download waits, and after the last no, it has Try the download again (`onTryAgain`) under the words, at
 * full width so its label fits at any text size. It takes its own room, so a page's heading never draws over it.
 */
export function SessionStrip({ page, privateOn, onTryAgain }: { page: SessionPage; privateOn: boolean; onTryAgain: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const good = page.phase === 'taken';
  const waits = page.phase === 'waiting' || page.phase === 'over';
  const text = stripText(page);
  const bad = text === sessionCopy.stripOver || page.phase === 'stopped';
  // A screen reader says new words by itself. The same answer to another tap changes none, so it is said here.
  const said = useRef({ text, answers: page.answers });
  useEffect(() => {
    const before = said.current;
    said.current = { text, answers: page.answers };
    if (page.answers > before.answers && text === before.text) AccessibilityInfo.announceForAccessibility(text);
  }, [text, page.answers]);
  return (
    <View style={styles.strip} testID="session-strip">
      <View style={styles.stripRow}>
        <PixelIcon name={good ? 'check' : bad ? 'warning' : 'download'} size={20} color={good ? colors.success : bad ? colors.danger : colors.textMuted} />
        <View style={styles.stripText} accessibilityLiveRegion="polite">
          <Text style={styles.line}>{text}</Text>
          {privateOn && page.phase === 'waiting' ? <Text style={styles.quiet}>{signInCopy.tabNotPrivate}</Text> : null}
        </View>
      </View>
      {waits ? (
        <Button
          label={sessionCopy.tryAgain}
          icon="retry"
          variant="secondary"
          fullWidth
          // Greyed until the answer, with nothing that moves.
          disabled={page.tap === 'asking'}
          onPress={() => {
            haptic('tap');
            onTryAgain();
          }}
          testID="session-try-again"
        />
      ) : null}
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
      <ProgressBar progress={downloadProgress(d)} indeterminate={isIndeterminate(d)} tone={d.state === 'finished' ? 'seed' : d.state === 'paused' ? 'paused' : 'download'} resetKey={d.id} accessibilityLabel={bc.progress} />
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
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: c.surface,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    stripRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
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
