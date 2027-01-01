import React, { useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import type { DownloadSnapshot } from 'maglev-engine';
import { spacing, type, type ThemeColors } from '../constants/theme';
import { fileCheckCopy } from '../constants/copy';
import { useEngineActions } from '../context/EngineContext';
import { useTheme } from '../context/ThemeContext';
import { compareChecksum, virusTotalReport } from '../utils/checksum';
import { useFileCheck } from '../utils/fileCheck';
import { InfoRow } from './detail/InfoRow';
import { Banner, Button, ButtonPair, Dialog, TextField } from './ui';

/** Leave automatic results folded until the person asks to inspect them. */
export function FileCheck({ download }: { download: DownloadSnapshot }) {
  const { checking, result, check } = useFileCheck(download);
  const [expanded, setExpanded] = useState(false);
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const run = () => {
    setExpanded(true);
    check();
  };
  return (
    <View style={styles.block}>
      {checking || !result ? (
        <>
          <Button
            label={checking ? 'Checking file…' : 'Check file'}
            variant="secondary" icon="shield" fullWidth loading={checking} disabled={checking}
            onPress={run} testID="file-check"
          />
          <Text style={styles.hint}>Calculate the SHA-256 checksum on this device. Large files can take a while.</Text>
        </>
      ) : !result.ok ? (
        <Banner tone="warning" title={fileCheckCopy.failed.title} body={fileCheckCopy.failed.body} actionLabel="Retry" onAction={run} />
      ) : (
        <>
          <InfoRow label="File check" value={expanded ? "Hide checksum" : "View checksum"} expanded={expanded} onPress={() => setExpanded(!expanded)} testID="file-check-details" />
          {expanded ? <CheckDetails key={result.sha256} result={result} onRecheck={run} /> : null}
        </>
      )}
    </View>
  );
}

/** A changed result must discard both the old confirmation and the pasted reference. */
function CheckDetails({ result, onRecheck }: { result: { sha256: string; bytes: number; kind: string }; onRecheck: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const [expected, setExpected] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const comparison = compareChecksum(expected, result.sha256);
  const url = virusTotalReport(result.sha256);
  const close = () => setConfirming(null);
  const openReport = () => {
    if (!url || confirming !== result.sha256) return;
    close();
    Linking.openURL(url).catch(() => showNotice({ message: fileCheckCopy.openError }));
  };
  const copy = async () => {
    const copied = await Clipboard.setStringAsync(result.sha256).catch(() => false);
    showNotice({ message: copied ? fileCheckCopy.copied : fileCheckCopy.copyError });
  };
  return (
    <>
      <Text style={styles.hint}>Last check · {result.bytes.toLocaleString()} bytes · {result.kind ? `${result.kind} header` : 'Unknown file type'}</Text>
      <Text style={styles.heading}>SHA-256</Text>
      <Text selectable style={styles.hash}>{result.sha256}</Text>
      <ButtonPair keepOrder>
        <Button label="Copy" icon="copy" variant="secondary" fullWidth onPress={() => void copy()} />
        <Button label="Recheck" icon="recheck" variant="secondary" fullWidth onPress={onRecheck} />
      </ButtonPair>
      <Text style={styles.hint}>Recheck if the file has changed. Compare with the SHA-256 from a trusted publisher.</Text>
      <TextField
        label="Publisher’s SHA-256" placeholder="Paste a checksum" value={expected} onChangeText={setExpected}
        clearable mono multiline minLines={2} maxLines={4} testID="file-check-expected"
        error={comparison === 'invalid' ? 'Paste one SHA-256 checksum with 64 hexadecimal digits.' : undefined}
      />
      {comparison === 'match' ? (
        <Banner tone="info" title={fileCheckCopy.match.title} body={fileCheckCopy.match.body} />
      ) : comparison === 'mismatch' ? (
        <Banner tone="danger" title={fileCheckCopy.mismatch.title} body={fileCheckCopy.mismatch.body} />
      ) : null}
      <Button label="View on VirusTotal" icon="external" variant="secondary" disabled={!url} fullWidth onPress={() => setConfirming(result.sha256)} testID="file-check-report" />
      <Dialog
        visible={confirming === result.sha256}
        title="Open VirusTotal?" onClose={close} testID="file-check-confirm"
        actions={
          <ButtonPair>
            <Button label="Open in browser" guardKey={result.sha256} onPress={openReport} fullWidth />
            <Button label="Cancel" variant="secondary" onPress={close} fullWidth />
          </ButtonPair>
        }
      >
        <Text style={styles.body}>Your browser sends the SHA-256 checksum to VirusTotal, which may share it with its community. The checksum can identify this file and appear in browser history. The file stays on your device.</Text>
        <Text style={styles.body}>A missing report or zero detections doesn’t mean the file is safe.</Text>
      </Dialog>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    block: { gap: spacing.sm, marginBottom: spacing.md },
    heading: { ...type.bodyStrong, fontSize: type.size.base, color: c.text },
    hash: { ...type.mono, fontSize: type.size.md, color: c.text },
    hint: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    body: { ...type.body, fontSize: type.size.base, color: c.text, marginBottom: spacing.sm },
  });
