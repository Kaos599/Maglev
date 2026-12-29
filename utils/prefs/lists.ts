/**
 * List prefs: persisted in the kv store, read through a hook.
 * `sourcesFile` is the last verified file that was applied, `appliedSerial` its serial (0 = built-in defaults).
 */
import { useSyncExternalStore } from 'react';
import { kvGetDurable, kvSetDurable } from './kv.ts';
import { DEFAULT_BLOCKLIST_URL } from './browser.ts';
import { validateFile, type SourcesFile } from '../lists/schema.ts';

export interface ListPrefs {
  sourcesFile: SourcesFile | null;
  /** Serial of `sourcesFile`; 0 for the built-in defaults. */
  appliedSerial: number;
  /** Epoch ms of the last automatic or manual check, or null. */
  lastListCheckAt: number | null;
  /** Epoch ms of the last check that reached the sources file and found it current or applied it; a failed try leaves it. */
  lastSourcesOkAt: number | null;
  /** "Update lists automatically", on by default. */
  listsAutoCheck: boolean;
  /** The default ad block list addresses now in force: the previous default the user's own list is compared with. */
  blocklistDefault: string[];
}

const KEY = 'maglev.lists.prefs.v1';
const CORRUPT_KEY = `${KEY}.corrupt`;

export function defaultListPrefs(): ListPrefs {
  return { sourcesFile: null, appliedSerial: 0, lastListCheckAt: null, lastSourcesOkAt: null, listsAutoCheck: true, blocklistDefault: [DEFAULT_BLOCKLIST_URL] };
}

/** Tolerant parse: unknown or missing fields fall back to defaults. */
export function normalizeListPrefs(raw: unknown): ListPrefs {
  const d = defaultListPrefs();
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const checked = o.sourcesFile ? validateFile(o.sourcesFile) : null;
  const file = checked && checked.ok ? checked.file : null;
  const urls = Array.isArray(o.blocklistDefault) ? o.blocklistDefault.filter((u): u is string => typeof u === 'string' && /^https:\/\/\S+$/i.test(u)) : [];
  return {
    sourcesFile: file,
    appliedSerial: file ? file.serial : 0,
    lastListCheckAt: typeof o.lastListCheckAt === 'number' && Number.isFinite(o.lastListCheckAt) ? o.lastListCheckAt : null,
    lastSourcesOkAt: typeof o.lastSourcesOkAt === 'number' && Number.isFinite(o.lastSourcesOkAt) ? o.lastSourcesOkAt : null,
    listsAutoCheck: 'listsAutoCheck' in o ? o.listsAutoCheck === true : d.listsAutoCheck,
    blocklistDefault: urls.length ? urls : d.blocklistDefault,
  };
}

let cache: ListPrefs | null = null;
let durable: ListPrefs | null = null;
let parsed: { raw: string | null; prefs: ListPrefs } | undefined;
let highestSavedSource: SourcesFile | null = null;
let pending: Partial<ListPrefs> | null = null;
const listeners = new Set<() => void>();

class MalformedListPrefs extends Error {
  readonly raw: string;

  constructor(raw: string) {
    super('Saved list preferences are malformed');
    this.raw = raw;
  }
}

function parseSavedListPrefs(raw: string | null): ListPrefs {
  if (raw === null) return defaultListPrefs();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    if (error instanceof SyntaxError) throw new MalformedListPrefs(raw);
    throw error;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MalformedListPrefs(raw);
  return normalizeListPrefs(value);
}

function rememberSavedSource(prefs: ListPrefs): void {
  const file = prefs.sourcesFile;
  if (file && file.serial >= (highestSavedSource?.serial ?? 0)) highestSavedSource = file;
}

/** Only parse and validate another source record when its stored bytes changed. */
function readSavedListPrefs(): ListPrefs {
  try {
    const raw = kvGetDurable(KEY);
    if (!parsed || parsed.raw !== raw) {
      const prefs = parseSavedListPrefs(raw);
      parsed = { raw, prefs };
      rememberSavedSource(prefs);
    }
    return (durable = parsed.prefs);
  } catch (error) {
    durable = null;
    throw error;
  }
}

function writeSavedListPrefs(prefs: ListPrefs, malformed?: MalformedListPrefs): void {
  const raw = JSON.stringify(prefs);
  if (malformed) kvSetDurable(CORRUPT_KEY, malformed.raw);
  kvSetDurable(KEY, raw);
  rememberSavedSource(prefs);
  parsed = { raw, prefs };
  durable = prefs;
  pending = null;
}

function recoveryBase(): ListPrefs {
  // Without a known choice, repairing the record must not enable automatic checks.
  const prefs = parsed?.prefs ?? { ...defaultListPrefs(), listsAutoCheck: false };
  // A lower disk revision must not erase the source that was available before it.
  return { ...prefs, sourcesFile: highestSavedSource, appliedSerial: highestSavedSource?.serial ?? 0 };
}

function mergePrefs(base: ListPrefs, change: Partial<ListPrefs> | null): ListPrefs {
  if (!change) return base;
  const next = { ...base, ...change };
  return { ...next, appliedSerial: next.sourcesFile?.serial ?? 0 };
}

function publish(prefs: ListPrefs): ListPrefs {
  if (cache !== prefs) {
    cache = prefs;
    notify();
  }
  return prefs;
}

type ListChange = Partial<ListPrefs> | ((p: ListPrefs) => Partial<ListPrefs>);

/** Refreshes the durable choice and retries explicit setting changes against the complete saved record. */
export function refreshListPrefs(change?: ListChange): ListPrefs {
  let saved: ListPrefs | null = null;
  let malformed: MalformedListPrefs | undefined;
  try {
    saved = readSavedListPrefs();
  } catch (error) {
    if (error instanceof MalformedListPrefs) malformed = error;
  }
  const base = saved ?? cache ?? defaultListPrefs();
  if (change) {
    const patch = typeof change === 'function' ? change(mergePrefs(base, pending)) : change;
    pending = { ...pending, ...patch };
  }
  const next = mergePrefs(base, pending);
  if (saved && pending) {
    try { writeSavedListPrefs(next); } catch { /* Keep the explicit change pending for the next refresh. */ }
  }
  if (malformed && pending?.listsAutoCheck !== undefined) {
    const repaired = mergePrefs(recoveryBase(), pending);
    try {
      writeSavedListPrefs(repaired, malformed);
      return publish(repaired);
    } catch {
      // Retry the choice when both the recovery copy and the preferences can be saved.
    }
  }
  return publish(next);
}

export function getListPrefs(): ListPrefs {
  return cache ?? refreshListPrefs();
}

export function updateListPrefs(change: ListChange): ListPrefs {
  return refreshListPrefs(change);
}

/** Uses the latest visit or setting snapshot. An uncommitted opt-in cannot authorize work. */
export function getAutomaticListChoice(): boolean | null {
  if (!getListPrefs().listsAutoCheck) return false;
  return durable?.listsAutoCheck ?? null;
}

/** A source check compares against disk even if the earlier settings read fell back to defaults. */
export function getSavedSourceSerial(manual: boolean): number {
  try {
    return readSavedListPrefs().appliedSerial;
  } catch (error) {
    if (manual && error instanceof MalformedListPrefs) return recoveryBase().appliedSerial;
    throw error;
  }
}

/** Commits a verified source only if it still matches or advances the saved and applied serials. */
export function saveSourceCheck(
  at: number, serial: number, appliedSerial: () => number, candidate?: SourcesFile, manual = false,
): SourcesFile | null {
  let saved: ListPrefs;
  let malformed: MalformedListPrefs | undefined;
  try {
    saved = readSavedListPrefs();
  } catch (error) {
    if (!manual || !(error instanceof MalformedListPrefs)) throw error;
    malformed = error;
    saved = recoveryBase();
  }
  if (serial < Math.max(saved.appliedSerial, appliedSerial())) return null;
  const file = saved.appliedSerial === serial ? saved.sourcesFile : candidate;
  if (!file || file.serial !== serial) return null;
  const next = mergePrefs(saved, { ...pending, sourcesFile: file, lastSourcesOkAt: at });
  writeSavedListPrefs(next, malformed);
  publish(next);
  return file;
}

function notify() {
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** The ad block list addresses a fresh install would use right now: the file's, else the built-in one. */
export function getDefaultBlocklistUrls(): string[] {
  return getListPrefs().blocklistDefault.slice();
}

/** Reactive prefs plus the updater. */
export function useListPrefs(): [ListPrefs, typeof updateListPrefs] {
  const prefs = useSyncExternalStore(subscribe, getListPrefs, getListPrefs);
  return [prefs, updateListPrefs];
}
