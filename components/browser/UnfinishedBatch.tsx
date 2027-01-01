import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { maglevEngine, sanitizeFileName, type FoundItem } from 'maglev-engine';
import { useEngineActions, useEngineNotice } from '../../context/EngineContext';
import { foundTray, notices, quickShareCopy } from '../../constants/copy';
import { commonCopy } from '../../constants/commonCopy.ts';
import { notInEngine, type SavedBatch } from '../../utils/browser/batchJournal';
import { batchJournal } from '../../utils/browser/batchStore';
import { ALLOW_DEVICE_LABEL, ALLOW_DEVICE_QUESTION, allowDeviceText, PERMISSION_TEXT } from '../../utils/downloadCopy';
import { onOverlaysChanged, overlayUp } from '../../utils/lastPressed';
import { downloadHeaders } from './FoundDownload';
import { runAllowingDevice, type LocalDevice } from './foundBatch';
import { startBatchFile, type BatchPlan } from './startBatch';

/** Long enough to read and tap. */
const ASK_MS = 12000;
/** The engine's list can fail while the app starts. Without it nobody knows what is missing, so the notes then stay for the next start. */
const LIST_TRIES = 3;
const LIST_AGAIN_MS = 3000;

const onAppState = (changed: () => void) => {
  const sub = AppState.addEventListener('change', changed);
  return () => sub.remove();
};
const inFront = () => AppState.currentState === 'active';

/** Files that go in with one plan. `resumes` is the earlier batch they are left from. */
interface Part {
  plan: BatchPlan;
  items: FoundItem[];
  resumes?: string;
}

/** After a restart: says how many files of a batch were not added yet, and adds them on a tap. */
export function UnfinishedBatch() {
  const { showNotice, probeUrl, startDownload } = useEngineActions();
  const { notice } = useEngineNotice();
  const router = useRouter();
  const covered = useSyncExternalStore(onOverlaysChanged, overlayUp);
  const active = useSyncExternalStore(onAppState, inFront);
  const [left, setLeft] = useState<readonly SavedBatch[]>([]);

  useEffect(() => {
    const batches = batchJournal.earlier();
    if (batches.length === 0) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async (tries: number) => {
      const list = await maglevEngine.listTorrents().catch(() => null);
      if (!on) return;
      if (!list?.ok || !list.downloads) {
        if (tries > 1) timer = setTimeout(() => void look(tries - 1), LIST_AGAIN_MS);
        return;
      }
      const missing = notInEngine(batches, new Set(list.downloads.flatMap((d) => d.origin ?? [])));
      batchJournal.forgetEarlier(missing);
      setLeft(missing);
    };
    void look(LIST_TRIES);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, []);

  const run = async (parts: readonly Part[], allowed: readonly string[] = []) => {
    // Every note is replaced before the first file goes in.
    const open = parts.map((part) => ({ ...part, journal: batchJournal.begin(part.items, part.plan, false, part.resumes) }));
    // What is left has no addresses (a private tab): the question told how many there were.
    batchJournal.forgetEarlier();
    let added = 0, duplicate = 0, failed = 0;
    let device: LocalDevice | null = null;
    let folderRefused = false;
    const again: Part[] = [];
    const over: (() => void)[] = [];
    for (const { plan, items, journal } of open) {
      const r = await runAllowingDevice(items, allowed, async (item, allowLan) => {
        const res = await startBatchFile({ headersFor: downloadHeaders, probeUrl, startDownload }, plan, item, allowLan, sanitizeFileName);
        if (res.ok || res.code === 'DUPLICATE') journal.added(item, !res.ok);
        return res;
      });
      added += r.added;
      duplicate += r.duplicate;
      failed += r.failed.length;
      device ??= r.deviceToAllow;
      if (r.failed.length > 0) again.push({ plan, items: r.failed });
      // A folder that can't be written now refuses a Retry too, so these stay written down for the next start.
      if (r.folderRefused) folderRefused = true;
      else over.push(journal.end);
    }
    const ask = device;
    const done = notices.browser.batchDone(added, duplicate, failed, parts.every((b) => b.plan.queued), ask && !folderRefused ? ALLOW_DEVICE_QUESTION : undefined);
    // An error is never dropped for another notice.
    if (failed === 0) showNotice({ message: done }, 5000);
    else if (folderRefused) showNotice({ message: [done, PERMISSION_TEXT].join(' '), error: true, actionLabel: quickShareCopy.video.openStorage, onAction: () => router.push('/settings/storage') }, ASK_MS);
    else if (ask) showNotice({ message: [done, allowDeviceText(ask.name)].join(' '), error: true, actionLabel: ALLOW_DEVICE_LABEL, onAction: () => void run(again, [...allowed, ask.address]) }, ASK_MS);
    else showNotice({ message: done, error: true, actionLabel: commonCopy.actions.retry, onAction: () => void run(again, allowed) }, 8000);
    over.forEach((end) => end());
  };

  // The question on its way or on screen. `whole`: nothing has covered it so far, so it could be read.
  const question = useRef<{ shown: boolean; whole: boolean } | null>(null);
  const count = left.reduce((n, b) => n + b.left, 0);
  const text = notices.browser.batchUnfinished(count);
  useEffect(() => {
    if (count === 0) return;
    const q = question.current;
    const free = active && !covered;
    if (q && notice?.message === text) {
      q.shown = true;
      if (!free) q.whole = false;
      return;
    }
    if (q && !q.shown) return;
    if (notice) {
      // Another notice took its place before its time was over.
      if (q) q.whole = false;
      return;
    }
    question.current = null;
    if (q?.whole && free) {
      // It had its time, or was swiped away: that is an answer.
      batchJournal.forgetEarlier();
      setLeft([]);
      return;
    }
    // A sheet covers notices, and Android may be showing another app. Until the question can be read, the notes stay.
    if (!free) return;
    question.current = { shown: false, whole: true };
    const parts = left.flatMap((b) => (b.plan && b.items?.length ? [{ plan: b.plan, items: b.items, resumes: b.id }] : []));
    showNotice(
      {
        message: text,
        // A private tab's files have no address here, so there is nothing to add: only the number is told.
        ...(parts.length > 0
          ? {
              actionLabel: foundTray.addMissing(count),
              onAction: () => {
                question.current = null;
                setLeft([]);
                void run(parts);
              },
            }
          : {}),
      },
      ASK_MS,
    );
    // `run` and the actions only matter at the moment the question is asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, notice, covered, active]);
  return null;
}
