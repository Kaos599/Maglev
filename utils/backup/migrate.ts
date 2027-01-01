/**
 * Reads a backup file: validates the shape and version, then runs every part through the same
 * normalisers the app uses for its own stored data. Pure TypeScript.
 */
import { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION, SPEED_PRESET_MAP } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import { migrateSettings } from '../../modules/maglev-engine/src/MaglevSettingsStore.ts';
import { SORT_CATEGORY_IDS, cleanSortFolderName, sanitizeSortByType } from '../../modules/maglev-engine/src/sortFolders.ts';
import { parseStatsSection, validStatsDetails, validStatsTotals } from '../stats/backup.ts';
import { normalizeInfoHash, parseMagnet } from '../../modules/maglev-engine/src/magnet.ts';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  ALL_BACKUP_PARTS,
  PREF_KEY_LIST,
  PREF_KEYS,
  buildMagnet,
  isPlainObject,
  isPortableSetting,
  isPortableDownloadUrl,
  scrubPref,
  scrubSecrets,
  sanitizeHistory,
  restrictedHashes,
  safeStats,
  scrubUrl,
  stripDeviceBound,
  type Backup,
  type BackupDownload,
  type BackupTorrent,
  type BackupVideo,
  type BackupPart,
  type PublicStats,
} from './format.ts';

const MESSAGES = {
  notBackup: "That isn't a Maglev backup.",
  tooNew: 'This backup is from a newer Maglev. Update the app and try again.',
} as const;

export type ParseResult = { ok: true; backup: Backup } | { ok: false; reason: 'not_backup' | 'too_new'; message: string };

const fail = (reason: 'not_backup' | 'too_new'): ParseResult => ({
  ok: false,
  reason,
  message: reason === 'too_new' ? MESSAGES.tooNew : MESSAGES.notBackup,
});

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

function folderOf(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

function indicesOf(v: unknown): number[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.some((i) => !Number.isSafeInteger(i) || i < 0 || i > 0xffffffff)) {
    throw new Error('Invalid file selection');
  }
  return [...new Set(v as number[])].sort((a, b) => a - b);
}

/** Check the raw fields before normalization can round a time or discard a privacy flag. */
function publicFinish(transfer: Record<string, unknown>): PublicStats | undefined {
  const raw = transfer.publicStats;
  if (!Number.isSafeInteger(transfer.addedAt) || !isPlainObject(raw) || typeof raw.id !== 'string' || !raw.id ||
      ('privateDiscovery' in transfer && transfer.privateDiscovery !== false) ||
      ('metadataKnown' in transfer && transfer.metadataKnown !== true) ||
      ('privateTab' in transfer && transfer.privateTab !== false) || transfer.secretLink || transfer.debridJobId ||
      (raw.kind !== 'torrent' && raw.kind !== 'link' && raw.kind !== 'stream') ||
      typeof raw.finishedAt !== 'number' || !Number.isSafeInteger(raw.finishedAt) || raw.finishedAt <= 0) return;
  return { id: raw.id, kind: raw.kind, finishedAt: raw.finishedAt };
}

function normalizeTorrent(raw: unknown): BackupTorrent | null {
  if (!isPlainObject(raw)) return null;
  const hash = normalizeInfoHash(str(raw.infoHash));
  if (!hash) return null;
  const magnet = typeof raw.magnet === 'string' ? parseMagnet(raw.magnet) : null;
  if (raw.magnet !== undefined && magnet?.infoHash !== hash) return null;
  const name = scrubSecrets(str(raw.name));
  const trackers = magnet?.trackers.map(scrubUrl) ?? [];
  return {
    publicStats: publicFinish(raw),
    magnet: buildMagnet(hash, name, trackers),
    infoHash: hash,
    name,
    folder: folderOf(raw.folder),
    onlyFiles: indicesOf(raw.onlyFiles),
    paused: raw.paused === true,
    state: str(raw.state),
    addedAt: num(raw.addedAt),
  };
}

/** The video-site part of a download, or undefined for a plain link (and for any version 1 file). */
function normalizeVideo(raw: unknown): BackupVideo | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw) ||
      (raw.kind !== undefined && raw.kind !== 'video' && raw.kind !== 'photo' && raw.kind !== 'audio') ||
      (raw.page != null && (typeof raw.page !== 'string' || !isPortableDownloadUrl(raw.page.trim())))) {
    throw new Error('Invalid video download');
  }
  const page = typeof raw.page === 'string' ? raw.page.trim() : null;
  const a = isPlainObject(raw.audio) ? raw.audio : null;
  const format = a && (a.format === 'm4a' || a.format === 'mp3' || a.format === 'opus') ? a.format : null;
  if (raw.kind === 'audio' && format === null) throw new Error('Invalid audio format');
  const wantsAudio = raw.kind === 'audio' && format !== null;
  const rate = a ? num(a.mp3Bitrate) : 0;
  return {
    page,
    kind: raw.kind === 'photo' ? 'photo' : wantsAudio ? 'audio' : 'video',
    ...(wantsAudio ? { audio: { format, ...(format === 'mp3' ? { mp3Bitrate: rate } : {}) } } : {}),
  };
}

function normalizeDownload(raw: unknown): BackupDownload | null {
  if (!isPlainObject(raw)) return null;
  const url = str(raw.url).trim();
  if (!isPortableDownloadUrl(url)) return null;
  const video = normalizeVideo(raw.video);
  const ids = Array.isArray(raw.ids) ? raw.ids.filter((id): id is string => typeof id === 'string' && id !== '') : [];
  return {
    publicStats: publicFinish(raw),
    ...(ids.length ? { ids } : {}),
    url,
    ...(video ? { video } : {}),
    name: scrubSecrets(str(raw.name)),
    folder: folderOf(raw.folder),
    paused: raw.paused === true,
    state: str(raw.state),
    addedAt: num(raw.addedAt),
  };
}

/** Parses the text of a backup file. Never throws. */
export function parseBackup(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('not_backup');
  }
  try { return migrateBackup(raw); } catch { return fail('not_backup'); }
}

/** Check the portable schema before the settings store fills missing values. */
function settingsBody(raw: unknown, backupVersion: number): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const enveloped = 'settings' in raw || 'version' in raw;
  const body = enveloped ? raw.settings : raw;
  const version = raw.version;
  if (!isPlainObject(body) || (enveloped && (typeof version !== 'number' || !Number.isInteger(version) ||
      version < 1 || version > SETTINGS_SCHEMA_VERSION))) return null;
  const recognized = (value: unknown, template: unknown): boolean => {
    if (!isPlainObject(template)) {
      return value != null && (Array.isArray(template) ? Array.isArray(value) : typeof value === typeof template);
    }
    return isPlainObject(value) && Object.entries(template).some(([key, sample]) => key in value && recognized(value[key], sample));
  };
  const groups = ['appearance', 'storage', 'bandwidth', 'network', 'power', 'debrid', 'notifications'] as const;
  const hasField = (group: typeof groups[number]) => recognized(body[group], DEFAULT_SETTINGS[group]);
  const hasNullableDebridChoice = isPlainObject(body.debrid) && Object.hasOwn(body.debrid, 'enabled') &&
    (body.debrid.enabled === null || typeof body.debrid.enabled === 'boolean');
  // Legacy exports can contain the earlier, smaller set of preferences.
  if (backupVersion === 1) return (groups.some(hasField) || hasNullableDebridChoice) ? body : null;
  if (!enveloped || !(groups.some(hasField) || hasNullableDebridChoice)) return null;
  const validShape = (value: unknown, template: unknown): boolean => {
    if (template === null) return true;
    if (Array.isArray(template)) return Array.isArray(value);
    if (!isPlainObject(template)) return typeof value === typeof template;
    return isPlainObject(value) && Object.entries(template).every(([key, sample]) =>
      !(key in value) || validShape(value[key], sample));
  };
  if (!validShape(body, DEFAULT_SETTINGS)) return null;
  return body;
}

const integerBetween = (min: number, max: number) => (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const oneOf = (...choices: readonly unknown[]) => (value: unknown) => choices.includes(value);
const unsigned32 = integerBetween(0, 2 ** 32 - 1);
const safeUnsigned = integerBetween(0, Number.MAX_SAFE_INTEGER);
const speedPreset = oneOf(...Object.keys(SPEED_PRESET_MAP), 'CUSTOM');

function validProxyHost(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (/^[a-z0-9.-]+$/i.test(value)) return true;
  if (!/^\[?[a-f0-9:.]+\]?$/i.test(value) || !value.includes(':')) return false;
  try {
    const host = value.startsWith('[') ? value : `[${value}]`;
    return new URL(`http://${host}`).hostname.startsWith('[');
  } catch {
    return false;
  }
}

// The settings store accepts these primitive types without checking their choices or native representation.
const PORTABLE_VALIDATORS: Record<string, (value: unknown) => boolean> = {
  'appearance.theme': oneOf('TACTICAL_DARK', 'PURE_OLED'),
  'appearance.mode': oneOf('oled', 'dim', 'light', 'system'),
  'appearance.telemetryDensity': oneOf('COMPACT', 'VERBOSE'),
  'storage.storageMode': oneOf('POSIX', 'SAF'),
  'bandwidth.downloadLimitBytesPerSec': safeUnsigned,
  'bandwidth.uploadLimitBytesPerSec': safeUnsigned,
  'bandwidth.downloadPreset': speedPreset,
  'bandwidth.uploadPreset': speedPreset,
  'bandwidth.maxActiveDownloads': unsigned32,
  'bandwidth.maxActiveUploads': unsigned32,
  'bandwidth.maxConnectionsPerTorrent': unsigned32,
  'bandwidth.globalPeerCeiling': unsigned32,
  'bandwidth.seedingRatioLimit': oneOf(0, 1, 1.5, 2, 3),
  'bandwidth.seedingDurationLimitSeconds': oneOf(0, 3600, 21600, 86400),
  // Rust treats 0 as a request for a random incoming port.
  'network.listeningPort': integerBetween(0, 65535),
  'network.encryption': oneOf('REQUIRED', 'PREFERRED', 'DISABLED'),
  'network.proxy.type': oneOf('SOCKS5', 'HTTP'),
  'network.proxy.host': validProxyHost,
  'network.proxy.port': integerBetween(1, 65535),
  'network.proxy.scope': oneOf('ALL', 'TRACKERS_ONLY', 'PEERS_ONLY'),
  'power.batteryCutoffThreshold': integerBetween(0, 100),
};

function completeSortFolders(raw: unknown): boolean {
  const folders = isPlainObject(raw) ? raw.folders : null;
  return isPlainObject(folders) && SORT_CATEGORY_IDS.every((id) => typeof folders[id] === 'string');
}

/** Sparse names must be checked against the destination's other names, not against parser defaults. */
function suppliedSortFolders(raw: Record<string, unknown>, normalized: Record<string, unknown>, strict: boolean): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (typeof raw.enabled === 'boolean') patch.enabled = raw.enabled;
  if (completeSortFolders(raw)) {
    // The preview discloses resets for a complete set of names.
    patch.folders = normalized.folders;
  } else if (isPlainObject(raw.folders)) {
    const names: Record<string, string> = {};
    for (const id of SORT_CATEGORY_IDS) {
      if (!Object.hasOwn(raw.folders, id)) continue;
      const name = typeof raw.folders[id] === 'string' ? cleanSortFolderName(raw.folders[id]) : '';
      if (name) names[id] = name;
      else if (strict) throw new Error('Invalid sort folder name');
    }
    if (Object.keys(names).length > 0) patch.folders = names;
  }
  return patch;
}

/** Compare the portable values with the settings store's validation before using its fallbacks. */
function settingsChanges(
  saved: Record<string, unknown>, normalized: Record<string, unknown>, schema: number, strict: boolean, prefix = '',
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(normalized)) {
    if (!Object.hasOwn(saved, key)) continue;
    const original = saved[key];
    const field = prefix ? `${prefix}.${key}` : key;
    if (!isPortableSetting(field)) continue;
    if (isPlainObject(value) && isPlainObject(original)) {
      const fields = field === 'storage.sortByType'
        ? suppliedSortFolders(original, value, strict)
        : settingsChanges(original, value, schema, strict, field);
      if (Object.keys(fields).length > 0) patch[key] = fields;
    } else {
      const validate = PORTABLE_VALIDATORS[field];
      const retained = JSON.stringify(value) === JSON.stringify(original) ||
        (key === 'maxConnectionsPerTorrent' && schema < 4 && original === 40 && value === 60);
      if (retained && (!validate || validate(value))) patch[key] = value;
      else if (strict) throw new Error('Unsupported saved setting');
    }
  }
  return patch;
}

/** Upgrades a parsed backup of any supported version to the current shape. */
function migrateBackup(raw: unknown): ParseResult {
  if (!isPlainObject(raw) || raw.format !== BACKUP_FORMAT) return fail('not_backup');
  const v = raw.v;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return fail('not_backup');
  if (v > BACKUP_VERSION) return fail('too_new');
  if (Object.hasOwn(raw, 'parts') && !Array.isArray(raw.parts)) return fail('not_backup');

  // v1 files lack the video-site, debrid and extra pref fields; all are optional, so they read as empty. Later
  // versions add a step here, oldest first.
  const prefsIn = isPlainObject(raw.prefs) ? raw.prefs : {};
  const prefs: Backup['prefs'] = {};
  const rejectedPrefs: NonNullable<Backup['rejectedPrefs']> = [];
  for (const key of PREF_KEY_LIST) {
    const value = prefsIn[key];
    if (!Object.hasOwn(prefsIn, key)) continue;
    // Only the restore step may combine the two lists into a single transaction object.
    const bookmarkList = key === PREF_KEYS.bookmarks || key === PREF_KEYS.bookmarkFolders;
    if (value === null || typeof value !== 'object' || (bookmarkList && !Array.isArray(value))) {
      rejectedPrefs.push(key);
      continue;
    }
    prefs[key] = scrubPref(key, value);
  }
  const saved = settingsBody(raw.settings, v);
  let settings: Backup['settings'] = null;
  let settingsPatch: Backup['settingsPatch'];
  if (saved) {
    try {
      settings = stripDeviceBound(migrateSettings(scrubSecrets(raw.settings)));
      const schema = isPlainObject(raw.settings) && typeof raw.settings.version === 'number' ? raw.settings.version : 0;
      settingsPatch = settingsChanges(scrubSecrets(saved), settings as unknown as Record<string, unknown>, schema, v >= 2);
    } catch {
      settings = null;
    }
  }
  let resetSortFolders: Backup['resetSortFolders'];
  // The file holds settings in the store's { version, settings } envelope; migrateSettings opens it the same way.
  if (settings && isPlainObject(saved?.storage) && completeSortFolders(saved.storage.sortByType)) {
    const res = sanitizeSortByType(saved.storage.sortByType);
    if (res.resetCategories.length > 0) resetSortFolders = res.resetCategories;
  }

  const entries = Array.isArray(raw.torrents) ? raw.torrents : [];
  // An entry that still carries Search's restriction is left out. Normalization rebuilds the magnet without custom
  // parameters, so exclude both identities before deduplication, or an earlier unmarked copy would start public discovery.
  // Maglev's own export never writes such an entry: it leaves restricted torrents out. A backup from an earlier version may
  // hold private torrents that nothing here can tell apart (a tracker's address proves nothing). Those are restored as
  // ordinary magnets, and the private rules apply once their metadata shows the flag.
  const restricted = restrictedHashes(entries);
  const torrentGroups = new Map<string, BackupTorrent[]>();
  let rejectedTorrents = raw.torrents !== undefined && !Array.isArray(raw.torrents) ? 1 : 0;
  for (const t of entries) {
    const hash = isPlainObject(t) && normalizeInfoHash(str(t.infoHash));
    if (hash && restricted.has(hash)) continue;
    try {
      const n = normalizeTorrent(t);
      if (!n) throw new Error('Invalid torrent');
      const group = torrentGroups.get(n.infoHash);
      if (group) group.push(n);
      else torrentGroups.set(n.infoHash, [n]);
    } catch {
      rejectedTorrents++;
    }
  }
  const torrents: BackupTorrent[] = [];
  for (const group of torrentGroups.values()) {
    const first = group[0];
    const selection = JSON.stringify(first.onlyFiles);
    if (group.some((entry) => JSON.stringify(entry.onlyFiles) !== selection)) {
      rejectedTorrents += group.length;
    } else {
      torrents.push(first);
    }
  }
  const downloads: BackupDownload[] = [];
  const omittedDownloadLinks = typeof raw.omittedDownloadLinks === 'number' &&
    Number.isSafeInteger(raw.omittedDownloadLinks) && raw.omittedDownloadLinks > 0 ? raw.omittedDownloadLinks : 0;
  let rejectedDownloads = raw.downloads !== undefined && !Array.isArray(raw.downloads) ? 1 : 0;
  for (const d of Array.isArray(raw.downloads) ? raw.downloads : []) {
    try {
      const n = normalizeDownload(d);
      if (!n) throw new Error('Invalid download');
      // Older files can contain duplicates. Keep these rows so restore accounts for each skip.
      downloads.push(n);
    } catch {
      rejectedDownloads++;
    }
  }

  const debridServices = Array.isArray(raw.debridServices)
    ? [...new Set(raw.debridServices.filter((x): x is string => typeof x === 'string' && /^[a-z]{3,20}$/.test(x)))]
    : [];

  // Older records without a privacy marker cannot prove that their identifying details are public.
  const rawStats = isPlainObject(raw.stats) ? raw.stats : null;
  const rawRecords = v === 2 && rawStats?.v === 2 && raw.statsRedacted === true && Array.isArray(rawStats.records)
    ? rawStats.records.filter((r) => isPlainObject(r) && r.noSite === 0 && Number.isSafeInteger(r.addedAt) && Number.isSafeInteger(r.finishedAt))
    : [];
  const section = parseStatsSection(rawStats && validStatsTotals(rawStats) ? { ...rawStats, records: rawRecords } : null);
  const parts = Array.isArray(raw.parts) ? [...new Set(raw.parts.filter((p): p is BackupPart => typeof p === 'string' && ALL_BACKUP_PARTS.includes(p as BackupPart)))] : undefined;
  const verifiedStats = section && safeStats(section, { torrents, downloads, parts });
  const stats = verifiedStats && validStatsDetails(verifiedStats, rawRecords) ? verifiedStats : null;
  // Don't retain a second copy of a discarded record's id or finish time.
  const retained = new Map(stats?.records.map((r) => [r.id, r]));
  for (const transfer of [...torrents, ...downloads]) {
    const proof = transfer.publicStats;
    const row = proof && retained.get(proof.id);
    if (!proof || !row || row.kind !== proof.kind || row.addedAt !== transfer.addedAt || row.finishedAt !== proof.finishedAt) {
      delete transfer.publicStats;
    }
  }
  const history = Array.isArray(raw.history) && (!parts || parts.includes('history')) ? sanitizeHistory(raw.history) : undefined;
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      v: BACKUP_VERSION,
      app: str(raw.app),
      created: num(raw.created),
      settings,
      ...(settingsPatch ? { settingsPatch } : {}),
      ...(raw.settings != null && !settings ? { settingsRejected: true } : {}),
      prefs,
      ...(rejectedPrefs.length ? { rejectedPrefs } : {}),
      torrents,
      downloads,
      ...(omittedDownloadLinks ? { omittedDownloadLinks } : {}),
      ...(rejectedTorrents ? { rejectedTorrents } : {}),
      ...(rejectedDownloads ? { rejectedDownloads } : {}),
      ...(raw.stats != null && !stats ? { statsRejected: true } : {}),
      ...(parts ? { parts } : {}),
      ...(history ? { history } : {}),
      ...(debridServices.length ? { debridServices } : {}),
      ...(stats ? { stats, statsRedacted: true } : {}),
      ...(resetSortFolders ? { resetSortFolders } : {}),
    },
  };
}
