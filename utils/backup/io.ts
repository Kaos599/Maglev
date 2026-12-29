/**
 * Device glue for backup and restore: files, the engine and the stores. The logic lives in
 * format.ts, export.ts, import.ts and migrate.ts (pure, tested under node).
 *
 * Save: expo-file-system `Directory.pickDirectoryAsync()` (system folder picker), `createFile`, `write`.
 * Read: expo-document-picker `getDocumentAsync` (copies to cache), then `File.text()`.
 * Docs: https://docs.expo.dev/versions/latest/sdk/filesystem/ and https://docs.expo.dev/versions/latest/sdk/document-picker/
 */
import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import { maglevEngine, settingsStore, defaultSettings, migrateSettings, SETTINGS_SCHEMA_VERSION, type MaglevSettings, type FeedRule, type ScheduleConfig, type ScheduleRule } from 'maglev-engine';
import { kvGet, kvSet } from '../prefs/kv';
import * as SecureStore from 'expo-secure-store';
import { searchPrefsForRestore, normalizeSearchPrefs, publishSearchPrefs } from '../prefs/search';
import { BOOKMARK_CAP, FOLDER_CAP, cleanFolderName, importBookmarks, importFolders, normalizeUrl } from '../browser/bookmarks';
import { getBrowserPrefs, normalizeBrowserPrefs, updateBrowserPrefs } from '../prefs/browser';
import { updateSchedule } from '../prefs/schedule';
import { getFeedAutomation, syncRestoredFeeds } from '../prefs/feedAutomation';
import { getUpdatePrefs, normalizeUpdatePrefs, updateUpdatePrefs } from '../prefs/update';
import { getListPrefs, normalizeListPrefs } from '../prefs/lists';
import { setListsAutoCheck } from '../lists';
import { updateLinkDownloadPrefs, normalizeDownloadParts, normalizeStreamChunks } from '../prefs/linkDownloads';
import { cachedStatsPrefs, publishStatsPrefs, normalizeStatsPrefs } from '../stats/prefs';
import { setCatchCopiedLinks } from '../prefs/clipboard';
import { saveTransferSort, setFileNameLines, setTransferNameLines, normalizeNameLines, SORT_KEYS } from '../prefs/transfers';
import { openSubtitlesPrefs } from '../subtitles/opensubtitlesApp';
import { importWatches } from '../watch/store';
import { assistantPrefs } from '../prefs/assistantApp';
import { checkBaseUrl, normalizeAssistantPrefs, restoreAssistantPrefs, selectPreset } from '../prefs/assistant';
import { type Feed, loadFeeds, refreshFeedsNewCountFromStorage, saveFeeds } from '../feeds';
import { normalizeTabPrefs } from '../../components/tabs/tabPrefs';
import { setTabPrefs } from '../../components/tabs/tabPrefsStore';
import { getStatsStore } from '../stats';
import { buildStatsSection } from '../stats/backup';
import { openHistoryDb } from '../history/db';
import type { HistoryDb } from '../history/store';
import { insertHistory, type HistoryRestoreReceipt } from './history';
import { TransferReadError, backupFileName, buildBackup, downloadMediaKind, exportParts, serializeBackup, type ExportOptions } from './export';
import { parseBackup, type ParseResult } from './migrate';
import { downloadPathKey, pendingVideoKeys, restoreBackup, restoreVideoQuality, videoKindKey, type RemovedSecret, type RestoreResult } from './import';
import { shareFileQueryId } from '../linkRecognised';
import { BROWSER_RESTORE_KEYS, PREF_KEYS, SETTINGS_STORE_KEY, canonicalBrowserBackupPrefs, hasUrlSecret, isBackupWebUrl, isPortableDownloadUrl, isPortableSetting, isPlainObject, scrubDownloadUrl, scrubUrl, type Backup, type PrefKey, type RestorePart } from './format';

const LAST_BACKUP_KEY = 'maglev.backup.lastAt.v1';

export function getLastBackupAt(): number {
  const n = Number(kvGet(LAST_BACKUP_KEY));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A missing key is normal. Native I/O and parse errors must reach exportBackup. */
function readPref(key: PrefKey): unknown {
  const raw = Storage ? Storage.getItemSync(key) : kvGet(key);
  if (raw === null && Storage) return undefined;
  if (typeof raw !== 'string') throw new Error('Preferences unavailable');
  const value: unknown = JSON.parse(raw);
  switch (key) {
    case PREF_KEYS.feeds:
    case PREF_KEYS.watch:
    case PREF_KEYS.bookmarks:
    case PREF_KEYS.bookmarkFolders:
      if (Array.isArray(value)) return value;
      break;
    case PREF_KEYS.clipboard:
      if (value === 0 || value === 1 || typeof value === 'boolean') return value;
      break;
    case PREF_KEYS.transfersNameLines:
    case PREF_KEYS.filesNameLines:
      if (typeof value === 'number') return value;
      break;
    default:
      if (isPlainObject(value)) return value;
  }
  throw new Error('Unreadable preference');
}

/** A tolerant loader may hide fields that rewriting its normalized result would erase. */
function hasUnknownLocalFields(saved: unknown, normalized: unknown, portablePath?: string): boolean {
  if (saved === undefined) return false;
  if (Array.isArray(saved)) {
    return !Array.isArray(normalized) || saved.length !== normalized.length ||
      saved.some((value, index) => hasUnknownLocalFields(value, normalized[index]));
  }
  if (!isPlainObject(saved)) return !Object.is(saved, normalized);
  return !isPlainObject(normalized) || Object.keys(saved).some((key) => {
    const path = portablePath === undefined ? undefined : portablePath ? `${portablePath}.${key}` : key;
    if (path !== undefined && !isPortableSetting(path)) return false;
    return !(key in normalized) || hasUnknownLocalFields(saved[key], normalized[key], path);
  });
}

// Never export the settings store's cold-start fallback or merge against it.
function checkedSettings(scheduled = false) {
  const current = settingsStore.getSettings();
  const text = Storage.getItemSync(SETTINGS_STORE_KEY);
  const raw: unknown = text === null ? undefined : JSON.parse(text);
  if (text !== null) {
    if (!isPlainObject(raw) || ('settings' in raw && !isPlainObject(raw.settings)) ||
        ('version' in raw && (typeof raw.version !== 'number' || !Number.isInteger(raw.version) ||
          raw.version < 1 || raw.version > SETTINGS_SCHEMA_VERSION))) throw new Error('Invalid local settings');
    const body = isPlainObject(raw.settings) ? raw.settings : raw;
    if (!isPlainObject(body.network) || !isPlainObject(body.storage) ||
        !isPlainObject(body.network.proxy)) throw new Error('Incomplete local settings');
    const network = body.network;
    for (const key of ['wifiOnly', 'vpnOnly', 'seedOnMobileData']) {
      if (key in network && typeof network[key] !== 'boolean') throw new Error('Invalid local network policy');
    }
    if ('boost' in network && (!isPlainObject(network.boost) || typeof network.boost.enabled !== 'boolean')) {
      throw new Error('Invalid mobile data policy');
    }
  }
  const port = Constants.expoConfig?.extra?.defaultListenPort;
  const listenPort = Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
  const expected = raw === undefined ? defaultSettings(listenPort) : migrateSettings(raw, listenPort);
  if (JSON.stringify(expected) !== JSON.stringify(current)) throw new Error('Settings changed or unavailable');
  // Setup follows onboarding, which persists settings. A missing row here cannot prove a fresh install.
  if (scheduled && (raw === undefined || settingsWouldLoseFields(raw, current, true))) {
    throw new Error('Incomplete local settings');
  }
  return { current, raw };
}

/** Check stored values before the tolerant loader's defaults can hide a damaged choice. */
function settingsWouldLoseFields(raw: unknown, current: MaglevSettings, portableOnly: boolean): boolean {
  const body = isPlainObject(raw) && isPlainObject(raw.settings) ? raw.settings : raw;
  const version = isPlainObject(raw) && typeof raw.version === 'number' ? raw.version : 0;
  // The loader deliberately migrates these old defaults, so compare the migrated choice.
  const saved: unknown = isPlainObject(body) ? JSON.parse(JSON.stringify(body)) : body;
  if (isPlainObject(saved)) {
    if (version < 4 && isPlainObject(saved.bandwidth) && saved.bandwidth.maxConnectionsPerTorrent === 40) {
      saved.bandwidth.maxConnectionsPerTorrent = current.bandwidth.maxConnectionsPerTorrent;
    }
    if (version < 5 && isPlainObject(saved.network)) {
      if (saved.network.listeningPort === 6881) saved.network.listeningPort = current.network.listeningPort;
      if (saved.network.mappedPort === 6881) saved.network.mappedPort = current.network.mappedPort;
    }
  }
  return hasUnknownLocalFields(saved, current, portableOnly ? '' : undefined) ||
    (isPlainObject(raw) && isPlainObject(raw.settings) && Object.keys(raw).some((key) => key !== 'version' && key !== 'settings'));
}

/** Commit the portable snapshot without transferring this phone's permissions. */
function restoreSettings(snapshot: ReturnType<typeof checkedSettings>, incoming: MaglevSettings): void {
  const { current, raw } = snapshot;
  if (settingsWouldLoseFields(raw, current, false)) throw new Error('Restore would erase saved settings');
  if (settingsStore.getSettings() !== current) throw new Error('Settings changed');
  commitPreference(SETTINGS_STORE_KEY, raw, { version: SETTINGS_SCHEMA_VERSION, settings: incoming });
  settingsStore.updateSettings(incoming);
}

/** Debrid services with a key on this phone. Names only. Export requires a successful read. */
async function connectedDebrid(scheduled = false): Promise<string[]> {
  // A headless settings wake has no running downloader. Android reads saved accounts locally.
  const reader = scheduled
    ? requireOptionalNativeModule<Pick<typeof maglevEngine, 'debridAccounts'>>('MaglevEngine')
    : maglevEngine;
  const res = await reader?.debridAccounts();
  if (!res?.ok) throw new Error('Accounts unavailable');
  return res.accounts.filter((a) => a.connected).map((a) => a.service);
}

let historyDb: Promise<HistoryDb> | undefined;
function backupHistoryDb(): Promise<HistoryDb> {
  if (!historyDb) {
    historyDb = openHistoryDb().then(async (db) => {
      await db.exec(`CREATE TABLE IF NOT EXISTS pages (url TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', host TEXT NOT NULL, first_visited INTEGER NOT NULL, last_visited INTEGER NOT NULL, visits INTEGER NOT NULL DEFAULT 1)`);
      return db;
    });
    historyDb.catch(() => { historyDb = undefined; });
  }
  return historyDb;
}

async function readNormalHistory(): Promise<unknown> {
  const db = await backupHistoryDb();
  return db.all('SELECT url, first_visited AS firstVisited, last_visited AS lastVisited, visits FROM pages ORDER BY last_visited DESC, url DESC LIMIT 10000');
}

async function restoreNormalHistory(rows: Parameters<typeof insertHistory>[1]): Promise<HistoryRestoreReceipt> {
  await backupHistoryDb();
  const db = await SQLite.openDatabaseAsync('maglev-history.db');
  try {
    return await insertHistory({
      tx: async (fn) => {
        let result: HistoryRestoreReceipt | undefined;
        await db.withExclusiveTransactionAsync(async (transaction) => {
          result = await fn({
            run: async (sql, params = []) => {
              const written = await transaction.runAsync(sql, params);
              return { changes: written.changes };
            },
          });
        });
        if (result === undefined) throw new Error('History transaction did not run');
        return result;
      },
    }, rows);
  } finally {
    await db.closeAsync();
  }
}

export async function collectBackup(opts: ExportOptions = {}): Promise<Backup> {
  const selected = exportParts(opts);
  let list: Awaited<ReturnType<typeof maglevEngine.listTorrents>> | null = null;
  if (selected.has('torrents') || selected.has('downloads')) {
    try { list = await maglevEngine.listTorrents(); } catch { throw new TransferReadError(); }
    if (!list?.ok || (selected.has('torrents') && !Array.isArray(list.torrents)) ||
        (selected.has('downloads') && !Array.isArray(list.downloads))) throw new TransferReadError();
  }
  const torrents = list?.ok && selected.has('torrents') ? list.torrents : [];
  const downloads = list?.ok && selected.has('downloads') ? (list.downloads ?? []) : [];
  let stats = null;
  if (opts.includeStats) {
    stats = buildStatsSection(await (await getStatsStore()).exportSection());
  }
  return buildBackup({
    requireTorrentDetails: true,
    requireWholeDownloadLinks: true,
    stats,
    debridServices: selected.has('settings') ? await connectedDebrid(opts.scheduled) : [],
    appVersion: Constants.expoConfig?.version ?? '',
    now: () => Date.now(),
    settings: selected.has('settings') ? checkedSettings(opts.scheduled).current : null,
    readPref: (key) => {
      const value = readPref(key);
      // scrubPref strips URL credentials. Keep the fact that the address was
      // incomplete through export and parsing, without preserving any secret.
      if (key === PREF_KEYS.search && isPlainObject(value) && Array.isArray(value.torznab)) {
        return { ...value, torznab: value.torznab.map((row) =>
          isPlainObject(row) && hasUrlSecret(row.url) ? { ...row, needsLink: true } : row) };
      }
      return value;
    },
    readHistory: readNormalHistory,
    torrents,
    downloads,
    torrentData: async (id) => {
      const d = await maglevEngine.getDetail(id);
      if (!d.ok) return null;
      return {
        id: d.snapshot.id,
        backupInstanceId: d.snapshot.backupInstanceId,
        addedAt: d.snapshot.addedAt,
        finishedAt: d.snapshot.finishedAt,
        noSite: d.snapshot.stats?.noSite,
        privateDiscovery: d.snapshot.privateDiscovery,
        metadataKnown: d.snapshot.metadataKnown,
        trackers: d.trackers.map((t) => t.url),
        files: d.files.map((f) => ({ index: f.index, included: f.included })),
      };
    },
  }, opts);
}

export type SaveOutcome =
  | { ok: true; fileName: string; count: number; omittedDownloadLinks?: number }
  | { cancelled: true }
  | { ok: false; folder: boolean; reason?: 'transfers' | 'empty'; partialFile?: true; partialFileName?: string };

// Android can return the same document with or without its tree prefix.
function destinationId(uri: string): string {
  const plain = uri.split(/[?#]/, 1)[0].replace(/\/+$/, '');
  const doc = /^content:\/\/([^/]+)\/(?:tree\/[^/]+\/)?document\/(.+)$/i.exec(plain);
  return doc ? doc[1].toLowerCase() + '/' + decodeURIComponent(doc[2]) : decodeURIComponent(plain);
}

/** Builds the backup and writes it to a folder the user picks. */
export async function exportBackup(opts: ExportOptions = {}): Promise<SaveOutcome> {
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch {
    // The picker rejects when the user backs out.
    return { cancelled: true };
  }
  let backup: Backup;
  try {
    backup = await collectBackup(opts);
    const stats = backup.stats;
    const hasPrefs = Object.values(backup.prefs).some((value) =>
      Array.isArray(value) ? value.length > 0 : isPlainObject(value) && Object.keys(value).length > 0);
    if (!backup.settings && !backup.debridServices?.length && !hasPrefs && !backup.history?.length &&
        !backup.torrents.length && !backup.downloads.length && !stats?.daily.length && !stats?.monthly.length && !stats?.records.length) {
      return { ok: false, folder: false, reason: 'empty' };
    }
  } catch (error) {
    if (error instanceof TransferReadError) return { ok: false, folder: false, reason: 'transfers' };
    return { ok: false, folder: false };
  }
  let owned: File | undefined;
  try {
    const text = serializeBackup(backup);
    const fileName = backupFileName(Date.now()).replace('.maglev-backup.json', `-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}.maglev-backup.json`);
    const entries = dir.list();
    const ids = new Set(entries.map(entry => destinationId(entry.uri)));
    const names = new Set(entries.map(entry => entry.name.toLowerCase()));
    if (names.has(fileName.toLowerCase())) throw new Error('Existing backup');
    if (dir.uri.startsWith('file:')) {
      const file = new File(dir, fileName);
      if (ids.has(destinationId(file.uri))) throw new Error('Existing backup');
      file.create({ overwrite: false });
      owned = file;
    } else {
      // Never mark the returned handle as ours until all collision checks pass.
      const file = dir.createFile(fileName, 'application/json');
      if (!file.uri || !file.name || ids.has(destinationId(file.uri)) ||
          names.has(file.name.toLowerCase()) || file.size !== 0) throw new Error('Unconfirmed destination');
      owned = file;
    }
    await owned.write(text);
    if (await owned.text() !== text) throw new Error('Incomplete backup file');
    const savedName = owned.name;
    owned = undefined;
    kvSet(LAST_BACKUP_KEY, String(Date.now()));
    const { omittedDownloadLinks } = backup;
    return {
      ok: true, fileName: savedName, count: backup.torrents.length + backup.downloads.length,
      ...(omittedDownloadLinks ? { omittedDownloadLinks } : {}),
    };
  } catch {
    if (owned) {
      try { await owned.delete(); }
      catch { return { ok: false, folder: true, partialFile: true, partialFileName: owned.name }; }
    }
    return { ok: false, folder: true };
  }
}

export type ReadOutcome = { ok: true; encrypted: boolean; result: ParseResult } | { cancelled: true } | { ok: false };

/** Lets the user pick a backup file and reads it. */
export async function pickBackup(): Promise<ReadOutcome> {
  try {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'application/octet-stream', '*/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return { cancelled: true };
    let text = await new File(res.assets[0].uri).text();
    const encrypted = text.startsWith('MAGLEV-AES1:');
    if (encrypted) {
      const { periodic } = await import('./periodic');
      text = await periodic<string>('decrypt', { text });
    }
    return { ok: true, encrypted, result: parseBackup(text) };
  } catch {
    return { ok: false };
  }
}

type SavedSource = Feed & { needsLink?: boolean; categories?: unknown };

function sources(value: unknown): SavedSource[] {
  if (!Array.isArray(value)) throw new Error('Missing source list');
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const row of value) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || !row.id.trim() ||
        typeof row.name !== 'string' || typeof row.url !== 'string' || !/^https?:\/\//i.test(row.url)) {
      throw new Error('Invalid source');
    }
    const url = new URL(scrubUrl(row.url)).href;
    if (ids.has(row.id) || urls.has(url)) throw new Error('Ambiguous sources');
    ids.add(row.id);
    urls.add(url);
  }
  return value;
}

function indexSources<T extends Feed>(list: T[]) {
  return {
    byId: new Map(list.map((s) => [s.id, s])),
    byUrl: new Map(list.map((s) => [new URL(scrubUrl(s.url)).href, s])),
  };
}

/** Normalization drops unknown categories. An accidental empty list would search every category. */
function checkCategories(raw: unknown, normalized: readonly string[] | undefined): void {
  if (!Array.isArray(raw) || !normalized || raw.length !== normalized.length ||
      raw.some((category, index) => category !== normalized[index])) {
    throw new Error('Invalid search categories');
  }
}

/** Validate before the tolerant preference loader can write a normalized migration. */
function checkSearchRestrictions(raw: Record<string, unknown>, normalized: ReturnType<typeof normalizeSearchPrefs>): void {
  if (raw.useFor === undefined) return;
  if (!isPlainObject(raw.useFor)) throw new Error('Invalid search restrictions');
  for (const [id, categories] of Object.entries(raw.useFor)) checkCategories(categories, normalized.useFor[id]);
}

const PORTABLE_SEARCH = ['sort', 'limit', 'waitSeconds', 'hideDead', 'resultNameLines'] as const;

/** Keep local policy and existing sources. Fill unset display choices and add unambiguous providers. */
async function mergeSearch(value: unknown, requireAll: boolean): Promise<void> {
  if (!isPlainObject(value)) throw new Error('Invalid search preferences');
  const saved = sources(value.torznab === undefined ? [] : value.torznab);
  if (value.enabled !== undefined && (!Array.isArray(value.enabled) || value.enabled.some((id) => typeof id !== 'string'))) {
    throw new Error('Invalid search choices');
  }
  // A saved explicit sort is a choice, even in a file without the migration flag.
  const incoming = normalizeSearchPrefs({ ...value, sortMigrated: true }, []);
  if (incoming.torznab.length !== saved.length) throw new Error('Invalid search sources');
  saved.forEach((row, index) => {
    if (row.needsLink || hasUrlSecret(row.url)) throw new Error('Incomplete search address');
    if (requireAll || row.categories !== undefined) checkCategories(row.categories, incoming.torznab[index].categories);
  });
  const reserved = new Set(saved.map((s) => s.id));
  for (const id of [...(incoming.enabled ?? []), ...Object.keys(incoming.useFor ?? {})]) {
    if (id.startsWith('torznab:') && !reserved.has(id.slice('torznab:'.length))) throw new Error('Missing search source');
  }
  checkSearchRestrictions(value, incoming);
  const stored = Storage && readPref(PREF_KEYS.search);
  const normalized = isPlainObject(stored) ? normalizeSearchPrefs(stored, []) : undefined;
  if (normalized && isPlainObject(stored)) {
    for (const field of ['enabled', 'recents', 'needsCheck', 'defaultsAdded', 'defaultsRemoved'] as const) {
      if (field in stored && (!Array.isArray(stored[field]) || stored[field].some(v => typeof v !== 'string'))) {
        throw new Error('Unreadable search list');
      }
    }
    for (const field of ['adult', 'adultInAll', 'trustedUploadersOnly', 'warnUnsafe', 'watchRiskySources'] as const) {
      if (field in stored && typeof stored[field] !== 'boolean') throw new Error('Unreadable search policy');
    }
    checkSearchRestrictions(stored, normalized);
    // The ordinary reader may migrate default lists. Compare choices against a
    // normalization without those one-time defaults before rewriting the key.
    const { sortMigrated, defaultsAdded: _added, defaultsRemoved: _removed, ...savedChoices } = stored;
    if (sortMigrated !== undefined && typeof sortMigrated !== 'boolean') throw new Error('Unreadable local search sort');
    const comparable = normalizeSearchPrefs({
      ...stored,
      sortMigrated: true,
      defaultsAdded: normalized.defaultsAdded,
      defaultsRemoved: normalized.defaultsRemoved,
    }, []);
    if (hasUnknownLocalFields(savedChoices, comparable)) throw new Error('Unreadable local search choices');
    if (stored.torznab !== undefined) {
      sources(stored.torznab).forEach((row, i) => checkCategories(row.categories, normalized.torznab[i]?.categories));
    }
  }
  const current = searchPrefsForRestore(stored);
  const defaults = normalizeSearchPrefs({}, []);
  const patch: Partial<typeof current> = {};
  for (const key of PORTABLE_SEARCH) {
    if (!(key in value)) continue;
    if (incoming[key] !== value[key]) throw new Error('Unsupported search setting');
    if (current[key] === incoming[key]) continue;
    if (current[key] !== defaults[key]) throw new Error('Conflicting search setting');
    Object.assign(patch, { [key]: incoming[key] });
  }
  sources(current.torznab);
  const { byId, byUrl } = indexSources(current.torznab);
  const merged = [...current.torznab];
  const enabled = [...(current.enabled ?? [])];
  const useFor = { ...current.useFor };
  const used = new Set([...byId.keys()].map((id) => id.replace(/[^A-Za-z0-9._-]/g, '_')));
  const active = new Set(incoming.enabled);
  for (const source of incoming.torznab) {
    const url = scrubUrl(source.url);
    const same = byUrl.get(new URL(url).href);
    if (byId.has(source.id) && same?.id !== source.id) {
      // The standalone preference helper can still add unrelated sources. A restore
      // must report the entire conflicted category as incomplete.
      if (requireAll || saved.length === 1) throw new Error('Conflicting search source');
      continue;
    }
    if (!/^[A-Za-z0-9._-]+$/.test(source.id)) throw new Error('Invalid search source identity');
    const original = `torznab:${source.id}`;
    if (active.has(original) && source.categories?.includes('adult')) throw new Error('Adult source needs a local choice');
    if (same) {
      // Previous files have no redaction flag. A shared endpoint alone is
      // insufficient. Accept only the same source or a replay of our remap.
      const prefix = `${source.id}-import-`;
      const remapped = same.id.startsWith(prefix) && /^[1-9]\d*$/.test(same.id.slice(prefix.length));
      const provider = `torznab:${same.id}`;
      const inactiveReplay = remapped && active.has(original) && !enabled.includes(provider);
      if (hasUrlSecret(same.url) || (same.id !== source.id && !remapped) || same.name !== source.name ||
          JSON.stringify(same.categories) !== JSON.stringify(source.categories) ||
          (value.enabled !== undefined && !inactiveReplay && active.has(original) !== enabled.includes(provider)) ||
          (value.useFor !== undefined && JSON.stringify(incoming.useFor[original]) !== JSON.stringify(useFor[provider]))) {
        throw new Error('Conflicting search source choices');
      }
      continue;
    }
    // Use a distinct local id for enabled imports. A replay can then distinguish
    // an intentionally inactive import from an existing user's disabled source.
    let id = active.has(original) ? `${source.id}-import-1` : source.id;
    for (let n = active.has(original) ? 2 : 1; ; n++) {
      const provider = `torznab:${id}`;
      if (!used.has(id) && (id === source.id || !reserved.has(id)) &&
          !enabled.includes(provider) && !(provider in useFor) &&
          await SecureStore.getItemAsync(`torznab.${id}`) === null) break;
      if (n > 100) throw new Error('No unused source identity');
      id = `${source.id}-import-${n}`;
    }
    used.add(id);
    merged.push({ ...source, url, id });
    // Keep new endpoints out of foreground and scheduled searches until enabled here.
    if (incoming.useFor?.[original]) useFor[`torznab:${id}`] = incoming.useFor[original];
  }
  // Every search update replaces the snapshot. No await between revalidation and publication.
  if (searchPrefsForRestore(stored) !== current) throw new Error('Search sources changed during restore');
  if (merged.length === current.torznab.length && !Object.keys(patch).length) {
    // Exact source replays are safe. A file containing only skipped local choices
    // must not make the result screen say that Search was restored.
    const replay = PORTABLE_SEARCH.some((key) => key in value) && Object.entries(value).every(([key, choice]) =>
      JSON.stringify(choice) === JSON.stringify(current[key as keyof typeof current]));
    if (!saved.length && !replay) throw new Error('No portable search changes');
    return;
  }
  const next = { ...current, ...patch, torznab: merged, enabled, useFor };
  commitPreference(PREF_KEYS.search, stored, next);
  publishSearchPrefs(next);
}

function feedRules(value: unknown): FeedRule[] {
  if (!isPlainObject(value) || !Array.isArray(value.rules)) throw new Error('Invalid feed rules');
  const ids = new Set<string>();
  return value.rules.map((r) => {
    if (!isPlainObject(r) || typeof r.id !== 'string' || !r.id.trim() || ids.has(r.id) ||
        !Array.isArray(r.feedIds) || !r.feedIds.every((id) => typeof id === 'string' && id.length > 0) ||
        typeof r.name !== 'string' || typeof r.include !== 'string' || typeof r.exclude !== 'string' ||
        (r.episodes !== 'all' && r.episodes !== 'new_only') || typeof r.startPaused !== 'boolean' || typeof r.enabled !== 'boolean') {
      throw new Error('Invalid feed rule');
    }
    ids.add(r.id);
    return {
      id: r.id, name: r.name, feedIds: r.feedIds, include: r.include, exclude: r.exclude,
      episodes: r.episodes, startPaused: r.startPaused, enabled: r.enabled,
    };
  });
}

/** Resolve every rule against the file's own list before changing either store. */
function mergeFeeds(value: unknown, automation?: unknown): { feeds: Feed[]; mergedRules?: FeedRule[]; removed?: RemovedSecret } {
  const saved = sources(value);
  const importedRules = automation === undefined ? [] : feedRules(automation);
  const stored = Storage && readPref(PREF_KEYS.feeds);
  const current = sources(Storage ? stored ?? [] : loadFeeds());
  const { byId, byUrl } = indexSources(current);
  const mapped = new Map<string, string>();
  const added: Feed[] = [];
  let lost = false;
  for (const feed of saved) {
    const url = scrubUrl(feed.url);
    const same = byUrl.get(new URL(url).href);
    if (byId.has(feed.id) && same?.id !== feed.id) throw new Error('Conflicting feed address');
    const incomplete = feed.needsLink || hasUrlSecret(feed.url);
    const referenced = importedRules.some(rule => !rule.feedIds.length || rule.feedIds.includes(feed.id));
    if (hasUrlSecret(same?.url) || (incomplete && (referenced || (same && same.id !== feed.id)))) {
      throw new Error('Ambiguous private feed');
    }
    mapped.set(feed.id, same?.id ?? feed.id);
    // A prior attempt may have committed the scrubbed address before native sync failed.
    if (incomplete) lost = true;
    if (same) continue;
    added.push({ id: feed.id, name: feed.name, url });
  }

  const persisted = Storage && readPref(PREF_KEYS.feedAutomation);
  const local = getFeedAutomation?.();
  if (Storage && persisted === undefined && (local.enabled || local.intervalMins !== 30 || local.rules.length)) {
    throw new Error('Missing local automation settings');
  }
  if (persisted !== undefined) {
    const rules = feedRules(persisted);
    if (!isPlainObject(persisted) || persisted.enabled !== local.enabled || persisted.intervalMins !== local.intervalMins ||
        JSON.stringify(rules) !== JSON.stringify(local.rules)) throw new Error('Feed rules changed');
  }
  // The worker fetches every configured feed before checking enabled rules.
  if (added.length && local?.enabled) throw new Error('Pause feed automation before adding feeds');
  const rules = [...(local?.rules ?? [])];
  const newIds = new Set(added.map((f) => f.id));
  if (added.length && rules.some((r) => !r.feedIds.length || r.feedIds.some((id) => newIds.has(id)))) {
    throw new Error('New feeds would change an existing rule');
  }
  const existing = new Map(rules.map((r) => [r.id, r]));
  for (const rule of importedRules) {
    const feedIds = rule.feedIds.length ? rule.feedIds.map((id) => {
      const target = mapped.get(id);
      if (!target) throw new Error('Missing feed for rule');
      return target;
    }) : [...mapped.values()];
    if (!feedIds.length) throw new Error('Unscoped feed rule');
    const imported = { ...rule, feedIds, enabled: false };
    const here = existing.get(rule.id);
    if (!here) rules.push(imported);
    else if (JSON.stringify({ ...here, enabled: false }) !== JSON.stringify(imported)) {
      throw new Error('Conflicting feed rule');
    }
  }

  const feeds = [...current, ...added];
  const changed = rules.length !== (local?.rules.length ?? 0);
  if (Storage && (added.length || changed)) {
    // Expo runs a synchronous updater inside a transaction on the same KV database.
    // Both writes must succeed before the stores notify listeners or schedule work.
    Storage.setItemSync(PREF_KEYS.feeds, (latest) => {
      if (JSON.stringify(latest === null ? undefined : JSON.parse(latest)) !== JSON.stringify(stored) ||
          JSON.stringify(readPref(PREF_KEYS.feedAutomation)) !== JSON.stringify(persisted)) {
        throw new Error('Feed settings changed during restore');
      }
      if (changed) writeChecked(PREF_KEYS.feedAutomation, JSON.stringify({ ...local, rules }));
      return writeChecked(PREF_KEYS.feeds, JSON.stringify(feeds));
    });
  }
  if (added.length) {
    if (!Storage) saveFeeds(feeds);
    refreshFeedsNewCountFromStorage();
  }
  return { feeds, mergedRules: changed ? rules : undefined, removed: lost ? 'feedKey' : undefined };
}

// Use inside the Expo KV updater transaction. A failed readback must roll back all keys.
function writeChecked(key: string, encoded: string): string {
  Storage.setItemSync(key, encoded);
  if (Storage.getItemSync(key) !== encoded) throw new Error('Preference write failed');
  return encoded;
}

/** Ordinary setters tolerate failed writes. Commit the same snapshot before they can publish it. */
function commitPreference(key: string, stored: unknown, next: unknown): void {
  const encoded = JSON.stringify(next);
  Storage.setItemSync(key, (latest) => {
    if (JSON.stringify(latest === null ? undefined : JSON.parse(latest)) !== JSON.stringify(stored)) {
      throw new Error('Preferences changed during restore');
    }
    // Verify before the updater transaction ends so a silently skipped write rolls back.
    return writeChecked(key, encoded);
  });
  if (Storage.getItemSync(key) !== encoded) throw new Error('Preferences were not saved');
}

/** Mirror the schedule store's wire shape before publication. Never silently discard a rule. */
function scheduleSnapshot(raw: unknown, current: ScheduleConfig): ScheduleConfig {
  if (!isPlainObject(raw)) throw new Error('Invalid schedule');
  const { enabled = current.enabled, rules = current.rules } = raw;
  if (typeof enabled !== 'boolean' || !Array.isArray(rules)) throw new Error('Invalid schedule');
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  const normalized = rules.map((rule): ScheduleRule => {
    if (!isPlainObject(rule)) throw new Error('Invalid schedule rule');
    const { id, days, start, end, action, downBps = 0, upBps = 0 } = rule;
    if (typeof id !== 'string' || !id || typeof start !== 'string' || !clock.test(start) ||
        typeof end !== 'string' || !clock.test(end) || !Array.isArray(days) ||
        days.some((d) => !Number.isInteger(d) || d < 0 || d > 6) ||
        (action !== 'limit' && action !== 'pause')) throw new Error('Invalid schedule rule');
    const next: ScheduleRule = { id, days: [...new Set<number>(days)].sort(), start, end, action };
    if (action === 'pause') return next;
    if (typeof downBps !== 'number' || !Number.isSafeInteger(downBps) || downBps < 0 ||
        typeof upBps !== 'number' || !Number.isSafeInteger(upBps) || upBps < 0) throw new Error('Invalid schedule speed');
    return { ...next, downBps, upBps };
  });
  return { enabled, rules: normalized };
}

/** A rejected push leaves the durable schedule available for startup retry. */
async function restoreSchedule(value: unknown): Promise<void> {
  const key = PREF_KEYS.schedule;
  const stored = readPref(key);
  const previous = scheduleSnapshot(stored ?? {}, { enabled: false, rules: [] });
  const next = updateSchedule((current) => {
    if (JSON.stringify(current) !== JSON.stringify(previous)) throw new Error('Schedule changed');
    const candidate = scheduleSnapshot(value, current);
    // Android silently skips dayless rules, even in an otherwise accepted schedule.
    if (candidate.rules.some((rule) => !rule.days.length)) throw new Error('Schedule rule has no days');
    commitPreference(key, stored, candidate);
    return candidate;
  });
  // updateSchedule's own push is fire-and-forget. Only an acknowledged send of
  // the still-current schedule can count, even if a user edits it while waiting.
  const saved = JSON.stringify(next);
  if (Storage.getItemSync(key) !== saved) throw new Error('Schedule changed');
  const response = await maglevEngine.setSchedule(next);
  if (response?.ok !== true || ('enabled' in response && response.enabled !== next.enabled) ||
      Storage.getItemSync(key) !== saved) throw new Error('Schedule was not confirmed');
}

/** The store caps both lists. Count distinct destinations before either list can be written. */
function checkBookmarkCapacity(pages: unknown, folders: unknown): void {
  const localPages = readPref(PREF_KEYS.bookmarks) ?? [];
  const localFolders = readPref(PREF_KEYS.bookmarkFolders) ?? [];
  if (!Array.isArray(localPages) || !Array.isArray(localFolders) || !Array.isArray(pages) || !Array.isArray(folders)) {
    throw new Error('Invalid bookmarks');
  }
  const names = new Set(localFolders.map((name) => cleanFolderName(name).toLowerCase()));
  for (const folder of folders) {
    const name = cleanFolderName(folder).toLowerCase();
    if (!name || names.add(name).size > FOLDER_CAP) throw new Error('Bookmark folder cannot be restored');
  }
  const urls = new Set(localPages.map((page) => normalizeUrl(page.url)));
  for (const page of pages) {
    if (!isPlainObject(page) || typeof page.id !== 'string' || !page.id || typeof page.url !== 'string') {
      throw new Error('Invalid bookmark');
    }
    const url = normalizeUrl(page.url);
    if (urls.has(url)) continue;
    const folder = cleanFolderName(page.folder).toLowerCase();
    if (!url || urls.add(url).size > BOOKMARK_CAP || (folder && !names.has(folder))) {
      throw new Error('Bookmark cannot be restored');
    }
  }
}

/**
 * Hands one pref to the store that owns it, so it is normalised and the screens update. Returns the secret that had to be
 * left out, if any, so the restore can say so.
 */
export async function applyPref(key: PrefKey, value: unknown): Promise<RemovedSecret | void> {
  switch (key) {
    case PREF_KEYS.search:
      return mergeSearch(value, false);
    case PREF_KEYS.feeds: {
      const merged = mergeFeeds(value);
      if (Storage) await syncRestoredFeeds(merged.feeds);
      return merged.removed;
    }
    case PREF_KEYS.feedAutomation:
      throw new Error('Feed rules require a saved feed list');
    case PREF_KEYS.schedule:
      return restoreSchedule(value);
    case PREF_KEYS.tabs: {
      if (!isPlainObject(value) || !['order', 'hidden', 'showNames'].some((field) => Object.hasOwn(value, field))) {
        throw new Error('Invalid tabs');
      }
      const stored = readPref(key);
      const current = normalizeTabPrefs(stored);
      const checkTabs = (input: Record<string, unknown>, normalized: typeof current) => {
        if (Object.hasOwn(input, 'showNames') && typeof input.showNames !== 'boolean') throw new Error('Invalid tab names');
        for (const field of ['order', 'hidden'] as const) {
          if (!Object.hasOwn(input, field)) continue;
          const ids = input[field];
          if (!Array.isArray(ids) || ids.some((id) => !normalized[field].includes(id))) throw new Error('Unknown tab');
        }
      };
      if (isPlainObject(stored)) {
        if (Object.keys(stored).some((field) => !Object.hasOwn(current, field))) throw new Error('Unknown local tab setting');
        checkTabs(stored, current);
      }
      const tabs = normalizeTabPrefs({
        order: Object.hasOwn(value, 'order') ? value.order : current.order,
        hidden: Object.hasOwn(value, 'hidden') ? value.hidden : current.hidden,
        showNames: Object.hasOwn(value, 'showNames') ? value.showNames : current.showNames,
      });
      checkTabs(value, tabs);
      commitPreference(key, stored, tabs);
      setTabPrefs(tabs);
      return;
    }
    case PREF_KEYS.browser: {
      if (!isPlainObject(value)) throw new Error('Invalid browser preferences');
      const stored = readPref(key);
      const current = getBrowserPrefs();
      const comparable = isPlainObject(stored) ? canonicalBrowserBackupPrefs(stored) : stored;
      if (hasUnknownLocalFields(comparable, current)) {
        throw new Error('Browser preferences contain unknown local choices');
      }
      if (JSON.stringify(normalizeBrowserPrefs(comparable)) !== JSON.stringify(current)) {
        throw new Error('Browser preferences changed');
      }
      // Only apply portable presentation and media defaults. In particular, never
      // opt this phone into recording, clearing, suggesting or leaving private mode.
      const proposed = { ...canonicalBrowserBackupPrefs(value) };
      // Backups made before 1080p was an explicit choice used "best" for the same cap.
      if (proposed.streamQuality === 'best') proposed.streamQuality = '1080';
      const spot = proposed.filesButtonSpot;
      const incoming = normalizeBrowserPrefs({
        ...proposed,
        filesButtonSpot: isPlainObject(spot) ? { ...current.filesButtonSpot, ...spot } : spot,
      });
      let skipped = Object.keys(proposed).some((field) =>
        !(BROWSER_RESTORE_KEYS as readonly string[]).includes(field) &&
        JSON.stringify(proposed[field]) !== JSON.stringify(current[field as keyof typeof current]));
      const patch: Partial<typeof incoming> = {};
      for (const field of BROWSER_RESTORE_KEYS) {
        if (!Object.hasOwn(proposed, field)) continue;
        const supplied = proposed[field];
        if ((isPlainObject(supplied) && Object.keys(supplied).length === 0) ||
            hasUnknownLocalFields(supplied, incoming[field])) {
          skipped = true;
          continue;
        }
        Object.assign(patch, { [field]: incoming[field] });
      }
      if (Object.keys(patch).length === 0) throw new Error('No usable browser choices');
      const next = normalizeBrowserPrefs({ ...current, ...patch });
      commitPreference(key, stored, next);
      updateBrowserPrefs(next);
      if (skipped) throw new Error('Some browser choices stay on this phone');
      return;
    }
    case PREF_KEYS.bookmarks:
      checkBookmarkCapacity(value, []);
      importBookmarks(value);
      return;
    case PREF_KEYS.bookmarkFolders:
      if (isPlainObject(value) && value.kind === 'maglev-bookmark-restore-v1') {
        checkBookmarkCapacity(value.bookmarks, value.folders);
      } else {
        checkBookmarkCapacity([], value);
      }
      importFolders(value);
      return;
    case PREF_KEYS.update: {
      if (!isPlainObject(value)) throw new Error('Invalid update preferences');
      const stored = readPref(key);
      const current = getUpdatePrefs();
      if (hasUnknownLocalFields(stored, current)) throw new Error('Unknown local update setting');
      if (JSON.stringify(normalizeUpdatePrefs(stored)) !== JSON.stringify(current)) throw new Error('Update settings changed');
      const next = { ...current };
      let applied = false;
      if ('updateMode' in value) {
        const mode = value.updateMode;
        if (mode !== 'ask' && mode !== 'download' && mode !== 'auto') throw new Error('Invalid update mode');
        next.updateMode = mode;
        applied = true;
      }
      for (const field of ['updateAutoCheck', 'showHighlights', 'videoSitesAuto'] as const) {
        if (!(field in value)) continue;
        if (typeof value[field] !== 'boolean') throw new Error('Invalid update switch');
        next[field] = value[field];
        applied = true;
      }
      if (!applied) throw new Error('No portable update options');
      commitPreference(key, stored, next);
      updateUpdatePrefs(next);
      return;
    }
    case PREF_KEYS.lists: {
      if (!isPlainObject(value) || typeof value.listsAutoCheck !== 'boolean') throw new Error('Invalid list preferences');
      const stored = readPref(key);
      const current = getListPrefs();
      if (hasUnknownLocalFields(stored, current)) throw new Error('Unknown local list setting');
      if (JSON.stringify(normalizeListPrefs(stored)) !== JSON.stringify(current)) throw new Error('List settings changed');
      commitPreference(key, stored, { ...current, listsAutoCheck: value.listsAutoCheck });
      setListsAutoCheck(value.listsAutoCheck);
      return;
    }
    case PREF_KEYS.linkDownloads: {
      if (!isPlainObject(value) || !('downloadParts' in value || 'streamChunks' in value)) throw new Error('Invalid download choices');
      const stored = readPref(key);
      const data = { ...(isPlainObject(stored) ? stored : {}), ...value };
      const next = { downloadParts: normalizeDownloadParts(data.downloadParts), streamChunks: normalizeStreamChunks(data.streamChunks) };
      if (isPlainObject(stored) && Object.keys(stored).some((field) => !Object.hasOwn(next, field))) {
        throw new Error('Unknown local download setting');
      }
      for (const field of ['downloadParts', 'streamChunks'] as const) {
        if (field in data && data[field] !== next[field]) throw new Error('Invalid download choice');
      }
      commitPreference(key, stored, next);
      updateLinkDownloadPrefs(next);
      return;
    }
    case PREF_KEYS.statsPrefs: {
      const stored = readPref(key);
      if (!isPlainObject(value) || !('mobileLimitMb' in value) ||
          normalizeStatsPrefs(value).mobileLimitMb !== value.mobileLimitMb ||
          (isPlainObject(stored) && ('keepStats' in stored && typeof stored.keepStats !== 'boolean' ||
            'mobileLimitMb' in stored && normalizeStatsPrefs(stored).mobileLimitMb !== stored.mobileLimitMb))) {
        throw new Error('Invalid stats preferences');
      }
      const current = normalizeStatsPrefs(stored);
      const cached = cachedStatsPrefs();
      if (cached && JSON.stringify(current) !== JSON.stringify(cached)) throw new Error('Stats preferences changed');
      const next = { ...current, mobileLimitMb: normalizeStatsPrefs(value).mobileLimitMb };
      commitPreference(key, stored, { ...(isPlainObject(stored) ? stored : {}), ...next });
      publishStatsPrefs(next);
      return;
    }
    case PREF_KEYS.openSubtitles: {
      const stored = readPref(key);
      const current = openSubtitlesPrefs.get();
      if (!isPlainObject(value) || typeof value.useForAuto !== 'boolean' ||
          (value.useForAuto && !current.useForAuto) ||
          (stored === undefined ? current.hasKey || current.useForAuto : JSON.stringify(stored) !== JSON.stringify(current))) {
        throw new Error('Automatic subtitle lookup requires a local choice');
      }
      commitPreference(key, stored, { ...current, useForAuto: value.useForAuto });
      openSubtitlesPrefs.setUseForAuto(value.useForAuto);
      return;
    }
    case PREF_KEYS.clipboard:
      if (!isPlainObject(value) || typeof value.on !== 'boolean') throw new Error('Invalid clipboard preference');
      commitPreference(key, readPref(key), value.on ? 1 : 0);
      setCatchCopiedLinks(value.on);
      return;
    case PREF_KEYS.transfersSort: {
      const sortKey = isPlainObject(value) ? SORT_KEYS.find(k => k === value.key) : undefined;
      if (!sortKey || !isPlainObject(value) || (value.dir !== 'asc' && value.dir !== 'desc')) throw new Error('Invalid sort');
      commitPreference(key, readPref(key), { key: sortKey, dir: value.dir });
      saveTransferSort({ key: sortKey, dir: value.dir });
      return;
    }
    case PREF_KEYS.transfersNameLines:
    case PREF_KEYS.filesNameLines: {
      if (!isPlainObject(value) || normalizeNameLines(value.lines) !== value.lines) throw new Error('Invalid line count');
      const lines = normalizeNameLines(value.lines);
      commitPreference(key, readPref(key), lines);
      if (key === PREF_KEYS.transfersNameLines) setTransferNameLines(lines);
      else setFileNameLines(lines);
      return;
    }
    case PREF_KEYS.watch:
      importWatches(value);
      return;
    case PREF_KEYS.assistant: {
      if (!isPlainObject(value)) throw new Error('Invalid assistant preferences');
      const stored = readPref(key);
      const current = assistantPrefs.get();
      if (hasUnknownLocalFields(stored, { version: 1, ...current }) ||
          JSON.stringify(normalizeAssistantPrefs(stored)) !== JSON.stringify(current)) {
        throw new Error('Assistant preferences changed');
      }
      const portable = ['presetId', 'baseUrl', 'model', 'modelName'] as const;
      const protectedFields = ['version', 'enabled', 'warningAcceptedAt', 'capabilitiesSeenAt', 'tokensUsed', 'keyRef', 'apiKey'];
      if (Object.keys(value).some((field) => !portable.some((key) => key === field) && !protectedFields.includes(field)) ||
          (Object.hasOwn(value, 'version') && value.version !== 1 && value.version !== 0)) {
        throw new Error('Unknown assistant preferences');
      }
      const supplied = portable.filter((key) => Object.hasOwn(value, key));
      const preset = normalizeAssistantPrefs({ ...current, presetId: value.presetId ?? current.presetId }).presetId;
      if (Object.hasOwn(value, 'presetId') && preset !== value.presetId) throw new Error('Invalid assistant provider');
      if (!supplied.some((key) => key !== 'baseUrl' || preset === 'custom')) {
        throw new Error('No portable assistant choices');
      }
      const switching = current.presetId !== preset;
      if (switching && (!Object.hasOwn(value, 'model') || (preset === 'custom' && !Object.hasOwn(value, 'baseUrl')))) {
        throw new Error('Incomplete assistant provider');
      }
      if (preset === 'custom' && Object.hasOwn(value, 'baseUrl') &&
          (typeof value.baseUrl !== 'string' || !checkBaseUrl(value.baseUrl).ok)) {
        throw new Error('Invalid assistant address');
      }
      const baseline = switching ? selectPreset(current, preset) : current;
      const incoming = normalizeAssistantPrefs({
        ...baseline,
        ...value,
        modelName: Object.hasOwn(value, 'modelName') ? value.modelName :
          Object.hasOwn(value, 'model') && value.model !== baseline.model ? null : baseline.modelName,
      });
      // A built-in provider always uses its configured address, including when older backups supply another one.
      if (supplied.some((field) => field === 'baseUrl' && preset !== 'custom'
        ? typeof value.baseUrl !== 'string'
        : incoming[field] !== value[field])) {
        throw new Error('Invalid assistant preference');
      }
      const { change, keyRemoved } = restoreAssistantPrefs(current, incoming);
      // A backup cannot move or delete a key already paired with another address.
      if (keyRemoved) throw new Error('This phone uses another assistant account');
      const next = normalizeAssistantPrefs({
        ...current,
        ...change,
        enabled: current.enabled,
        warningAcceptedAt: current.warningAcceptedAt,
        capabilitiesSeenAt: current.capabilitiesSeenAt,
      });
      commitPreference(key, stored, { version: 1, ...next });
      assistantPrefs.update(next);
      return;
    }
  }
}

/**
 * A folder a backup names is handed to the engine as written, so a file from someone else could point downloads at the
 * app's own databases and settings. Only shared storage is taken, where every folder a person can pick lives: the phone's
 * own, an SD card or a USB drive. `.` and `..` are refused too, since they can lead back out.
 */
function onSharedStorage(path: string): boolean {
  return /^\/(storage|sdcard)\//.test(path) && !path.split('/').some((s) => s === '.' || s === '..');
}

/** A staging directory holds working files. Its existence alone says nothing about the selected tree. */
async function restoreFolder(path: string): Promise<boolean | 'review'> {
  const stage = /^(.*\/Android\/data\/[^/]+\/files\/Download\/Staging)(?:\/(.*))?$/.exec(path);
  if (!onSharedStorage(path)) return stage || path.includes('/files/Staging') ? 'review' : false;
  if (!new Directory(`file://${path}`).exists) return stage ? 'review' : false;
  if (stage) {
    const [, root, relative = ''] = stage;
    if (relative.startsWith('.picked/')) {
      const pick = await maglevEngine.getFreeSpace(path);
      if (!relative.split('/')[1] || !pick.ok || pick.mode !== 'staging' || pick.path !== path || pick.stagingRoot !== root) return 'review';
    } else {
      if (relative === '.picked' || relative.split('/')[0] === '.debrid') return 'review';
      const active = await maglevEngine.getStorageStatus();
      // Omit the explicit path so Kotlin binds the active tree and starts its staged import.
      return active.path === root && active.safLost === false && !active.safUnverified ? false : 'review';
    }
  }
  const access = await maglevEngine.folderWritable(path);
  return access.ok && access.writable ? true : 'review';
}

/** Applies the chosen parts to this phone. */
export async function applyBackup(backup: Backup, parts: ReadonlySet<RestorePart>): Promise<RestoreResult> {
  const readsVideoWork = parts.has('downloads') &&
    backup.downloads.some((d) => isPortableDownloadUrl(d.video?.page));
  let existingVideoKeys: Set<string> | null = new Set();
  if (readsVideoWork) {
    try {
      const work = await maglevEngine.videoWorkList();
      existingVideoKeys = work.ok && Array.isArray(work.queues) ? pendingVideoKeys(work.queues) : null;
    } catch {
      existingVideoKeys = null;
    }
  }
  let list: Awaited<ReturnType<typeof maglevEngine.listTorrents>> | null = null;
  if (parts.has('torrents') || parts.has('downloads')) {
    try { list = await maglevEngine.listTorrents(); } catch { /* No snapshot: do not add transfers. */ }
  }
  const safeParts = new Set(parts);
  const torrents = list?.ok && Array.isArray(list.torrents) && list.torrents.every((t) =>
    t && typeof t.id === 'string' && /^[0-9a-f]{40}$/i.test(t.id)) ? list.torrents : null;
  const downloads = list?.ok && Array.isArray(list.downloads) && list.downloads.every((d) =>
    d && typeof d.id === 'string' && d.id.trim() !== '' &&
    isBackupWebUrl(d.urlDisplay) && (d.pageUrl == null || isBackupWebUrl(d.pageUrl))) ? list.downloads : null;
  if (!torrents) safeParts.delete('torrents');
  if (!downloads) safeParts.delete('downloads');
  const existingHashes = new Set((torrents ?? []).map((t) => t.id.toLowerCase()));
  const existingUrls: string[] = [];
  const uncertainDownloads = {
    directPaths: new Map<string, Set<string | null>>(),
    directOrigins: new Set<string>(),
    videoKeys: new Set<string>(),
  };
  for (const d of downloads ?? []) {
    if (d.backupLinkWhole === true && !d.privateTab && !d.secretLink && isPortableDownloadUrl(d.urlDisplay)) {
      existingUrls.push(d.urlDisplay);
    } else if (d.secretLink) {
      uncertainDownloads.directOrigins.add(new URL(d.urlDisplay).origin);
    } else {
      const path = downloadPathKey(d.urlDisplay);
      const ids = uncertainDownloads.directPaths.get(path) ?? new Set<string | null>();
      const display = scrubDownloadUrl(d.urlDisplay);
      ids.add(isPortableDownloadUrl(display) ? shareFileQueryId(display) : null);
      uncertainDownloads.directPaths.set(path, ids);
    }
    if (d.state !== 'error' && (d.fromRead || d.stream) && d.pageUrl) {
      const kind = downloadMediaKind(d);
      if (d.backupPageWhole === true && !d.privateTab && isPortableDownloadUrl(d.pageUrl)) {
        existingVideoKeys?.add(videoKindKey(d.pageUrl, kind));
      } else {
        // Use only the portable projection as a reason to hold a colliding restore.
        const page = scrubDownloadUrl(d.pageUrl);
        if (isPortableDownloadUrl(page)) uncertainDownloads.videoKeys.add(videoKindKey(page, kind));
      }
    }
  }
  // restoreBackup catches each key separately. A failed list must also fail its
  // dependent rules, even if another restore runs between the two callbacks.
  let feedsSynced = false;
  let missingFeedLink = false;
  let snapshot: ReturnType<typeof checkedSettings> | undefined;
  if (parts.has('settings') && backup.settings) {
    try { snapshot = checkedSettings(); }
    catch { safeParts.delete('settings'); }
  }
  const folders = new Map<string, ReturnType<typeof restoreFolder>>();
  const result = await restoreBackup(backup, safeParts, {
    engine: maglevEngine,
    folderExists(path) {
      const check = folders.get(path) ?? restoreFolder(path);
      folders.set(path, check);
      return check;
    },
    existingHashes,
    existingUrls,
    uncertainDownloads,
    existingDownloadIds: (downloads ?? []).map((d) => d.id),
    existingVideoKeys,
    defaultVideoQuality: () => restoreVideoQuality(getBrowserPrefs().streamQuality),
    connectedDebrid,
    currentSettings: snapshot?.current ?? null,
    applySettings: (s) => {
      if (!snapshot) throw new Error('Settings unavailable');
      restoreSettings(snapshot, s);
    },
    applyPref: async (key, value) => {
      if (key === PREF_KEYS.search) return mergeSearch(value, true);
      if (key === PREF_KEYS.feeds) {
        if (!Storage) throw new Error('Feed storage unavailable');
        const merged = mergeFeeds(value, backup.prefs[PREF_KEYS.feedAutomation]);
        missingFeedLink = merged.removed === 'feedKey';
        // Wait for confirmation even on retry when the durable lists already match.
        await syncRestoredFeeds(merged.feeds, merged.mergedRules);
        feedsSynced = true;
        return merged.removed;
      }
      if (key === PREF_KEYS.feedAutomation && backup.prefs[PREF_KEYS.feeds] !== undefined) {
        if (!feedsSynced) throw new Error('Feed list was not restored');
        const local = getFeedAutomation();
        if (isPlainObject(value) && Array.isArray(value.rules) && !value.rules.length &&
            (value.enabled !== local.enabled || value.intervalMins !== local.intervalMins)) {
          throw new Error('Automation choices stay on this phone');
        }
        return;
      }
      return applyPref(key, value);
    },
    applyStats: async (section) => (await getStatsStore()).importSection(section),
    applyHistory: restoreNormalHistory,
  });
  if (missingFeedLink && !feedsSynced) result.secretsRemoved.push('feedKey');
  if (!torrents && parts.has('torrents')) result.torrentsFailed += backup.torrents.length + (backup.rejectedTorrents ?? 0);
  if (!downloads && parts.has('downloads')) result.downloadsFailed += backup.downloads.length + (backup.rejectedDownloads ?? 0) + (backup.omittedDownloadLinks ?? 0);
  return result;
}
