/**
 * Stats runtime: opens the database once, feeds engine snapshots to the recorder,
 * and offers the store to the Stats screen and to backup. Never throws into callers.
 */
import type { DownloadSnapshot, Snapshot } from '../../modules/maglev-engine/src/MaglevEngine.types.ts';
import { openStatsDb } from './db.ts';
import { getStatsPrefs } from './prefs.ts';
import { createRecorder, toItems, type LiveCounts } from './recorder.ts';
import { originTags } from './sourceStore.ts';
import { AppState } from 'react-native';
import { attachBlockerStore } from './blocker.ts';
import { rememberSnapshots } from './derive.ts';
import { createStatsStore, type StatsStore } from './store.ts';

let storePromise: Promise<StatsStore> | null = null;
let recorder: ReturnType<typeof createRecorder> | null = null;
let recorderPromise: Promise<ReturnType<typeof createRecorder>> | null = null;
let lastDownloads: DownloadSnapshot[] | null = null;
let lastTorrents: Snapshot[] = [];
const removedIds = new Set<string>();
/** True once a stale baseline was cleared while Stats are off, so the check runs once. */
let offCleared = false;
const liveListeners = new Set<() => void>();

/** Call when the engine confirms the user removed these items: an unfinished one counts as cancelled. */
export function noteRemoved(ids: readonly string[]): void {
  for (const id of ids) removedIds.add(id);
}

const noLive: LiveCounts = { days: {}, running: false };

/** What the recorder has counted but not written yet (today's bytes and seconds), so the Stats screen can move while a download runs. */
export function getLiveCounts(): LiveCounts {
  return recorder ? recorder.getLive() : noLive;
}

/** Calls `l` after every snapshot the recorder handles. Returns the unsubscribe. */
export function subscribeLive(l: () => void): () => void {
  liveListeners.add(l);
  return () => {
    liveListeners.delete(l);
  };
}

/** The store, opened (and migrated) on first use. A failed open is retried on the next call. */
export function getStatsStore(): Promise<StatsStore> {
  if (!storePromise) {
    storePromise = openStatsDb()
      .then(async (db) => {
        const store = createStatsStore(db, getStatsPrefs);
        attachBlockerStore(store);
        // Rollup first, then the milestone check, so a month folded now is already in the parts the check reads.
        void store.foldOld(Date.now()).then(() => store.checkMilestones(Date.now())).catch(() => {});
        return store;
      })
      .catch((e) => {
        storePromise = null;
        throw e;
      });
  }
  return storePromise;
}

/**
 * The one recorder, made on first use. Snapshots keep arriving while the database opens, and two recorders would each
 * count the same new bytes. A failed open is retried on the next call.
 */
function openRecorder(): Promise<ReturnType<typeof createRecorder>> {
  if (!recorderPromise) {
    recorderPromise = getStatsStore()
      .then((store) => {
        const made = createRecorder({
          store,
          prefs: getStatsPrefs,
          origin: (kind, id, urlDisplay) => originTags.lookup(kind, id, urlDisplay),
          now: () => Date.now(),
          removed: removedIds,
          startedOff: offCleared,
        });
        made.subscribeLive(() => liveListeners.forEach((l) => l()));
        recorder = made;
        return made;
      })
      .catch((e) => {
        recorderPromise = null;
        throw e;
      });
  }
  return recorderPromise;
}

/**
 * Call with every engine telemetry or list result. `downloads` undefined means "same as last time"; until a downloads list has
 * been seen nothing is recorded, so a torrent-only event can never make every link download look cancelled.
 */
export async function recordSnapshot(torrents: readonly Snapshot[], downloads?: readonly DownloadSnapshot[]): Promise<void> {
  try {
    lastTorrents = [...torrents];
    if (downloads) lastDownloads = [...downloads];
    if (!lastDownloads) return;
    rememberSnapshots(torrents, lastDownloads);
    if (!getStatsPrefs().keepStats && !recorder) {
      if (!offCleared) {
        const store = await getStatsStore();
        await store.setBaseline(null);
        offCleared = true;
      }
      return;
    }
    const downloadsNow = lastDownloads;
    await (recorder ?? (await openRecorder())).onSnapshot(torrents, downloadsNow);
  } catch {
    // Stats never break the transfer list.
  }
}

/** The rollup when the local month has changed since the last one. Call when the app comes back to the foreground. Never throws. */
export async function rollupIfDue(): Promise<void> {
  try {
    const store = await getStatsStore();
    if (await store.foldDue(Date.now())) await store.foldOld(Date.now());
  } catch {
    // The next foreground try runs it again.
  }
}

/**
 * Starts the foreground rollup check, and writes what is counted but not saved when the app goes to the background:
 * Android may stop it there, and up to a minute of download time would be lost. Returns the stop function.
 */
export function watchRollup(): () => void {
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'active') void rollupIfDue();
    else if (next === 'background') void recorder?.flush();
  });
  return () => sub.remove();
}

/**
 * Forget history: deletes every stats row, day, month, record and milestone, and the remembered origins. Downloaded files and the
 * transfer list are untouched. Goes through the recorder's queue when there is one.
 */
export async function forgetHistory(): Promise<void> {
  const store = await getStatsStore();
  if (recorder) await recorder.forget(lastDownloads ? lastTorrents : null, lastDownloads);
  else await store.forget(lastDownloads ? toItems(lastTorrents, lastDownloads) : null);
  originTags.clear();
}
