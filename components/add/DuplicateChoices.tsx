import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { maglevEngine, type DownloadConflict, type DownloadOptions } from 'maglev-engine';
import { haptic } from '../../constants/haptics';
import { spacing } from '../../constants/theme';
import { commonCopy } from '../../constants/commonCopy';
import { decisionCopy } from '../../constants/decisionCopy';
import { addFlowCopy, empty, notices } from '../../constants/copy';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { inLanguageOf } from '../../utils/i18n/defineCopy';
import { choiceRows, choices, lookupRecovery, pendingConflict, type DuplicateChoice } from '../../utils/downloadDuplicate';
import { Banner, Button, ButtonPair } from '../ui';
import { addCopy } from '../../constants/addCopy';

/** A check this slow says so and dims the buttons. Most answers are in sooner, and a change with every letter only distracts. */
const SLOW_CHECK_MS = 300;

/**
 * A new name or folder asks again. The last answer for the same link stays on screen meanwhile, so no button moves, but
 * `checking` is true at once and there is no plan: whatever draws the answer holds everything except Cancel, and dims it
 * once the check is `slow`.
 * A sheet that stays mounted passes whether it is `open`: closing it forgets the answer.
 */
export function useDownloadConflict(url: string, name: string, target: DownloadOptions, mime?: string | null, open = true) {
  const { restartEngine } = useEngineActions();
  const { removingDl } = useEngineState();
  const [revision, setRevision] = useState(0);
  const { folder, category, sort } = target;
  const request = useMemo(() => ({ url, revision, options: { name, folder, category, sort, duplicateMime: mime } }),
    [url, name, folder, category, sort, mime, revision, removingDl]);
  const [answer, setAnswer] = useState<{ request: typeof request; hit: DownloadConflict | null; plan?: string; error?: unknown }>();
  useEffect(() => {
    if (!url) return;
    let live = true;
    const timer = setTimeout(() => {
      void maglevEngine.downloadConflict(url, request.options).then(res => {
        if (live) setAnswer(res.ok && res.plan
          ? { request, hit: res.conflict, plan: res.plan }
          : { request, hit: null, error: res });
      }).catch(error => {
        if (live) setAnswer({ request, hit: null, error });
      });
    }, 100);
    return () => { live = false; clearTimeout(timer); };
  }, [request, url]);
  useEffect(() => { if (!open) setAnswer(undefined); }, [open]);
  const current = answer?.request === request ? answer : null;
  const kept = url && answer?.request.url === url ? answer : null;
  // Undo restores the row immediately. A successful removal may finish without
  // another state update, so re-probe only while the engine reports a hidden row.
  const waiting = pendingConflict(current?.hit, removingDl);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setRevision(v => v + 1), 400);
    return () => clearTimeout(timer);
  }, [waiting]);
  const recovery = useMemo(() => {
    const recheck = () => setRevision(v => v + 1);
    return kept && !kept.plan ? lookupRecovery(kept.error, restartEngine, recheck) : null;
  }, [kept, restartEngine]);
  const checking = !!url && (!current || waiting);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!checking) return;
    const timer = setTimeout(() => setSlow(true), SLOW_CHECK_MS);
    return () => { clearTimeout(timer); setSlow(false); };
    // Each letter starts the wait again. Asking again by itself (revision) does not, or the buttons would blink.
  }, [checking, url, name, folder, category, sort]);
  const hit = pendingConflict(kept?.hit, removingDl) ? null : kept?.hit ?? null;
  return { hit, checking, slow, plan: current?.plan, recovery, request, recheck: () => setRevision(v => v + 1) };
}

/** A failed restart keeps its explicit action available. Never retry an add from this prompt. */
export function LookupRecovery({ recovery, reason, checking = false, slow = false, onCancel }: {
  recovery: ReturnType<typeof lookupRecovery>;
  /** Why the downloader stopped, when the engine said. */
  reason?: string;
  checking?: boolean;
  slow?: boolean;
  onCancel?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    if (!recovery.stopped) return recovery.onPress();
    setBusy(true);
    setFailed(await recovery.onPress() === false);
    setBusy(false);
  };
  const retryButton = <Button label={recovery.label} fullWidth loading={busy} disabled={slow} held={checking} onPress={() => void retry()} />;
  return (
    <View style={{ gap: spacing.sm }}>
      {recovery.stopped
        ? <Banner tone="danger" title={empty.engineStopped.title} body={failed ? empty.engineStopped.noReason : reason} />
        : <Banner tone="danger" title={notices.inline.transfersNotChecked} />}
      {onCancel ? (
        <ButtonPair>
          {retryButton}
          <Button label={commonCopy.actions.cancel} variant="secondary" fullWidth onPress={onCancel} />
        </ButtonPair>
      ) : retryButton}
    </View>
  );
}

/** Retry the probe only while the screen that requested the restart is still open. */
export function StoppedProbe({ error, retry, reason, onCancel }: { error: unknown; retry: () => void; reason?: string; onCancel?: () => void }) {
  const { restartEngine } = useEngineActions();
  const live = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  return <LookupRecovery recovery={lookupRecovery(error, restartEngine, () => { if (live.current) retry(); })} reason={reason} onCancel={onCancel} />;
}

const labels: Readonly<Record<DuplicateChoice, string>> = addCopy.duplicateActions;
/** What went wrong, in the language of the question it shows in. */
const say = <T,>(words: T): T => inLanguageOf('addFlow.replace', words);

type Props = {
  hit: DownloadConflict;
  plan?: string;
  request: ReturnType<typeof useDownloadConflict>['request'];
  headers: () => Promise<DownloadOptions>;
  blocked: boolean;
  /** This is the last answer, for a name or folder that has changed since. Only Cancel works. */
  checking: boolean;
  /** The check takes long enough to show. */
  slow: boolean;
  unverified?: boolean;
  onStart: (decision: DownloadOptions) => void;
  onView: (id: string) => void;
  onCancel: () => void;
  onRecheck: () => void;
};

/** No mutation is sent until a choice. A failed comparison never becomes an automatic restart. */
export function DuplicateChoices({ hit, plan, request, headers, blocked, checking, slow, unverified, onStart, onView, onCancel, onRecheck }: Props) {
  const [step, setStep] = useState<'ask' | 'confirm' | 'mismatch'>('ask');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const available = choices(hit);
  const act = async (choice: DuplicateChoice) => {
    if (running.current || (checking && choice !== 'cancel') || !available.includes(choice)) return;
    setError('');
    if (choice === 'cancel') return onCancel();
    if (choice === 'transfer' && hit.id) return onView(hit.id);
    if (choice === 'keep') return onStart({ duplicateAction: 'keep' });
    if (choice === 'replace') {
      if (step !== 'confirm') {
        haptic('warn');
        return setStep('confirm');
      }
      return onStart({ duplicateAction: 'replace', duplicateTicket: hit.ticket });
    }
    running.current = true;
    setBusy(true);
    try {
      if (choice === 'open') {
        const res = hit.id ? await maglevEngine.openDownload(hit.id)
          : await maglevEngine.downloadConflict(request.url, { ...request.options, openTicket: hit.ticket });
        if (!live.current) return;
        if (res.ok) onCancel();
        else if (res.code === 'INVALID_STATE' || res.code === 'NOT_FOUND') onRecheck();
        else if (hit.id) onView(hit.id);
        else setError(addCopy.duplicateOpenFailed);
        return;
      }
      if (choice !== 'update' || !hit.id) return;
      const extra = await headers();
      if (!live.current) return;
      const res = await maglevEngine.refreshDownloadUrl(hit.id, request.url, {
        ...request.options, ...extra, duplicateTicket: hit.ticket, duplicatePlan: plan,
      });
      if (!live.current) return;
      if (res.ok) onView(hit.id);
      else if (res.code === 'FILE_CHANGED') setStep('mismatch');
      else if (res.code === 'INVALID_STATE' || res.code === 'NOT_FOUND') onRecheck();
      else setError(addCopy.duplicateResumeFailed);
    } catch {
      if (live.current) setError(addCopy.duplicateActionFailed);
    } finally {
      running.current = false;
      if (live.current) setBusy(false);
    }
  };
  const finished = hit.state === 'finished' || hit.state === 'file';
  const title = finished ? addCopy.fileExists : addCopy.alreadyTransfers;
  const { above, main } = choiceRows(hit);
  const choiceButton = (c: DuplicateChoice, variant: 'primary' | 'secondary') => (
    <Button key={c} fullWidth label={labels[c]} variant={variant}
      held={checking && c !== 'cancel'} disabled={busy || (slow && c !== 'cancel') || (blocked && (c === 'keep' || c === 'replace'))}
      loading={busy && (c === 'update' || c === 'open')} onPress={() => void act(c)} />
  );
  return (
    <View style={{ gap: spacing.sm }}>
      {error ? <Banner tone="danger" title={say(addFlowCopy.duplicate).actionFailed} body={say(error)} /> : null}
      {step === 'ask' ? (
        <>
          <Banner tone="info" title={title} body={unverified ? addCopy.networkDuplicate
            : addCopy.duplicateNameBody({ name: hit.name || request.options.name })} />
          {above.map(c => choiceButton(c, 'secondary'))}
          <ButtonPair>
            {choiceButton(main, 'primary')}
            {choiceButton('cancel', 'secondary')}
          </ButtonPair>
        </>
      ) : (
        <>
          <Banner tone="danger" title={step === 'mismatch' ? addCopy.verifyDuplicate : addFlowCopy.duplicate.replace}
            body={step === 'mismatch' ? addCopy.progressUnchanged
              : addCopy.replaceBody({ name: hit.name || request.options.name })} />
          {available.includes('replace') ? (
            <ButtonPair>
              <Button label={step === 'mismatch' ? addCopy.startOver : addCopy.replace} fullWidth guardKey={step}
                variant="dangerFilled" disabled={blocked || slow} held={checking} onPress={() => void act('replace')} />
              <Button label={step === 'mismatch' ? addCopy.keepOldLink : decisionCopy.cancel.duplicate} fullWidth variant="secondary" onPress={() => setStep('ask')} />
            </ButtonPair>
          ) : <Button label={addCopy.keepOldLink} fullWidth variant="secondary" onPress={() => setStep('ask')} />}
        </>
      )}
    </View>
  );
}

/** An expired URL can still identify a local transfer. Leave Retry and Back on the error screen. */
export function ExistingAfterError({ url, name, target, onView }: {
  url: string;
  name: string;
  target: DownloadOptions;
  onView: (id: string) => void;
}) {
  const { hit, checking, slow, request, recheck } = useDownloadConflict(url, name, target);
  const [failed, setFailed] = useState(false);
  if (!hit || hit.state === 'staging') return null;
  const open = hit.state === 'finished' || hit.state === 'file';
  const view = async () => {
    if (!open && hit.id) return onView(hit.id);
    const res = hit.id ? await maglevEngine.openDownload(hit.id)
      : await maglevEngine.downloadConflict(url, { ...request.options, openTicket: hit.ticket });
    if (res.ok) return;
    if (hit.id) return onView(hit.id);
    setFailed(true);
    recheck();
  };
  return (
    <View style={{ gap: spacing.sm }}>
      <Banner tone="info" title={open ? addCopy.fileExists : addCopy.alreadyTransfers} body={hit.name} />
      {failed ? <Banner tone="danger" title={say(notices.inline).openFileFailed} /> : null}
      <Button fullWidth variant="secondary" label={open ? labels.open : labels.transfer} disabled={slow} held={checking} onPress={() => void view()} />
    </View>
  );
}
