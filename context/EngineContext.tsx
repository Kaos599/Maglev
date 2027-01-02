import React, { createContext, use, useContext, useEffect, useState, useCallback, useRef, useMemo, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  aggregateSnapshots,
  detailToTorrentDetail,
  maglevEngine,
  settingsStore,
  type AddTorrentOptions,
  type AggregatedTelemetry,
  type DownloadOptions,
  type StreamProbe,
  type DebridJob,
  type DownloadSnapshot,
  type EngineResult,
  type EngineStatus,
  type PausedBy,
  type ResumeResult,
  type StartQueuedResult,
  type FilePriorityEntry,
  type FreeSpace,
  type Metadata,
  type NativePermissionStatus,
  type StorageStatus,
  type TorrentCompletedEvent,
  type TorrentDetailData,
  type TorrentTelemetry,
  type UrlProbe,
} from 'maglev-engine';
import { engineText } from '../utils/engineText';
import { afterFirstFrame } from '../utils/afterFirstFrame';
import { beforeLanguageReload } from '../utils/i18n/switchLanguage';
import { saidLater } from '../utils/accessRules';
import { etaSecs, smoothRate } from '../utils/rates';
import { fromCached, readTransferCache, saveTransferCache } from '../utils/transferCache';
import {
  EMPTY_PENDING,
  applyPending,
  beginPending,
  confirmGroup,
  failGroup as dropGroup,
  dropIds,
  nextExpiry,
  settlePending,
  type PendingKind,
  type PendingMap,
} from '../utils/optimistic';
import { sameJob, shareRows } from '../components/transfers/snapshots';
import { refusedRemoval } from '../components/detail/removeFilesMachine';
import { router } from 'expo-router';
import { engineActionMessages } from '../constants/coreMessagesCopy';
import { messageBarCopy, notices, queueCopy, quickShareCopy, spaceCheckCopy, storageCopy } from '../constants/copy';
import { OPEN_TORRENT_LABEL, resumableIds, resumeFailedOnFiles, resumeFailureNotice, type QueuedRow } from '../components/transfers/resumeRules';
import { isAddableLink } from '../utils/addableLink';
import { removalKey, removalOutcome, removalSummary, removalTarget, visibleTransfers, type RemovalOutcome, type RemovalTarget, type TransferKind } from '../utils/transferRemoval';
import { duplicateIsPendingRemoval, type PendingRow } from '../utils/pendingDuplicate';
import { noteRemoved, recordSnapshot } from '../utils/stats';
import { getCatchCopiedLinks } from '../utils/prefs/clipboard';
import { smoothDownloadsSpeed } from '../utils/downloadCopy';
import { UNDO_BASE_MS, undoWindowMs } from '../utils/undoWindow';
import { VIEW_NOTICE_MS, viewNoticeMs } from '../utils/viewNotice';

/** Bundle-load time, the zero point for the cold-start log (UI spec S10.3). */
const JS_LOADED_AT = Date.now();
const NO_JOBS: readonly DebridJob[] = [];

/** A torrent row as every screen sees it: smoothed speeds, optimistic state, cached marker. */
export type TransferTelemetry = TorrentTelemetry & {
  /** Unsmoothed engine speeds, for screens that want the raw numbers (Peers tab). */
  rawDownBps: number;
  rawUpBps: number;
  /** True while the row comes from the saved list and the engine has not answered yet. */
  lastKnown?: boolean;
  /** True while a pause or resume tap waits for the engine to confirm. */
  pending?: boolean;
  /** What the pending tap was. 'resume' keeps the engine's state: show "Resuming…", not a guessed state. */
  pendingAction?: PendingKind;
};

export type TransferAggregate = Omit<AggregatedTelemetry, 'torrents'> & { torrents: TransferTelemetry[] };

/** A short message shown at the bottom of Transfers. Optional single action. */
export interface EngineNotice {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /**
   * Stays its whole time: a notice raised meanwhile waits until it ends instead of replacing it. For an Undo raised by
   * the person's own swipe, which another notice arriving a moment later (a batch ending) would otherwise swap away
   * before it can be tapped.
   */
  keep?: boolean;
  /**
   * Only says something worked and offers a look ("Added to Transfers." View). Drawn small, and on screen for
   * `viewNoticeMs` whatever time the caller passed.
   */
  brief?: boolean;
  /** Retire this notice before its action starts so it cannot return from the queue. */
  dismissOnAction?: boolean;
  /** Something failed: while notices wait in line, an error shows before any other, and none is ever dropped. */
  error?: boolean;
  /**
   * When its action stops working (a batch's Undo window ends, in ms since the epoch). One that waited past it shows
   * without its action; one that waited less keeps only what is left. A notice without it gets its whole time.
   */
  expiresAt?: number;
  /** One of several told together: it waits its turn instead of replacing a notice still in its time. */
  wait?: boolean;
  /** Says the downloader is stopped: an add that works (`added`) replaces it at once. */
  stopped?: boolean;
  /** Says an add worked. */
  added?: boolean;
}

/** A notice waiting in line, its time on screen, and when it was raised. */
interface WaitingNotice {
  next: Omit<EngineNotice, 'id'>;
  ms: number;
  at: number;
}

/** A notice with an action shows for at least this long, or the action is gone before it can be tapped. */
const MIN_NOTICE_MS = 1000;
/** The most notices that wait in line; past it the oldest that is not an error goes. */
const MAX_WAITING = 6;

/**
 * Puts a notice in line (at its front when [first]). The same words already waiting are not told twice, unless either
 * has an action: two batches of the same size read alike, and each one's Undo must survive.
 */
export function enqueueNotice(queue: WaitingNotice[], w: WaitingNotice, first = false): void {
  if (queue.some((q) => q.next.message === w.next.message && !q.next.onAction && !w.next.onAction)) return;
  if (first) queue.unshift(w);
  else queue.push(w);
  while (queue.length > MAX_WAITING) {
    const drop = queue.findIndex((q) => !q.next.error);
    if (drop < 0) break;
    queue.splice(drop, 1);
  }
}

/**
 * Takes the next notice out of line, errors first, with the time it gets now: one with a deadline keeps only what is
 * left of it, or loses its action once too little is left. A kept notice (a swipe's "Message hidden.") that waited
 * longer than its own time is stale and goes without showing. Null when nothing waits.
 */
export function nextWaiting(queue: WaitingNotice[], now: number, plainMs: number): { next: Omit<EngineNotice, 'id'>; ms: number } | null {
  let w: WaitingNotice | undefined;
  while (queue.length > 0) {
    const err = queue.findIndex((q) => q.next.error);
    [w] = queue.splice(err >= 0 ? err : 0, 1);
    if (!(w.next.keep && now - w.at > w.ms)) break;
    w = undefined;
  }
  if (!w) return null;
  if (w.next.expiresAt == null) return { next: w.next, ms: w.ms };
  const left = w.next.expiresAt - now;
  if (left >= MIN_NOTICE_MS) return { next: w.next, ms: Math.min(w.ms, left) };
  const { actionLabel: _label, onAction: _action, expiresAt: _end, ...plain } = w.next;
  return { next: plain, ms: plainMs };
}

type TapKind = Extract<PendingKind, 'pause' | 'resume'>;

/** One torrent's pause/resume calls: `want` is the newest tap, `group` its pending entry. */
interface TapQueue {
  want: TapKind;
  group: number;
  waiters: Array<(r: { res: EngineResult; last: boolean }) => void>;
}

/** How long an optimistic pause, resume or remove holds the row before telemetry is trusted again. */
const OVERRIDE_TIMEOUT_MS = 5000;
/** How long "Removed X · Undo" stays before the engine delete runs. */
export const UNDO_WINDOW_MS = UNDO_BASE_MS;
const CACHE_SAVE_EVERY_MS = 5000;
const ERROR_NOTICE_MS = 4000;

interface EngineContextType {
  telemetry: TransferAggregate;
  clipboardMagnet: string | null;
  checkClipboard: () => Promise<void>;
  clearClipboardMagnet: () => void;
  pauseTorrent: (id: string) => Promise<boolean>;
  /** `onFilesHold` runs when the resume failed because files are gone or belong to an earlier install. */
  resumeTorrent: (id: string, onFilesHold?: () => void) => Promise<boolean>;
  pauseAll: () => Promise<void>;
  /** Resumes what you paused. Rows added with Add to queue and never started are left alone. */
  resumeAll: () => Promise<void>;
  /** Start all on the Not started group: starts `rows` one after the other, in the order given, and says once what did not start. */
  startQueued: (rows: readonly QueuedRow[]) => Promise<void>;
  /**
   * Says a resume was held as Storage full for room, with Free up space. `forOthers` (the result's `forOthers`): it
   * alone would fit, the other downloads writing take the room. `retry`: the held call was a Retry. For screens that
   * call resumeAnyway directly.
   */
  resumeHeldNotice: (forOthers?: boolean, retry?: boolean) => void;
  removeTransfer: (target: RemovalTarget, deleteFiles: boolean, onRefused?: (message: string) => void) => Promise<RemovalOutcome>;
  /** Keeps the files. The selected rows stay hidden until Undo or native retirement. */
  removeTransfers: (targets: readonly RemovalTarget[]) => boolean;
  undoRemove: () => void;
  notice: EngineNotice | null;
  dismissNotice: (id?: number) => void;
  acceptNoticeDismissal: (id: number) => void;
  /** Show a short message at the bottom of Transfers (stays across screen changes). */
  showNotice: (next: Omit<EngineNotice, 'id'>, autoDismissMs?: number | null) => void;
  /** Resolves with the torrent id. Throws an Error carrying `.code` (INVALID_SOURCE, DUPLICATE, ...) and `.id` on failure. */
  startTorrent: (
    magnetUri: string,
    savePath?: string,
    sequential?: boolean,
    selectedFileIndices?: number[]
  ) => Promise<string>;
  /** Raw native call: never throws, returns the Result envelope. */
  addTorrent: (source: string, options?: AddTorrentOptions) => Promise<EngineResult<{ id: string; infoHash: string; repaired?: true }>>;
  resolveMetadata: (source: string, timeoutMs?: number) => Promise<EngineResult<Metadata>>;
  setFilePriority: (id: string, fileIndex: number, priority: 0 | 1 | 2) => Promise<boolean>;
  setFilePriorities: (id: string, priorities: FilePriorityEntry[]) => Promise<EngineResult>;
  /** Result carries `retryAfterSecs` when rate limited. */
  reannounce: (id: string) => Promise<EngineResult<{ retryAfterSecs?: number }>>;
  getFreeSpace: () => Promise<EngineResult<FreeSpace>>;
  /** True while the phone is on mobile data (any link that is not unmetered Wi-Fi or Ethernet). Refreshed when the app comes back. */
  onMeteredNetwork: boolean;
  /** False only when the phone itself reports no connection. Unknown counts as online. */
  networkOnline: boolean;
  /** True once the torrent and link lists came from the engine this session, not from the saved cache. */
  listsLive: boolean;
  openLiveUpdateSettings: () => Promise<void>;
  /** 256 cells: 0 missing, 1 have, 2 partial. */
  getPieceBitfield: (id: string) => Promise<Uint8Array>;
  /** Cached detail. An uncached id triggers a one-off fetch; use `watchDetail` for live updates. */
  getTorrentDetail: (id: string) => TorrentDetailData | null;
  /** Starts refreshing detail for `id` on every telemetry tick. Call the returned function on unmount. */
  watchDetail: (id: string) => () => void;
  startHttpStream: (id: string, fileIndex: number) => Promise<string>;
  isNative: boolean;
  /**
   * True when a list was saved on an earlier run (it may be empty). Read once at launch.
   * With it, an onboarded user sees Transfers at once and the engine starts after that first frame.
   */
  hasCachedList: boolean;
  defaultStoragePath: string;
  engineStatus: EngineStatus;
  storageStatus: StorageStatus | null;
  permissionStatus: NativePermissionStatus | null;
  refreshPermissions: () => Promise<NativePermissionStatus>;
  restartRequired: boolean;
  /** Non-null when the engine fell back to a saved or default config because the supplied one was invalid. */
  configWarning: string | null;
  /** Re-reads the whole list from the engine (pull to refresh on Transfers). Resolves when the list is in. */
  /** Re-reads the list; resolves false when the engine could not be read. */
  refreshTransfers: () => Promise<boolean>;
  /** Re-attempts engine start after a failure. */
  retryEngine: () => Promise<void>;
  /** The "Start engine" button: restarts the native engine. Resolves true when it runs. */
  restartEngine: () => Promise<boolean>;
  lastCompleted: TorrentCompletedEvent | null;
  /** Downloads from http(s) links, oldest first. */
  downloads: DownloadSnapshot[];
  /** Rows hidden for Undo or still being removed by the engine. */
  removingDl: readonly string[];
  /** Torrents sent to a debrid service. Empty with no account. The link downloads they start are in `downloads` with `debridJobId`. */
  debridJobs: readonly DebridJob[];
  /** Never throws: returns the Result envelope. Nothing is stored. */
  probeUrl: (url: string, options?: DownloadOptions) => Promise<EngineResult<UrlProbe>>;
  /** Qualities, audio tracks and size estimates of an HLS or DASH link. Nothing is stored. */
  probeStream: (url: string, options?: DownloadOptions) => Promise<EngineResult<StreamProbe>>;
  /** Reads a found stream's player page once with one User-Agent and returns a fresh link to the same playlist. Never throws. */
  resolveFreshStreamLink: (frameUrl: string, foundUrl: string, userAgent: string, options?: { cookie?: string | null; referer?: string | null }) => Promise<EngineResult<{ url: string; userAgent: string; referer?: string }>>;
  startDownload: (url: string, options?: DownloadOptions) => Promise<EngineResult<{ id: string }>>;
  pauseDownload: (id: string) => Promise<boolean>;
  resumeDownload: (id: string) => Promise<boolean>;
  /** After a changed file this restarts from zero. */
  retryDownload: (id: string) => Promise<boolean>;
  /** Limit for one link download in bytes per second, 0 = no limit. */
  setDownloadLimits: (id: string, downLimitBps: number) => Promise<boolean>;
  refreshDownloadUrl: (id: string, url: string, options?: DownloadOptions) => Promise<EngineResult>;
}

type ActionKeys =
  | 'checkClipboard' | 'clearClipboardMagnet' | 'pauseTorrent' | 'resumeTorrent' | 'pauseAll' | 'resumeAll' | 'startQueued' | 'resumeHeldNotice'
  | 'removeTransfer' | 'removeTransfers' | 'undoRemove' | 'dismissNotice' | 'acceptNoticeDismissal' | 'showNotice'
  | 'startTorrent' | 'addTorrent' | 'resolveMetadata' | 'setFilePriority' | 'setFilePriorities' | 'reannounce'
  | 'getFreeSpace' | 'openLiveUpdateSettings' | 'getPieceBitfield' | 'getTorrentDetail' | 'watchDetail'
  | 'startHttpStream' | 'refreshPermissions' | 'refreshTransfers' | 'retryEngine' | 'restartEngine' | 'probeUrl' | 'probeStream' | 'resolveFreshStreamLink'
  | 'startDownload' | 'pauseDownload' | 'resumeDownload' | 'retryDownload' | 'setDownloadLimits'
  | 'refreshDownloadUrl';

/** Every function the engine offers. Identities never change, so reading this never re-renders on a tick. */
export type EngineActions = Pick<EngineContextType, ActionKeys>;
/** Engine start state only. Changes at start, restart and failure, never on a telemetry tick. */
export type EngineStatusValue = Pick<EngineContextType, 'engineStatus' | 'hasCachedList'>;
/** Rows, link downloads and whether they came from the engine. Changes on a telemetry tick. */
export type EngineTelemetryValue = Pick<EngineContextType, 'telemetry' | 'downloads' | 'debridJobs' | 'listsLive'> & {
  /** `downloads` and the ones hidden while their removal can be undone. */
  allDownloads: DownloadSnapshot[];
};
/** Slow-moving state: network, storage, permissions, clipboard. */
export type EngineStateValue = Pick<
  EngineContextType,
  | 'removingDl' | 'clipboardMagnet' | 'onMeteredNetwork' | 'networkOnline' | 'isNative' | 'defaultStoragePath'
  | 'storageStatus' | 'permissionStatus' | 'restartRequired' | 'configWarning'
>;
type EngineNoticeValue = Pick<EngineContextType, 'notice'>;
type EngineCompletedValue = Pick<EngineContextType, 'lastCompleted'>;

/**
 * Detail refresh counter outside React state: bumping it re-renders only components that read
 * `useDetailVersion()`, not the whole provider tree.
 */
const detailStore = (() => {
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    getSnapshot: () => version,
    bump() {
      version++;
      listeners.forEach((fn) => fn());
    },
  };
})();

/** Re-renders the caller each time cached detail was refreshed. Detail screens use it; nothing else should. */
export function useDetailVersion(): number {
  return useSyncExternalStore(detailStore.subscribe, detailStore.getSnapshot, detailStore.getSnapshot);
}

/** One torrent's row as the pause/resume button needs it: state with any pending tap applied. */
export type TapView = Pick<TransferTelemetry, 'state' | 'pausedBy' | 'pendingAction'>;

/**
 * The button view of every engine row, outside React state, so a detail screen re-renders only when
 * its own torrent's state or pending tap changes, not on every telemetry tick.
 */
const tapViewStore = (() => {
  let views = new Map<string, TapView>();
  const listeners = new Set<() => void>();
  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    get: (id: string): TapView | null => views.get(id) ?? null,
    publish(rows: readonly TransferTelemetry[]) {
      const next = new Map<string, TapView>();
      let changed = false;
      for (const r of rows) {
        if (r.lastKnown) continue; // the saved list is not the engine's answer
        const old = views.get(r.id);
        if (old && old.state === r.state && old.pausedBy === r.pausedBy && old.pendingAction === r.pendingAction) {
          next.set(r.id, old);
        } else {
          next.set(r.id, { state: r.state, pausedBy: r.pausedBy, pendingAction: r.pendingAction });
          changed = true;
        }
      }
      if (!changed && next.size === views.size) return;
      views = next;
      listeners.forEach((fn) => fn());
    },
  };
})();

/**
 * The list row for `id` as the pause/resume button should see it, or null before the engine lists it.
 * It follows a tap at once; a detail screen's own poll can be a second behind.
 */
export function useTapView(id: string | undefined): TapView | null {
  const get = useCallback(() => (id ? tapViewStore.get(id) : null), [id]);
  return useSyncExternalStore(tapViewStore.subscribe, get, get);
}

const EMPTY_AGGREGATE: TransferAggregate = {
  totalDownloadSpeedBytes: 0,
  totalUploadSpeedBytes: 0,
  activeDownloads: 0,
  activeUploads: 0,
  torrents: [],
};

/**
 * The newest rows outside React state, for screens that need one fact about them ("which torrents are listed?") and not
 * a render every second.
 */
const telemetryStore = (() => {
  let value: EngineTelemetryValue = { telemetry: EMPTY_AGGREGATE, downloads: [], allDownloads: [], debridJobs: NO_JOBS, listsLive: false };
  const listeners = new Set<() => void>();
  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      // A hidden tab is not subscribed (React Activity), and React does not compare again when it comes back: without
      // this it would show what was true when it was left until the next change.
      fn();
      return () => {
        listeners.delete(fn);
      };
    },
    get: () => value,
    publish(next: EngineTelemetryValue) {
      value = next;
      listeners.forEach((fn) => fn());
    },
  };
})();

/**
 * One answer worked out from the rows. The caller re-renders when the answer changes, never on a plain tick. `pick`
 * keeps its identity between renders and returns a string, number or boolean: a new array would differ every time.
 */
export function useEngineFact<T extends string | number | boolean>(pick: (rows: EngineTelemetryValue) => T): T {
  const get = useCallback(() => pick(telemetryStore.get()), [pick]);
  return useSyncExternalStore(telemetryStore.subscribe, get, get);
}

const noTelemetrySubscription = () => () => {};

/**
 * As useEngineFact while `active`. While it is off, the answer comes from the rows last seen, so a sheet that is starting
 * a download does not count that download against itself.
 */
export function useEngineFactWhile<T extends string | number | boolean>(active: boolean, pick: (rows: EngineTelemetryValue) => T): T {
  const held = useRef<EngineTelemetryValue | null>(null);
  const get = useCallback(() => {
    if (active || !held.current) held.current = telemetryStore.get();
    return pick(held.current);
  }, [active, pick]);
  return useSyncExternalStore(active ? telemetryStore.subscribe : noTelemetrySubscription, get, get);
}

/**
 * The newest rows the screens have, for a check that runs on a tap or after a wait: rows kept from a render can be old by
 * then. While Maglev is in the background they stop changing, so what another app adds shows only after coming back.
 */
export function newestEngineRows(): EngineTelemetryValue {
  return telemetryStore.get();
}

const torrentIdsKey = (rows: EngineTelemetryValue) => rows.telemetry.torrents.map((t) => t.id.toLowerCase()).join(',');

/** Lowercase ids of the torrents in Transfers. The same set until one is added or removed. */
export function useTorrentIds(): ReadonlySet<string> {
  const key = useEngineFact(torrentIdsKey);
  return useMemo(() => new Set(key ? key.split(',') : []), [key]);
}

/** The saved list as an aggregate with unknown speeds, or null when none was ever saved. Read once, before the engine answers. */
function cachedAggregate(): TransferAggregate | null {
  const cached = readTransferCache();
  if (cached === null) return null;
  if (cached.length === 0) return EMPTY_AGGREGATE;
  const torrents = cached.map((c) => ({ ...fromCached(c), rawDownBps: 0, rawUpBps: 0, lastKnown: true }));
  return { ...EMPTY_AGGREGATE, torrents };
}

interface Smoothed {
  down: number;
  up: number;
  at: number;
}

/** Only an explicit background counts as away: an unknown state at launch must still paint. */
const isAway = () => AppState.currentState === 'background';

const SMOOTHED_STATES = new Set(['DOWNLOADING', 'SEEDING']);

/** Turns engine telemetry into rows with steady speeds and a time left computed from them. */
function smoothAggregate(agg: AggregatedTelemetry, memo: Map<string, Smoothed>, now: number): TransferAggregate {
  let down = 0;
  let up = 0;
  const live = new Set<string>();
  const torrents = agg.torrents.map((t): TransferTelemetry => {
    live.add(t.id);
    const prev = memo.get(t.id);
    let sd = t.downloadSpeedBytes;
    let su = t.uploadSpeedBytes;
    if (SMOOTHED_STATES.has(t.state)) {
      const dt = prev ? now - prev.at : 0;
      sd = smoothRate(prev ? prev.down : null, t.downloadSpeedBytes, dt);
      su = smoothRate(prev ? prev.up : null, t.uploadSpeedBytes, dt);
      memo.set(t.id, { down: sd, up: su, at: now });
    } else {
      memo.delete(t.id);
    }
    down += sd;
    up += su;
    const remaining = t.totalSizeBytes > 0 ? t.totalSizeBytes - t.downloadedBytes : -1;
    const eta = t.state === 'DOWNLOADING' ? (remaining < 0 ? -1 : etaSecs(remaining, sd)) : t.etaSeconds;
    return { ...t, downloadSpeedBytes: sd, uploadSpeedBytes: su, etaSeconds: eta, rawDownBps: t.downloadSpeedBytes, rawUpBps: t.uploadSpeedBytes };
  });
  for (const id of [...memo.keys()]) if (!live.has(id)) memo.delete(id);
  return { ...agg, totalDownloadSpeedBytes: down, totalUploadSpeedBytes: up, torrents };
}

const EngineActionsContext = createContext<EngineActions | null>(null);
const EngineStatusContext = createContext<EngineStatusValue | null>(null);
const EngineTelemetryContext = createContext<EngineTelemetryValue | null>(null);
const EngineStateContext = createContext<EngineStateValue | null>(null);
const EngineNoticeContext = createContext<EngineNoticeValue | null>(null);
const EngineCompletedContext = createContext<EngineCompletedValue | null>(null);

export { isAddableLink };

function engineError(code: string, message: string, id?: string, engineStopped?: boolean): Error {
  return Object.assign(new Error(message), { code, id, engineStopped });
}

export const EngineProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The saved list is read once, on the first render, so the first frame can show it.
  const boot = useRef<{ cached: TransferAggregate | null } | null>(null);
  if (boot.current === null) {
    boot.current = { cached: cachedAggregate() };
    // The start below can wait a frame (cached boot) and child screens mount before it runs: a shared link
    // that calls the engine in that gap waits for the start instead of failing with "Engine not started".
    maglevEngine.expectStart();
  }
  const hasCachedList = boot.current.cached !== null;
  // Engine truth (or the saved list until the engine answers), before pending taps and removals.
  const [liveTelemetry, setLiveTelemetry] = useState<TransferAggregate>(() => boot.current?.cached ?? EMPTY_AGGREGATE);
  // Optimistic pause / resume / remove (utils/optimistic.ts). The ref is the synchronous copy.
  const [pending, setPendingState] = useState<PendingMap>(EMPTY_PENDING);
  const pendingRef = useRef<PendingMap>(EMPTY_PENDING);
  const [hidden, setHidden] = useState<ReadonlyMap<string, RemovalTarget>>(() => new Map());
  const hiddenRef = useRef(hidden);
  const retired = useRef(new Set<string>());
  const changeHidden = useCallback((key: string, target?: RemovalTarget) => {
    const next = new Map(hiddenRef.current);
    if (target) next.set(key, target);
    else next.delete(key);
    hiddenRef.current = next;
    setHidden(next);
  }, []);
  const settleRemoved = useCallback((kind: TransferKind, rows: readonly Omit<RemovalTarget, 'kind'>[]) => {
    if (!retired.current.size) return;
    const live = new Set(rows.map((row) => removalKey(removalTarget(kind, row))));
    for (const key of retired.current) {
      if (hiddenRef.current.get(key)?.kind !== kind || live.has(key)) continue;
      retired.current.delete(key);
      changeHidden(key);
    }
  }, [changeHidden]);
  const [notice, setNotice] = useState<EngineNotice | null>(null);
  const [clipboardMagnet, setClipboardMagnet] = useState<string | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(maglevEngine.engineStatus);
  const [restartRequired, setRestartRequired] = useState(maglevEngine.restartRequired);
  const [configWarning, setConfigWarning] = useState<string | null>(maglevEngine.configWarning);
  const [isNative, setIsNative] = useState(maglevEngine.isNativeMode());
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<NativePermissionStatus | null>(null);
  const [lastCompleted, setLastCompleted] = useState<TorrentCompletedEvent | null>(null);
  const [allDownloads, setDownloads] = useState<DownloadSnapshot[]>([]);
  // Link downloads hidden while their undo window runs (or after a confirmed removal).
  const hiddenKeys = useMemo(() => new Set(hidden.keys()), [hidden]);
  const downloads = useMemo(() => visibleTransfers('download', allDownloads, hiddenKeys), [allDownloads, hiddenKeys]);
  // Keep EngineState stable while bytes change but the hidden row IDs stay the same.
  const removingDlKey = useMemo(
    () => JSON.stringify(allDownloads === downloads ? [] : allDownloads.filter((row) => !downloads.includes(row)).map((row) => row.id)),
    [allDownloads, downloads],
  );
  const removingDl = useMemo(() => JSON.parse(removingDlKey) as readonly string[], [removingDlKey]);
  const [debridJobs, setDebridJobs] = useState<readonly DebridJob[]>(NO_JOBS);

  const detailCache = useRef<Map<string, TorrentDetailData>>(new Map());
  const watched = useRef<Map<string, number>>(new Map());
  const inFlight = useRef<Set<string>>(new Set());
  const smoothing = useRef<Map<string, Smoothed>>(new Map());
  const gotLive = useRef(false);
  const [listsLive, setListsLive] = useState(false);
  const bootLogged = useRef(false);
  const noticeSeq = useRef(0);
  const noticeId = useRef<number | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const groupSeq = useRef(0);
  const liveRef = useRef(liveTelemetry);
  // Rows that arrived in the background live only in the refs until the app is active again.
  const heldWhileAway = useRef(false);
  if (!heldWhileAway.current) liveRef.current = liveTelemetry;
  const downloadsRef = useRef<DownloadSnapshot[]>([]);
  const debridRef = useRef<readonly DebridJob[]>(NO_JOBS);
  // Smoothed total of running link downloads, added to the torrents' total in the header.
  const linkSmoothing = useRef(new Map<string, Smoothed>());
  const linkDownRef = useRef(0);
  const [linkDown, setLinkDown] = useState(0);
  const pendingRemoval = useRef<{ targets: RemovalTarget[]; timer: ReturnType<typeof setTimeout>; noticeId: number } | null>(null);
  // Android's accessibility timeout for the Undo window, read ahead (it is async) and refreshed when the app returns.
  const undoMs = useRef(UNDO_WINDOW_MS);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const read = () =>
      void AccessibilityInfo.getRecommendedTimeoutMillis(UNDO_WINDOW_MS)
        .then((ms) => { undoMs.current = undoWindowMs(ms, UNDO_WINDOW_MS); })
        .catch(() => { undoMs.current = UNDO_WINDOW_MS; });
    read();
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') read(); });
    return () => sub.remove();
  }, []);
  // How long a brief notice stays: the same accessibility timeout, and longer while a screen reader is on.
  const briefTimeout = useRef(VIEW_NOTICE_MS);
  const screenReader = useRef(false);
  useEffect(() => {
    let alive = true;
    const read = () => {
      AccessibilityInfo.isScreenReaderEnabled()
        .then((on) => { if (alive) screenReader.current = on; })
        .catch(() => {});
      if (Platform.OS !== 'android') return;
      void AccessibilityInfo.getRecommendedTimeoutMillis(VIEW_NOTICE_MS)
        .then((ms) => { briefTimeout.current = ms; })
        .catch(() => {});
    };
    read();
    const reader = AccessibilityInfo.addEventListener('screenReaderChanged', (on) => { screenReader.current = on; });
    const app = AppState.addEventListener('change', (next) => { if (next === 'active') read(); });
    return () => {
      alive = false;
      reader.remove();
      app.remove();
    };
  }, []);
  const lastSave = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The kept notice on screen (its id), the notices that wait for it to end, and the notice on screen with its time.
  const noticeHold = useRef<number | null>(null);
  const noticeQueue = useRef<WaitingNotice[]>([]);
  const noticeShown = useRef<WaitingNotice & { id: number; dismissing?: boolean } | null>(null);
  // The notice on screen (its id) when it has an action of its own that is not a kept notice: a removal's Undo (no
  // timeout) or a batch's "Added … Undo". A swipe's toast waits behind it rather than taking its Undo away.
  const noticeAction = useRef<{ id: number; dismissing?: boolean } | null>(null);
  const dismissNotice = useCallback((id?: number) => {
    if (id !== undefined && noticeId.current !== id) return;
    noticeId.current = null;
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    noticeHold.current = null;
    noticeAction.current = null;
    noticeShown.current = null;
    setNotice(null);
  }, []);

  const acceptNoticeDismissal = useCallback((id: number) => {
    const shown = noticeShown.current;
    if (shown?.id === id) shown.dismissing = true;
    // A removal's Undo has no notice timer, so it has no entry in noticeShown.
    const action = noticeAction.current;
    if (action?.id === id) action.dismissing = true;
  }, []);

  const putNotice = useCallback((next: Omit<EngineNotice, 'id'>, autoDismissMs: number | null) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    const id = ++noticeSeq.current;
    noticeId.current = id;
    // A replacement is live before React unmounts the previous button. Check here,
    // then retire one-shot notices before their callback can raise the next notice.
    const act = next.onAction;
    const onAction = act && (() => {
      if (noticeId.current !== id || noticeShown.current?.dismissing || noticeAction.current?.dismissing) return;
      if (next.brief || next.dismissOnAction) dismissNotice(id);
      act();
    });
    setNotice({ ...next, id, onAction });
    noticeHold.current = next.keep && autoDismissMs != null ? id : null;
    noticeShown.current = autoDismissMs != null ? { id, next, ms: autoDismissMs, at: Date.now() } : null;
    noticeAction.current = next.onAction && !next.keep ? { id } : null;
    if (autoDismissMs != null) {
      noticeTimer.current = setTimeout(() => dismissNotice(id), autoDismissMs);
    }
  }, [dismissNotice]);

  // Whenever the screen has no notice, the next waiting one shows: after a kept notice's time, a dismiss, or a removal's
  // Undo clearing itself.
  useEffect(() => {
    if (notice || noticeId.current !== null) return;
    const w = nextWaiting(noticeQueue.current, Date.now(), ERROR_NOTICE_MS);
    if (w) putNotice(w.next, w.ms);
  }, [notice, putNotice]);

  const showNotice = useCallback((next: Omit<EngineNotice, 'id'>, autoDismissMs: number | null = ERROR_NOTICE_MS) => {
    if (saidLater(() => showNotice(next, autoDismissMs))) return;
    if (next.brief) autoDismissMs = viewNoticeMs(briefTimeout.current, screenReader.current);
    const now = Date.now();
    const cur = noticeShown.current;
    // The removal notice clears itself when Undo ends. Keep its action available while timed errors wait.
    if (next.error && autoDismissMs != null && pendingRemoval.current && pendingRemoval.current.noticeId === noticeAction.current?.id) {
      enqueueNotice(noticeQueue.current, { next, ms: autoDismissMs, at: now }, true);
      return;
    }
    const left = cur ? cur.ms - (now - cur.at) : 0;
    if (next.added && cur?.next.stopped) return putNotice(next, autoDismissMs);
    // Holds on screen: a kept notice (a swipe's Undo) and an error still in its time. A plain timed notice waits in
    // line behind them, and behind anything already waiting, so a stream of toasts cannot starve the line or push an
    // error off before it is read. An error, a kept notice and a removal's Undo (no timeout, it clears itself by id)
    // still go at once.
    const held = noticeHold.current != null || (!!cur?.next.error && left > 0);
    if (!next.keep && !next.error && autoDismissMs != null && (held || noticeQueue.current.length > 0 || (next.wait && left > 0))) {
      enqueueNotice(noticeQueue.current, { next, ms: autoDismissMs, at: now });
      return;
    }
    // A kept notice (a swipe's "Message hidden.") never replaces a notice whose own action is live (a removal's Undo,
    // a batch's "Added … Undo"): it waits at the front of the line, taking the place of an earlier swipe's toast still
    // waiting, and shows when that notice ends, or goes unseen if it waited past its own time (nextWaiting).
    // Nor does a plain confirmation replace a live Undo (a removal's has no timeout, a batch's has a deadline): it
    // waits the same way, and is still said however long that takes.
    const undoUp = !next.error && (!cur || cur.next.expiresAt != null);
    if ((next.keep || undoUp) && autoDismissMs != null && noticeAction.current != null) {
      const q = noticeQueue.current;
      if (next.keep) for (let i = q.length - 1; i >= 0; i--) if (q[i].next.keep) q.splice(i, 1);
      enqueueNotice(q, { next, ms: autoDismissMs, at: now }, !!next.keep);
      return;
    }
    // What goes at once never drops an error: one it replaces goes back to the front of the line for the rest of its
    // time. A second swipe's toast simply replaces the first. An error also takes the slot from a swipe's Undo, which
    // comes back after it with what is left of its own time rather than making a failed Pause or Remove wait the whole
    // Undo window. An accepted swipe may still be animating, but its notice must not come back.
    if (cur && !cur.dismissing && left >= MIN_NOTICE_MS && (cur.next.error || (cur.next.keep && next.error))) {
      enqueueNotice(noticeQueue.current, { next: cur.next, ms: left, at: now }, true);
    }
    putNotice(next, autoDismissMs);
  }, [putNotice]);

  /** Every change to the pending map goes through here, so the ref and React state never disagree. */
  const updatePending = useCallback((fn: (m: PendingMap) => PendingMap) => {
    const next = fn(pendingRef.current);
    if (next === pendingRef.current) return;
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  /** Saves the engine's list for the next cold start, at most once every 5 s. Background forces a write. */
  const saveCacheNow = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!gotLive.current) return;
    lastSave.current = Date.now();
    saveTransferCache(liveRef.current.torrents);
  }, []);

  const scheduleCacheSave = useCallback(() => {
    if (saveTimer.current) return;
    const wait = Math.max(0, CACHE_SAVE_EVERY_MS - (Date.now() - lastSave.current));
    saveTimer.current = setTimeout(saveCacheNow, wait);
  }, [saveCacheNow]);

  /**
   * The single place where engine telemetry enters the app: smoothing happens here.
   * The engine sends fresh objects every second. Unchanged rows keep their previous object and an
   * unchanged list skips `setState`, so an idle list renders nothing (before: one full render per
   * tick). In the background the rows are kept for the cache but React is not told until the app
   * is active again.
   */
  const ingest = useCallback(
    (snapshots: Parameters<typeof aggregateSnapshots>[0]) => {
      gotLive.current = true;
      setListsLive(true);
      const prev = liveRef.current;
      const now = Date.now();
      const smoothed = smoothAggregate(aggregateSnapshots(snapshots), smoothing.current, now);
      settleRemoved('torrent', smoothed.torrents);
      // Only engine data settles a pending tap: a local change (a deleted row dropped) must not,
      // and a stale tick that still shows the old state changes nothing (utils/optimistic.ts).
      updatePending((m) => settlePending(m, smoothed.torrents, now, OVERRIDE_TIMEOUT_MS));
      const torrents = shareRows(prev.torrents, smoothed.torrents) as TransferTelemetry[];
      const same =
        torrents === prev.torrents &&
        smoothed.totalDownloadSpeedBytes === prev.totalDownloadSpeedBytes &&
        smoothed.totalUploadSpeedBytes === prev.totalUploadSpeedBytes &&
        smoothed.activeDownloads === prev.activeDownloads &&
        smoothed.activeUploads === prev.activeUploads;
      if (same) return;
      const next = { ...smoothed, torrents };
      liveRef.current = next;
      if (!isAway()) setLiveTelemetry(next);
      else heldWhileAway.current = true;
      scheduleCacheSave();
    },
    [scheduleCacheSave, updatePending, settleRemoved]
  );

  /** Link downloads: same rule as torrents. */
  const ingestDownloads = useCallback((list: DownloadSnapshot[]) => {
    settleRemoved('download', list);
    const shared = shareRows(downloadsRef.current, list) as DownloadSnapshot[];
    if (shared === downloadsRef.current) return;
    downloadsRef.current = shared;
    linkDownRef.current = smoothDownloadsSpeed(shared, linkSmoothing.current, Date.now());
    if (!isAway()) {
      setDownloads(shared);
      setLinkDown(linkDownRef.current);
    } else heldWhileAway.current = true;
  }, [settleRemoved]);

  /** Debrid jobs: same rule as link downloads. An engine that sends none leaves the list as it was. */
  const ingestDebrid = useCallback((list: readonly DebridJob[] | undefined) => {
    if (!list) return;
    const shared = shareRows(debridRef.current, list, sameJob);
    if (shared === debridRef.current) return;
    debridRef.current = shared;
    if (!isAway()) setDebridJobs(shared);
    else heldWhileAway.current = true;
  }, []);

  // Back in the foreground: hand React whatever arrived while away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || !heldWhileAway.current) return;
      heldWhileAway.current = false;
      setLiveTelemetry(liveRef.current);
      setDownloads(downloadsRef.current);
      setDebridJobs(debridRef.current);
      setLinkDown(linkDownRef.current);
    });
    return () => sub.remove();
  }, []);

  const refreshDetail = useCallback(async (id: string) => {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    try {
      const res = await maglevEngine.getDetail(id);
      if (res.ok) {
        detailCache.current.set(id, detailToTorrentDetail(res));
        detailStore.bump();
      } else if (res.code === 'NOT_FOUND') {
        detailCache.current.delete(id);
      }
    } finally {
      inFlight.current.delete(id);
    }
  }, []);

  const refreshPermissions = useCallback(async () => {
    const status = await maglevEngine.getPermissionStatus();
    setPermissionStatus(status);
    return status;
  }, []);

  const checkClipboard = useCallback(async () => {
    // Off: not read unless you tap Paste link. Android 13+ shows a notice on every read.
    if (!getCatchCopiedLinks()) {
      setClipboardMagnet(null);
      return;
    }
    try {
      const content = await Clipboard.getStringAsync();
      const clip = content?.trim() ?? '';
      if (isAddableLink(clip)) {
        setClipboardMagnet(clip);
      } else {
        setClipboardMagnet(null);
      }
    } catch {
      setClipboardMagnet(null);
    }
  }, []);

  const afterStart = useCallback(
    async (status: EngineStatus) => {
      if (status.kind === 'ready') {
        const [list, storage] = await Promise.all([maglevEngine.listTorrents(), maglevEngine.getStorageStatus()]);
        if (list.ok) {
          ingest(list.torrents);
          if (list.downloads) ingestDownloads(list.downloads);
          ingestDebrid(list.debridJobs);
          void recordSnapshot(list.torrents, list.downloads);
        }
        setStorageStatus(storage);
      }
      void refreshPermissions();
    },
    [refreshPermissions, ingest, ingestDownloads, ingestDebrid]
  );

  const refreshTransfers = useCallback(async () => {
    try {
      const list = await maglevEngine.listTorrents();
      if (!list.ok) return false;
      ingest(list.torrents);
      if (list.downloads) ingestDownloads(list.downloads);
      ingestDebrid(list.debridJobs);
      return true;
    } catch {
      // The next engine tick brings the list in; the pull only says it failed.
      return false;
    }
  }, [ingest, ingestDownloads, ingestDebrid]);

  const engineStart = useRef<Promise<boolean> | null>(null);
  const requestEngineStart = useCallback((initial = false) => {
    if (engineStart.current) return engineStart.current;
    const settings = settingsStore.getSettings();
    // The bridge's start joins a pending init. Its restart is only for a settled failure or a stopped engine.
    const attempt = initial || maglevEngine.engineStatus.kind === 'starting'
      ? maglevEngine.start(settings).then((status) => status.kind === 'ready')
      : maglevEngine.restart(settings).then((result) => result.ok);
    const pending = attempt.finally(() => { engineStart.current = null; });
    engineStart.current = pending;
    return pending;
  }, []);

  const retryEngine = useCallback(async () => {
    await requestEngineStart();
    setEngineStatus(maglevEngine.engineStatus);
    setConfigWarning(maglevEngine.configWarning);
    await afterStart(maglevEngine.engineStatus);
  }, [afterStart, requestEngineStart]);

  const restartEngine = useCallback(async () => {
    const ready = await requestEngineStart();
    setEngineStatus(maglevEngine.engineStatus);
    setConfigWarning(maglevEngine.configWarning);
    if (ready) await afterStart(maglevEngine.engineStatus);
    return ready;
  }, [afterStart, requestEngineStart]);

  // Engine start, status mirroring and event subscriptions. Events only: no polling.
  useEffect(() => {
    let cancelled = false;
    const syncState = () => {
      setEngineStatus(maglevEngine.engineStatus);
      setRestartRequired(maglevEngine.restartRequired);
      setConfigWarning(maglevEngine.configWarning);
      setIsNative(maglevEngine.isNativeMode());
    };
    const offState = maglevEngine.subscribeState(syncState);

    const offTelemetry = maglevEngine.onTelemetry((event) => {
      ingest(event.torrents);
      if (event.downloads) ingestDownloads(event.downloads);
      ingestDebrid(event.debridJobs);
      void recordSnapshot(event.torrents, event.downloads);
      // Detail screens are not on screen in the background; they refresh on the next tick back.
      if (isAway()) return;
      watched.current.forEach((_count, id) => {
        if (event.torrents.some((s) => s.id === id)) void refreshDetail(id);
      });
    });
    const offCompleted = maglevEngine.onTorrentCompleted((e) => setLastCompleted(e));
    const offAction = maglevEngine.onNotificationAction(async (e) => {
      // Sent once on app open after Android killed Maglev. Not in the TS union yet.
      const ev = e as { action: string; message?: string };
      if (ev.action === 'stopped_by_android') {
        if (ev.message) showNotice({ message: ev.message }, 6000);
        return;
      }
      if (e.action === 'shutdown') {
        BackHandler.exitApp();
        return;
      }
      const res = await maglevEngine.listTorrents(); // pause_all / resume_all were applied natively
      if (res.ok) {
        ingest(res.torrents);
        if (res.downloads) ingestDownloads(res.downloads);
        ingestDebrid(res.debridJobs);
      }
    });
    // A finished file that can't be moved into the chosen folder shows on its row; this says what to do about it, once
    // per failure, not on every status event while the failure stands.
    let copyErrorShown = false;
    const offStorage = maglevEngine.onStorageStatus((s) => {
      setStorageStatus(s);
      if (!s.copyError) { copyErrorShown = false; return; }
      if (copyErrorShown) return;
      copyErrorShown = true;
      showNotice(
        {
          message: notices.engine.copyFailed,
          actionLabel: quickShareCopy.video.openStorage,
          onAction: () => router.push('/settings/storage'),
        },
        12_000,
      );
    });

    // One notice for a whole selection: each torrent of it reports on its own, moments apart.
    const stayed = { count: 0, folders: new Set<string>() };
    let stayedTimer: ReturnType<typeof setTimeout> | undefined;
    const offFilesLeft = maglevEngine.onFilesLeft(({ count, folder }) => {
      stayed.count += count;
      stayed.folders.add(folder);
      clearTimeout(stayedTimer);
      stayedTimer = setTimeout(() => {
        const [first] = stayed.folders;
        const where = stayed.folders.size > 1 ? storageCopy.yourFolders : first || storageCopy.yourFolder;
        showNotice({ message: notices.storage.filesStayed(stayed.count, where) }, 12_000);
        stayed.count = 0;
        stayed.folders.clear();
      }, 800);
    });

    const start = async () => {
      await requestEngineStart(true);
      if (cancelled) return;
      syncState();
      await afterStart(maglevEngine.engineStatus);
    };
    // With a saved list the shell (tabs + last-known rows) paints first and the engine starts
    // right after that frame, so its init and first list do not compete with the first paint.
    // Without one (first launch, onboarding) the screen waits on the engine anyway: start now.
    const cancelStart = hasCachedList && settingsStore.getSettings().onboarded ? afterFirstFrame(() => void start()) : null;
    if (!cancelStart) void start();

    return () => {
      cancelled = true;
      cancelStart?.();
      offState();
      offTelemetry();
      offCompleted();
      offAction();
      offStorage();
      offFilesLeft();
      clearTimeout(stayedTimer);
    };
  }, [refreshDetail, afterStart, ingest, ingestDownloads, showNotice, hasCachedList, requestEngineStart]);

  // Clipboard and permissions are re-read whenever the app returns to the foreground.
  useEffect(() => {
    void checkClipboard();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        void checkClipboard();
        void refreshPermissions();
      }
    });
    return () => sub.remove();
  }, [checkClipboard, refreshPermissions]);

  const clearClipboardMagnet = useCallback(() => {
    setClipboardMagnet(null);
  }, []);

  // Engine rows with pending taps applied (utils/optimistic.ts) and undo-window removals hidden.
  const torrentTelemetry = useMemo<TransferAggregate>(() => {
    const torrents = visibleTransfers('torrent', applyPending(liveTelemetry.torrents, pending), hiddenKeys);
    if (torrents === liveTelemetry.torrents) return liveTelemetry;
    let down = 0;
    let up = 0;
    let activeDownloads = 0;
    let activeUploads = 0;
    for (const row of torrents) {
      down += row.downloadSpeedBytes;
      up += row.uploadSpeedBytes;
      if (row.state === 'DOWNLOADING') activeDownloads++;
      else if (row.state === 'SEEDING') activeUploads++;
    }
    return { totalDownloadSpeedBytes: down, totalUploadSpeedBytes: up, activeDownloads, activeUploads, torrents };
  }, [liveTelemetry, pending, hiddenKeys]);

  // The header total counts running link downloads too, not only torrents.
  const telemetry = useMemo<TransferAggregate>(
    () => (linkDown > 0 ? { ...torrentTelemetry, totalDownloadSpeedBytes: torrentTelemetry.totalDownloadSpeedBytes + linkDown } : torrentTelemetry),
    [torrentTelemetry, linkDown],
  );
  useEffect(() => tapViewStore.publish(telemetry.torrents), [telemetry.torrents]);

  // A pending tap ends when engine telemetry agrees (settled in `ingest`), or when it is older than
  // OVERRIDE_TIMEOUT_MS: then telemetry is trusted again, silently. A failed engine call says so
  // itself (endTap); a slow confirmation is not an error.
  useEffect(() => {
    const at = nextExpiry(pending, OVERRIDE_TIMEOUT_MS);
    if (at === null) return;
    const t = setTimeout(
      () => updatePending((m) => settlePending(m, liveRef.current.torrents, Date.now(), OVERRIDE_TIMEOUT_MS)),
      Math.max(0, at - Date.now())
    );
    return () => clearTimeout(t);
  }, [pending, updatePending]);

  // First row on screen, from the saved list or from the engine. Read in adb logcat to measure cold start.
  useEffect(() => {
    if (bootLogged.current || telemetry.torrents.length === 0) return;
    bootLogged.current = true;
    // Hermes performance.now() counts from device boot, so measure from bundle load instead.
    console.log('[Maglev] boot', Date.now() - JS_LOADED_AT);
    // Device perf marker: read against the logcat timestamp of ActivityTaskManager's START line.
    console.log('[maglev-perf] list-ready');
  }, [telemetry.torrents.length]);

  const engineReadyLogged = useRef(false);
  useEffect(() => {
    if (engineReadyLogged.current || engineStatus.kind !== 'ready') return;
    engineReadyLogged.current = true;
    console.log('[maglev-perf] engine-ready');
  }, [engineStatus.kind]);

  const nameOf = useCallback((id: string) => liveRef.current.torrents.find((t) => t.id === id)?.name ?? undefined, []);

  /** Shows the rows as `kind` now. Returns the group to confirm or fail when the engine answers. */
  const beginTap = useCallback(
    (ids: string[], kind: PendingKind): number => {
      const group = ++groupSeq.current;
      // A resume remembers each row's pausedBy, so a change to Storage full ends the pending state at once.
      const pausedByOf: Record<string, PausedBy | null | undefined> = {};
      if (kind === 'resume') for (const t of liveRef.current.torrents) pausedByOf[t.id] = t.pausedBy;
      updatePending((m) => beginPending(m, ids, kind, group, Date.now(), kind === 'resume' ? pausedByOf : undefined));
      return group;
    },
    [updatePending]
  );

  /** Engine answered. Ok keeps the hold until telemetry agrees; failure rolls the rows back to the engine snapshot. */
  const endTap = useCallback(
    (group: number, ok: boolean, failure?: string) => {
      updatePending((m) => (ok ? confirmGroup(m, group) : dropGroup(m, group)));
      if (!ok && failure) showNotice({ message: failure, error: true });
    },
    [updatePending, showNotice]
  );

  /** One notice for a resume (or a Retry, `retry`) the engine held as Storage full: it says why and opens Free up space. */
  const showHeldNotice = useCallback((forOthers?: boolean, retry?: boolean) => {
    showNotice({
      message: forOthers
        ? notices.engine.resumeNoSpaceOthers
        : retry
          ? notices.engine.retryNoSpace
          : notices.engine.resumeNoSpace,
      actionLabel: spaceCheckCopy.freeUp,
      onAction: () => router.push('/free-space'),
    });
  }, [showNotice]);

  // Pause and resume taps per torrent: the call in flight, and the newest tap that came in meanwhile.
  const tapQueues = useRef(new Map<string, TapQueue>());

  /**
   * Sends a pause or resume tap. The last tap wins: every tap shows at once (beginTap) and none is
   * dropped. One engine call runs at a time per torrent; a tap that comes in meanwhile replaces any
   * waiting one and is sent when the call returns, unless that call already did the same thing.
   * Resolves with the result of the burst's last call, and `last` true only for the burst's last tap,
   * so one failure shows one notice.
   */
  const sendTap = useCallback(
    (id: string, kind: TapKind): Promise<{ res: ResumeResult; last: boolean }> => {
      const group = beginTap([id], kind);
      return new Promise((resolve) => {
        const busy = tapQueues.current.get(id);
        if (busy) {
          busy.want = kind;
          busy.group = group;
          busy.waiters.push(resolve);
          return;
        }
        const q: TapQueue = { want: kind, group, waiters: [resolve] };
        tapQueues.current.set(id, q);
        void (async () => {
          let sent: TapKind | null = null;
          let res: ResumeResult = { ok: true };
          while (q.want !== sent) {
            sent = q.want;
            try {
              res = sent === 'pause' ? await maglevEngine.pause(id) : await maglevEngine.resume(id);
            } catch (e) {
              res = { ok: false, code: 'INTERNAL', debugMessage: e instanceof Error ? e.message : 'Engine call failed' };
            }
          }
          tapQueues.current.delete(id);
          // A held resume started nothing: drop its overlay now instead of showing a resume that never comes.
          if (res.ok && res.held && sent === 'resume') updatePending((m) => dropGroup(m, q.group));
          else endTap(q.group, res.ok);
          const lastWaiter = q.waiters[q.waiters.length - 1];
          for (const w of q.waiters) w({ res, last: w === lastWaiter });
        })();
      });
    },
    [beginTap, endTap, updatePending]
  );

  const pauseTorrent = useCallback(
    async (id: string) => {
      if (pendingRef.current[id]?.kind === 'remove') return false; // on its way out of the list
      const label = nameOf(id);
      const { res, last } = await sendTap(id, 'pause');
      if (!last) return true; // a later tap took over; it reports for the burst
      if (!res.ok) {
        showNotice({ message: label === undefined ? engineActionMessages.torrent.pauseUnnamed : notices.engine.pauseFailed(label), error: true });
      }
      return res.ok;
    },
    [nameOf, sendTap, showNotice]
  );
  const resumeTorrent = useCallback(
    async (id: string, onFilesHold?: () => void) => {
      if (pendingRef.current[id]?.kind === 'remove') return false;
      const label = nameOf(id);
      const { res, last } = await sendTap(id, 'resume');
      if (!last) return true;
      if (!res.ok) {
        // A file-health hold says why, and Open goes to the Recheck banner.
        const held = liveRef.current.torrents.find((t) => t.id === id);
        if (onFilesHold && resumeFailedOnFiles(res, held)) onFilesHold();
        const failure = resumeFailureNotice(res, held, label);
        showNotice(
          failure.openTorrent
            ? { message: failure.message, actionLabel: OPEN_TORRENT_LABEL, onAction: () => router.push({ pathname: '/torrent/[id]', params: { id } }) }
            : { message: failure.message },
        );
      }
      if (res.ok && res.held) showHeldNotice(res.forOthers);
      return res.ok;
    },
    [nameOf, sendTap, showNotice, showHeldNotice]
  );
  const pauseAll = useCallback(async () => {
    const ids = liveRef.current.torrents
      .filter((t) => (t.state === 'DOWNLOADING' || t.state === 'SEEDING' || t.state === 'QUEUED') && !pendingRef.current[t.id])
      .map((t) => t.id);
    const group = beginTap(ids, 'pause');
    const res = await maglevEngine.pauseAll();
    endTap(group, res.ok, notices.engine.pauseAllFailed);
  }, [beginTap, endTap]);
  const resumeAll = useCallback(async () => {
    // Torrents held by a file health tag are skipped (the engine skips them too).
    const ids = resumableIds(liveRef.current.torrents, (id) => !!pendingRef.current[id]);
    const group = beginTap(ids, 'resume');
    const res = await maglevEngine.resumeAll();
    endTap(group, res.ok, notices.engine.resumeAllFailed);
    if (res.ok && (res.held ?? 0) > 0) {
      // Held rows stay PAUSED but now carry Storage full, which settles their overlay on the next poll; the notice
      // says why. A row that was already Storage full (pausedBy unchanged) would wait out the timeout, so drop all
      // overlays of this group when nothing else started.
      if (!res.count) updatePending((m) => dropGroup(m, group));
      showHeldNotice(res.heldForOthers === res.held);
    }
  }, [beginTap, endTap, updatePending, showHeldNotice]);

  const startQueued = useCallback(
    async (rows: readonly QueuedRow[]) => {
      // Removed before this tap: it is only hidden until Undo ends, so a start would still run it.
      const list = rows.filter((row) => {
        const current = (row.kind === 'torrent' ? liveRef.current.torrents : downloadsRef.current).find((item) => item.id === row.id);
        const key = current && removalKey(removalTarget(row.kind, current));
        return !key || !hiddenRef.current.has(key);
      });
      if (list.length === 0) return;
      // The engine side walks the rows one at a time, in this order, and looks for a Pause all before each one, wherever
      // the Pause all comes from (the notification and the tile included).
      const torrentIds = list.filter((row) => row.kind === 'torrent').map((row) => row.id);
      const group = torrentIds.length > 0 ? beginTap(torrentIds, 'resume') : null;
      let res: StartQueuedResult;
      try {
        res = await maglevEngine.startQueued(list);
      } catch (e) {
        res = { ok: false, code: 'INTERNAL', debugMessage: e instanceof Error ? e.message : 'Engine call failed' };
      }
      const { started, failed, held, heldForOthers, stopped } = res.ok
        ? res
        : { started: 0, failed: list.length, held: 0, heldForOthers: 0, stopped: false };
      // A held, failed or stopped row starts nothing, so it must not keep showing as starting.
      if (group !== null) {
        if (held > 0 || failed > 0 || stopped) updatePending((m) => dropGroup(m, group));
        else endTap(group, true);
      }
      // Removed while the rows before it started: the engine passed it over, and Undo must bring it back as it was.
      const skipped = res.ok ? (res.skipped ?? []) : [];
      if (skipped.length > 0) updatePending((m) => dropIds(m, skipped, 'resume'));
      // Pause all was tapped meanwhile: the rows left stay Not started, and the pause needs no notice from here.
      if (stopped) return;
      if (held === 0 && failed === 0) return;
      if (started === 0 && failed === 0) showHeldNotice(heldForOthers === held);
      else if (started === 0 && held === 0) showNotice({ message: queueCopy.startAllFailed, error: true });
      else
        showNotice({
          message: queueCopy.startAllPartly(started, held, failed),
          ...(held > 0 ? { actionLabel: spaceCheckCopy.freeUp, onAction: () => router.push('/free-space') } : {}),
        });
    },
    [beginTap, endTap, updatePending, showHeldNotice, showNotice]
  );

  const isCurrentRemovalTarget = useCallback((target: RemovalTarget) => {
    const rows = target.kind === 'torrent' ? liveRef.current.torrents : downloadsRef.current;
    return !!target.transferInstance && rows.some((row) => row.id === target.id && row.transferInstance === target.transferInstance);
  }, []);

  const markLeaving = useCallback((target: RemovalTarget, leaving: boolean) => {
    if (!target.transferInstance) return Promise.resolve();
    return maglevEngine.setLeaving([`${target.kind === 'torrent' ? 't' : 'd'}:${target.id}`], leaving, target.transferInstance);
  }, []);

  const finishRemoval = useCallback(async (target: RemovalTarget, deleteFiles: boolean, onRefused?: (message: string) => void): Promise<RemovalOutcome> => {
    const key = removalKey(target);
    const token = target.transferInstance;
    if (!key || !token) return 'failed';
    let outcome: RemovalOutcome = 'failed';
    try {
      if (isCurrentRemovalTarget(target)) {
        const result = await (target.kind === 'torrent'
          ? maglevEngine.delete(target.id, deleteFiles, token)
          : maglevEngine.removeDownload(target.id, deleteFiles, token));
        outcome = removalOutcome(result);
        const refused = refusedRemoval(result);
        if (refused) onRefused?.(refused);
      }
    } catch {
      // A rejected engine call restores the row, like an ordinary failure.
    } finally {
      void markLeaving(target, false);
    }
    if (outcome === 'failed' || outcome === 'unconfirmed') changeHidden(key);
    else {
      retired.current.add(key);
      if (isCurrentRemovalTarget(target)) {
        if (target.kind === 'torrent') {
          detailCache.current.delete(target.id);
          watched.current.delete(target.id);
        }
        noteRemoved([target.id]);
      }
    }
    return outcome;
  }, [changeHidden, isCurrentRemovalTarget, markLeaving]);

  const removeTransfer = useCallback(async (target: RemovalTarget, deleteFiles: boolean, onRefused?: (message: string) => void): Promise<RemovalOutcome> => {
    const key = removalKey(target);
    if (!key || hiddenRef.current.has(key) || !isCurrentRemovalTarget(target)) return 'failed';
    changeHidden(key, target);
    void markLeaving(target, true);
    return finishRemoval(target, deleteFiles, onRefused);
  }, [changeHidden, finishRemoval, isCurrentRemovalTarget, markLeaving]);

  const flushRemoval = useCallback(async () => {
    const p = pendingRemoval.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRemoval.current = null;
    dismissNotice(p.noticeId);
    const results = await Promise.all(p.targets.map((target) => finishRemoval(target, false)));
    const message = removalSummary(results);
    if (message) showNotice({ message, error: true });
    return { targets: p.targets, results };
  }, [dismissNotice, finishRemoval, showNotice]);

  const addAfterPendingRemoval = useCallback(
    async <T extends { ok: boolean; code?: string; id?: string }>(source: string | null, add: () => Promise<T>): Promise<T> => {
      const p = pendingRemoval.current;
      const res = await add();
      if (res.ok || res.code !== 'DUPLICATE' || !p || p !== pendingRemoval.current) return res;
      const candidates = p.targets.filter(isCurrentRemovalTarget);
      const rows: PendingRow[] = candidates.map((target) => {
        const download = target.kind === 'download'
          ? downloadsRef.current.find((row) => row.id === target.id && row.transferInstance === target.transferInstance)
          : undefined;
        return { id: target.id, urlDisplay: download?.urlDisplay, pageUrl: download?.pageUrl };
      });
      const conflicts = candidates.filter((_, index) => duplicateIsPendingRemoval(res.id, source, [rows[index]]));
      if (!conflicts.length) return res;
      const flushed = await flushRemoval();
      if (!flushed || conflicts.some((target) => flushed.results[flushed.targets.indexOf(target)] !== 'removed')) return res;
      return add();
    },
    [flushRemoval, isCurrentRemovalTarget]
  );

  const undoRemove = useCallback(() => {
    const p = pendingRemoval.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRemoval.current = null;
    for (const target of p.targets) {
      const key = removalKey(target);
      if (key) changeHidden(key);
      void markLeaving(target, false);
    }
    dismissNotice(p.noticeId);
  }, [changeHidden, dismissNotice, markLeaving]);

  const removeTransfers = useCallback((targets: readonly RemovalTarget[]) => {
    const selected: RemovalTarget[] = [];
    for (const target of targets) {
      const key = removalKey(target);
      if (!key || hiddenRef.current.has(key) || !isCurrentRemovalTarget(target)) continue;
      selected.push(target);
      changeHidden(key, target);
      void markLeaving(target, true);
    }
    if (!selected.length) {
      if (targets.length) showNotice({ message: engineActionMessages.bulk.remove.none({ failed: targets.length }), error: true });
      return false;
    }
    void flushRemoval();
    const ids = selected.filter((target) => target.kind === 'torrent').map((target) => target.id);
    if (ids.length) updatePending((m) => dropIds(m, ids, 'resume'));
    const noticeId = noticeSeq.current + 1;
    const timer = setTimeout(() => {
      if (pendingRemoval.current?.noticeId === noticeId) void flushRemoval();
    }, undoMs.current);
    pendingRemoval.current = { targets: selected, timer, noticeId };
    const removed = selected.length === 1 ? notices.engine.removed(selected[0].name) : notices.engine.removedMany(selected.length);
    const failed = targets.length - selected.length;
    showNotice({
      message: failed ? engineActionMessages.bulk.remove.partial({ done: selected.length, failed }) : removed,
      actionLabel: messageBarCopy.undo,
      onAction: () => {
        if (pendingRemoval.current?.noticeId === noticeId) undoRemove();
      },
    }, null);
    return true;
  }, [changeHidden, flushRemoval, isCurrentRemovalTarget, markLeaving, showNotice, undoRemove, updatePending]);

  // Leaving the app ends any undo window at once and saves the list for the next cold start.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') {
        flushRemoval();
        saveCacheNow();
      }
    });
    return () => sub.remove();
  }, [flushRemoval, saveCacheNow]);

  // So does a reload for another language, which Android doesn't report as leaving.
  useEffect(() => beforeLanguageReload(flushRemoval), [flushRemoval]);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  const defaultStoragePath = storageStatus?.path || settingsStore.getSettings().storage.defaultPath;
  // Read through a ref so startTorrent keeps one identity when the storage path changes.
  const defaultStoragePathRef = useRef(defaultStoragePath);
  defaultStoragePathRef.current = defaultStoragePath;

  const addTorrent = useCallback(
    (source: string, options: AddTorrentOptions = {}) => addAfterPendingRemoval(source, () => maglevEngine.addTorrent(source, options)),
    [addAfterPendingRemoval]
  );

  const resolveMetadata = useCallback(
    (source: string, timeoutMs: number = 30_000) => maglevEngine.resolveMetadata(source, timeoutMs),
    []
  );

  const startTorrent = useCallback(
    async (magnetUri: string, savePath?: string, sequential: boolean = false, selectedFileIndices?: number[]) => {
      const res = await addAfterPendingRemoval(magnetUri, () =>
        maglevEngine.addTorrent(magnetUri, {
          // The engine owns the default folder (storage policy); only pass an explicit override.
          outputFolder: savePath && savePath !== defaultStoragePathRef.current ? savePath : null,
          sequential,
          onlyFiles: selectedFileIndices && selectedFileIndices.length > 0 ? selectedFileIndices : null,
        })
      );
      if (res.ok === false) throw engineError(res.code, res.debugMessage, res.id, (res as { engineStopped?: boolean }).engineStopped);
      return res.id;
    },
    []
  );

  const setFilePriority = useCallback(
    async (id: string, fileIndex: number, priority: 0 | 1 | 2) => {
      let detail = detailCache.current.get(id);
      if (!detail) {
        await refreshDetail(id);
        detail = detailCache.current.get(id);
      }
      if (!detail) return false;
      const included = detail.files
        .filter((f) => (f.index === fileIndex ? priority > 0 : f.priority > 0))
        .map((f) => f.index);
      return (await maglevEngine.setIncludedFiles(id, included)).ok;
    },
    [refreshDetail]
  );

  const setFilePriorities = useCallback(
    (id: string, priorities: FilePriorityEntry[]) => maglevEngine.setFilePriorities(id, priorities),
    []
  );
  const reannounce = useCallback((id: string) => maglevEngine.reannounce(id), []);
  const getFreeSpace = useCallback(() => maglevEngine.getFreeSpace(), []);

  // Mobile data: asked once at start, again each time the app becomes active, and kept live by the native network
  // event while this screen tree is mounted. Unknown counts as not metered.
  const [onMeteredNetwork, setOnMeteredNetwork] = useState(false);
  const [networkOnline, setNetworkOnline] = useState(true);
  const refreshNetwork = useRef<() => void>(() => {});
  useEffect(() => {
    let alive = true;
    // An event that lands while a read is in flight is newer than that read, so the read must not overwrite it.
    let eventSeq = 0;
    const offNetwork = maglevEngine.onNetworkChanged((e) => {
      eventSeq += 1;
      if (!alive) return;
      setOnMeteredNetwork(e.metered && e.connected);
      setNetworkOnline(e.connected);
    });
    const refresh = () => {
      const seq = eventSeq;
      void maglevEngine
        .getNetworkState()
        .then((res) => {
          if (alive && res.ok && seq === eventSeq) {
            setOnMeteredNetwork(res.metered && res.connected);
            setNetworkOnline(res.connected !== false);
          }
        })
        .catch(() => {});
    };
    refreshNetwork.current = refresh;
    refresh();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => {
      alive = false;
      offNetwork();
      sub.remove();
    };
  }, []);
  // Offline only: look again every 10 s. The event normally reports the way back; this covers a phone where the
  // native network callback could not be registered.
  useEffect(() => {
    if (networkOnline) return;
    const poll = setInterval(() => refreshNetwork.current(), 10_000);
    return () => clearInterval(poll);
  }, [networkOnline]);
  const openLiveUpdateSettings = useCallback(() => maglevEngine.openLiveUpdateSettings(), []);

  const getPieceBitfield = useCallback(async (id: string) => {
    const cells = await maglevEngine.getPieceBitfield(id);
    const out = new Uint8Array(256);
    for (let i = 0; i < 256 && i < cells.length; i++) out[i] = cells[i];
    return out;
  }, []);

  const getTorrentDetail = useCallback(
    (id: string) => {
      if (!id) return null;
      const cached = detailCache.current.get(id);
      if (!cached) void refreshDetail(id);
      return cached ?? null;
    },
    [refreshDetail]
  );

  const watchDetail = useCallback(
    (id: string) => {
      watched.current.set(id, (watched.current.get(id) ?? 0) + 1);
      void refreshDetail(id);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const n = (watched.current.get(id) ?? 1) - 1;
        if (n <= 0) {
          watched.current.delete(id);
          detailCache.current.delete(id);
        } else {
          watched.current.set(id, n);
        }
      };
    },
    [refreshDetail]
  );

  // ---- URL downloads. The engine pushes its list on the next telemetry event. ----
  const probeUrl = useCallback((url: string, options: DownloadOptions = {}) => maglevEngine.probeUrl(url, options, 15_000), []);
  const probeStream = useCallback((url: string, options: DownloadOptions = {}) => maglevEngine.probeStream(url, options, 15_000), []);
  const resolveFreshStreamLink = useCallback(
    (frameUrl: string, foundUrl: string, userAgent: string, options: { cookie?: string | null; referer?: string | null } = {}) =>
      maglevEngine.resolveFreshStreamLink(frameUrl, foundUrl, userAgent, options, 12_000),
    [],
  );
  const startDownload = useCallback(
    (url: string, options: DownloadOptions = {}) => addAfterPendingRemoval(url, () => maglevEngine.addDownload(url, options)),
    [addAfterPendingRemoval]
  );
  const downloadCall = useCallback(
    async (action: keyof typeof engineActionMessages.download, call: () => Promise<ResumeResult>) => {
      const res = await call();
      if (!res.ok) showNotice({ message: engineText(res, engineActionMessages.download[action]), error: true });
      else if (res.held) showHeldNotice(res.forOthers, action === 'retry');
      return res.ok;
    },
    [showNotice, showHeldNotice]
  );
  const pauseDownload = useCallback((id: string) => downloadCall('pause', () => maglevEngine.pauseDownload(id)), [downloadCall]);
  const resumeDownload = useCallback((id: string) => downloadCall('resume', () => maglevEngine.resumeDownload(id)), [downloadCall]);
  const retryDownload = useCallback((id: string) => downloadCall('retry', () => maglevEngine.retryDownload(id)), [downloadCall]);
  const setDownloadLimits = useCallback(
    (id: string, downLimitBps: number) => downloadCall('setLimits', () => maglevEngine.setDownloadLimits(id, { downLimitBps })),
    [downloadCall]
  );
  const refreshDownloadUrl = useCallback((id: string, url: string, options: DownloadOptions = {}) => maglevEngine.refreshDownloadUrl(id, url, options), []);

  const startHttpStream = useCallback(async (id: string, fileIndex: number) => {
    const res = await maglevEngine.streamUrl(id, fileIndex);
    if (res.ok === false) throw engineError(res.code, res.debugMessage);
    return res.url;
  }, []);

  // Actions: every dependency is a stable callback, so this object is created once.
  const actions = useMemo<EngineActions>(
    () => ({
      checkClipboard,
      clearClipboardMagnet,
      pauseTorrent,
      resumeTorrent,
      pauseAll,
      resumeAll,
      startQueued,
      resumeHeldNotice: showHeldNotice,
      removeTransfer,
      removeTransfers,
      undoRemove,
      dismissNotice,
      acceptNoticeDismissal,
      showNotice,
      startTorrent,
      addTorrent,
      resolveMetadata,
      setFilePriority,
      setFilePriorities,
      reannounce,
      getFreeSpace,
      openLiveUpdateSettings,
      getPieceBitfield,
      getTorrentDetail,
      watchDetail,
      startHttpStream,
      refreshPermissions,
      refreshTransfers,
      retryEngine,
      restartEngine,
      probeUrl,
      probeStream,
      resolveFreshStreamLink,
      startDownload,
      pauseDownload,
      resumeDownload,
      retryDownload,
      setDownloadLimits,
      refreshDownloadUrl,
    }),
    [
      checkClipboard, clearClipboardMagnet, pauseTorrent, resumeTorrent, pauseAll, resumeAll, startQueued, showHeldNotice, removeTransfer,
      removeTransfers, undoRemove, dismissNotice, acceptNoticeDismissal, showNotice, startTorrent, addTorrent,
      resolveMetadata, setFilePriority, setFilePriorities, reannounce, getFreeSpace, openLiveUpdateSettings,
      getPieceBitfield, getTorrentDetail, watchDetail, startHttpStream, refreshPermissions, refreshTransfers, retryEngine,
      restartEngine, probeUrl, probeStream, resolveFreshStreamLink, startDownload, pauseDownload, resumeDownload, retryDownload,
      setDownloadLimits, refreshDownloadUrl,
    ]
  );
  const status = useMemo<EngineStatusValue>(() => ({ engineStatus, hasCachedList }), [engineStatus, hasCachedList]);
  const telemetryValue = useMemo<EngineTelemetryValue>(() => ({ telemetry, downloads, allDownloads, debridJobs, listsLive }), [telemetry, downloads, allDownloads, debridJobs, listsLive]);
  useEffect(() => telemetryStore.publish(telemetryValue), [telemetryValue]);
  const noticeValue = useMemo<EngineNoticeValue>(() => ({ notice }), [notice]);
  const completedValue = useMemo<EngineCompletedValue>(() => ({ lastCompleted }), [lastCompleted]);
  const stateValue = useMemo<EngineStateValue>(
    () => ({
      removingDl, clipboardMagnet, onMeteredNetwork, networkOnline, isNative, defaultStoragePath, storageStatus,
      permissionStatus, restartRequired, configWarning,
    }),
    [removingDl, clipboardMagnet, onMeteredNetwork, networkOnline, isNative, defaultStoragePath, storageStatus, permissionStatus, restartRequired, configWarning]
  );

  return (
    <EngineActionsContext.Provider value={actions}>
      <EngineStatusContext.Provider value={status}>
        <EngineStateContext.Provider value={stateValue}>
          <EngineNoticeContext.Provider value={noticeValue}>
            <EngineCompletedContext.Provider value={completedValue}>
              <EngineTelemetryContext.Provider value={telemetryValue}>{children}</EngineTelemetryContext.Provider>
            </EngineCompletedContext.Provider>
          </EngineNoticeContext.Provider>
        </EngineStateContext.Provider>
      </EngineStatusContext.Provider>
    </EngineActionsContext.Provider>
  );
};

function useRequired<T>(ctx: React.Context<T | null>, hook: string): T {
  const value = useContext(ctx);
  if (!value) throw new Error(`${hook} must be used within an EngineProvider`);
  return value;
}

/** Functions only. Never re-renders the caller on a telemetry tick. */
export function useEngineActions(): EngineActions {
  return useRequired(EngineActionsContext, 'useEngineActions');
}

/** Engine start state only (engineStatus, hasCachedList). */
export function useEngineStatus(): EngineStatusValue {
  return useRequired(EngineStatusContext, 'useEngineStatus');
}

/** Rows, link downloads and listsLive. Re-renders on every telemetry change. */
export function useEngineTelemetry(): EngineTelemetryValue {
  return useRequired(EngineTelemetryContext, 'useEngineTelemetry');
}

/**
 * As useEngineTelemetry while `active`. While it is off, the rows last read: new ones do not re-render the caller, because
 * a context that a render did not read (`use`, unlike `useContext`, may be skipped) does not wake it. Turning `active`
 * on is a render of its own, so the caller has the newest rows on that same frame.
 */
export function useEngineTelemetryWhile(active: boolean): EngineTelemetryValue {
  const held = useRef<EngineTelemetryValue | null>(null);
  if (active || !held.current) held.current = use(EngineTelemetryContext);
  if (!held.current) throw new Error('useEngineTelemetryWhile must be used within an EngineProvider');
  return held.current;
}

/** Network, storage, permissions, clipboard and the like. */
export function useEngineState(): EngineStateValue {
  return useRequired(EngineStateContext, 'useEngineState');
}

/** The bottom notice only. */
export function useEngineNotice(): EngineNoticeValue {
  return useRequired(EngineNoticeContext, 'useEngineNotice');
}

/** The last finished torrent only. */
export function useEngineLastCompleted(): EngineCompletedValue {
  return useRequired(EngineCompletedContext, 'useEngineLastCompleted');
}

/**
 * Everything, same shape as before the split. Re-renders on every telemetry tick, so screens that
 * need only part of it should use the narrow hooks above. Does not re-render on a detail refresh
 * (read `useDetailVersion()` for that).
 */
export function useMaglevEngine(): EngineContextType {
  const a = useRequired(EngineActionsContext, 'useMaglevEngine');
  const s = useRequired(EngineStatusContext, 'useMaglevEngine');
  const t = useRequired(EngineTelemetryContext, 'useMaglevEngine');
  const st = useRequired(EngineStateContext, 'useMaglevEngine');
  const n = useRequired(EngineNoticeContext, 'useMaglevEngine');
  const c = useRequired(EngineCompletedContext, 'useMaglevEngine');
  return useMemo(() => ({ ...a, ...s, ...t, ...st, ...n, ...c }), [a, s, t, st, n, c]);
}
