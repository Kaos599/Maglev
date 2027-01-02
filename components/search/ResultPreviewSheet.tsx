import { resultsCopy } from '../../constants/resultsCopy.ts';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { haptic } from '../../constants/haptics';
import { dismissClip } from '../../utils/prefs/clipboard';
import { Button, ButtonPair, Sheet, useNarrowText } from '../ui';
import { useCopied } from '../motion';
import { copiedCopy } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { decisionCopy } from '../../constants/decisionCopy';
import { sharingHint, sharingWords } from './sharing';

export interface ResultPreview {
  name: string;
  fileType: string | null;
  sizeBytes?: number;
  seeders?: number;
  leechers?: number;
  age: string;
  via: string;
  detailUrl?: string;
  added: boolean;
}

export interface ResultPreviewSheetProps {
  result: ResultPreview | null;
  warning: { reason: string; accept: () => void } | null;
  onClose: () => void;
  onAdd: () => void;
  onOpenInBrowser: () => void;
  /** What Share and Copy pass on: a magnet link, a direct file link, or nothing (the buttons hide). */
  linkKind: 'magnet' | 'file' | null;
  /** Prepares a link read. Claim it at Share or Copy time to check the current source. */
  getLink: (signal: AbortSignal) => Promise<() => string | null>;
}

type Action = 'share' | 'copy';

/** A closer look at one result before adding it. */
export function ResultPreviewSheet({ result, warning, onClose, onAdd, onOpenInBrowser, linkKind, getLink }: ResultPreviewSheetProps) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const narrow = useNarrowText();
  const stackActions = narrow || width / Math.max(1, fontScale) < 360;
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [busy, setBusy] = useState<Action | null>(null);
  const [failure, setFailure] = useState<'retry' | 'unavailable' | null>(null);
  const [copiedNow, flashCopied] = useCopied();
  // Dots and the "Getting…" line only after a short wait, so a link that is already known doesn't flash them.
  const [slow, setSlow] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  // Set synchronously on the first tap and held until the share sheet closes: two quick taps read the same `busy`
  // state, and `busy` is cleared before the sheet opens, so without this a double tap opened two sheets.
  const inFlight = useRef(false);
  const open = !!result;
  // Closing the sheet or replacing its result key drops a fetch in flight.
  useEffect(() => {
    return () => {
      ctl.current?.abort();
      ctl.current = null;
      setBusy(null);
      setSlow(false);
      inFlight.current = false;
      setFailure(null);
    };
  }, [open]);

  const run = useCallback(
    async (action: Action) => {
      if (inFlight.current || !linkKind) return;
      inFlight.current = true;
      const wait = new AbortController();
      ctl.current = wait;
      const timer = setTimeout(() => wait.abort(), 15000);
      const slowTimer = setTimeout(() => { if (ctl.current === wait) setSlow(true); }, 200);
      setBusy(action);
      setFailure(null);
      try {
        const claimLink = await getLink(wait.signal);
        if (ctl.current !== wait) return;
        if (wait.signal.aborted) {
          setFailure('retry');
          return;
        }
        const link = claimLink();
        if (!link) {
          setFailure('unavailable');
          return;
        }
        if (action === 'share') {
          setBusy(null);
          await Share.share({ message: link });
        } else {
          await Clipboard.setStringAsync(link);
          // Copied to pass on, not to add: Transfers shouldn't then offer "Download the copied link?" for it.
          dismissClip(link);
          if (ctl.current !== wait) return;
          haptic('done');
          setBusy(null);
          // The Copy button's own icon says it; the sheet stays open so the check is seen.
          flashCopied(copiedCopy.link);
        }
      } catch {
        // A closed sheet cleared `ctl`; only a live attempt (including a 15 s timeout) shows the retry line.
        if (ctl.current === wait) {
          setBusy(null);
          setFailure('retry');
        }
      } finally {
        clearTimeout(timer);
        clearTimeout(slowTimer);
        if (ctl.current === wait) {
          ctl.current = null;
          inFlight.current = false;
          setBusy(null);
          setSlow(false);
        }
      }
    },
    [linkKind, getLink, flashCopied],
  );

  // What the sheet shows while it slides out: the result it was open for.
  const kept = useRef({ result, linkKind });
  if (result) kept.current = { result, linkKind };
  const { result: shown, linkKind: shownKind } = kept.current;
  // Reuse this window while the preview closes; a second Android sheet would cover it.
  const warningReason = useRef<string | null>(null);
  if (result) warningReason.current = null;
  if (warning) warningReason.current = warning.reason;
  if (warningReason.current !== null) {
    return (
      <Sheet visible={!!warning} onClose={onClose} title={discoveryCopy.search.riskyTitle} subtitle={warningReason.current}>
        <ButtonPair>
          <Button label={discoveryCopy.search.addAnyway} fullWidth onPress={warning?.accept} />
          <Button label={decisionCopy.cancel.addAnyway} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      </Sheet>
    );
  }
  const wording = shownKind === 'file' ? resultsCopy.preview.link : resultsCopy.preview.magnet;
  const hint = shown && !shown.fileType ? sharingHint(shown.seeders) : null;
  const lines: [string, string][] = shown
    ? [
        [resultsCopy.preview.type, shown.fileType ?? resultsCopy.preview.torrent],
        [discoveryCopy.search.size, shown.sizeBytes ? formatBytes(shown.sizeBytes) : resultsCopy.preview.unknown],
        ...(!shown.fileType ? [[resultsCopy.preview.people, sharingWords(shown.seeders, shown.leechers)] as [string, string]] : []),
        [discoveryCopy.search.source, shown.via],
        [resultsCopy.preview.added, shown.age ? resultsCopy.preview.addedAgo({ age: shown.age }) : resultsCopy.preview.unknown],
      ]
    : [];
  return (
    <Sheet visible={!!result} onClose={onClose} title={shown?.name ?? ''}>
      <View style={styles.stack}>
        {lines.map(([k, v]) => (
          <View key={k} style={narrow ? styles.stack : styles.line}>
            <Text style={styles.key}>{k}</Text>
            <Text style={[styles.value, narrow && styles.left]}>{v}</Text>
          </View>
        ))}
        {hint ? <Text style={styles.warn}>{hint}</Text> : null}
        {shownKind || shown?.detailUrl ? (
          <View style={stackActions ? styles.stack : styles.row}>
            {shownKind ? (
              <>
                <View style={stackActions ? undefined : styles.cell}>
                  <Button label={discoveryCopy.search.share} icon="share" variant="secondary" fullWidth stacked={!stackActions} loading={busy === 'share' && slow} disabled={!!busy && busy !== 'share'} accessibilityLabel={wording.share} onPress={() => void run('share')} />
                </View>
                <View style={stackActions ? undefined : styles.cell}>
                  <Button label={discoveryCopy.search.copy} icon={copiedNow ? 'check' : 'copy'} variant="secondary" fullWidth stacked={!stackActions} loading={busy === 'copy' && slow} disabled={!!busy && busy !== 'copy'} accessibilityLabel={wording.copy} onPress={() => void run('copy')} />
                </View>
              </>
            ) : null}
            {shown?.detailUrl ? (
              <View style={stackActions ? undefined : styles.cell}>
                <Button label={discoveryCopy.search.openPage} icon="network" variant="secondary" fullWidth stacked={!stackActions} accessibilityLabel={discoveryCopy.search.openSourcePage} onPress={onOpenInBrowser} />
              </View>
            ) : null}
          </View>
        ) : null}
        {busy && slow ? <Text style={styles.note}>{wording.getting}</Text> : failure && (!shownKind || failure === 'unavailable') ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fail}>{discoveryCopy.search.noPublicLink}</Text>
          : failure === 'retry' ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fail}>{wording.retry}</Text> : null}
        <ButtonPair>
          <Button label={shown?.added ? discoveryCopy.search.alreadyAdded : discoveryCopy.search.add} icon="download" fullWidth disabled={shown?.added} onPress={onAdd} />
          <Button label={discoveryCopy.search.close} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    stack: { gap: spacing.sm },
    line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
    left: { textAlign: 'left' },
    key: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    value: { ...type.mono, fontSize: type.size.md, color: c.text, flexShrink: 1, textAlign: 'right' },
    row: { flexDirection: 'row', gap: spacing.sm },
    cell: { flex: 1, minWidth: 0 },
    note: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    fail: { ...type.body, fontSize: type.size.md, color: c.danger },
    warn: { ...type.body, fontSize: type.size.md, color: c.warning },
  });
