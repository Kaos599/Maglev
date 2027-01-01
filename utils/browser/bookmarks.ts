/**
 * Browser bookmarks, persisted in the kv store (UI only: never sent to the engine) and read through a hook.
 * Bookmarks are in a backup, because they are the user's own choices and should survive a reinstall or a new
 * phone; restore merges them into what is already here. Browsing history is not in a backup. The pure functions work on arrays so tests run them
 * directly; the store functions below wrap them.
 */
import { useSyncExternalStore } from 'react';
import { kvGet, kvSet } from '../prefs/kv.ts';

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  host: string;
  addedAt: number;
  /**
   * The folder's name. A name that isn't in the folder list shows the bookmark at the top level, so a damaged or
   * half-written list never hides a page.
   */
  folder?: string;
}

export const BOOKMARKS_KEY = 'maglev.browser.bookmarks.v1';
/** Desktop browser libraries often hold a few thousand pages, so an import must not cut them at a few hundred. */
export const BOOKMARK_CAP = 5000;
const TITLE_MAX = 200;
/** Folder names, one level deep, kept apart from the bookmarks so an empty folder survives. */
export const FOLDERS_KEY = 'maglev.browser.bookmarkFolders.v1';
export const FOLDER_NAME_MAX = 60;
export const FOLDER_CAP = 500;

/** The host of an http(s) link without credentials or port, lower case, or ''. */
function hostFrom(url: string): string {
  const m = /^https?:\/\/(?:[^/?#@]*@)?(\[[^\]]+\]|[^/?#:]+)/i.exec((url ?? '').trim());
  return m ? m[1].toLowerCase() : '';
}

/**
 * One key per page: scheme and host lower case, fragment dropped, a bare trailing slash dropped. Query strings
 * stay, because they often pick the page. Anything that isn't http(s) gives ''.
 */
export function normalizeUrl(url: string): string {
  const t = (url ?? '').trim();
  const m = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(t);
  if (!m || !hostFrom(t)) return '';
  const path = m[3] === '/' ? '' : m[3];
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}${path}${m[4] ?? ''}`;
}

const cleanTitle = (title: string, fallback: string) => ((title ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || fallback);

/** A folder name as it is stored: one line, trimmed and capped. '' means no folder. */
export const cleanFolderName = (name: unknown): string =>
  typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, FOLDER_NAME_MAX).trim() : '';

/** Folder names are one and the same when they differ only in case. */
const folderKey = (name: string) => name.toLowerCase();

const withFolder = (b: Bookmark, folder: string): Bookmark => {
  if (folder) return { ...b, folder };
  const { folder: _dropped, ...rest } = b;
  return rest;
};

/** Reads whatever was stored and keeps only well-formed rows, in stored order. Corrupt JSON gives []. */
export function parseBookmarks(raw: string | null | undefined, preserveLocalFields = false): Bookmark[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: Bookmark[] = [];
  for (const r of data) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || !o.id || typeof o.url !== 'string') continue;
    const key = normalizeUrl(o.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const host = hostFrom(o.url);
    const { folder: _folder, ...localFields } = o;
    out.push({
      ...(preserveLocalFields ? localFields : {}),
      id: o.id,
      url: o.url,
      title: cleanTitle(typeof o.title === 'string' ? o.title : '', host),
      host,
      addedAt: typeof o.addedAt === 'number' && Number.isFinite(o.addedAt) ? o.addedAt : 0,
      ...(cleanFolderName(o.folder) ? { folder: cleanFolderName(o.folder) } : {}),
    });
    if (out.length >= BOOKMARK_CAP) break;
  }
  return out;
}

export type AddResult = { list: Bookmark[]; added: Bookmark | null; reason: 'added' | 'exists' | 'invalid' | 'full' };

/**
 * One lookup table per list, built the first time it is asked and dropped with the list. Every change makes a new array,
 * so it is never stale. It keeps the per-page checks (is this page saved) from scanning thousands of rows each time.
 */
const indexes = new WeakMap<readonly Bookmark[], Map<string, Bookmark>>();
function indexOf(list: readonly Bookmark[]): Map<string, Bookmark> {
  let m = indexes.get(list);
  if (!m) {
    m = new Map();
    for (const b of list) {
      const k = normalizeUrl(b.url);
      if (k && !m.has(k)) m.set(k, b);
    }
    indexes.set(list, m);
  }
  return m;
}

/** Adds a page at the end of the list. A page already saved (same normalised address) or a non-web address is refused. */
export function addTo(list: readonly Bookmark[], url: string, title: string, now: number, id: string, folder: string = ''): AddResult {
  const key = normalizeUrl(url);
  if (!key) return { list: [...list], added: null, reason: 'invalid' };
  if (indexOf(list).has(key)) return { list: [...list], added: null, reason: 'exists' };
  if (list.length >= BOOKMARK_CAP) return { list: [...list], added: null, reason: 'full' };
  const host = hostFrom(url);
  const added = withFolder({ id, url: url.trim(), title: cleanTitle(title, host), host, addedAt: now }, cleanFolderName(folder));
  return { list: [...list, added], added, reason: 'added' };
}

export const removeFrom = (list: readonly Bookmark[], id: string): Bookmark[] => list.filter((b) => b.id !== id);

/** A blank title falls back to the host, so a row is never empty. */
export function renameIn(list: readonly Bookmark[], id: string, title: string): Bookmark[] {
  return list.map((b) => (b.id === id ? { ...b, title: cleanTitle(title, b.host) } : b));
}

/** Moves one bookmark to `toIndex` (clamped). An unknown id changes nothing. */
export function moveIn(list: readonly Bookmark[], id: string, toIndex: number): Bookmark[] {
  const from = list.findIndex((b) => b.id === id);
  if (from < 0) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, item);
  return next;
}

/** Puts a removed bookmark back where it was (Undo). Skipped when that page was saved again meanwhile. */
export function restoreIn(list: readonly Bookmark[], b: Bookmark, index: number): Bookmark[] {
  const key = normalizeUrl(b.url);
  if (indexOf(list).has(key) || list.some((x) => x.id === b.id) || list.length >= BOOKMARK_CAP) return [...list];
  const next = [...list];
  next.splice(Math.max(0, Math.min(next.length, index)), 0, b);
  return next;
}

/** The most recent complete search in each immutable list, for the next character typed. */
export type BookmarkSearch = { list?: readonly Bookmark[]; query?: string; matches?: readonly Bookmark[] };

/** Bookmarks whose title, host or address contains the query (case-insensitive, trimmed), in stored order. `limit` caps how many are returned. */
export function filterBookmarks(list: readonly Bookmark[], query: string, limit: number = Infinity, search?: BookmarkSearch): Bookmark[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return limit < list.length ? list.slice(0, Math.max(0, limit)) : [...list];

  // A longer query can only match bookmarks that matched its prefix. A capped
  // search cannot narrow a later query because it might have stopped early.
  const candidates = search?.list === list && search.query && q.startsWith(search.query) && search.matches ? search.matches : list;
  const out: Bookmark[] = [];
  for (const b of candidates) {
    if (out.length >= limit) break;
    if (b.title.toLowerCase().includes(q) || b.host.includes(q) || b.url.toLowerCase().includes(q)) out.push(b);
  }
  if (search && out.length < limit) Object.assign(search, { list, query: q, matches: out.slice() });
  return out;
}

/**
 * Restore: keeps `existing` as it is, in order, then appends the incoming rows whose address isn't already there,
 * up to BOOKMARK_CAP. Incoming rows go through parseBookmarks, so corrupt ones are dropped. A row whose id is
 * taken gets a new id. Importing a list into the phone that wrote it adds nothing.
 */
export function mergeBookmarks(existing: readonly Bookmark[], incoming: unknown): Bookmark[] {
  const out = [...existing];
  if (!Array.isArray(incoming)) return out;
  const keys = new Set(out.map((b) => normalizeUrl(b.url)));
  const ids = new Set(out.map((b) => b.id));
  for (const b of parseBookmarks(JSON.stringify(incoming))) {
    if (out.length >= BOOKMARK_CAP) break;
    const key = normalizeUrl(b.url);
    if (keys.has(key)) continue;
    keys.add(key);
    let id = b.id;
    for (let n = 1; ids.has(id); n++) id = `${b.id}-i${n}`;
    ids.add(id);
    out.push(id === b.id ? b : { ...b, id });
  }
  return out;
}

export const isBookmarkedIn = (list: readonly Bookmark[], url: string): boolean => {
  const key = normalizeUrl(url);
  return key !== '' && indexOf(list).has(key);
};

export const findBookmark = (list: readonly Bookmark[], url: string): Bookmark | null => {
  const key = normalizeUrl(url);
  return (key && indexOf(list).get(key)) || null;
};

// ---- folders ----

/** Reads the stored folder list: clean names, no repeats. Corrupt JSON gives []. */
export function parseFolders(raw: string | null | undefined): string[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  return mergeFolders([], data);
}

/** `existing` as it is, then each incoming name that isn't there yet, up to FOLDER_CAP. */
export function mergeFolders(existing: readonly string[], incoming: unknown): string[] {
  const out = [...existing];
  if (!Array.isArray(incoming)) return out;
  const keys = new Set(out.map(folderKey));
  for (const raw of incoming) {
    if (out.length >= FOLDER_CAP) break;
    const name = cleanFolderName(raw);
    if (!name || keys.has(folderKey(name))) continue;
    keys.add(folderKey(name));
    out.push(name);
  }
  return out;
}

/** The listed spelling of a name, or '' when no folder has it. */
export function findFolder(folders: readonly string[], name: string | null | undefined): string {
  const key = folderKey(cleanFolderName(name));
  return (key && folders.find((f) => folderKey(f) === key)) || '';
}

/** Resolve many names against the same set of folders, retaining their listed spelling. */
export function folderLookup(folders: readonly string[]): (name: string | null | undefined) => string {
  const byKey = new Map<string, string>();
  for (const folder of folders) {
    const key = folderKey(folder);
    if (!byKey.has(key)) byKey.set(key, folder);
  }
  return (name) => byKey.get(folderKey(cleanFolderName(name))) ?? '';
}

/** The folder a bookmark shows in; '' is the top level. */
export const folderOf = (b: Bookmark, folders: readonly string[]): string => findFolder(folders, b.folder);

/** The bookmarks of one folder ('' for the top level), in stored order. */
export const bookmarksIn = (list: readonly Bookmark[], folders: readonly string[], folder: string): Bookmark[] => {
  const lookup = folderLookup(folders);
  const want = lookup(folder);
  return list.filter((b) => lookup(b.folder) === want);
};

/** How many bookmarks each listed folder holds. */
export function folderCounts(list: readonly Bookmark[], folders: readonly string[]): Map<string, number> {
  const byKey = new Map(folders.map((f) => [folderKey(f), f]));
  const counts = new Map(folders.map((f) => [f, 0]));
  for (const b of list) {
    const name = b.folder ? byKey.get(folderKey(b.folder)) : undefined;
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

export type FolderReason = 'ok' | 'empty' | 'exists' | 'full';
export interface FolderState {
  folders: string[];
  list: Bookmark[];
}

/**
 * A new, empty folder. Bookmarks still naming a folder that had gone (top level until now) are cleared of it, so the
 * new folder doesn't pull them in.
 */
export function addFolderTo(state: FolderState, name: string): FolderState & { reason: FolderReason; name: string } {
  const clean = cleanFolderName(name);
  const same = { folders: state.folders, list: state.list, name: clean };
  if (!clean) return { ...same, reason: 'empty' };
  if (findFolder(state.folders, clean)) return { ...same, reason: 'exists', name: findFolder(state.folders, clean) };
  if (state.folders.length >= FOLDER_CAP) return { ...same, reason: 'full' };
  const list = state.list.map((b) => (b.folder && folderKey(b.folder) === folderKey(clean) ? withFolder(b, '') : b));
  return { folders: [...state.folders, clean], list, reason: 'ok', name: clean };
}

/** Renames a folder and keeps its bookmarks in it. Changing only the case is allowed; taking another folder's name isn't. */
export function renameFolderIn(state: FolderState, from: string, to: string): FolderState & { reason: FolderReason; name: string } {
  const old = findFolder(state.folders, from);
  const clean = cleanFolderName(to);
  const same = { folders: state.folders, list: state.list, name: old };
  if (!old || !clean) return { ...same, reason: 'empty' };
  const taken = findFolder(state.folders, clean);
  if (taken && taken !== old) return { ...same, reason: 'exists' };
  const folders = state.folders.map((f) => (f === old ? clean : f));
  const list = state.list.map((b) => {
    if (!b.folder) return b;
    if (folderKey(b.folder) === folderKey(old)) return withFolder(b, clean);
    // A stale reference to the new name (top level until now) must not join the renamed folder.
    return !taken && folderKey(b.folder) === folderKey(clean) ? withFolder(b, '') : b;
  });
  return { folders, list, reason: 'ok', name: clean };
}

export interface RemovedFolder {
  name: string;
  index: number;
  /** The bookmarks that were in it, for Undo. */
  ids: string[];
}

/** Deletes a folder. Its bookmarks move to the top level and are never deleted. */
export function deleteFolderIn(state: FolderState, name: string): FolderState & { removed: RemovedFolder | null } {
  const old = findFolder(state.folders, name);
  if (!old) return { ...state, removed: null };
  const ids: string[] = [];
  const list = state.list.map((b) => {
    if (!b.folder || folderKey(b.folder) !== folderKey(old)) return b;
    ids.push(b.id);
    return withFolder(b, '');
  });
  return { folders: state.folders.filter((f) => f !== old), list, removed: { name: old, index: state.folders.indexOf(old), ids } };
}

/**
 * Undo of a delete: the folder comes back where it was, and takes back the bookmarks that are still at the top level
 * (one moved somewhere else since then stays there). A folder made under the same name meanwhile receives them.
 */
export function restoreFolderIn(state: FolderState, removed: RemovedFolder): FolderState {
  let folders = state.folders;
  let name = findFolder(folders, removed.name);
  if (!name) {
    if (folders.length >= FOLDER_CAP) return state;
    name = removed.name;
    folders = [...folders];
    folders.splice(Math.max(0, Math.min(folders.length, removed.index)), 0, name);
  }
  const ids = new Set(removed.ids);
  const lookup = folderLookup(state.folders);
  const list = state.list.map((b) => (ids.has(b.id) && !lookup(b.folder) ? withFolder(b, name) : b));
  return { folders, list };
}

/** Moves bookmarks into a listed folder, or to the top level for ''. An unknown folder changes nothing. */
export function moveToFolderIn(list: readonly Bookmark[], folders: readonly string[], ids: readonly string[], folder: string): Bookmark[] {
  const target = findFolder(folders, folder);
  if (folder && !target) return [...list];
  const set = new Set(ids);
  return list.map((b) => (set.has(b.id) && (b.folder ?? '') !== target ? withFolder(b, target) : b));
}

export interface ImportedLink {
  url: string;
  title: string;
  /** Milliseconds, or null to use the import time. */
  addedAt: number | null;
  /** The innermost folder the link sat in, if any. */
  folder?: string;
}

export interface ImportMerge {
  list: Bookmark[];
  folders: string[];
  /** New bookmarks that made it in. */
  added: number;
  /** Links already saved, or repeated inside the file. */
  duplicates: number;
  /** New links that didn't fit under BOOKMARK_CAP. */
  overCap: number;
}

/**
 * File import: keeps `existing` as it is, then appends each link whose address isn't saved yet, in file order, until
 * BOOKMARK_CAP. Links are trusted only as far as normalizeUrl goes: a non-web address is dropped without a count.
 */
export function mergeImported(
  existing: readonly Bookmark[],
  links: readonly ImportedLink[],
  now: number,
  makeId: () => string,
  existingFolders: readonly string[] = [],
): ImportMerge {
  const out = [...existing];
  // A folder is created only when a new link goes into it, so a file full of saved pages adds no empty folders.
  const folders = [...existingFolders];
  const byKey = new Map(folders.map((f) => [folderKey(f), f]));
  const folderFor = (raw: string | undefined): string => {
    const name = cleanFolderName(raw);
    if (!name) return '';
    const known = byKey.get(folderKey(name));
    if (known) return known;
    if (folders.length >= FOLDER_CAP) return '';
    folders.push(name);
    byKey.set(folderKey(name), name);
    return name;
  };
  const keys = new Set(indexOf(existing).keys());
  let added = 0;
  let duplicates = 0;
  let overCap = 0;
  for (const l of links) {
    const key = normalizeUrl(l.url);
    if (!key) continue;
    if (keys.has(key)) {
      duplicates++;
      continue;
    }
    keys.add(key);
    if (out.length >= BOOKMARK_CAP) {
      overCap++;
      continue;
    }
    const host = hostFrom(l.url);
    out.push(withFolder({ id: makeId(), url: l.url.trim(), title: cleanTitle(l.title, host), host, addedAt: l.addedAt ?? now }, folderFor(l.folder)));
    added++;
  }
  return { list: out, folders, added, duplicates, overCap };
}

// ---- store ----

let cache: Bookmark[] | null = null;
let folderCache: string[] | null = null;
let counter = 0;
const listeners = new Set<() => void>();

export function listBookmarks(): Bookmark[] {
  if (cache) return cache;
  let raw: string | null = null;
  try {
    raw = kvGet(BOOKMARKS_KEY);
  } catch {
    // Unreadable: start empty for this session.
  }
  cache = parseBookmarks(raw, true);
  return cache;
}

export function listFolders(): string[] {
  if (folderCache) return folderCache;
  let raw: string | null = null;
  try {
    raw = kvGet(FOLDERS_KEY);
  } catch {
    // Unreadable: the bookmarks show at the top level for this session.
  }
  folderCache = parseFolders(raw);
  return folderCache;
}

function persist(key: string, value: unknown): void {
  try {
    kvSet(key, JSON.stringify(value));
  } catch {
    // Kept in memory only.
  }
}

/** Writes what changed and refreshes the screens once. Folders are written first: a bookmark never points ahead of them. */
function commit(next: Bookmark[], folders: string[] = listFolders()): void {
  if (folders !== listFolders()) {
    folderCache = folders;
    persist(FOLDERS_KEY, folders);
  }
  if (next !== listBookmarks()) {
    cache = next;
    persist(BOOKMARKS_KEY, next);
  }
  listeners.forEach((l) => l());
}

const folderState = (): FolderState => ({ folders: listFolders(), list: listBookmarks() });

/** Creates a folder. `name` is the stored spelling, also when it already existed. */
export function createFolder(name: string): { reason: FolderReason; name: string } {
  const r = addFolderTo(folderState(), name);
  if (r.reason === 'ok') commit(r.list.some((b, i) => b !== listBookmarks()[i]) ? r.list : listBookmarks(), r.folders);
  return { reason: r.reason, name: r.name };
}

export function renameFolder(from: string, to: string): { reason: FolderReason; name: string } {
  const r = renameFolderIn(folderState(), from, to);
  if (r.reason === 'ok') commit(r.list, r.folders);
  return { reason: r.reason, name: r.name };
}

export function deleteFolder(name: string): RemovedFolder | null {
  const r = deleteFolderIn(folderState(), name);
  if (r.removed) commit(r.list, r.folders);
  return r.removed;
}

export function restoreFolder(removed: RemovedFolder): void {
  const r = restoreFolderIn(folderState(), removed);
  commit(r.list, r.folders);
}

export function moveToFolder(ids: readonly string[], folder: string): void {
  commit(moveToFolderIn(listBookmarks(), listFolders(), ids, folder));
}

/** Removes several at once and returns each with its position, for one Undo. */
export function removeBookmarks(ids: readonly string[]): { bookmark: Bookmark; index: number }[] {
  const set = new Set(ids);
  const list = listBookmarks();
  const removed = list.map((bookmark, index) => ({ bookmark, index })).filter((r) => set.has(r.bookmark.id));
  if (removed.length) commit(list.filter((b) => !set.has(b.id)));
  return removed;
}

/** Puts them back, lowest position first, so each lands where it was. */
export function restoreBookmarks(removed: readonly { bookmark: Bookmark; index: number }[]): void {
  let next = listBookmarks();
  for (const r of removed) next = restoreIn(next, r.bookmark, r.index);
  commit(next);
}

const newId = (now: number) => `bm-${now.toString(36)}-${(counter++).toString(36)}`;

export function addBookmark(url: string, title: string, now: number = Date.now(), folder: string = ''): AddResult {
  const r = addTo(listBookmarks(), url, title, now, newId(now), findFolder(listFolders(), folder));
  if (r.added) commit(r.list);
  return r;
}

/** Removes one and returns it with its position, for Undo. Null when the id is unknown. */
export function removeBookmark(id: string): { bookmark: Bookmark; index: number } | null {
  const list = listBookmarks();
  const index = list.findIndex((b) => b.id === id);
  if (index < 0) return null;
  commit(removeFrom(list, id));
  return { bookmark: list[index], index };
}

export function restoreBookmark(b: Bookmark, index: number): void {
  const before = listBookmarks();
  const next = restoreIn(before, b, index);
  if (next.length !== before.length) commit(next);
}

export function renameBookmark(id: string, title: string): void {
  commit(renameIn(listBookmarks(), id, title));
}

export function moveBookmark(id: string, toIndex: number): void {
  commit(moveIn(listBookmarks(), id, toIndex));
}

export const isBookmarked = (url: string): boolean => isBookmarkedIn(listBookmarks(), url);

/** Removes a page by address (the page menu's "Remove bookmark"). Returns the removal for Undo. */
export function removeBookmarkByUrl(url: string): { bookmark: Bookmark; index: number } | null {
  const b = findBookmark(listBookmarks(), url);
  return b ? removeBookmark(b.id) : null;
}

/** Merges bookmarks from a backup into the list. Returns how many were added; screens refresh through the usual listeners. */
export function importBookmarks(incoming: unknown): number {
  const { store, bookmarks: before, folders, rawBookmarks, rawBookmarkRows, atomic } = readForRestore();
  const next = mergeBookmarks(before, incoming);
  if (next.length === before.length) return 0;
  commitRestoreLists(store, [[BOOKMARKS_KEY, rawBookmarks, JSON.stringify([...rawBookmarkRows, ...next.slice(before.length)])]], atomic);
  cache = next;
  folderCache = folders;
  listeners.forEach((l) => l());
  return next.length - before.length;
}

/** Merges a backup's folder list into this phone's. */
export function importFolders(incoming: unknown): void {
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming) &&
      (incoming as { kind?: unknown }).kind === 'maglev-bookmark-restore-v1') {
    const bundle = incoming as { bookmarks?: unknown; folders?: unknown };
    if (!Array.isArray(bundle.bookmarks) || !Array.isArray(bundle.folders)) throw new Error('Unreadable bookmark backup');
    importBookmarkCategory(bundle.bookmarks, bundle.folders);
    return;
  }
  const { store, bookmarks, folders: before, rawFolders, rawFolderRows, atomic } = readForRestore();
  const next = mergeFolders(before, incoming);
  if (next.length === before.length) return;
  commitRestoreLists(store, [[FOLDERS_KEY, rawFolders, JSON.stringify([...rawFolderRows, ...next.slice(before.length)])]], atomic);
  cache = bookmarks;
  folderCache = next;
  listeners.forEach((l) => l());
}

/** Restores both lists in one database transaction after checking the current lists. */
function importBookmarkCategory(incomingBookmarks: unknown[], incomingFolders: unknown[]): void {
  const { store, bookmarks, folders, rawBookmarks, rawFolders, rawBookmarkRows, rawFolderRows, atomic } = readForRestore();
  const nextBookmarks = mergeBookmarks(bookmarks, incomingBookmarks);
  const nextFolders = mergeFolders(folders, incomingFolders);
  if (nextBookmarks.length === bookmarks.length && nextFolders.length === folders.length) return;
  commitRestoreLists(store, [
    [BOOKMARKS_KEY, rawBookmarks, nextBookmarks.length > bookmarks.length
      ? JSON.stringify([...rawBookmarkRows, ...nextBookmarks.slice(bookmarks.length)]) : rawBookmarks],
    [FOLDERS_KEY, rawFolders, nextFolders.length > folders.length
      ? JSON.stringify([...rawFolderRows, ...nextFolders.slice(folders.length)]) : rawFolders],
  ], atomic);
  cache = nextBookmarks;
  folderCache = nextFolders;
  listeners.forEach((l) => l());
}

/** Verify every write inside Expo's updater transaction before publishing either list. */
function commitRestoreLists(
  store: ReturnType<typeof readForRestore>['store'],
  entries: [string, string | null, string | null][],
  atomic: boolean,
): void {
  const changed = entries.find(([, before, after]) => before !== after);
  if (!changed || changed[2] === null) return;
  const [anchor, , anchorValue] = changed;
  const verify = ([key, , value]: typeof changed) => {
    if (store.getItemSync(key) !== value) throw new Error('Bookmarks were not saved');
  };
  if (!atomic) {
    if (entries.length !== 1) throw new Error('Atomic bookmark storage unavailable');
    store.setItemSync(anchor, anchorValue);
    verify(changed);
    return;
  }
  store.setItemSync(anchor, () => {
    for (const [key, before, after] of entries) {
      if (store.getItemSync(key) !== before) throw new Error('Bookmarks changed');
      if (after !== null && after !== before) store.setItemSync(key, after);
    }
    entries.forEach(verify);
    return anchorValue;
  });
}

/** A restore must not turn an unavailable or malformed local list into an empty one. */
function readForRestore(): { store: { getItemSync(key: string): string | null; setItemSync(key: string, value: string | ((current: string | null) => string)): void }; bookmarks: Bookmark[]; folders: string[]; rawBookmarks: string | null; rawFolders: string | null; rawBookmarkRows: unknown[]; rawFolderRows: unknown[]; atomic: boolean } {
  let store: { getItemSync(key: string): string | null; setItemSync(key: string, value: string | ((current: string | null) => string)): void };
  let atomic = true;
  try {
    const mod = require('expo-sqlite/kv-store');
    store = mod?.default ?? mod?.Storage ?? mod;
    if (!store || typeof store.getItemSync !== 'function' || typeof store.setItemSync !== 'function') throw new Error('Storage unavailable');
  } catch (error) {
    // The pure Node checks have no device database. Device and web restores must fail closed.
    if (typeof process === 'undefined' || process.release?.name !== 'node') throw error;
    atomic = false;
    store = { getItemSync: kvGet, setItemSync: (key, value) => {
      if (typeof value !== 'string') throw new Error('Atomic bookmark storage unavailable');
      kvSet(key, value);
    } };
  }
  const rawBookmarks = store.getItemSync(BOOKMARKS_KEY);
  const rawFolders = store.getItemSync(FOLDERS_KEY);
  const readArray = (raw: string | null): unknown[] => {
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Unreadable bookmarks');
    return parsed;
  };
  const savedBookmarks = readArray(rawBookmarks);
  const savedFolders = readArray(rawFolders);
  const bookmarks = parseBookmarks(JSON.stringify(savedBookmarks), true);
  const folders = mergeFolders([], savedFolders);
  if (bookmarks.length !== savedBookmarks.length || folders.length !== savedFolders.length) throw new Error('Unreadable bookmarks');
  if ((cache && JSON.stringify(cache) !== JSON.stringify(bookmarks)) ||
      (folderCache && JSON.stringify(folderCache) !== JSON.stringify(folders))) throw new Error('Bookmarks changed');
  return { store, bookmarks, folders, rawBookmarks, rawFolders, rawBookmarkRows: savedBookmarks, rawFolderRows: savedFolders, atomic };
}

/** Adds links read from a bookmarks file after the saved ones. One write and one refresh, however many. */
export function importBookmarkLinks(
  links: readonly ImportedLink[],
  now: number = Date.now(),
): Omit<ImportMerge, 'list' | 'folders'> & { undo: (() => number) | null } {
  const before = listBookmarks();
  const foldersBefore = listFolders();
  const r = mergeImported(before, links, now, () => newId(now), foldersBefore);
  if (r.added > 0) commit(r.list, r.folders.length === foldersBefore.length ? foldersBefore : r.folders);
  return {
    added: r.added,
    duplicates: r.duplicates,
    overCap: r.overCap,
    // Removes just the rows this import added, by id, so renames, adds and removes made since then are kept. Returns how
    // many were still there (0 when they are all gone already, which the caller says out loud).
    undo:
      r.added > 0
        ? () => {
            const ids = new Set(r.list.slice(before.length).map((b) => b.id));
            const now = listBookmarks();
            const next = now.filter((b) => !ids.has(b.id));
            if (next.length === now.length) return 0;
            // Folders the import made go too, unless something is in them now.
            const made = new Set(r.folders.slice(foldersBefore.length));
            const counts = folderCounts(next, listFolders());
            const folders = listFolders().filter((f) => !made.has(f) || (counts.get(f) ?? 0) > 0);
            commit(next, folders.length === listFolders().length ? listFolders() : folders);
            return now.length - next.length;
          }
        : null,
  };
}

export function subscribeBookmarks(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useBookmarks(): Bookmark[] {
  return useSyncExternalStore(subscribeBookmarks, listBookmarks, listBookmarks);
}

export function useFolders(): string[] {
  return useSyncExternalStore(subscribeBookmarks, listFolders, listFolders);
}

/** Test hook: forget the in-memory copy so the next read goes to the kv store. */
export function resetBookmarksCache(): void {
  cache = null;
  folderCache = null;
}
