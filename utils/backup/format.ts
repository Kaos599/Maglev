/**
 * Backup file format: one JSON file with a `format` tag and a version. Pure TypeScript, no React or expo imports,
 * so node tests run it directly.
 */
import { isSoundCloudSecret } from '../videoSites.ts';
import type { MaglevSettings } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import { privateFileHash, privateMagnet } from '../search/magnet.ts';
import { normalizeInfoHash, parseMagnet } from '../../modules/maglev-engine/src/magnet.ts';
import type { StatsSection } from '../stats/store.ts';

export const BACKUP_FORMAT = 'maglev-backup';
/**
 * 2 adds video-site downloads (page link plus choices), the debrid services that were connected, and the update,
 * ad list, link download, stats, clipboard, Transfers, OpenSubtitles and Watch prefs. A version 1 file still restores:
 * every new field is optional.
 */
export const BACKUP_VERSION = 2;
export const BACKUP_EXTENSION = '.maglev-backup.json';

/** The kv keys a backup carries, and which restore part each belongs to. */
export const PREF_KEYS = {
  search: 'maglev.search.prefs.v2',
  feeds: 'maglev.feeds.list.v1',
  feedAutomation: 'maglev.feeds.automation.v1',
  schedule: 'maglev.schedule.v1',
  tabs: 'maglev.tabs.prefs.v1',
  browser: 'maglev.browser.prefs.v1',
  // Bookmarks and folders are an independent selection.
  bookmarks: 'maglev.browser.bookmarks.v1',
  // Its own key, so an older app skips it and still reads the bookmarks.
  bookmarkFolders: 'maglev.browser.bookmarkFolders.v1',
  assistant: 'maglev.assistant.prefs.v1',
  // Only the choices inside these travel (export.ts picks them); progress, caches and update files stay on the phone.
  update: 'maglev.update.prefs.v1',
  lists: 'maglev.lists.prefs.v1',
  linkDownloads: 'maglev.linkDownloads.prefs.v1',
  statsPrefs: 'maglev.stats.prefs.v1',
  openSubtitles: 'opensubtitles.prefs',
  clipboard: 'maglev.clipboard.catch.v1',
  transfersSort: 'maglev.transfers.sort',
  transfersNameLines: 'maglev.transfers.nameLines.v1',
  filesNameLines: 'maglev.files.nameLines.v1',
  // The Watch for a title list. The check record is left out so a restored watch checks afresh without re-alerting.
  watch: 'maglev.watch.v1',
} as const;
export type PrefKey = (typeof PREF_KEYS)[keyof typeof PREF_KEYS];
export const PREF_KEY_LIST: readonly PrefKey[] = Object.values(PREF_KEYS);

export type BackupPart = 'settings' | 'browser' | 'bookmarks' | 'search' | 'feeds' | 'schedule' | 'assistant' | 'torrents' | 'downloads' | 'history';
/** A part restore understands. `stats` is optional and not in BACKUP_PARTS: the Backup screen adds its own tick. */
export type RestorePart = BackupPart | 'stats';
/** History is offered separately and must start unchecked for each export and restore. */
export const BACKUP_PARTS: readonly BackupPart[] = ['settings', 'browser', 'bookmarks', 'search', 'feeds', 'schedule', 'assistant', 'torrents', 'downloads', 'history'];
export const ALL_BACKUP_PARTS = BACKUP_PARTS;

/** Tab preferences belong to settings. Browser preferences and bookmarks have separate choices. */
export const PART_PREFS: Record<Exclude<BackupPart, 'torrents' | 'downloads' | 'history'>, readonly PrefKey[]> = {
  settings: [
    PREF_KEYS.tabs,
    PREF_KEYS.update,
    PREF_KEYS.lists,
    PREF_KEYS.linkDownloads,
    PREF_KEYS.statsPrefs,
    PREF_KEYS.openSubtitles,
    PREF_KEYS.clipboard,
    PREF_KEYS.transfersSort,
    PREF_KEYS.transfersNameLines,
    PREF_KEYS.filesNameLines,
  ],
  browser: [PREF_KEYS.browser],
  bookmarks: [PREF_KEYS.bookmarkFolders, PREF_KEYS.bookmarks],
  search: [PREF_KEYS.search],
  feeds: [PREF_KEYS.feeds, PREF_KEYS.feedAutomation, PREF_KEYS.watch],
  schedule: [PREF_KEYS.schedule],
  assistant: [PREF_KEYS.assistant],
};

export const BROWSER_RESTORE_KEYS = [
  'desktopMode', 'hideSmallFiles', 'filesSort', 'nameFilesAfterPage', 'showFilesButton',
  'sayFilesFound', 'filesButtonSpot', 'browserTextZoom', 'darkPages', 'showBookmarksOnStart',
  'streamQuality', 'videoType', 'soundLanguage', 'audioQuality', 'audioFormat', 'mp3Bitrate',
  'playlistFolders', 'playlistNumbering', 'embedInVideo', 'openLinksInGroup', 'showSiteIcons', 'hideTabPreviews',
] as const;

/** Normalize only the legacy icon setting. Other fields still need the usual validation. */
export function canonicalBrowserBackupPrefs(value: Record<string, unknown>): Record<string, unknown> {
  const hasCanonical = Object.hasOwn(value, 'showSiteIcons');
  if (!Object.hasOwn(value, 'groupTabIcons') || (!hasCanonical && typeof value.groupTabIcons !== 'boolean')) {
    return value;
  }
  const { groupTabIcons, ...prefs } = value;
  if (!hasCanonical) prefs.showSiteIcons = groupTabIcons;
  return prefs;
}

/** Written only for a matching public finish. Older files have no such evidence. */
export interface PublicStats {
  id: string;
  kind: 'torrent' | 'link' | 'stream';
  finishedAt: number;
}

export interface BackupTorrent {
  publicStats?: PublicStats;
  magnet: string;
  /** 40-char lowercase hex. */
  infoHash: string;
  name: string;
  /** Absolute path the files were saved to on the phone that made the backup, or null. */
  folder: string | null;
  /** Included file indices, or null when every file is included. */
  onlyFiles: number[] | null;
  paused: boolean;
  state: string;
  addedAt: number;
}

/** What a video-site download needs to be read again. The signed file address is useless after a day, so the page link is kept. */
export interface BackupVideo {
  /** The video-site page the download was read from, or null for an older item that never kept it. */
  page: string | null;
  /** `audio` when the download saves the sound only; `photo` for one photo of a post (the page link carries its place). An older file has neither. */
  kind: 'video' | 'audio' | 'photo';
  /** Audio only: the format the user picked, and the MP3 bitrate (0 or absent is variable). */
  audio?: { format: 'm4a' | 'mp3' | 'opus'; mp3Bitrate?: number };
}

export interface BackupDownload {
  publicStats?: PublicStats;
  url: string;
  /** Set for a download that came from a video site or a saved stream. Absent for a plain file link. */
  video?: BackupVideo;
  name: string;
  folder: string | null;
  paused: boolean;
  state: string;
  addedAt: number;
}

export interface Backup {
  format: typeof BACKUP_FORMAT;
  v: number;
  app: string;
  created: number;
  settings: MaglevSettings | null;
  prefs: Partial<Record<PrefKey, unknown>>;
  /** Present preference blocks the parser rejected. */
  rejectedPrefs?: PrefKey[];
  torrents: BackupTorrent[];
  downloads: BackupDownload[];
  /** Number of download rows that could not be saved with an intact target and media choice. */
  omittedDownloadLinks?: number;
  /** Categories intentionally included in this file; absent on older backups. */
  parts?: BackupPart[];
  /** Normal history, only on explicit export. Sensitive-looking paths, queries and titles are omitted. */
  history?: BackupHistoryEntry[];
  /** Debrid services that were connected, by id. Names only: a key never travels, so restore asks to sign in again. */
  debridServices?: string[];
  /** Local stats. Present only when the user ticked it at backup time. */
  stats?: StatsSection;
  /** Parse outcomes for corrupt supplied entries, excluded from serialization. */
  rejectedTorrents?: number;
  rejectedDownloads?: number;
  statsRejected?: true;
  /** Stats omit private or unmarked records and linkable folded details. */
  statsRedacted?: boolean;
  /** Valid, supplied settings. Kept separately from the parser’s default-filled view. */
  settingsPatch?: Record<string, unknown>;
  /** A supplied settings block was rejected during parsing. */
  settingsRejected?: true;
  /** Runtime parse note when custom type-folder names failed validation and reverted to defaults. Never exported. */
  resetSortFolders?: import('../../modules/maglev-engine/src/MaglevSettings.types.ts').SortCategoryId[];
}

export interface BackupHistoryEntry {
  url: string;
  title: string;
  host: string;
  firstVisited: number;
  lastVisited: number;
  visits: number;
}

/** Keep only conservative ordinary paths; titles, queries and fragments can contain arbitrary secrets. */
export function sanitizeHistory(value: unknown): BackupHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const entries = new Map<string, BackupHistoryEntry>();
  for (const row of value.slice(0, 10000)) {
    if (!isPlainObject(row) || ['private', 'isPrivate', 'privateBrowsing', 'incognito'].some((k) => k in row && row[k] !== false) || typeof row.url !== 'string' || isSoundCloudSecret(row.url)) continue;
    try {
      const url = new URL(row.url);
      if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) continue;
      const segments = url.pathname.split('/').filter(Boolean);
      // Unknown, encoded and opaque identifiers may be credentials; leave those pages out entirely.
      const secretPath = /(?:auth|login|signin|sign-in|signout|password|passwd|token|secret|session|reset|invite|credential|private|verify|activation|apikey|api-key|oauth)/i;
      if (segments.some((s) => !/^(?:[a-z][a-z-]{0,23}|\d{1,4})$/i.test(s) || secretPath.test(s))) continue;
      const page = `${url.protocol}//${url.host}${url.pathname}`;
      const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
      const item: BackupHistoryEntry = { url: page, title: '', host: url.hostname.toLowerCase().replace(/^www\./, ''), firstVisited: positive(row.firstVisited), lastVisited: positive(row.lastVisited), visits: positive(row.visits) };
      const old = entries.get(page);
      if (!old || item.lastVisited > old.lastVisited) entries.set(page, item);
    } catch { /* Invalid addresses are not history. */ }
  }
  return [...entries.values()];
}

// Both names are disqualified, including aliases placed before the restricted entry.
export function restrictedHashes(entries: readonly unknown[]): Set<string> {
  const hashes = new Set<string>();
  for (const entry of entries) {
    if (!isPlainObject(entry) || typeof entry.magnet !== 'string' || !privateMagnet(entry.magnet)) continue;
    const declared = typeof entry.infoHash === 'string' && normalizeInfoHash(entry.infoHash);
    const embedded = privateFileHash(entry.magnet) ?? parseMagnet(entry.magnet)?.infoHash;
    if (declared) hashes.add(declared);
    if (embedded) hashes.add(embedded);
  }
  return hashes;
}

/** Require a selected public transfer with the same identity, addition and finish.
 * Neither noSite = 0 nor an older file's statsRedacted flag establishes this. */
export function safeStats(section: StatsSection, transfers?: Pick<Backup, 'parts' | 'torrents' | 'downloads'>): StatsSection {
  const allowed = new Map<string, PublicStats & { addedAt: number }>();
  if (transfers?.parts?.includes('torrents')) {
    const restricted = restrictedHashes(transfers.torrents);
    for (const { infoHash, addedAt, publicStats: proof } of transfers.torrents) {
      if (restricted.has(infoHash)) continue;
      if (proof?.kind === 'torrent' && proof.id === infoHash) allowed.set(proof.id, { ...proof, addedAt });
    }
  }
  if (transfers?.parts?.includes('downloads')) {
    for (const { addedAt, publicStats: proof } of transfers.downloads) {
      if (proof?.kind === 'link' || proof?.kind === 'stream') allowed.set(proof.id, { ...proof, addedAt });
    }
  }
  return {
    v: 2,
    records: section.records.filter((r) => {
      const proof = allowed.get(r.id);
      return proof && r.noSite === 0 && r.kind === proof.kind && r.addedAt === proof.addedAt &&
        Number.isSafeInteger(r.addedAt) && r.addedAt > 0 && Number.isSafeInteger(r.finishedAt) &&
        r.finishedAt === proof.finishedAt && r.finishedAt >= r.addedAt;
    }).map((r) => {
      const { backupInstanceId: _instance, backupPublic: _public, ...portable } = r;
      // Origin tags are keyed by hash, not by addition, and can belong to an older private add.
      return scrubSecrets(r.kind === 'torrent' ? { ...portable, source: null, category: null, host: null, batch: null, format: null } : portable);
    }),
    daily: section.daily, monthly: section.monthly,
    // Folded activity has no per-item privacy signal. Keep only totals by day and month.
    parts: [], best: [], milestones: [], meta: { blocked_since: null },
  };
}

/** Categories actually represented in a parsed backup, including legacy files without a selection list. */
export function availableParts(b: Backup): BackupPart[] {
  return ALL_BACKUP_PARTS.filter((part) => {
    if (b.parts && !b.parts.includes(part)) return false;
    if (part === 'history') return Array.isArray(b.history) && b.history.length > 0;
    if (part === 'torrents') return b.torrents.length > 0 || !!b.rejectedTorrents;
    if (part === 'downloads') return b.downloads.length > 0 || !!b.rejectedDownloads || !!b.omittedDownloadLinks;
    return (part === 'settings' && (b.settings !== null || b.settingsRejected || !!b.debridServices?.length)) || PART_PREFS[part].some((key) => b.prefs[key] !== undefined || b.rejectedPrefs?.includes(key));
  });
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ---- Secrets -------------------------------------------------------------------------------

/** A field with a name like this is dropped at any depth. */
const SECRET_NAME = /(api[-_]?key|apikey|token|secret|passw(or)?d|authorization|cookie|(?:session|sess)[-_.]?id$|credential|keyref)/i;
/** Query parameters with a name like this are removed from a URL. */
const SECRET_PARAM = /^(auth|sig|pid|pass|key|code|sid|sso|session|sessionid|user|username|email)$|(key|token|secret|passw(or)?d|passkey|torrent[-_]?pass|signature|session|sessionid|authcode|authorizationcode|credential|csrf|xsrf)$/i;

export function isSecretName(name: string): boolean {
  return SECRET_NAME.test(name);
}

/**
 * True for a field that holds a secret: the name looks like one and the value can carry one. A boolean or a number
 * is a preference even when its name contains "cookie" or "token" (`blockThirdPartyCookies`), and dropping it
 * would reset the choice on restore.
 */
export function isSecretField(name: string, value: unknown): boolean {
  return isSecretName(name) && typeof value !== 'boolean' && typeof value !== 'number' && value != null;
}

const URL_PARTS = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i;
/** Everyday words that only happen to end in "key". */
const NOT_A_KEY = /(^|[-_])(monkey|donkey|turkey|hockey|jockey|whiske?y)$/i;
// Keep download portability in step with the native downloader's recognized signing parameters.
const NATIVE_SECRET_WORDS = new Set([
  'token', 'secret', 'password', 'passwd', 'pwd', 'signature', 'sig', 'credential', 'credentials', 'session',
  'sessionid', 'apikey', 'key', 'auth', 'authorization', 'jwt', 'sas', 'expires', 'expire', 'sign', 'hm', 'rlkey',
]);
const NATIVE_SECRET_PARTS = /token|apikey|signature|secret|password/;
function isNativeDownloadSecret(name: string): boolean {
  const key = name.toLowerCase();
  return key.startsWith('x-amz-') || key.startsWith('x-goog-') || NATIVE_SECRET_PARTS.test(key) ||
    key.split(/[^a-z0-9]/).some((word) => NATIVE_SECRET_WORDS.has(word));
}
const isSecretPair = (pair: string, depth = 0, download = false): boolean => pair.split(';').some((part) => {
  const separator = part.indexOf('=');
  const name = decodeSafe(separator < 0 ? part : part.slice(0, separator));
  if (download && isNativeDownloadSecret(name)) return true;
  // Servers use both camel case and separators, including encoded bracketed names.
  const compact = name.replace(/[\s+_.[\]-]/g, '');
  if (/cookie|(?:sessionid|sessid|sessiontoken|authorization)\d*$/i.test(compact)) return true;
  if (SECRET_PARAM.test(compact) && !NOT_A_KEY.test(name)) return true;
  const value = separator < 0 ? '' : decodeSafe(part.slice(separator + 1));
  if (!URL_PARTS.test(value.trim())) return false;
  // A nested address can carry credentials under an otherwise ordinary parameter name.
  return depth >= 4 || hasUrlSecretAtDepth(value, depth + 1, download);
});

// Some servers append the session to a path segment, before the query.
function scrubPath(path: string, download = false): string {
  return path.replace(/;([^/;=]+)=[^/;]*/g, (param, key: string) => isSecretPair(key, 0, download) ? '' : param);
}

/** True for a URL that carries something scrubUrl removes. */
export function hasUrlSecret(url: unknown): boolean {
  return hasUrlSecretAtDepth(url, 0);
}

/** Download targets also use the native downloader's rules for private links. */
export function hasDownloadUrlSecret(url: unknown): boolean {
  return hasUrlSecretAtDepth(url, 0, true);
}

function hasUrlSecretAtDepth(url: unknown, depth: number, download = false): boolean {
  if (isSoundCloudSecret(url)) return true;
  const m = typeof url === 'string' ? URL_PARTS.exec(url.trim()) : null;
  return !!m && (m[2].includes('@') || !!m[5] || scrubPath(m[3], download) !== m[3] || (m[4] ?? '').slice(1).split('&').some((pair) => isSecretPair(pair, depth, download)));
}

/** Check both the written authority and the parsed URL. The parser repairs missing slashes and accepts whitespace. */
export function isBackupWebUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !/^https?:\/\/[^/?#]+/i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    return new URL(value).hostname.length > 0;
  } catch {
    return false;
  }
}

function scrubUrlAtScope(url: string, download: boolean): string {
  if (isSoundCloudSecret(url)) return '';
  const m = URL_PARTS.exec(url.trim());
  if (!m) return url;
  const host = m[2].includes('@') ? m[2].slice(m[2].lastIndexOf('@') + 1) : m[2];
  let query = '';
  if (m[4]) {
    const kept = m[4]
      .slice(1)
      .split('&')
      .filter((pair) => pair && !isSecretPair(pair, 0, download));
    query = kept.length ? `?${kept.join('&')}` : '';
  }
  return `${m[1]}${host}${scrubPath(m[3], download)}${query}`;
}

/** Remove credentials and secret-looking parameters from a URL. */
export function scrubUrl(url: string): string {
  return scrubUrlAtScope(url, false);
}

/** Match a local download after the native downloader's signing parameters are removed. */
export function scrubDownloadUrl(url: string): string {
  return scrubUrlAtScope(url, true);
}

/** A playable address must survive backup without removing any of its parts. */
export function isPortableDownloadUrl(value: unknown): value is string {
  return isBackupWebUrl(value) && !hasDownloadUrlSecret(value);
}

/** Same address, ignoring a trailing slash and the case of the host; a query may select a different file. */
export function urlKey(url: string): string {
  const m = /^(https?):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(url.trim());
  if (!m) return url.trim();
  const host = m[2];
  const path = m[3].replace(/\/+$/, '');
  return `${m[1].toLowerCase()}://${host.toLowerCase()}${path}${m[4] ?? ''}${m[5] ?? ''}`;
}

const MP3_RATES = new Set([320, 256, 192, 128, 96]);
export function normalizedMp3Bitrate(rate: number | undefined): number {
  return rate !== undefined && MP3_RATES.has(rate) ? rate : 0;
}

/** Match native duplicate admission by media kind, independent of chosen video quality. */
export function videoKindKey(page: string, kind: BackupVideo['kind']): string {
  return JSON.stringify([urlKey(page), kind]);
}

/** The queue can distinguish the page, media kind, and audio choice. */
export function videoRestoreKey(entry: BackupDownload): string | null {
  const video = entry.video;
  if (!video?.page) return null;
  return JSON.stringify([urlKey(video.page), video.kind, video.audio?.format,
    video.audio?.format === 'mp3' ? normalizedMp3Bitrate(video.audio.mp3Bitrate) : null]);
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** A whole string that is one web address: feeds, sources and lists keep theirs under many field names. */
const LOOKS_LIKE_URL = /^https?:\/\/[^\s/?#]/i;

/** Deep copy without any field named like a secret. Any string that is a web address is scrubbed, whatever its field is called. */
export function scrubSecrets<T>(value: T, key = ''): T {
  if (Array.isArray(value)) return value.map((v) => scrubSecrets(v, key)) as unknown as T;
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value)) {
      if (isSecretField(k, value[k])) continue;
      out[k] = scrubSecrets(value[k], k);
    }
    return out as T;
  }
  if (typeof value === 'string') {
    if (/^url$/i.test(key) || (LOOKS_LIKE_URL.test(value.trim()) && !/\s/.test(value.trim()))) return scrubUrl(value) as unknown as T;
    return value.replace(/https?:\/\/[^\s<>"']+/gi, (url) => scrubUrl(url)) as unknown as T;
  }
  return value;
}

/**
 * One pref without its secrets. A feed whose link lost its private key is marked `needsLink`, so a restore can say that
 * the link is needed again.
 */
export function scrubPref(key: PrefKey, value: unknown): unknown {
  const clean = scrubSecrets(value);
  if (key !== PREF_KEYS.feeds || !Array.isArray(value)) return clean;
  return (clean as unknown[]).map((f, i) => (isPlainObject(f) && hasUrlSecret(value[i].url) ? { ...f, needsLink: true } : f));
}

// ---- Device-bound settings -----------------------------------------------------------------

/**
 * Values that only make sense on the phone that wrote them. They are removed on export, and on import the
 * current phone's values win. Also drops the proxy login.
 */
export function stripDeviceBound(settings: MaglevSettings): MaglevSettings {
  const s = JSON.parse(JSON.stringify(settings)) as MaglevSettings;
  s.downloadFolder = null;
  const storage = s.storage as unknown as Record<string, unknown>;
  delete storage.customSafUri;
  delete storage.customSafPath;
  const net = s.network as unknown as Record<string, unknown>;
  delete net.ipFilterPath;
  delete net.mappedPort;
  const proxy = net.proxy as Record<string, unknown> | undefined;
  if (proxy) {
    delete proxy.username;
    delete proxy.password;
  }
  return s;
}

/** True when this phone has a proxy login and the backup names another proxy: the login must not be sent there. */
export function proxyLoginMoves(imported: MaglevSettings, current: MaglevSettings): boolean {
  const from = current.network.proxy;
  const to = imported.network.proxy;
  if (!from?.username && !from?.password) return false;
  return from.host.trim().toLowerCase() !== to.host.trim().toLowerCase() || from.port !== to.port;
}

const LOCAL_NETWORK_FIELDS = [
  'ipFilterPath', 'mappedPort', 'ipFilterEnabled', 'ipFilterRulesCount', 'networkType', 'portForwardingStatus',
  'wifiOnly', 'seedOnMobileData', 'boost', 'vpnOnly',
] as const;
const LOCAL_STORAGE_FIELDS = ['customSafUri', 'customSafPath'] as const;
const LOCAL_POWER_FIELDS = ['isCharging', 'batteryPercentage'] as const;
const LOCAL_SETTINGS_FIELDS = new Set([
  'downloadFolder', 'onboarded', 'subtitles', 'network.proxy.username', 'network.proxy.password',
  ...LOCAL_NETWORK_FIELDS.map((key) => `network.${key}`),
  ...LOCAL_STORAGE_FIELDS.map((key) => `storage.${key}`),
  ...LOCAL_POWER_FIELDS.map((key) => `power.${key}`),
]);

/** Whether restore can apply this setting to another phone. */
export function isPortableSetting(path: string): boolean {
  return !LOCAL_SETTINGS_FIELDS.has(path);
}

/** The imported settings with the current phone's device-bound values put back. */
export function mergeDeviceBound(imported: MaglevSettings, current: MaglevSettings): MaglevSettings {
  const out = JSON.parse(JSON.stringify(imported)) as MaglevSettings;
  out.downloadFolder = current.downloadFolder;
  const o = out as unknown as Record<string, Record<string, unknown>>;
  const c = current as unknown as Record<string, Record<string, unknown>>;
  for (const k of LOCAL_STORAGE_FIELDS) {
    if (c.storage[k] === undefined) delete o.storage[k];
    else o.storage[k] = c.storage[k];
  }
  for (const k of LOCAL_NETWORK_FIELDS) {
    if (c.network[k] === undefined) delete o.network[k];
    else o.network[k] = c.network[k];
  }
  const proxy = o.network.proxy as Record<string, unknown>;
  const curProxy = (c.network.proxy ?? {}) as Record<string, unknown>;
  const loginMoves = proxyLoginMoves(imported, current);
  if (loginMoves) o.network.proxy = { ...curProxy };
  for (const k of ['username', 'password']) {
    if (loginMoves) continue;
    if (curProxy[k] === undefined) delete proxy[k];
    else proxy[k] = curProxy[k];
  }
  for (const k of LOCAL_POWER_FIELDS) o.power[k] = c.power[k];
  out.onboarded = current.onboarded;
  out.subtitles = current.subtitles;
  return out;
}

// ---- Magnet --------------------------------------------------------------------------------

/** `magnet:?xt=urn:btih:<hash>&dn=<name>&tr=<tracker>...`. */
export function buildMagnet(infoHash: string, name: string, trackers: readonly string[]): string {
  let uri = `magnet:?xt=urn:btih:${infoHash.toLowerCase()}`;
  if (name) uri += `&dn=${encodeURIComponent(name)}`;
  const seen = new Set<string>();
  for (const t of trackers) {
    if (!t || seen.has(t)) continue;
    seen.add(t);
    uri += `&tr=${encodeURIComponent(t)}`;
  }
  return uri;
}

// ---- Preview -------------------------------------------------------------------------------

export interface BackupPreview {
  torrents: number;
  downloads: number;
  hasSettings: boolean;
  searchSources: number;
  feeds: number;
  hasSchedule: boolean;
  hasAssistant: boolean;
  bookmarks?: number;
  history?: number;
  hasStats?: boolean;
  hasBrowser?: boolean;
  otherParts?: number;
  created: number;
}

export function previewCounts(b: Backup): BackupPreview {
  const available = new Set(availableParts(b));
  const search = available.has('search') ? b.prefs[PREF_KEYS.search] : undefined;
  let sources = 0;
  if (isPlainObject(search)) {
    const enabled = Array.isArray(search.enabled) ? search.enabled.length : 0;
    const own = Array.isArray(search.torznab) ? search.torznab.length : 0;
    // A custom source is also listed in `enabled` as `torznab:<id>` when it is on; count each source once.
    const ids = new Set<string>(Array.isArray(search.enabled) ? search.enabled.filter((x): x is string => typeof x === 'string') : []);
    if (Array.isArray(search.torznab)) {
      for (const t of search.torznab) if (isPlainObject(t) && typeof t.id === 'string') ids.add(`torznab:${t.id}`);
    }
    sources = ids.size || enabled + own;
  }
  const feeds = available.has('feeds') ? b.prefs[PREF_KEYS.feeds] : undefined;
  const marks = available.has('bookmarks') ? b.prefs[PREF_KEYS.bookmarks] : undefined;
  return {
    torrents: available.has('torrents') ? b.torrents.length : 0,
    downloads: available.has('downloads') ? b.downloads.length : 0,
    hasSettings: available.has('settings') && b.settings !== null,
    history: available.has('history') ? b.history?.length : undefined,
    hasStats: !!b.stats,
    hasBrowser: available.has('browser') && b.prefs[PREF_KEYS.browser] !== undefined,
    otherParts: available.size,
    searchSources: sources,
    feeds: Array.isArray(feeds) ? feeds.length : 0,
    hasSchedule: available.has('schedule') && b.prefs[PREF_KEYS.schedule] !== undefined,
    hasAssistant: available.has('assistant') && b.prefs[PREF_KEYS.assistant] !== undefined,
    bookmarks: Array.isArray(marks) ? marks.length : 0,
    created: b.created,
  };
}

/** "This backup has 12 torrents, 3 downloads, your settings and 28 search sources." */
export function previewSentence(p: BackupPreview): string {
  const parts: string[] = [];
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  if (p.torrents) parts.push(n(p.torrents, 'torrent', 'torrents'));
  if (p.downloads) parts.push(n(p.downloads, 'download', 'downloads'));
  if (p.hasSettings) parts.push('your settings');
  if (p.searchSources) parts.push(n(p.searchSources, 'search source', 'search sources'));
  if (p.feeds) parts.push(n(p.feeds, 'feed', 'feeds'));
  if (p.bookmarks) parts.push(n(p.bookmarks, 'bookmark', 'bookmarks'));
  if (p.history) parts.push(n(p.history, 'visited page', 'visited pages'));
  if (!p.hasSettings) {
    if (p.hasBrowser) parts.push('browser preferences');
    if (p.hasSchedule) parts.push('your schedule');
    if (p.hasAssistant) parts.push('Assistant preferences');
  }
  if (p.hasStats) parts.push('stats');
  if (parts.length === 0) return p.otherParts ? 'This backup has saved preferences.' : 'This backup is empty.';
  const last = parts.pop() as string;
  return `This backup has ${parts.length ? `${parts.join(', ')} and ${last}` : last}.`;
}


// ---- Storage keys ---------------------------------------------------------------------------

/** The engine settings store: its whole content is the backup's `settings`. */
export const SETTINGS_STORE_KEY = 'maglev_settings';

/**
 * Stored keys a backup deliberately leaves out, and why. scripts/test-backup.js fails when a key in the code is in
 * neither this list nor PREF_KEYS, so a new setting cannot be forgotten.
 */
export const NEVER_BACK_UP: Readonly<Record<string, string>> = {
  'assistant.chat.v1': 'past chats',
  'browser.batch.v1': 'files of a batch this phone had still to add, with their links',
  'maglev.assistant.models.v1': 'cache',
  'maglev.backup.includeStats.v1': 'the Backup screen own tick',
  'maglev.backup.lastAt.v1': 'when this phone last saved a backup',
  'maglev.boost.introSeen.v1': 'one-time sheet flag',
  'maglev.browser.popupLog.v1': 'log of blocked popups',
  'maglev.browser.privateHosts.v1': 'private browsing',
  'maglev.browser.privateSiteChoices.v1': 'private browsing, one session',
  'maglev.clipboard.dismissed.v1': 'last copied text',
  'maglev.crashLog.v1': 'crash log',
  'maglev.feeds.lastids.v1': 'feed check state',
  'maglev.feeds.seen.v1': 'feed check state',
  'maglev.filters.ubo.v1': 'downloaded list catalog cache',
  'maglev.search.recents.v1': 'past searches',
  'maglev.search.sourceLists.v1': 'personal lists refer to sources on this device',
  'maglev.search.web.v1': 'user-supplied addresses and permission to receive searches',
  'maglev.settings.moreHintSeen.v2': 'one-time hint flag',
  'maglev.star.prefs.v1': 'prompt state',
  'maglev.stats.baseline.v1': 'counter baseline for this phone',
  'maglev.stats.origins.v1': 'cache',
  'maglev.stats.ticket.v2': 'which figures the year card shows; picked again at each share',
  'maglev.tabs.browserShown.v1': 'one-time migration flag',
  'maglev.tips.last.v1': 'tip state',
  'maglev.transfers.cache.v1': 'cache of the Transfers list',
  'maglev.transfers.seenQueues.v1': 'which ended queues this phone has shown',
  'highlights.lastSeenVersion': 'what this phone has shown',
  'subtitles.targets': 'tied to files on this phone',
  'subtitles.requests': 'tied to files on this phone',
  'subtitles.autoBaseline': 'tied to this phone',
  'subtitles.state': 'tied to files on this phone',
  'assistant.openrouter.pkce': 'sign-in secret',
  'opensubtitles.apiKey': 'secret',
  'opensubtitles.token': 'secret',
};
