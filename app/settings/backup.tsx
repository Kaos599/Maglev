import { haptic } from '../../constants/haptics';
import { periodic, syncPeriodic, type Schedule } from '../../utils/backup/periodic';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text } from 'react-native';
import { Stack, useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useForegroundPoll } from '../../utils/useForegroundPoll';
import { maglevEngine } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Banner, Button, ButtonPair, Dialog, ListRow, SectionHeader, Toggle } from '../../components/ui';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { Caption, Card, SettingsPage } from '../../components/settings/SettingsParts';
import { backupCopy as copy } from '../../constants/copy';
import { DEFAULT_SORT_FOLDERS } from '../../modules/maglev-engine/src/sortFolders';
import { relativeTime } from '../../utils/feeds';
import { applyBackup, exportBackup, getLastBackupAt, pickBackup } from '../../utils/backup/io';
import { availableParts, BACKUP_PARTS, PART_PREFS, previewCounts, previewSentence, type Backup, type BackupPart } from '../../utils/backup/format';
import { exportOptions, getIncludeStats, hasStats, restoreParts, setIncludeStats } from '../../utils/backup/statsOption';
import { DEBRID_NAMES } from '../../utils/debridCopy';
import type { DebridService } from 'maglev-engine';
import { hasStartTargets, startAdded, type RestoreResult, type StartAddedResult } from '../../utils/backup/import';

type Step =
  | { kind: 'idle' }
  | { kind: 'busy'; task: 'export' | 'pick' | 'restore' }
  | { kind: 'preview'; backup: Backup; encrypted: boolean; parts: BackupPart[]; stats: boolean; confirming: boolean; generation: number }
  | { kind: 'done'; result: RestoreResult; startResult: StartAddedResult | null; parts: BackupPart[]; failedParts: BackupPart[]; generation: number };

const PART_ORDER = BACKUP_PARTS;
const standardParts = () => PART_ORDER.filter((part) => part !== 'history');
const historyNote = 'Normal browsing history includes sites and page paths, visit times and counts, but no page titles. Anyone with the file can read them.';
type HourlyOptions = NonNullable<Schedule['options']>;
const hourlyContents = (options: HourlyOptions) =>
  [...options.parts.map(part => copy.parts[part]), ...(options.includeStats ? [copy.includeStats.restore] : [])].join(', ');

export default function BackupSettings() {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [message, setMessage] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string; body?: string } | null>(null);
  const [lastAt, setLastAt] = useState(getLastBackupAt);
  const [includeStats, setIncludeStatsState] = useState(getIncludeStats);
  const [exportParts, setExportParts] = useState<BackupPart[]>(standardParts);
  const [starting, setStarting] = useState(false);
  const [focusVersion, setFocusVersion] = useState(0);
  const [schedule, setSchedule] = useState<Schedule>();
  const [changing, setChanging] = useState(false);
  const [reviewHourly, setReviewHourly] = useState(0);
  const reviewGeneration = useRef(0);
  const dismissReview = useCallback(() => {
    reviewGeneration.current++;
    setReviewHourly(0);
  }, []);
  const savingSchedule = useRef(false);
  const working = useRef(false);
  const exportPartsRef = useRef(exportParts);
  const includeStatsRef = useRef(includeStats);
  const restoreGeneration = useRef(0);
  const exportGeneration = useRef(0);
  const renderedExport = exportGeneration.current;
  const canEditExport = () => !working.current && renderedExport === exportGeneration.current;
  const startInFlight = useRef(false);
  const startCompleted = useRef<{ generation: number; startResult: StartAddedResult } | null>(null);
  const focused = useRef(false);
  const focusGeneration = useRef(0);
  const scheduleRead = useRef(0);
  const loadSchedule = useCallback(async (refresh = false) => {
    const read = ++scheduleRead.current;
    if (!refresh) setSchedule(undefined);
    try {
      const saved = await periodic('load');
      if (read !== scheduleRead.current) return;
      setSchedule(saved);
      setMessage(previous => previous?.text === copy.scheduleLoadFailed.text ? null : previous);
    } catch {
      if (read !== scheduleRead.current) return;
      setSchedule(undefined);
      setMessage({ tone: 'danger', ...copy.scheduleLoadFailed });
    }
  }, []);
  const onScreen = useIsFocused();
  useForegroundPoll(async () => {
    if (focused.current && !savingSchedule.current) await loadSchedule(true);
  }, { enabled: onScreen && !!schedule?.running && !changing, intervalMs: 2000, initialDelayMs: 2000 });
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setFocusVersion(++focusGeneration.current);
    dismissReview();
    if (savingSchedule.current) setSchedule(undefined);
    else void loadSchedule();
    setStarting(startInFlight.current);
    const completed = startCompleted.current;
    if (completed) setStep((current) => current.kind === 'done' && current.generation === completed.generation
      ? { ...current, startResult: completed.startResult } : current);
    // The worker can finish while this route stays focused in the background.
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && !savingSchedule.current) void loadSchedule();
    });
    return () => {
      subscription.remove();
      scheduleRead.current++;
      focused.current = false;
      focusGeneration.current++;
    };
  }, [dismissReview, loadSchedule]));
  const proposed: HourlyOptions = { parts: exportParts.filter(part => part !== 'history'), includeStats };
  const hasProposal = proposed.parts.length > 0 || includeStats;
  const contentsChanged = schedule?.options && hasProposal && (includeStats !== schedule.options.includeStats ||
    proposed.parts.length !== schedule.options.parts.length || schedule.options.parts.some(part => !proposed.parts.includes(part)));
  const saveSchedule = async (action: 'folder' | 'contents' | boolean) => {
    if (!schedule || savingSchedule.current || working.current || !focused.current || focusVersion !== focusGeneration.current) return;
    if (typeof action === 'boolean' && (!schedule.options || action === !!schedule.enabled)) return;
    if (action === 'contents' && (!reviewHourly || reviewHourly !== reviewGeneration.current ||
        !contentsChanged || !schedule.folder || !schedule.name)) return;
    if (action === 'folder' && !schedule.options && !hasProposal) return;
    savingSchedule.current = true;
    scheduleRead.current++;
    setChanging(true);
    dismissReview();
    setMessage(null);
    try {
      const change = {
        expectedRevision: schedule.revision ?? 0,
        enabled: typeof action === 'boolean' ? action : !!schedule.enabled,
      };
      let next: Schedule;
      if (action === 'folder') {
        const folder = await maglevEngine.pickFolder();
        if ('cancelled' in folder || focusVersion !== focusGeneration.current) return;
        if (!folder.permissionPersisted) throw new Error();
        next = await periodic('configure', { ...change, folder: folder.uri, name: folder.displayName,
          options: schedule.options ?? proposed });
      } else if (action === 'contents') {
        next = await periodic('configure', { ...change, folder: schedule.folder, name: schedule.name, options: proposed });
      } else {
        next = await periodic('configure', change);
      }
      try {
        await syncPeriodic(next);
      } catch (error) {
        // Only undo this failed opt-in. A newer choice on another screen wins.
        if (action === true) {
          const disabled = await periodic('configure', { enabled: false, expectedRevision: next.revision });
          await syncPeriodic(disabled);
        }
        throw error;
      }
      if (focusVersion === focusGeneration.current) setSchedule(next);
    } catch {
      if (focusVersion === focusGeneration.current) {
        setMessage({ tone: 'danger', ...copy.scheduleSaveFailed });
        await loadSchedule();
      }
    } finally {
      savingSchedule.current = false;
      setChanging(false);
      if (focused.current && focusVersion !== focusGeneration.current) void loadSchedule();
    }
  };
  const count = exportParts.length + (includeStats ? 1 : 0);
  const chooseParts = (parts: BackupPart[]) => {
    exportPartsRef.current = parts;
    setExportParts(parts);
  };
  const chooseStats = (on: boolean) => {
    includeStatsRef.current = on;
    setIncludeStats(on);
    setIncludeStatsState(on);
  };
  const forgetHistory = () => chooseParts(exportPartsRef.current.filter((part) => part !== 'history'));

  const doExport = async () => {
    if (!canEditExport()) return;
    const parts = [...exportPartsRef.current];
    const includeStats = includeStatsRef.current;
    if (!parts.length && !includeStats) return;
    working.current = true;
    exportGeneration.current++;
    // Consent belongs to this export, including when the system picker is cancelled.
    forgetHistory();
    setMessage(null);
    setStep({ kind: 'busy', task: 'export' });
    try {
      const res = await exportBackup({ ...exportOptions(includeStats), parts });
      if ('cancelled' in res) return;
      if (res.ok) {
        setLastAt(getLastBackupAt());
        const fileName = copy.exportDoneName(res.fileName);
        const omitted = res.omittedDownloadLinks;
        setMessage({
          tone: omitted ? 'warning' : 'success',
          text: copy.exportDone,
          body: omitted ? `${fileName}\n${copy.exportOmittedDownloads(omitted)}` : fileName,
        });
      } else {
        const body = res.partialFile ? copy.partialFile(res.partialFileName)
          : res.reason === 'empty' ? copy.exportEmpty : res.reason === 'transfers' ? copy.exportTransfersFailed
          : res.folder ? copy.exportFolderFailed : copy.exportPrepareFailed;
        setMessage({ tone: 'danger', text: copy.exportFailed, body });
      }
    } catch {
      setMessage({ tone: 'danger', text: copy.exportFailed, body: copy.exportRetry });
    } finally {
      exportGeneration.current++;
      working.current = false;
      setStep({ kind: 'idle' });
    }
  };

  const doPick = async () => {
    if (working.current) return;
    working.current = true;
    const generation = ++restoreGeneration.current;
    forgetHistory();
    setMessage(null);
    setStep({ kind: 'busy', task: 'pick' });
    try {
      const res = await pickBackup();
      if ('cancelled' in res) return setStep({ kind: 'idle' });
      if (!res.ok) {
        setStep({ kind: 'idle' });
        return setMessage({ tone: 'danger', text: copy.readFailed });
      }
      if (!res.result.ok) {
        setStep({ kind: 'idle' });
        return setMessage({ tone: 'danger', text: copy.readFailed, body: res.result.message });
      }
      const backup = res.result.backup;
      setStep({
        kind: 'preview', backup, encrypted: res.encrypted,
        parts: availableParts(backup).filter((part) => part !== 'history'), stats: false, confirming: false, generation,
      });
    } catch {
      setStep({ kind: 'idle' });
      setMessage({ tone: 'danger', text: copy.readFailed });
    } finally {
      working.current = false;
    }
  };

  const doRestore = async (backup: Backup, parts: BackupPart[], stats: boolean) => {
    if (working.current || (!parts.length && !stats)) return;
    working.current = true;
    const generation = ++restoreGeneration.current;
    startCompleted.current = null;
    setStep({ kind: 'busy', task: 'restore' });
    try {
      const result = await applyBackup(backup, new Set(restoreParts(backup, parts, stats)));
      const failedParts = parts.filter((part) => {
        if (part === 'torrents' || part === 'downloads' || part === 'history') return false;
        if (part === 'settings' && ((backup.settings !== null && !result.settingsApplied) || backup.settingsRejected)) return true;
        return PART_PREFS[part].some((key) => backup.rejectedPrefs?.includes(key) ||
          (backup.prefs[key] !== undefined && !result.prefsApplied.includes(key)));
      });
      setStep({ kind: 'done', result, startResult: null, parts, failedParts, generation });
    } catch {
      setStep({ kind: 'idle' });
      setMessage({ tone: 'danger', text: copy.restoreFailed, body: copy.restoreRetry });
    } finally {
      working.current = false;
    }
  };

  const changePreview = (st: Extract<Step, { kind: 'preview' }>, change: (current: typeof st) => typeof st) => {
    if (working.current || st.generation !== restoreGeneration.current) return;
    const generation = ++restoreGeneration.current;
    setStep((current) => current.kind === 'preview' && current.generation === st.generation
      ? { ...change(current), confirming: false, generation } : current);
  };

  const onRestore = (st: Extract<Step, { kind: 'preview' }>) => {
    if (working.current || st.generation !== restoreGeneration.current) return;
    const available = new Set(availableParts(st.backup));
    const parts = st.parts.filter((part) => available.has(part));
    const stats = st.stats && hasStats(st.backup);
    if (!parts.length && !stats) return;
    if (parts.includes('settings') && !st.confirming) {
      haptic('warn');
      return setStep({ ...st, parts, stats, confirming: true });
    }
    void doRestore(st.backup, parts, stats);
  };

  const exportPartRow = (part: BackupPart) => (
    <ListRow
      key={part}
      title={copy.parts[part]}
      subtitle={part === 'history' ? historyNote : undefined}
      accessory={<Toggle
        value={exportParts.includes(part)}
        accessibilityLabel={copy.parts[part]}
        disabled={step.kind === 'busy'}
        onValueChange={(on) => {
          if (!canEditExport()) return;
          const parts = exportPartsRef.current;
          chooseParts(on ? (parts.includes(part) ? parts : [...parts, part]) : parts.filter((p) => p !== part));
        }}
      />}
    />
  );

  const restorePartRow = (st: Extract<Step, { kind: 'preview' }>, part: BackupPart) => (
    <ListRow
      key={part}
      title={copy.parts[part]}
      subtitle={part === 'history' ? historyNote : part === 'feeds' ? copy.feedRulesNote
        : part === 'schedule' ? copy.scheduleNote : undefined}
      accessory={<Toggle
        value={st.parts.includes(part)}
        accessibilityLabel={copy.parts[part]}
        onValueChange={(on) => changePreview(st, (current) => ({
          ...current,
          parts: on ? (current.parts.includes(part) ? current.parts : [...current.parts, part]) : current.parts.filter((p) => p !== part),
        }))}
      />}
    />
  );

  const startAll = async (st: Extract<Step, { kind: 'done' }>, focus: number) => {
    const last = startCompleted.current?.generation === st.generation ? startCompleted.current.startResult : null;
    const targets = last?.pending ?? st.result;
    if (!focused.current || focus !== focusGeneration.current || st.generation !== restoreGeneration.current ||
        st.startResult !== last || startInFlight.current || !hasStartTargets(targets)) return;
    startInFlight.current = true;
    setStarting(true);
    try {
      const attempt = await startAdded(targets, maglevEngine);
      const startResult = {
        ...attempt,
        started: (last?.started ?? 0) + attempt.started,
        torrentsHeld: (last?.torrentsHeld ?? 0) + (attempt.torrentsHeld ?? 0),
        downloadsHeld: (last?.downloadsHeld ?? 0) + (attempt.downloadsHeld ?? 0),
        torrentsMissing: (last?.torrentsMissing ?? 0) + (attempt.torrentsMissing ?? 0),
        queuesMissing: (last?.queuesMissing ?? 0) + attempt.queuesMissing,
        downloadsMissing: (last?.downloadsMissing ?? 0) + attempt.downloadsMissing,
        individualResume: last?.individualResume || attempt.individualResume,
      };
      if (st.generation !== restoreGeneration.current) return;
      startCompleted.current = { generation: st.generation, startResult };
      if (focused.current) setStep((current) => current.kind === 'done' && current.generation === st.generation
        ? { ...current, startResult } : current);
    } catch {
      if (focused.current && st.generation === restoreGeneration.current) {
        setMessage({ tone: 'danger', text: copy.startFailed, body: copy.startRetry });
      }
    } finally {
      startInFlight.current = false;
      if (focused.current) setStarting(false);
    }
  };

  const closeDone = (st: Extract<Step, { kind: 'done' }>, focus: number) => {
    if (!focused.current || focus !== focusGeneration.current || st.generation !== restoreGeneration.current) return;
    restoreGeneration.current++;
    startCompleted.current = null;
    setStep({ kind: 'idle' });
  };

  return (
    <SettingsPage title={copy.title}>
      <Stack.Screen options={{ headerShown: false }} />
      {message ? <Banner tone={message.tone} title={message.text} body={message.body} onDismiss={() => setMessage(null)} /> : null}

      {step.kind === 'idle' || step.kind === 'busy' ? (
        <>
          <SectionHeader
            title={copy.exportPartsHeader}
            actionLabel={count ? copy.selectNone : copy.selectStandard}
            onAction={step.kind === 'busy' ? undefined : () => {
              if (!canEditExport()) return;
              const any = exportPartsRef.current.length > 0 || includeStatsRef.current;
              chooseParts(any ? [] : standardParts());
              chooseStats(false);
            }}
          />
          <Card>
            {PART_ORDER.filter((part) => part !== 'history').map(exportPartRow)}
            <ListRow
              title={copy.includeStats.restore}
              subtitle={copy.includeStats.note}
              accessory={<Toggle
                value={includeStats}
                accessibilityLabel={copy.includeStats.restore}
                disabled={step.kind === 'busy'}
                onValueChange={(on) => { if (canEditExport()) chooseStats(on); }}
              />}
            />
            {exportPartRow('history')}
          </Card>
          <Caption>{copy.fileAccess}</Caption>
          <FocusAnchor anchorKey={rowKey(copy.export.title)}>
            <Button label={copy.exportAction(count)} fullWidth disabled={step.kind === 'busy' || count === 0} onPress={doExport} />
          </FocusAnchor>
          <Card>
            <ListRow
              icon="download"
              title={copy.restore.title}
              subtitle={copy.restore.subtitle}
              onPress={step.kind === 'busy' ? undefined : doPick}
              disabled={step.kind === 'busy'}
            />
          </Card>
          <Caption>{lastAt ? copy.last(relativeTime(lastAt)) : copy.never}</Caption>
          <SectionHeader title="Automatic backups" actionLabel={copy.reviewHourly}
            onAction={contentsChanged && !changing && step.kind === 'idle' ? () => setReviewHourly(++reviewGeneration.current) : undefined} />
          <Card>
            <ListRow title="Backup folder and contents" value={schedule?.name}
              subtitle={schedule?.options ? copy.renewFolder : copy.chooseFolder}
              disabled={!schedule || changing || step.kind === 'busy' || (!schedule.options && !hasProposal)}
              onPress={() => void saveSchedule('folder')} />
            <ListRow title="Hourly backups" subtitle={schedule?.current ? 'Last saved ' + relativeTime(schedule.current.verifiedAt) : 'No automatic backup yet'}
              accessory={<Toggle accessibilityLabel="Hourly backups" value={!!schedule?.enabled}
                disabled={changing || step.kind === 'busy' || !schedule?.options} onValueChange={on => void saveSchedule(on)} />} />
          </Card>
          <Caption>Maglev keeps the first verified backup as a safeguard in its original folder. Later backups replace only the latest hourly copy.</Caption>
          {schedule?.safeguard ? <Caption>{`Safeguard saved ${relativeTime(schedule.safeguard.verifiedAt)}. Use Restore from backup and choose ${schedule.safeguard.fileName || 'the original backup'}${schedule.safeguard.folderName ? ' in ' + schedule.safeguard.folderName : ''}.`}</Caption> : null}
          <Caption>Android may delay backups until you’re online. Only this installation can open these encrypted copies. Restore before uninstalling or clearing app data. Export manually to move to another device.</Caption>
          {schedule?.options ? <Caption>{'Selected: ' + hourlyContents(schedule.options)}</Caption> : null}
          <Dialog visible={!!contentsChanged && !!reviewHourly} title={copy.confirmHourly} onClose={dismissReview}
            actions={<ButtonPair>
              <Button label={copy.applyHourly} fullWidth guardKey="applyHourly" onPress={() => void saveSchedule('contents')} />
              <Button label="Cancel" variant="secondary" fullWidth onPress={dismissReview} />
            </ButtonPair>}>
            <Text style={s.lead}>{hourlyContents(proposed)}</Text>
          </Dialog>
          {schedule?.retained ? <Caption>Maglev skipped cleanup. Check your backup folder for extra files. Keep your last working copy. Automatic backups can continue.</Caption> : null}
          {!schedule?.running && (schedule?.failed || schedule?.cleanup) ? <Caption tone="warning">Backup unfinished. Choose the same folder again to renew access. Keep the previous copy until the next backup succeeds.</Caption> : null}
          <Caption>{copy.secrets}</Caption>
          <Caption>{copy.notIncluded}</Caption>
        </>
      ) : null}

      {step.kind === 'preview' ? (
        <>
          <Text style={s.lead}>{previewSentence(previewCounts(step.backup))}</Text>
          <Caption>{copy.partsHeader}</Caption>
          <Caption>{step.encrypted ? copy.encryptedFileAccess : copy.fileAccess}</Caption>
          <Card>
            {PART_ORDER.filter((part) => part !== 'history' && availableParts(step.backup).includes(part)).map((part) => restorePartRow(step, part))}
            {hasStats(step.backup) ? (
              <ListRow
                title={copy.includeStats.restore}
                subtitle={copy.includeStats.restoreNote}
                accessory={
                  <Toggle
                    value={step.stats}
                    accessibilityLabel={copy.includeStats.restore}
                    onValueChange={(on) => changePreview(step, (current) => ({ ...current, stats: on }))}
                  />
                }
              />
            ) : null}
            {availableParts(step.backup).includes('history') ? restorePartRow(step, 'history') : null}
          </Card>
          {step.parts.includes('torrents') || step.parts.includes('downloads') ? <Caption>{copy.torrentsNote}</Caption> : null}
          {step.confirming ? (
            <Banner tone="warning" title={copy.settingsConfirm.title} body={copy.settingsConfirm.body} />
          ) : null}
          <ButtonPair>
            <Button
              label={step.confirming ? copy.settingsConfirm.action : copy.restoreAction}
              variant={step.confirming ? 'dangerFilled' : 'primary'}
              guardKey={step.confirming ? 'confirm' : undefined}
              fullWidth
              disabled={step.parts.length === 0 && !step.stats}
              onPress={() => onRestore(step)}
            />
            <Button label="Cancel" variant="secondary" fullWidth onPress={() => { if (working.current || step.generation !== restoreGeneration.current) return; restoreGeneration.current++; forgetHistory(); setStep({ kind: 'idle' }); }} />
          </ButtonPair>
        </>
      ) : null}

      {step.kind === 'busy' ? <Caption>{step.task === 'export' ? copy.preparing : step.task === 'pick' ? copy.opening : copy.restoring}</Caption> : null}

      {step.kind === 'done' ? <Done st={step} starting={starting} onStart={() => startAll(step, focusVersion)} onClose={() => closeDone(step, focusVersion)} /> : null}
    </SettingsPage>
  );
}

function Done({ st, starting, onStart, onClose }: { st: Extract<Step, { kind: 'done' }>; starting: boolean; onStart: () => void; onClose: () => void }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const r = st.result;
  const lines: string[] = [];
  const incomplete = r.historyFailed || r.historySkipped > 0 || r.statsFailed || r.torrentsFailed > 0 ||
    r.downloadsFailed > 0 || r.downloadsExpired > 0 || st.failedParts.length > 0;
  if (r.historyFailed) lines.push("Browsing history couldn't be fully restored. Some pages may already have been added.");
  else if (st.parts.includes('history')) {
    lines.push(`Browsing history: ${r.historyAdded} added.`);
    if (r.historySkipped) lines.push(`${r.historySkipped} skipped because the visit dates were invalid or more than 90 days ago.`);
  }
  if (r.statsFailed) lines.push("Stats couldn't be fully restored. Some data may already have been restored.");
  for (const part of st.failedParts) lines.push(`${copy.parts[part]} couldn't be fully restored.`);
  if (r.torrentsAdded + r.torrentsSkipped + r.torrentsFailed > 0) {
    lines.push(`Torrents: ${copy.added(r.torrentsAdded)}${r.torrentsSkipped ? `, ${copy.skipped(r.torrentsSkipped)}` : ''}${r.torrentsFailed ? `, ${copy.failed(r.torrentsFailed)}` : ''}.`);
  }
  if (r.downloadsAdded + r.downloadsSkipped + r.downloadsFailed > 0) {
    lines.push(`Downloads: ${copy.added(r.downloadsAdded)}${r.downloadsSkipped ? `, ${copy.skipped(r.downloadsSkipped)}` : ''}${r.downloadsFailed ? `, ${copy.failed(r.downloadsFailed)}` : ''}.`);
  }
  if (r.downloadsQueued > 0) lines.push(`${copy.queued(r.downloadsQueued)}.`);
  if (r.downloadsExpired > 0) lines.push(`${copy.expired(r.downloadsExpired)}.`);
  for (const service of r.debridSignIn) lines.push(`${copy.signInAgain(DEBRID_NAMES[service as DebridService] ?? service)}.`);
  for (const kind of r.secretsRemoved) lines.push(copy.secretRemoved[kind]);
  if (r.foldersUnavailable > 0) lines.push(copy.folderUnavailable);
  if (r.defaultFolderCount > 0) lines.push(`${copy.defaultFolder(r.defaultFolderCount)}.`);
  if (r.resetSortFolders.length > 0) {
    lines.push(copy.sortFoldersReset(r.resetSortFolders.map((id) => DEFAULT_SORT_FOLDERS[id])));
  }
  const retry = st.startResult?.pending;
  const addedAny = hasStartTargets(retry ?? r);
  const held = (st.startResult?.torrentsHeld ?? 0) + (st.startResult?.downloadsHeld ?? 0);
  const linkFailures = retry?.addedDownloads.length ?? 0;
  return (
    <>
      <Banner tone={incomplete ? 'warning' : 'success'} title={incomplete ? copy.incomplete : copy.doneTitle} />
      {lines.map((l) => (
        <Text key={l} style={s.lead}>
          {l}
        </Text>
      ))}
      {r.debridSignIn.length > 0 ? <Button label={copy.openDebrid} variant="secondary" onPress={() => router.push('/settings/debrid')} /> : null}
      <Caption>{copy.restartNote}</Caption>
      {st.startResult !== null ? <Caption>{copy.started(st.startResult.started)}</Caption> : null}
      {st.startResult && (st.startResult.torrentsNotStarted + st.startResult.torrentsMissing) > 0
        ? <Caption>{copy.restoredTorrentsNotStarted(st.startResult.torrentsNotStarted + st.startResult.torrentsMissing)}</Caption> : null}
      {held > 0 ? <Caption>{copy.held(held)}</Caption> : null}
      {linkFailures > 0 ? <Caption>{copy.linkFailures(linkFailures)}</Caption> : null}
      {st.startResult?.individualResume ? <Caption>{copy.individualResume}</Caption> : null}
      {!!st.startResult?.downloadsMissing ? <Caption>{copy.downloadsMissing(st.startResult.downloadsMissing)}</Caption> : null}
      {!!st.startResult?.queuesMissing ? <Caption>{copy.queuesMissing(st.startResult.queuesMissing)}</Caption> : null}
      {retry && retry.addedQueueIds.length > 0 ? <Caption>{copy.queuesFailed(retry.addedQueueIds.length)}</Caption> : null}
      {st.startResult === null && !addedAny && r.torrentsAdded > 0 ? <Caption>{copy.restoredTorrentsNotStarted(r.torrentsAdded)}</Caption> : null}
      {addedAny ? (
        <ButtonPair>
          <Button label={st.startResult ? 'Try again' : copy.startAll} fullWidth disabled={starting} onPress={onStart} />
          <Button label={copy.done} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      ) : <Button label={copy.done} fullWidth onPress={onClose} />}
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    lead: { ...type.body, color: c.text, paddingHorizontal: spacing.xs },
  });
