import { periodic, syncPeriodic, type Schedule } from '../../utils/backup/periodic';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { maglevEngine } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Banner, Button, ButtonPair, ListRow, SectionHeader, Toggle } from '../../components/ui';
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
  | { kind: 'preview'; backup: Backup; parts: BackupPart[]; stats: boolean; confirming: boolean; generation: number }
  | { kind: 'done'; result: RestoreResult; startResult: StartAddedResult | null; parts: BackupPart[]; failedParts: BackupPart[]; generation: number };

const PART_ORDER = BACKUP_PARTS;
const standardParts = () => PART_ORDER.filter((part) => part !== 'history');
const historyNote = 'Normal browsing history includes sites and page paths, visit times and counts, but no page titles. Anyone with the file can read them.';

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
  const saveSchedule = async (enabled: boolean, choose = false) => {
    setChanging(true);
    try {
      const parts = exportParts.filter(part => part !== 'history');
      const folder = choose ? await maglevEngine.pickFolder() : undefined;
      if (folder && 'cancelled' in folder) return;
      if (folder && !folder.permissionPersisted) throw new Error();
      const next = await periodic('configure', {
        enabled,
        ...(folder && { folder: folder.uri, name: folder.displayName, options: { parts, includeStats } }),
      });
      setSchedule(next);
      await syncPeriodic(next);
    } catch {
      setMessage({ tone: 'danger', text: 'Couldn’t set up automatic backups', body: 'Choose a writable folder and allow background work.' });
    } finally {
      setChanging(false);
    }
  };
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
  useFocusEffect(useCallback(() => {
    void periodic('load').then(setSchedule).catch(() => {});
    focused.current = true;
    setFocusVersion(++focusGeneration.current);
    setStarting(startInFlight.current);
    const completed = startCompleted.current;
    if (completed) setStep((current) => current.kind === 'done' && current.generation === completed.generation
      ? { ...current, startResult: completed.startResult } : current);
    return () => { focused.current = false; focusGeneration.current++; };
  }, []));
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
        const body = res.partialFile ? `A partial file${res.partialFileName ? ` (${res.partialFileName})` : ''} may remain in the chosen folder. It may contain readable data; remove it if you do not want to keep it.`
          : res.reason === 'empty' ? copy.exportEmpty : res.reason === 'transfers' ? copy.exportTransfersFailed
          : res.folder ? "Couldn't write to that folder. Pick another folder or try again." : "Couldn't prepare the selected data. Try again.";
        setMessage({ tone: 'danger', text: copy.exportFailed, body });
      }
    } catch {
      setMessage({ tone: 'danger', text: copy.exportFailed, body: 'Try again and check the selected data and folder.' });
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
        return setMessage({ tone: 'danger', text: res.result.message });
      }
      const backup = res.result.backup;
      setStep({ kind: 'preview', backup, parts: availableParts(backup).filter((part) => part !== 'history'), stats: false, confirming: false, generation });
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
      setMessage({ tone: 'danger', text: copy.restoreFailed, body: 'Some selected data may already have been restored. Check it before trying again.' });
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
    if (parts.includes('settings') && !st.confirming) return setStep({ ...st, parts, stats, confirming: true });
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
        setMessage({ tone: 'danger', text: "Couldn't start all downloads", body: 'Some may already have started. Check them before trying again.' });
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
          <SectionHeader title="Automatic backups" />
          <Card>
            <ListRow title="Backup folder and contents" value={schedule?.name}
              subtitle="Choose a folder to save the selection above, excluding browsing history."
              disabled={changing || step.kind === 'busy' || (!includeStats && !exportParts.some(p => p !== 'history'))}
              onPress={() => void saveSchedule(!!schedule?.enabled, true)} />
            <ListRow title="Hourly backups" subtitle={schedule?.current ? 'Last saved ' + relativeTime(schedule.current.verifiedAt) : 'No automatic backup yet'}
              accessory={<Toggle accessibilityLabel="Hourly backups" value={!!schedule?.enabled}
                disabled={changing || !schedule?.options} onValueChange={on => void saveSchedule(on)} />} />
          </Card>
          <Caption>Android may delay backups until you’re online. Restore encrypted copies here before uninstalling or clearing app data. Export manually to move to another device.</Caption>
          {schedule?.options ? <Caption>{'Selected: ' + [...schedule.options.parts.map(part => copy.parts[part]), ...(schedule.options.includeStats ? [copy.includeStats.restore] : [])].join(', ')}</Caption> : null}
          {schedule?.retained ? <Caption>Maglev left an unfinished or changed file in your folder. Keep your last working copy. Automatic backups can continue.</Caption> : null}
          {schedule?.failed || schedule?.cleanup ? <Caption>Backup unfinished. Choose the same folder again to renew access. Keep the previous copy until the next backup succeeds.</Caption> : null}
          <Caption>{copy.secrets}</Caption>
          <Caption>{copy.notIncluded}</Caption>
        </>
      ) : null}

      {step.kind === 'preview' ? (
        <>
          <Text style={s.lead}>{previewSentence(previewCounts(step.backup))}</Text>
          <Caption>{copy.partsHeader}</Caption>
          <Caption>{copy.fileAccess}</Caption>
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
      <Banner tone={incomplete ? 'warning' : 'success'} title={incomplete ? 'Restore incomplete' : copy.doneTitle} />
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
      {held > 0 ? <Caption>{`Waiting for space at Start all: ${held}.`}</Caption> : null}
      {linkFailures > 0 ? <Caption>{`Downloads that couldn’t start: ${linkFailures}.`}</Caption> : null}
      {st.startResult?.individualResume ? <Caption>Check restored downloads in Transfers. Resume them individually if needed.</Caption> : null}
      {!!st.startResult?.downloadsMissing ? <Caption>{`Downloads no longer available: ${st.startResult.downloadsMissing}.`}</Caption> : null}
      {!!st.startResult?.queuesMissing ? <Caption>{`Queues no longer available: ${st.startResult.queuesMissing}.`}</Caption> : null}
      {retry && retry.addedQueueIds.length > 0 ? <Caption>{`Queues that couldn’t start: ${retry.addedQueueIds.length}.`}</Caption> : null}
      {st.startResult === null && !addedAny && r.torrentsAdded > 0 ? <Caption>{copy.restoredTorrentsNotStarted(r.torrentsAdded)}</Caption> : null}
      <ButtonPair>
        {addedAny ? <Button label={st.startResult ? 'Try again' : copy.startAll} fullWidth disabled={starting} onPress={onStart} /> : null}
        <Button label={copy.done} variant="secondary" fullWidth onPress={onClose} />
      </ButtonPair>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    lead: { ...type.body, color: c.text, paddingHorizontal: spacing.xs },
  });
