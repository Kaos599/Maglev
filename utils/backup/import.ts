/**
 * Restore: turns a parsed backup into changes. Pure: the engine, the stores and the file system are injected.
 * Settings and prefs replace what is there; torrents, downloads and video-site queues are only added, always paused.
 */
import { backupCopy } from '../../constants/copy.ts';
import type { MaglevSettings } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import { sanitizeSortByType } from '../../modules/maglev-engine/src/sortFolders.ts';
import { shareFileQueryId } from '../linkRecognised.ts';
import type { HistoryRestoreReceipt } from './history.ts';
import type { StatsSection } from '../stats/store.ts';
import type { AddTorrentOptions, DownloadOptions, DownloadResumeResult, EngineResult, RestoredTorrentResumeResult, TorrentAddResult, VideoQueue, VideoQueueQuality, VideoQueueRequest, VideoQueueStartAllResult } from '../../modules/maglev-engine/src/MaglevEngine.types.ts';
import {
  DEFAULT_SORT_FOLDERS,
  type SortCategoryId,
} from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import {
  PART_PREFS,
  PREF_KEYS,
  mergeDeviceBound,
  proxyLoginMoves,
  isPlainObject,
  isPortableDownloadUrl,
  normalizedMp3Bitrate,
  videoKindKey,
  videoRestoreKey,
  urlKey,
  sanitizeHistory,
  safeStats,
  type Backup,
  type BackupDownload,
  type BackupPart,
  type RestorePart,
  type BackupTorrent,
  type PrefKey,
  type BackupHistoryEntry,
} from './format.ts';

export interface ImportEngine {
  addTorrent(source: string, options: AddTorrentOptions): Promise<EngineResult<TorrentAddResult>>;
  addDownload(url: string, options: DownloadOptions): Promise<EngineResult<{ id: string; refreshed?: boolean; transferInstance?: string }>>;
  recheckRestoredTorrent?(id: string, backupInstanceId: string): Promise<EngineResult>;
  backupStartPauseEpoch?(): number | undefined;
  resumeRestoredTorrent?(id: string, backupInstanceId: string, pausesBefore?: number): Promise<RestoredTorrentResumeResult>;
  resumeRestoredDownload?(id: string, transferInstance: string, pausesBefore?: number): Promise<DownloadResumeResult>;
  /** The durable video-site path: reads each page again, picks the quality and adds the download. */
  videoQueueStart?(queue: VideoQueueRequest): Promise<EngineResult<{ id: string }>>;
  /** Releases a restored queue: it stops holding its adds and the downloads it already added start. */
  videoQueueStartAll?(id: string, pausesBefore?: number): Promise<VideoQueueStartAllResult>;
}

export interface ImportDeps {
  engine: ImportEngine;
  /** False allows the disclosed default fallback. An unverified destination requires another choice. */
  folderExists: (path: string) => boolean | 'review' | Promise<boolean | 'review'>;
  /** Info hashes (lowercase) of torrents already in the engine. */
  existingHashes: ReadonlySet<string>;
  /** Link downloads whose complete address is known. */
  existingUrls: readonly string[];
  existingDownloadIds?: readonly string[];
  /** Redacted local addresses can block admission but cannot prove a duplicate. */
  uncertainDownloads?: {
    directPaths: ReadonlyMap<string, ReadonlySet<string | null>>;
    directOrigins: ReadonlySet<string>;
    videoKeys: ReadonlySet<string>;
  };
  /** Page and media kind already in Transfers or in active video work. Null means video work could not be read. */
  existingVideoKeys?: ReadonlySet<string> | null;
  /** The Video quality setting on this phone, as a playlist quality. Used for a video whose own quality was not kept. */
  defaultVideoQuality?: () => VideoQueueQuality;
  /** Debrid services connected on this phone now, by id. */
  connectedDebrid?: () => Promise<readonly string[]>;
  currentSettings: MaglevSettings | null;
  applySettings: (settings: MaglevSettings) => void;
  /** Hands a pref to its store. Bookmark folders can carry both lists as one atomic restore. */
  applyPref: (key: PrefKey, value: unknown) => RemovedSecret | void | Promise<RemovedSecret | void>;
  /** Optional separate native push. Schedule credit requires explicit acknowledgement when supplied. */
  syncNative?: () => Promise<void | { ok: boolean }>;
  /** Adds the stats rows this phone does not have (part `stats`). */
  applyStats?: (section: StatsSection) => Promise<unknown>;
  /** Insert only missing normal history rows; never overwrite existing visits. */
  applyHistory?: (rows: BackupHistoryEntry[]) => Promise<HistoryRestoreReceipt>;
}

export { urlKey, videoKindKey };
export const pageKey = urlKey;

/** Match paths whose original query the engine may have removed from the display. */
export function downloadPathKey(url: string): string {
  const { origin, pathname } = new URL(url);
  return urlKey(origin + pathname);
}

/** Pending entries in nonbatch video work can materialize after the transfer snapshot is read. */
export function pendingVideoKeys(queues: readonly VideoQueue[]): Set<string> | null {
  const keys = new Set<string>();
  for (const queue of queues) {
    if (!queue || typeof queue.state !== 'string') return null;
    if (queue.batch || !['running', 'waitingNetwork', 'paused', 'full'].includes(queue.state)) continue;
    if (!Array.isArray(queue.entries)) return null;
    for (const entry of queue.entries) {
      if (!entry || typeof entry.result !== 'string') return null;
      if (!['waiting', 'reading', 'adding'].includes(entry.result)) continue;
      if (!isPortableDownloadUrl(entry.url)) continue;
      const kind = entry.kind === 'photo' || queue.quality === 'photo' ? 'photo' :
        entry.kind !== 'video' && queue.quality === 'audio' ? 'audio' : 'video';
      keys.add(videoKindKey(entry.url, kind));
    }
  }
  return keys;
}

export interface TorrentPlanItem {
  entry: BackupTorrent;
  /** The folder to use, or null for the default folder. */
  folder: string | null;
  fellBack: boolean;
}

export interface Plan<T> {
  toAdd: T[];
  duplicates: number;
  unavailable: number;
}

async function resolveFolder(folder: string | null, exists: ImportDeps['folderExists']): Promise<{ folder: string | null; fellBack: boolean } | null> {
  if (!folder) return { folder: null, fellBack: false };
  try {
    const usable = await exists(folder);
    if (usable === 'review') return null;
    return usable ? { folder, fellBack: false } : { folder: null, fellBack: true };
  } catch {
    return null;
  }
}

async function planTorrents(
  torrents: readonly BackupTorrent[],
  existingHashes: ReadonlySet<string>,
  folderExists: ImportDeps['folderExists'],
): Promise<Plan<TorrentPlanItem>> {
  const plan: Plan<TorrentPlanItem> = { toAdd: [], duplicates: 0, unavailable: 0 };
  for (const entry of torrents) {
    if (existingHashes.has(entry.infoHash.toLowerCase())) {
      plan.duplicates++;
      continue;
    }
    const r = await resolveFolder(entry.folder, folderExists);
    if (!r) {
      plan.unavailable++;
      continue;
    }
    plan.toAdd.push({ entry, ...r });
  }
  return plan;
}

type DownloadPlanItem = { entry: BackupDownload; folder: string | null; fellBack: boolean; repeats: number };
type DownloadPlan = Plan<DownloadPlanItem> & {
  videos: DownloadPlanItem[];
  expired: number;
  rejected: number;
};

async function planDownloads(
  downloads: readonly BackupDownload[],
  existingUrls: readonly string[],
  existingVideoKeys: ReadonlySet<string> | null,
  uncertain: ImportDeps['uncertainDownloads'],
  folderExists: ImportDeps['folderExists'],
): Promise<DownloadPlan> {
  const have = new Set(existingUrls.map(urlKey));
  const fileVideos = new Map<string, string>();
  const planned = new Map<string, DownloadPlanItem>();
  const plan: DownloadPlan = { toAdd: [], videos: [], duplicates: 0, unavailable: 0, expired: 0, rejected: 0 };
  for (const entry of downloads) {
    if (!isPortableDownloadUrl(entry.url) || (entry.video?.page != null && !isPortableDownloadUrl(entry.video.page))) {
      plan.rejected++;
      continue;
    }
    let key: string;
    let choice: string | null = null;
    if (entry.video) {
      if (!entry.video.page) {
        plan.expired++;
        continue;
      }
      if (existingVideoKeys === null) {
        plan.rejected++;
        continue;
      }
      key = videoKindKey(entry.video.page, entry.video.kind);
      choice = videoRestoreKey(entry);
      const previous = fileVideos.get(key);
      // The native queue can keep one sound file per page, even if this old file listed two formats.
      if (previous !== undefined && previous !== choice) {
        plan.rejected++;
        continue;
      }
      const existing = existingVideoKeys.has(key);
      if (!existing && (uncertain?.videoKeys.has(key) ||
          uncertain?.videoKeys.has(videoKindKey(entry.video.page.split('?')[0], entry.video.kind)))) {
        plan.rejected++;
        continue;
      }
      if (existing) {
        if (choice !== null) fileVideos.set(key, choice);
        plan.duplicates++;
        continue;
      }
    } else {
      key = urlKey(entry.url);
      if (have.has(key)) {
        plan.duplicates++;
        continue;
      }
      const possibleFiles = uncertain?.directPaths.get(downloadPathKey(entry.url));
      const shareId = possibleFiles ? shareFileQueryId(entry.url) : null;
      if ((possibleFiles && (shareId === null || possibleFiles.has(null) || possibleFiles.has(shareId))) ||
          uncertain?.directOrigins.has(new URL(entry.url).origin)) {
        plan.rejected++;
        continue;
      }
    }
    // A planned add can fail. Its other copies share that outcome without another engine call.
    const earlier = planned.get(key);
    if (earlier) {
      earlier.repeats++;
      continue;
    }
    const r = await resolveFolder(entry.folder, folderExists);
    if (!r) {
      plan.unavailable++;
      continue;
    }
    // An unavailable folder cannot reserve the only sound format for this page.
    if (choice !== null) fileVideos.set(key, choice);
    const item = { entry, ...r, repeats: 0 };
    planned.set(key, item);
    if (entry.video) plan.videos.push(item);
    else plan.toAdd.push(item);
  }
  return plan;
}

/**
 * The Video quality setting as a queue height. Restored videos keep the phone's own limit: a 360p setting must not
 * become 480p, and a 1440p or 2160p setting must not fall back to "best" (which stops at 1080p).
 */
export function restoreVideoQuality(setting: string | undefined): VideoQueueQuality {
  if (setting === 'best') return 'best';
  if (setting === '2160' || setting === '1440' || setting === '1080' || setting === '720' || setting === '480' || setting === '360') return `${setting}p`;
  // "Ask for quality" has nobody to ask in a background queue; 720p is what the Choose videos screen uses for it too.
  return '720p';
}

/** The most entries one queue takes. */
const QUEUE_LIMIT = 500;

/** The site a page link belongs to: a queue stops reading the rest of its entries when one site rate-limits, so sites never share one. */
function siteOf(page: string): string {
  try {
    return new URL(page).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

type VideoGroup = {
  request: Pick<VideoQueueRequest, 'quality' | 'audio' | 'folder' | 'entries'>;
  repeats: number;
  fallbacks: number;
};

/** Groups video downloads that share one site, quality, sound choice and folder: a queue holds one of each. */
function videoGroups(items: readonly DownloadPlanItem[], defaultQuality: VideoQueueQuality): VideoGroup[] {
  const groups = new Map<string, VideoGroup[]>();
  items.forEach(({ entry, folder, fellBack, repeats }, i) => {
    const v = entry.video as NonNullable<BackupDownload['video']>;
    const audio = v.kind === 'audio' && v.audio ? v.audio : null;
    // A photo's page link carries its place in the post (`img_index`), so the queue saves that photo, not the first video.
    const quality: VideoQueueQuality = v.kind === 'photo' ? 'photo' : audio ? 'audio' : defaultQuality;
    // Only what the user chose goes in: the audio quality (not kept) stays the phone's own setting.
    const sound: Record<string, string> | null = audio
      ? { audioFormat: audio.format, ...(audio.format === 'mp3' ? { mp3Bitrate: String(normalizedMp3Bitrate(audio.mp3Bitrate) || 'variable') } : {}) }
      : null;
    const key = JSON.stringify([siteOf(v.page as string), quality, sound, folder]);
    const batches = groups.get(key) ?? [];
    let batch = batches[batches.length - 1];
    if (!batch || batch.request.entries.length === QUEUE_LIMIT) {
      const request: VideoGroup['request'] = {
        quality, ...(sound ? { audio: sound as unknown as VideoQueueRequest['audio'] } : {}), ...(folder ? { folder } : {}), entries: [],
      };
      batch = { request, repeats: 0, fallbacks: 0 };
      batches.push(batch);
      groups.set(key, batches);
    }
    batch.request.entries.push({ id: `restore-${i}`, title: entry.name, url: v.page as string });
    batch.repeats += repeats;
    if (fellBack) batch.fallbacks++;
  });
  return [...groups.values()].flat();
}

/**
 * A secret the restore left out. One saved on this phone goes when the backup points its owner at another address, or uses
 * no proxy at all; the private key in a feed's link (`feedKey`) is never in a backup.
 */
export type RemovedSecret = 'assistantKey' | 'proxyLogin' | 'proxyLoginNoProxy' | 'feedKey';

export interface RestoreResult {
  settingsApplied: boolean;
  prefsApplied: PrefKey[];
  torrentsAdded: number;
  torrentsSkipped: number;
  torrentsFailed: number;
  downloadsAdded: number;
  downloadsSkipped: number;
  downloadsFailed: number;
  /** Video-site downloads handed to the queue: their pages are read and added afterwards, so each can still fail there. */
  downloadsQueued: number;
  /** Video-site downloads an old backup kept no page link for: their file links have expired, so they are skipped. */
  downloadsExpired: number;
  /** Debrid services that were connected on the old phone and are not here: the screen says "Sign in again to <service>". */
  debridSignIn: string[];
  /** Secrets removed because the backup uses another address for them: the screen says which and why. */
  secretsRemoved: RemovedSecret[];
  foldersUnavailable: number;
  defaultFolderCount: number;
  /** Fresh native add receipts that "Start all" can safely use. */
  addedTorrents: { id: string; backupInstanceId: string }[];
  addedDownloads: { id: string; transferInstance: string }[];
  /** Restored video queues: they hold their downloads paused until "Start all" releases them. */
  addedQueueIds: string[];
  /** Type folders whose custom names weren't valid and reverted to default during restore. */
  resetSortFolders: SortCategoryId[];
  historyAdded: number;
  historySkipped: number;
  historyFailed: boolean;
  statsFailed: boolean;
}

/** Apply only the settings the file actually supplied. Normalized defaults are useful for previews, not for writes. */
function overlaySettings<T extends object>(local: T, patch: Record<string, unknown>): T {
  const result = { ...local } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    const previous = result[key];
    result[key] = isPlainObject(previous) && isPlainObject(value) ? overlaySettings(previous, value) : value;
  }
  return result as T;
}

/** Applies the chosen parts. Never throws: a failed item is counted, not raised. */
export async function restoreBackup(backup: Backup, parts: ReadonlySet<RestorePart>, deps: ImportDeps): Promise<RestoreResult> {
  const result: RestoreResult = {
    settingsApplied: false,
    prefsApplied: [],
    torrentsAdded: 0,
    torrentsSkipped: 0,
    torrentsFailed: parts.has('torrents') ? backup.rejectedTorrents ?? 0 : 0,
    downloadsAdded: 0,
    downloadsSkipped: 0,
    downloadsFailed: parts.has('downloads') ? (backup.rejectedDownloads ?? 0) + (backup.omittedDownloadLinks ?? 0) : 0,
    downloadsQueued: 0,
    downloadsExpired: 0,
    debridSignIn: [],
    secretsRemoved: [],
    foldersUnavailable: 0,
    defaultFolderCount: 0,
    addedTorrents: [],
    addedDownloads: [],
    addedQueueIds: [],
    resetSortFolders: [],
    historyAdded: 0,
    historySkipped: 0,
    historyFailed: false,
    statsFailed: parts.has('stats') && backup.statsRejected === true,
  };

  const suppliedSettings = !backup.settingsPatch || Object.keys(backup.settingsPatch).length > 0;
  if (parts.has('settings') && backup.settings && deps.currentSettings && suppliedSettings) {
    try {
      const incoming = backup.settingsPatch
        ? overlaySettings(deps.currentSettings, backup.settingsPatch)
        : backup.settings;
      if (backup.settingsPatch && sanitizeSortByType(incoming.storage.sortByType).resetCategories.length > 0) {
        throw new Error('Restored type-folder names would replace a local name');
      }
      const patch = backup.settingsPatch;
      if (patch && Object.keys(patch).length === 1 && isPlainObject(patch.network) &&
          Object.keys(patch.network).length === 1 && Object.hasOwn(patch.network, 'proxy') &&
          proxyLoginMoves(incoming, deps.currentSettings)) {
        throw new Error('A different proxy would receive the local login');
      }
      deps.applySettings(mergeDeviceBound(incoming, deps.currentSettings));
      result.settingsApplied = true;
      result.resetSortFolders = backup.resetSortFolders ? [...backup.resetSortFolders] : [];
    } catch {
      // settings stay as they were
    }
  }
  for (const part of ['settings', 'browser', 'bookmarks', 'search', 'feeds', 'schedule', 'assistant'] as const) {
    if (!parts.has(part)) continue;
    // Legacy files can supply just one list. A rejected half of a pair invalidates the transaction.
    if (part === 'bookmarks' && PART_PREFS.bookmarks.some((key) => backup.rejectedPrefs?.includes(key))) continue;
    if (part === 'bookmarks' && backup.prefs[PREF_KEYS.bookmarks] !== undefined && backup.prefs[PREF_KEYS.bookmarkFolders] !== undefined) {
      try {
        await deps.applyPref(PREF_KEYS.bookmarkFolders, {
          kind: 'maglev-bookmark-restore-v1',
          bookmarks: backup.prefs[PREF_KEYS.bookmarks],
          folders: backup.prefs[PREF_KEYS.bookmarkFolders],
        });
        result.prefsApplied.push(PREF_KEYS.bookmarkFolders, PREF_KEYS.bookmarks);
      } catch {
        // Neither list is credited when the category cannot be restored.
      }
      continue;
    }
    for (const key of PART_PREFS[part]) {
      const value = backup.prefs[key];
      if (value === undefined) continue;
      try {
        const removed = await deps.applyPref(key, value);
        result.prefsApplied.push(key);
        if (removed) result.secretsRemoved.push(removed);
      } catch {
        // A durable setting may still be waiting for native confirmation.
      }
    }
  }
  const needsSync = (key: PrefKey) => key === PREF_KEYS.schedule || key === PREF_KEYS.feeds || key === PREF_KEYS.feedAutomation;
  if (deps.syncNative && result.prefsApplied.some(needsSync)) {
    try {
      const confirmation = await deps.syncNative();
      if (confirmation === undefined) {
        result.prefsApplied = result.prefsApplied.filter((key) => key !== PREF_KEYS.schedule);
      } else if (confirmation.ok !== true) throw new Error('Native sync failed');
    } catch {
      result.prefsApplied = result.prefsApplied.filter((key) => !needsSync(key));
    }
  }

  if (parts.has('stats') && backup.stats) {
    try {
      if (!deps.applyStats) throw new Error('Stats are unavailable');
      const verified = backup.v === 2 && backup.stats.v === 2 && backup.statsRedacted === true;
      await deps.applyStats(safeStats(backup.stats, verified ? backup : undefined));
    } catch {
      result.statsFailed = true;
    }
  }

  if (parts.has('history') && backup.history) {
    try {
      if (!deps.applyHistory) throw new Error('History is unavailable');
      const receipt = await deps.applyHistory(sanitizeHistory(backup.history));
      result.historyAdded = receipt.added;
      result.historySkipped = receipt.skipped;
    } catch {
      result.historyFailed = true;
    }
  }

  if (parts.has('torrents')) {
    const plan = await planTorrents(backup.torrents, deps.existingHashes, deps.folderExists);
    result.torrentsSkipped = plan.duplicates;
    result.torrentsFailed += plan.unavailable;
    result.foldersUnavailable += plan.unavailable;
    for (const { entry, folder, fellBack } of plan.toAdd) {
      const options: AddTorrentOptions & { restoreFromBackup: true } = { paused: true, ...(folder !== null ? { outputFolder: folder } : {}), onlyFiles: entry.onlyFiles, restoreFromBackup: true };
      let res: EngineResult<TorrentAddResult>;
      try {
        res = await deps.engine.addTorrent(entry.magnet, options);
      } catch {
        result.torrentsFailed++;
        continue;
      }
      if (res.ok) {
        result.torrentsAdded++;
        if (fellBack) result.defaultFolderCount++;
        const { id, backupInstanceId } = res;
        if (id !== entry.infoHash || res.infoHash !== id || res.repaired ||
            typeof backupInstanceId !== 'string' || !/^[0-9a-f]{32}$/.test(backupInstanceId)) continue;
        result.addedTorrents.push({ id, backupInstanceId });
        // Files may already be at the saved folder: ask the engine to check this exact row.
        try {
          await deps.engine.recheckRestoredTorrent?.(id, backupInstanceId);
        } catch {
          // It stays paused if the check fails.
        }
      } else if (res.code === 'DUPLICATE') {
        result.torrentsSkipped++;
      } else {
        result.torrentsFailed++;
      }
    }
  }

  if (parts.has('downloads')) {
    const plan = await planDownloads(
      backup.downloads,
      deps.existingUrls,
      deps.existingVideoKeys === undefined ? new Set<string>() : deps.existingVideoKeys,
      deps.uncertainDownloads,
      deps.folderExists,
    );
    result.downloadsSkipped = plan.duplicates;
    result.downloadsFailed += plan.rejected + plan.unavailable;
    result.foldersUnavailable += plan.unavailable;
    result.downloadsExpired = plan.expired;
    const seenDownloadIds = new Set(deps.existingDownloadIds);
    for (const { entry, folder, fellBack, repeats } of plan.toAdd) {
      const options: DownloadOptions & { restoreFromBackup: true } = { name: entry.name || null, folder, paused: true, restoreFromBackup: true };
      try {
        const res = await deps.engine.addDownload(entry.url, options);
        if (res.ok && res.refreshed !== true && /^dl_[0-9a-f]{32}$/.test(res.id) && !seenDownloadIds.has(res.id) &&
            typeof res.transferInstance === 'string' && /^[0-9a-f]{32}$/.test(res.transferInstance)) {
          seenDownloadIds.add(res.id);
          result.downloadsAdded++;
          if (fellBack) result.defaultFolderCount++;
          result.downloadsSkipped += repeats;
          result.addedDownloads.push({ id: res.id, transferInstance: res.transferInstance });
        } else {
          // The engine can report a conflict for a waiting link on a path whose original query was lost.
          result.downloadsFailed += 1 + repeats;
        }
      } catch {
        result.downloadsFailed += 1 + repeats;
      }
    }
    // Video-site downloads go through the same queue the Choose videos screen uses, so each page is read again.
    if (plan.videos.length > 0) {
      const start = deps.engine.videoQueueStart?.bind(deps.engine);
      const groups = videoGroups(plan.videos, deps.defaultVideoQuality?.() ?? 'best');
      const seenQueueIds = new Set<string>();
      for (const { request: g, repeats, fallbacks } of groups) {
        let ok = false;
        try {
          const res = start ? await start({ title: backupCopy.restoredQueueTitle, pageUrl: g.entries[0].url, signIn: 'auto', paused: true, ...g }) : null;
          if (res?.ok && typeof res.id === 'string' && res.id.trim() && !seenQueueIds.has(res.id)) {
            seenQueueIds.add(res.id);
            result.addedQueueIds.push(res.id);
            ok = true;
          }
        } catch {
          ok = false;
        }
        if (ok) {
          result.downloadsQueued += g.entries.length;
          result.defaultFolderCount += fallbacks;
          result.downloadsSkipped += repeats;
        } else {
          result.downloadsFailed += g.entries.length + repeats;
        }
      }
    }
  }

  if (parts.has('settings') && backup.debridServices?.length && deps.connectedDebrid) {
    let here: readonly string[] = [];
    try {
      here = await deps.connectedDebrid();
    } catch {
      here = [];
    }
    result.debridSignIn = backup.debridServices.filter((s) => !here.includes(s));
  }
  return result;
}

type StartTargets = Pick<RestoreResult, 'torrentsAdded' | 'addedTorrents' | 'addedDownloads' | 'addedQueueIds'>;

export interface StartAddedResult {
  started: number;
  torrentsNotStarted: number;
  torrentsHeld: number;
  torrentsMissing: number;
  pending: StartTargets;
  downloadsHeld: number;
  downloadsMissing: number;
  queuesMissing: number;
  individualResume: boolean;
}

export function hasStartTargets(targets: StartTargets): boolean {
  return targets.addedTorrents.length + targets.addedDownloads.length + targets.addedQueueIds.length > 0;
}

// A torrent may fail after its metadata has admitted a start. Only keep refusals known to precede that change.
const torrentResumeRefusals = new Set([
  'BUSY', 'INVALID_STATE', 'UNSUPPORTED', 'ENGINE_UNAVAILABLE', 'STORAGE_UNAVAILABLE',
  'MEMBER_ACCESS_DENIED', 'METADATA_TIMEOUT',
]);

// These refusals precede native admission. An uncertain reply may hide a start followed by a manual pause.
const directResumeRefusals = new Set([
  'BUSY', 'BLOCKED', 'INVALID_STATE', 'ENGINE_UNAVAILABLE', 'NOT_INITIALIZED', 'PERMISSION', 'STORAGE_UNAVAILABLE',
]);

/** Starts restored items and retains the targets that may need another attempt. */
export async function startAdded(
  result: StartTargets,
  engine: Pick<ImportEngine, 'backupStartPauseEpoch' | 'resumeRestoredTorrent' | 'resumeRestoredDownload' | 'videoQueueStartAll'>,
): Promise<StartAddedResult> {
  const pausesBefore = engine.backupStartPauseEpoch?.();
  let started = 0;
  let torrentsMissing = 0;
  let torrentsHeld = 0;
  let downloadsHeld = 0;
  let downloadsMissing = 0;
  let queuesMissing = 0;
  let individualResume = false;
  const pending: StartTargets = { torrentsAdded: result.torrentsAdded, addedTorrents: [], addedDownloads: [], addedQueueIds: [] };
  for (const target of result.addedTorrents) {
    try {
      const r = await engine.resumeRestoredTorrent?.(target.id, target.backupInstanceId, pausesBefore);
      if (r?.ok === true && r.held === true && r.started === undefined) {
        torrentsHeld++;
        pending.torrentsAdded--;
        continue;
      }
      if (r?.ok === true && (r.held === undefined || r.held === false) &&
          (r.started === true || r.started === undefined)) {
        if (r.started === true) started++;
        pending.torrentsAdded--;
        continue;
      }
      if (r?.ok === false && !('started' in r) && !('held' in r)) {
        if (r.code === 'NOT_FOUND') {
          torrentsMissing++;
          pending.torrentsAdded--;
          continue;
        }
        if (torrentResumeRefusals.has(r.code)) {
          pending.addedTorrents.push(target);
          continue;
        }
      }
    } catch {
      // A lost reply can hide a start followed by a manual pause.
    }
    pending.torrentsAdded--;
    individualResume = true;
  }
  for (const target of result.addedDownloads) {
    try {
      const r = await engine.resumeRestoredDownload?.(target.id, target.transferInstance, pausesBefore);
      if (r?.ok === true && r.held === true && r.started === undefined) {
        downloadsHeld++;
      } else if (r?.ok === true && !r.held && (r.started === true || r.started === undefined)) {
        if (r.started) started++;
      } else if (r?.ok === false && !('started' in r) && !('held' in r)) {
        if (r.code === 'NOT_FOUND') downloadsMissing++;
        else if (directResumeRefusals.has(r.code)) pending.addedDownloads.push(target);
        else individualResume = true;
      } else {
        individualResume = true;
      }
    } catch {
      individualResume = true;
    }
  }
  // A held queue is released even when it hasn't added anything yet.
  for (const id of result.addedQueueIds) {
    try {
      const r = await engine.videoQueueStartAll?.(id, pausesBefore);
      if (r?.ok) {
        started += r.started;
        downloadsHeld += r.downloadsHeld ?? 0;
        if (r.individualResume) individualResume = true;
        if (r.pending !== true) continue;
      } else if (r?.code === 'INVALID_STATE') {
        individualResume = true;
        continue;
      } else if (r?.code === 'NOT_FOUND') {
        queuesMissing++;
        continue;
      }
    } catch {
      // Keep the target for another attempt.
    }
    pending.addedQueueIds.push(id);
  }
  return { started, torrentsNotStarted: pending.torrentsAdded, torrentsHeld, torrentsMissing, pending, downloadsHeld, downloadsMissing, queuesMissing, individualResume };
}
