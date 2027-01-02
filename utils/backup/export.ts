/**
 * Builds the backup object from what the app already has. Pure: the engine and the stores are injected.
 */
import { SETTINGS_SCHEMA_VERSION, type MaglevSettings } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import type { StatsSection } from '../stats/store.ts';
import { retainedHistory } from './history.ts';
import { checkedWatches } from '../watch/logic.ts';
import { isPhotoName } from '../videoSiteRefresh.ts';
import { photoPosition } from '../videoSites.ts';
import type { DownloadSnapshot, Snapshot } from '../../modules/maglev-engine/src/MaglevEngine.types.ts';
import {
  BACKUP_EXTENSION,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  ALL_BACKUP_PARTS,
  BROWSER_RESTORE_KEYS,
  PART_PREFS,
  PREF_KEYS,
  buildMagnet,
  canonicalBrowserBackupPrefs,
  isPlainObject,
  isBackupWebUrl,
  hasDownloadUrlSecret,
  urlKey,
  videoKindKey,
  videoRestoreKey,
  scrubPref,
  scrubSecrets,
  scrubUrl,
  sanitizeHistory,
  safeStats,
  stripDeviceBound,
  type Backup,
  type BackupDownload,
  type BackupTorrent,
  type BackupVideo,
  type PrefKey,
  type BackupPart,
  type PublicStats,
} from './format.ts';

export interface TorrentRestoreData {
  id?: string;
  backupInstanceId?: string | null;
  addedAt?: number;
  finishedAt?: number;
  noSite?: boolean;
  privateDiscovery?: boolean;
  metadataKnown?: boolean;
  trackers: string[];
  files: { index: number; included: boolean }[];
}

/** A selected public transfer could not be read. Private transfers are skipped normally. */
export class TransferReadError extends Error {}

export interface ExportDeps {
  /** Device exports must abort if a selected public transfer cannot be collected. */
  requireTorrentDetails?: boolean;
  requireWholeDownloadLinks?: boolean;
  appVersion: string;
  now: () => number;
  settings: MaglevSettings | null;
  /** The parsed kv value for a key, or undefined when nothing is stored. */
  readPref: (key: PrefKey) => unknown;
  torrents: Snapshot[];
  downloads: DownloadSnapshot[];
  /** Trackers and file selection for one torrent (from getDetail). Null when the engine can't say. */
  torrentData: (id: string) => Promise<TorrentRestoreData | null>;
  /** Stats rows, only when the user ticked "Include stats". Left out of the file otherwise. */
  stats?: StatsSection | null;
  /** Debrid services that have a key on this phone, by id. Never the key. */
  debridServices?: readonly string[];
  /** Reads only normal saved history, and only after this export selects it. */
  readHistory?: () => Promise<unknown>;
}

export type ExportOptions = {
  parts?: readonly BackupPart[];
  includeStats?: boolean;
  scheduled?: boolean;
  /** The links of the scheduled copy this one follows. Read only when a listed download has no whole link of its own. */
  savedDownloads?: () => Promise<readonly BackupDownload[]>;
};
export function exportParts(opts: ExportOptions = {}): Set<BackupPart> {
  return new Set(opts.parts === undefined ? ALL_BACKUP_PARTS.filter((p) => p !== 'history') : opts.parts.filter((p) => ALL_BACKUP_PARTS.includes(p)));
}

/** The assistant prefs without anything that points at a key. The key itself lives in secure store and is never read. */
function assistantForExport(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const { keyRef: _keyRef, tokensUsed: _tokensUsed, warningAcceptedAt: _warning, capabilitiesSeenAt: _seen, ...rest } = raw;
  return rest;
}

/** Search prefs without per-site check state, recents and cookies' bookkeeping. */
function searchForExport(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const { clearances: _c, needsCheck: _n, recents: _r, fixHintDismissedAt: _f, ...rest } = raw as Record<string, unknown>;
  return rest;
}

const pickKeys = (raw: unknown, keys: readonly string[]): unknown => {
  if (!isPlainObject(raw)) return raw;
  const out: Record<string, unknown> = {};
  for (const k of keys) if (raw[k] !== undefined) out[k] = raw[k];
  return out;
};

/** Update prefs without the update file, the check history and the refused list: those belong to this phone. */
function updateForExport(raw: unknown): unknown {
  return pickKeys(raw, ['updateMode', 'updateAutoCheck', 'showHighlights', 'videoSitesAuto', 'videoSitesMobile']);
}

/** Watches without what they have already seen: a restored watch checks afresh and does not announce old results. */
function watchForExport(raw: unknown): unknown {
  if (!Array.isArray(raw)) throw new Error('Invalid watch list');
  checkedWatches(raw);
  return raw.map((w) => ({ ...w, seen: [], lastCheckedAt: 0, lastNewAt: 0, lastNewName: '' }));
}

/** The stored string of the clipboard switch and the Transfers name lines is a bare "0" / "1" / number: wrap it so it is an object. */
function clipboardForExport(raw: unknown): unknown {
  return { on: raw !== 0 && raw !== false && raw !== '0' };
}
function nameLinesForExport(raw: unknown): unknown {
  return typeof raw === 'number' ? { lines: raw } : raw;
}

/** One pref the way it goes into the file. Keys not named here travel as stored. */
export function prefForExport(key: PrefKey, value: unknown): unknown {
  switch (key) {
    case PREF_KEYS.browser: {
      if (!isPlainObject(value)) return {};
      // Site exceptions reveal hosts and are never applied on restore.
      // Saved ad, pop-up and redirect lists can also contain private edits.
      const prefs = canonicalBrowserBackupPrefs(value);
      const { showSiteIcons, ...withoutIcons } = prefs;
      return pickKeys(typeof showSiteIcons === 'boolean' ? prefs : withoutIcons, [
        ...BROWSER_RESTORE_KEYS,
        'adBlock', 'filterLists', 'builtInApplied', 'customLists', 'filterAutoApplied',
        'searchEngine', 'customEngines', 'popupPolicy', 'blockThirdPartyCookies', 'httpsFirst', 'globalPrivacyControl',
        'saveHistory', 'suggestFromHistory', 'clearHistoryOnClose', 'keepPrivateSiteChoices', 'showFrequentSites',
        'lyrics', 'shareAction', 'openLinksFromApps',
      ]);
    }
    case PREF_KEYS.assistant:
      return assistantForExport(value);
    case PREF_KEYS.search:
      return searchForExport(value);
    case PREF_KEYS.update:
      return updateForExport(value);
    case PREF_KEYS.lists:
      return pickKeys(value, ['listsAutoCheck']);
    case PREF_KEYS.openSubtitles:
      return pickKeys(value, ['useForAuto']);
    case PREF_KEYS.watch:
      return watchForExport(value);
    case PREF_KEYS.clipboard:
      return clipboardForExport(value);
    case PREF_KEYS.transfersNameLines:
    case PREF_KEYS.filesNameLines:
      return nameLinesForExport(value);
    default:
      return value;
  }
}

function torrentToBackup(s: Snapshot, data: TorrentRestoreData, exactSelection: boolean): BackupTorrent {
  const name = scrubSecrets(s.name);
  const files = data.files;
  const included = files.filter((f) => f.included).map((f) => f.index);
  // Live detail describes listed files, so persist the selected indices directly.
  const onlyFiles = exactSelection || files.length === 0 || included.length < files.length ? included.sort((a, b) => a - b) : null;
  return {
    magnet: buildMagnet(s.id, name, data.trackers.map(scrubUrl)),
    infoHash: s.id.toLowerCase(),
    name,
    folder: s.outputFolder || null,
    onlyFiles,
    paused: s.pausedBy === 'user' || (s.state === 'PAUSED' && !s.pausedBy),
    state: s.state,
    addedAt: s.addedAt,
  };
}

/** A download read from a video site, or a saved stream: its file address is signed and dies, so only the page link can bring it back. */
function isVideoDownload(d: DownloadSnapshot): boolean {
  return d.fromRead === true || !!d.stream;
}

const AUDIO_EXTENSIONS = new Set(['m4a', 'mp3', 'opus', 'ogg', 'oga', 'flac', 'wav', 'aac', 'weba']);

function downloadExtension(d: DownloadSnapshot): string {
  return /\.([a-z0-9]{2,5})$/i.exec(d.name)?.[1]?.toLowerCase() ?? '';
}

/** The format and bitrate the user picked for a sound-only download, or null for a video. */
function audioChoice(d: DownloadSnapshot): BackupVideo['audio'] | null {
  if (d.audioConvert) {
    const { format, kbps } = d.audioConvert;
    return format === 'mp3' ? { format, mp3Bitrate: kbps > 0 ? kbps : 0 } : { format };
  }
  if (d.extractAudio) return { format: 'm4a' };
  // A sound-only file that needed no conversion or extraction (plain AAC) carries no flag: its extension is the only trace.
  const ext = downloadExtension(d);
  if (ext === 'm4a' || ext === 'aac') return { format: 'm4a' };
  if (ext === 'mp3') return { format: 'mp3', mp3Bitrate: 0 };
  if (ext === 'opus' || ext === 'ogg') return { format: 'opus' };
  return null;
}

function downloadPage(d: DownloadSnapshot): string | null {
  return d.fromRead === true && isBackupWebUrl(d.pageUrl) ? d.pageUrl : null;
}

function privateDownload(d: DownloadSnapshot): boolean {
  return !!(d.privateTab || d.secretLink || d.debridJobId || d.stats?.noSite);
}

/** The kind recorded by a transfer, using the filename for older audio or photo rows. */
export function downloadMediaKind(d: DownloadSnapshot): BackupVideo['kind'] {
  if (d.sound ?? (!!d.audioConvert || !!d.extractAudio || AUDIO_EXTENSIONS.has(downloadExtension(d)))) return 'audio';
  return !d.stream && isPhotoName(d.name) ? 'photo' : 'video';
}

/** What a backup says about a listed download besides its link. */
function downloadFacts(d: DownloadSnapshot): Omit<BackupDownload, 'url' | 'video'> {
  return {
    name: scrubSecrets(d.name),
    folder: d.folder || null,
    // Same rule as a torrent: a pause a rule made (storage full, Wi-Fi only...) is not the user's choice.
    paused: d.pausedBy === 'user' || (d.state === 'paused' && !d.pausedBy),
    state: d.state,
    addedAt: d.addedAt,
  };
}

/** A link download that can be asked for again. Null for one that needs a new link, or has no http(s) address. */
export function downloadToBackup(d: DownloadSnapshot): BackupDownload | null {
  // A debrid link is private to the account and expires; the backup could only hold its host.
  if (privateDownload(d) || hasDownloadUrlSecret(downloadPage(d) ?? d.urlDisplay)) return null;
  const common = downloadFacts(d);
  if (isVideoDownload(d)) {
    // A stream saved from a browser page is one of possibly several on it; reading the page again would pick the first video, not this one.
    const page = downloadPage(d);
    const kind = downloadMediaKind(d);
    const audio = kind === 'audio' ? audioChoice(d) : null;
    if (kind === 'audio' && !audio) return null;
    const video: BackupVideo = { page, kind, ...(audio ? { audio } : {}) };
    // Without a page link the entry is kept so restore can say how many could not come back.
    const shown = page ?? (isBackupWebUrl(d.urlDisplay) ? d.urlDisplay : null);
    if (!shown) return null;
    return { url: shown, video, ...common };
  }
  // A plain link that stopped working has no page to read again.
  if (d.state === 'needs_link') return null;
  if (!isBackupWebUrl(d.urlDisplay)) return null;
  return { url: d.urlDisplay, ...common };
}

/**
 * The link an earlier scheduled copy holds for `d`, one of the `listed` downloads. Null when it has none, and 'unsure'
 * when it has one that may belong to another download.
 */
function savedLink(
  d: DownloadSnapshot, listed: readonly DownloadSnapshot[], saved: readonly BackupDownload[],
): BackupDownload | 'unsure' | null {
  const own = saved.find((row) => row.ids?.includes(d.id));
  if (own) return own;
  // Copies made before links kept the download's id hold every link that was listed then, or they weren't written. The
  // time added is in whole seconds, so downloads added together share it, and then the name has to settle it.
  const sameTime = saved.filter((row) => !row.ids && row.addedAt === d.addedAt);
  if (!sameTime.length) return null;
  const alone = sameTime.length === 1 && listed.filter((other) => other.addedAt === d.addedAt).length === 1;
  const matches = alone ? sameTime : sameTime.filter((row) => row.name === scrubSecrets(d.name));
  return matches.length === 1 ? matches[0] : 'unsure';
}

export async function buildBackup(deps: ExportDeps, opts: ExportOptions = {}): Promise<Backup> {
  if (opts.scheduled) deps = { ...deps, requireTorrentDetails: true, requireWholeDownloadLinks: true };
  const selected = exportParts(opts);
  const prefs: Backup['prefs'] = {};
  const keys = new Set([...selected].flatMap((part) => part === 'torrents' || part === 'downloads' || part === 'history' ? [] : PART_PREFS[part]));
  for (const key of keys) {
    let value = deps.readPref(key);
    if (value === undefined || value === null) continue;
    prefs[key] = scrubPref(key, prefForExport(key, value));
  }
  const section = opts.includeStats !== false ? deps.stats : null;
  const records = new Map(section?.v === 2 ? section.records.map((r) => [r.id, r]) : []);
  // A removed torrent can be added again under the same hash. The stats
  // table retains its first finish, even if the current transfer is public.
  function publicFinish(s: Snapshot | DownloadSnapshot, kind: PublicStats['kind']): PublicStats | undefined {
    const row = records.get(s.id);
    if (!row || row.kind !== kind || row.noSite !== 0 || s.stats?.noSite ||
        (kind === 'torrent' && (row.backupPublic !== true || !('backupInstanceId' in s) ||
          typeof s.backupInstanceId !== 'string' || row.backupInstanceId !== s.backupInstanceId)) ||
        !Number.isSafeInteger(s.addedAt) || s.addedAt <= 0 || row.addedAt !== s.addedAt ||
        !Number.isSafeInteger(row.finishedAt) || row.finishedAt < s.addedAt || row.finishedAt !== s.finishedAt) return;
    return { id: s.id, kind, finishedAt: row.finishedAt };
  }
  const torrents: BackupTorrent[] = [];
  for (const s of selected.has('torrents') ? deps.torrents : []) {
    if (s.metadataKnown !== true || s.privateDiscovery !== false) {
      // While moving or rechecking, the engine can report private as a precaution.
      if (opts.scheduled && !(s.metadataKnown === true && s.privateDiscovery === true)) {
        throw new TransferReadError('Incomplete scheduled backup');
      }
      continue;
    }
    let data: TorrentRestoreData | null = null;
    try {
      data = await deps.torrentData(s.id);
    } catch {
      data = null;
    }
    if (!data && deps.requireTorrentDetails) throw new TransferReadError();
    if (data?.metadataKnown !== true || data.privateDiscovery !== false) {
      // A listed public row lost its proof during collection. Keep the previous scheduled copy.
      if (opts.scheduled) throw new TransferReadError('Incomplete scheduled backup');
      continue;
    }
    // Seconds are not an identity: a torrent can be removed and re-added inside one second.
    if (!Number.isSafeInteger(s.addedAt) || s.addedAt <= 0 || data.id !== s.id || typeof s.backupInstanceId !== 'string' || !/^[0-9a-f]{32}$/.test(s.backupInstanceId) ||
        data.backupInstanceId !== s.backupInstanceId || data.addedAt !== s.addedAt) {
      if (deps.requireTorrentDetails) throw new TransferReadError();
      continue;
    }
    const fileIndices = new Set<number>();
    const validFiles = Array.isArray(data.files) && data.files.every((file) => {
      if (!file || !Number.isSafeInteger(file.index) || file.index < 0 ||
          typeof file.included !== 'boolean' || fileIndices.has(file.index)) return false;
      fileIndices.add(file.index);
      return true;
    });
    if (!validFiles) {
      if (deps.requireTorrentDetails) throw new TransferReadError();
      continue;
    }
    const torrent = torrentToBackup(s, data, deps.requireTorrentDetails === true);
    if (data.id === s.id && data.addedAt === s.addedAt && data.finishedAt === s.finishedAt && !data.noSite) {
      const proof = publicFinish(s, 'torrent');
      if (proof) torrent.publicStats = proof;
    }
    torrents.push(torrent);
  }
  const downloads: BackupDownload[] = [];
  let omittedDownloadLinks = 0;
  const listed = selected.has('downloads') ? deps.downloads : [];
  // What the file holds so far, by address, or by page and kind for a video.
  const kept = new Map<string, { row: BackupDownload; choice: string | null; from: DownloadSnapshot }>();
  /** Adds a link to the file, once. False when it can't hold the link: the page is there in another form, or for another file. */
  const save = (d: DownloadSnapshot, row: BackupDownload): boolean => {
    const { url, video } = row;
    const key = !video ? urlKey(url) : video.page === null ? null : videoKindKey(video.page, video.kind);
    const choice = videoRestoreKey(row);
    const earlier = key === null ? undefined : kept.get(key);
    if (earlier) {
      if (earlier.choice !== choice) return false;
      // Two photos of one post are two files. Without their places on the page link, only their addresses tell them apart.
      if (video?.kind === 'photo' && photoPosition(video.page) === null &&
          urlKey(earlier.from.urlDisplay) !== urlKey(d.urlDisplay)) return false;
      earlier.row.ids?.push(d.id);
      return true;
    }
    if (opts.scheduled) row.ids = [d.id];
    const proof = d.privateTab === false && publicFinish(d, d.stream ? 'stream' : 'link');
    if (proof) row.publicStats = proof;
    downloads.push(row);
    if (key !== null) kept.set(key, { row, choice, from: d });
    return true;
  };
  // Listed downloads with no whole link to save now.
  const cut: DownloadSnapshot[] = [];
  for (const d of listed) {
    if (privateDownload(d)) continue;
    const page = downloadPage(d);
    // Such a link may be private now, so an older one isn't looked for either.
    if (hasDownloadUrlSecret(page ?? d.urlDisplay)) {
      omittedDownloadLinks++;
      continue;
    }
    // A persisted page can look portable after the engine already removed a meaningful parameter.
    const media = isVideoDownload(d);
    const mediaLinkUnproved = media && deps.requireWholeDownloadLinks &&
      (page === null ? d.backupLinkWhole !== true : d.backupPageWhole !== true);
    const soundChoiceUnknown = media && downloadMediaKind(d) === 'audio' && !audioChoice(d);
    if (mediaLinkUnproved || soundChoiceUnknown) {
      cut.push(d);
      continue;
    }
    // One link with nothing to restore from (it needs a new link, say) is left out, not a reason to save nothing.
    const download = downloadToBackup(d);
    if (!download) {
      if (deps.requireWholeDownloadLinks) cut.push(d);
      continue;
    }
    // No page means nothing can bring a video back. A scheduled copy holds only what it can restore.
    const noPage = opts.scheduled && download.video?.page === null;
    // Part of the address is missing, and what is left could open something else. It is never saved as if it were whole.
    const partOnly = !download.video && deps.requireWholeDownloadLinks &&
      (d.backupLinkWhole !== true || download.url !== d.urlDisplay);
    if (noPage || partOnly) {
      cut.push(d);
      continue;
    }
    if (!save(d, download)) cut.push(d);
  }
  // The next scheduled copy replaces the one before it, so it takes over the links only that one still has. Whole links
  // went in first: an older link never takes their place.
  let savedLinkUnsure = false;
  const saved = opts.scheduled && cut.length && opts.savedDownloads ? await opts.savedDownloads() : [];
  for (const d of cut) {
    const link = savedLink(d, listed, saved);
    if (link === 'unsure') savedLinkUnsure = true;
    const carried = link !== null && link !== 'unsure' &&
      save(d, { url: link.url, ...(link.video ? { video: link.video } : {}), ...downloadFacts(d) });
    if (!carried) omittedDownloadLinks++;
  }
  if (selected.has('history') && !deps.readHistory) throw new Error('History is unavailable');
  const pages = selected.has('history') ? sanitizeHistory(await deps.readHistory!()) : undefined;
  const created = deps.now();
  const history = pages && retainedHistory(pages, created);
  const parts = [...selected];
  const stats = section ? safeStats(section, { torrents, downloads, parts }) : undefined;
  return {
    format: BACKUP_FORMAT,
    v: BACKUP_VERSION,
    app: deps.appVersion,
    created,
    settings: selected.has('settings') && deps.settings ? scrubSecrets(stripDeviceBound(deps.settings)) : null,
    prefs,
    torrents,
    downloads,
    ...(omittedDownloadLinks ? { omittedDownloadLinks } : {}),
    ...(savedLinkUnsure ? { savedLinkUnsure: true as const } : {}),
    parts,
    ...(history ? { history } : {}),
    ...(selected.has('settings') && deps.debridServices && deps.debridServices.length ? { debridServices: [...deps.debridServices] } : {}),
    ...(stats ? { stats, statsRedacted: true } : {}),
  };
}

/** The file as it is written: settings in the store's own `{ version, settings }` envelope. */
export function serializeBackup(b: Backup): string {
  const { settingsPatch, settingsRejected: _settingsRejected, rejectedPrefs: _rejectedPrefs,
    rejectedTorrents: _rejectedTorrents, rejectedDownloads: _rejectedDownloads, statsRejected: _statsRejected,
    savedLinkUnsure: _savedLinkUnsure, ...backup } = b;
  return JSON.stringify({ ...backup, settings: b.settings ? { version: SETTINGS_SCHEMA_VERSION, settings: settingsPatch ?? b.settings } : null }, null, 2);
}

export function backupFileName(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `maglev-${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}${BACKUP_EXTENSION}`;
}
