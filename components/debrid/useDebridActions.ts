import { removalTarget, type RemovalOutcome } from '../../utils/transferRemoval';
import { useCallback, useMemo } from 'react';
import { useRouter } from 'expo-router';
import { maglevEngine, type DebridService, type EngineResult } from 'maglev-engine';
import { useEngineActions } from '../../context/EngineContext';
import { debridDetailCopy, debridFailText, debridRowCopy, type DebridRowActionKind } from '../../utils/debridCopy';
import { SHARE_FAILED_TEXT, OPEN_FOLDER_FAILED_TEXT } from '../../utils/downloadCopy';
import { openWithHelp } from '../../utils/openFile';
import { debridFolderChild, type DebridRow } from '../transfers/model';

export interface DebridActions {
  /** Runs one of a row's actions. Remove is the screen's own step (it asks first), so it is not here. */
  run: (row: DebridRow, kind: DebridRowActionKind) => Promise<boolean>;
  /** Pauses or resumes every unfinished link download of the job. The service itself is never paused. */
  setPaused: (row: DebridRow, paused: boolean) => Promise<boolean>;
  /**
   * Removes the row. A job that is still going is cancelled (Maglev takes its own copy off the service and drops the
   * unfinished files); one that is over just leaves the list. Finished files stay on the phone unless `deleteFiles`.
   */
  remove: (row: DebridRow, deleteFiles: boolean) => Promise<boolean>;
  removeWithOutcome: (row: DebridRow, deleteFiles: boolean) => Promise<RemovalOutcome>;
  /** "Clear finished": finished jobs leave the list, their files stay. */
  clearFinished: (rows: readonly DebridRow[]) => Promise<void>;
  /** Copies nothing itself: answers the magnet link of a job, or null. */
  magnet: (jobId: string) => Promise<string | null>;
  openJob: (id: string) => void;
}

/** The handlers behind a debrid row, shared by the Transfers list and the detail screen. */
export function useDebridActions(): DebridActions {
  const router = useRouter();
  const { showNotice, pauseDownload, resumeDownload, removeTransfer } = useEngineActions();

  const fail = useCallback(
    (res: EngineResult<unknown>, service: DebridService) => {
      if (!res.ok) showNotice({ message: debridFailText(res.code, service) });
      return res.ok;
    },
    [showNotice],
  );

  const setPaused = useCallback(
    async (row: DebridRow, paused: boolean) => {
      const open = row.children.filter((d) => d.state !== 'finished');
      // A job still on the service has no file to pause: nothing happened, so no "Paused" notice.
      if (open.length === 0) return false;
      const results = await Promise.all(open.map((d) => (paused ? pauseDownload(d.id) : resumeDownload(d.id)).catch(() => false)));
      return results.every(Boolean);
    },
    [pauseDownload, resumeDownload],
  );

  // Open folder: the folder of the job's finished files, for one file as for several.
  const openFolder = useCallback(
    async (row: DebridRow) => {
      const saved = debridFolderChild(row.children);
      if (!saved) {
        showNotice({ message: OPEN_FOLDER_FAILED_TEXT });
        return false;
      }
      const res = await maglevEngine.openDownloadFolder(saved.id);
      if (!res.ok) showNotice({ message: OPEN_FOLDER_FAILED_TEXT });
      return res.ok;
    },
    [showNotice],
  );

  const openFiles = useCallback(
    async (row: DebridRow, share: boolean) => {
      const done = row.children.filter((d) => d.state === 'finished' && !d.fileMissing);
      if (done.length === 0) {
        // The files were deleted outside Maglev: a file's own page says so and offers Download again.
        const gone = row.children.find((d) => d.state === 'finished' && d.fileMissing);
        if (!gone) return false;
        router.push({ pathname: '/download/[id]', params: { id: gone.id } });
        return true;
      }
      // One file opens or shares itself; several open their folder.
      if (done.length === 1 && !share) {
        const id = done[0].id;
        return openWithHelp(() => maglevEngine.openDownload(id), { showNotice, showFolder: () => maglevEngine.openDownloadFolder(id) });
      }
      if (done.length > 1) return openFolder(row);
      const res = await maglevEngine.shareDownload(done[0].id);
      if (!res.ok) {
        showNotice({ message: SHARE_FAILED_TEXT });
      }
      return res.ok;
    },
    [openFolder, showNotice, router],
  );

  const run = useCallback(
    async (row: DebridRow, kind: DebridRowActionKind) => {
      const id = row.job.id;
      switch (kind) {
        case 'fetch':
          return fail(await maglevEngine.debridJobAction(id, 'fetch'), row.job.service);
        case 'retry':
          return fail(await maglevEngine.debridJobAction(id, 'retry'), row.job.service);
        case 'resend':
          return fail(await maglevEngine.debridJobAction(id, 'resend'), row.job.service);
        case 'maglev': {
          const res = await maglevEngine.debridToTorrent(id);
          const stays = row.job.onService && !row.job.addedByMaglev;
          if (fail(res, row.job.service)) showNotice({ message: stays ? debridDetailCopy.handedMayStay(row.job.service) : debridDetailCopy.handedToMaglev });
          return res.ok;
        }
        case 'downloadAll':
          return fail(await maglevEngine.debridChooseFiles(id, 'all'), row.job.service);
        case 'chooseFiles':
          router.push({ pathname: '/debrid/[id]', params: { id } });
          return true;
        case 'signIn':
        case 'disconnect':
          router.push('/settings/debrid');
          return true;
        case 'pause':
          return setPaused(row, true);
        case 'resume':
          return setPaused(row, false);
        case 'open':
          return openFiles(row, false);
        case 'openFolder':
          return openFolder(row);
        case 'share':
          return openFiles(row, true);
        case 'remove':
          return false;
      }
    },
    [fail, router, setPaused, openFiles, openFolder, showNotice],
  );

  const removeWithOutcome = useCallback(
    async (row: DebridRow, deleteFiles: boolean): Promise<RemovalOutcome> => {
      const over = row.job.phase === 'done';
      const drop = (finishedWhileCancelling: readonly string[] = []) => Promise.all(row.children
        .filter((d) => over || d.state === 'finished' || finishedWhileCancelling.includes(d.id))
        .map((d) => removeTransfer(removalTarget('download', d), deleteFiles)));
      // A finished job leaves after its children, so an interrupted action cannot leave files tied to a missing job.
      const first = over ? await drop() : [];
      const childInstances: Record<string, string> = {};
      if (!over) {
        for (const child of row.children) {
          if (!child.transferInstance) {
            showNotice({ message: debridRowCopy.removeChanged, error: true });
            return 'failed';
          }
          childInstances[child.id] = child.transferInstance;
        }
      }
      const res = await maglevEngine.debridJobAction(row.job.id, over ? 'forget' : 'cancel', over ? undefined : childInstances);
      if (!res.ok && row.job.waitingForAnswer) {
        showNotice({ message: debridRowCopy.waitingForAnswerNotice(row.job.service) });
        return 'failed';
      }
      if (!res.ok) {
        if (first.some((result) => result === 'partial' || result === 'unconfirmed')) {
          showNotice({ message: debridRowCopy.removeJobStayedUnconfirmed, error: true });
        } else if (first.includes('removed')) {
          showNotice({ message: debridRowCopy.removeJobStayed, error: true });
        } else if (res.code === 'STALE_TRANSFER') {
          showNotice({ message: debridRowCopy.removeChanged, error: true });
        } else fail(res, row.job.service);
        return 'failed';
      }
      const results = over ? first : await drop(res.finishedChildren);
      return res.childrenUnconfirmed || results.some((result) => result !== 'removed') ? 'partial' : 'removed';
    },
    [fail, removeTransfer, showNotice],
  );

  const remove = useCallback(async (row: DebridRow, deleteFiles: boolean) => {
    const result = await removeWithOutcome(row, deleteFiles);
    if (result === 'partial') showNotice({ message: debridRowCopy.removePartial, error: true });
    return result !== 'failed';
  }, [removeWithOutcome, showNotice]);

  const clearFinished = useCallback(
    async (rows: readonly DebridRow[]) => {
      await Promise.all(rows.map((r) => remove(r, false)));
    },
    [remove],
  );

  const magnet = useCallback(async (jobId: string) => {
    const res = await maglevEngine.debridJobAction(jobId, 'magnet');
    return res.ok && res.magnet ? res.magnet : null;
  }, []);

  const openJob = useCallback((id: string) => router.push({ pathname: '/debrid/[id]', params: { id } }), [router]);

  return useMemo(() => ({ run, setPaused, remove, removeWithOutcome, clearFinished, magnet, openJob }), [run, setPaused, remove, removeWithOutcome, clearFinished, magnet, openJob]);
}
