/**
 * Lists that update themselves: wiring. The pure parts live in schema.ts,
 * machine.ts, check.ts and store.ts. This file owns the one store the About screen reads and the triggers: the
 * app becoming active (at most once every 24 h) and the "Check now" buttons. The browser's filter lists also update
 * once a day with Maglev closed (a WorkManager job, ListsUpdateWorker.kt); this file keeps that job's switch in step
 * with the settings. Which lists are on goes to native through utils/filters.
 */
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { Storage } from 'expo-sqlite/kv-store';
import { maglevEngine } from 'maglev-engine';
import { PROVIDERS } from '../search/aggregate.ts';
import { SUBTITLE_PROVIDERS } from '../subtitles/providers/index.ts';
import { getAutomaticListChoice, getListPrefs, getSavedSourceSerial, refreshListPrefs, saveSourceCheck, updateListPrefs } from '../prefs/lists.ts';
import { readNet, rules } from './network.ts';
import { netVerdict, autoCheckDue, busy, initialState, reduce, type ListsEvent, type ListsState } from './machine.ts';
import { SOURCES_MAX_BYTES, countChangedSources, runListCheck, adResultOf, type AdUpdateOutcome, type ListCheckPart, type ListDeps, type TextFetch } from './check.ts';
import { getAppliedFile, setAppliedFile } from './store.ts';
import { cappedTextFetch } from '../guardedFetch.ts';
import { configureListWork } from './native.ts';
import { startFilters, updateFiltersNow } from '../filters/index.ts';
import { createForegroundLists } from './foreground.ts';
import { createListRetryStore } from './retry.ts';
import type { SourcesFile } from './schema.ts';

export { getAppliedFile, getListsVersion, subscribeLists, listTrackers, listSubtitleDisabled, listSubtitleMirrors, listSubtitleEntries } from './store.ts';

let state: ListsState = initialState;
const listeners = new Set<() => void>();
let started = false;

function emit() {
  listeners.forEach((l) => l());
}
function dispatch(e: ListsEvent): ListsState {
  const next = reduce(state, e);
  if (next !== state) {
    state = next;
    foreground.changed(e);
    emit();
  }
  return state;
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function getListsState(): ListsState {
  return state;
}
export function useListsState(): ListsState {
  return useSyncExternalStore(subscribe, getListsState, getListsState);
}

/**
 * Stores a verified file and applies it. Its `blocklistUrls` field is not read from 1.4 on: the filter lists replaced
 * the single block list, and an old signed file must not bring StevenBlack back as the default.
 */
function applyVerified(file: SourcesFile, manual: boolean): number | null {
  const saved = saveSourceCheck(Date.now(), file.serial, activeSourceSerial, file, manual);
  if (!saved) return null;
  const previous = getAppliedFile();
  if (saved.serial > (previous?.serial ?? 0)) {
    setAppliedFile(saved);
  }
  sendListWork();
  return saved.serial > (previous?.serial ?? 0) ? countChangedSources(previous, saved) : 0;
}

const activeSourceSerial = () => getAppliedFile()?.serial ?? 0;

/** The filter lists' Update now, in the shape the lists check reports. */
async function updateFilterLists(manual: boolean, signal?: AbortSignal): Promise<AdUpdateOutcome> {
  // uBlock Origin's catalog of lists renews alongside the lists (see updateFiltersNow).
  // The automatic check is a background run: on a 2 GB phone it must not load the filter engine by itself.
  const res = await updateFiltersNow({
    background: !manual,
    signal,
  });
  // No browser to block for, or no reason to load it yet: nothing was tried, so it is not a failed check.
  if (!res.ok) {
    return { ok: false, code: res.code, skipped: res.code === 'NO_WEBVIEW' || res.code === 'WAITS_FOR_BROWSER', waits: res.code === 'WAITS_FOR_BROWSER' };
  }
  switch (res.result.kind) {
    case 'upToDate':
      return { ok: true, changed: false };
    case 'waiting':
      // Nothing newer came, but a list that is on isn't in use yet. Its row on the Filter lists screen says so.
      return { ok: false, code: 'LIST_WAITING', skipped: true };
    case 'stopped':
      // A switch gave the run up before it ended: nothing was checked, so the check isn't done and tries again.
      return { ok: false, code: 'INVALID_STATE' };
    case 'updated':
      return { ok: true, changed: true, domains: 0 };
    case 'refused':
      return { ok: false, code: 'LIST_INVALID' };
    default:
      return { ok: false, code: 'NETWORK' };
  }
}

// Keep one transport identity across taps so an aborted body cannot overlap a retry.
const fetchList: TextFetch = (url, init) =>
  cappedTextFetch(url, { signal: init.signal, beforeRequest: init.beforeRequest, credentials: init.credentials ?? 'omit' }, SOURCES_MAX_BYTES);

let interruptedAt: number | null = null;
const deps = (current?: () => boolean, signal?: AbortSignal): ListDeps => ({
  now: () => Date.now(),
  fetch: fetchList,
  interruptedAfterSources: () => { interruptedAt = getListPrefs().lastSourcesOkAt; },
  verify: (body, sig) => maglevEngine.verifyListSignature(body, sig),
  known: new Set(PROVIDERS.map((p) => p.id)),
  knownSubtitles: new Set(SUBTITLE_PROVIDERS.map((p) => p.id)),
  net: readNet,
  rules,
  appliedSerial: getSavedSourceSerial,
  apply: applyVerified,
  recordSourcesCurrent: (serial, manual) => {
    const file = saveSourceCheck(Date.now(), serial, activeSourceSerial, undefined, manual);
    if (!file) return false;
    if (file.serial > activeSourceSerial()) setAppliedFile(file);
    sendListWork();
    return true;
  },
  // The machine already moved to Downloading. Native always sends conditional requests where they are safe.
  updateAdList: (_conditional, manual) => updateFilterLists(manual, signal),
  backoff: (row) => foreground.backoff(row),
  dispatch,
  isBusy: (part) => busy(state, part),
  automaticAllowed: () => (current?.() ?? true) && getAutomaticListChoice() === true,
  markChecked: (at) => {
    if (current && foreground.cooling()) return;
    if (at !== null) interruptedAt = null;
    updateListPrefs({ lastListCheckAt: at });
    sendListWork();
  },
  lastChecked: () => getListPrefs().lastListCheckAt,
});

/** "Check now": one list or both, ignoring the 24 h gate. A metered link is allowed; the network rules still apply. */
export async function checkListsNow(part: ListCheckPart = 'both'): Promise<boolean> {
  return runListCheck(deps(), { manual: true, part });
}

const foreground = createForegroundLists({
  retryStore: createListRetryStore(Storage),
  active: () => started && AppState.currentState === 'active',
  // The coordinator checks each row's own persisted success and retry time.
  eligible: () => getAutomaticListChoice() === true,
  legacyCurrent: () => !autoCheckDue({ now: Date.now(), lastListCheckAt: getListPrefs().lastListCheckAt, autoCheck: true }),
  busy: () => busy(state),
  sourcesCurrent: () => !autoCheckDue({ now: Date.now(), lastListCheckAt: interruptedAt, autoCheck: true }),
  networkAllowed: async () => netVerdict(await readNet(), rules()) === 'ok',
  run: (part, current, signal) => runListCheck(deps(current, signal), { manual: false, part }),
  covered: () => {
    interruptedAt = null;
    const now = Date.now();
    // Visiting while both rows are still fresh should not change the saved check time.
    if (autoCheckDue({ now, lastListCheckAt: getListPrefs().lastListCheckAt, autoCheck: true })) {
      updateListPrefs({ lastListCheckAt: now });
      sendListWork();
    }
  },
});

let sentWork: string | null = null;

/** Sends "Update lists automatically" to the background job when it changed. */
export function syncListWork(): void {
  refreshListPrefs();
  sendListWork();
}

function sendListWork(): void {
  const enabled = getAutomaticListChoice();
  if (enabled === null) return;
  const file = getListPrefs().sourcesFile;
  if (file && file.serial > (getAppliedFile()?.serial ?? 0)) setAppliedFile(file);
  const key = JSON.stringify(enabled);
  if (key === sentWork) return;
  sentWork = key;
  void configureListWork(enabled);
}

/** The "Update lists automatically" switch: saves it and turns the background job on or off with it. */
export function setListsAutoCheck(on: boolean): void {
  if (!on) foreground.stop();
  updateListPrefs({ listsAutoCheck: on });
  sendListWork();
  if (on) foreground.active();
}

/**
 * Called by `startUpdates` (utils/update/index.ts), so it shares that foreground hook but keeps its own gate and
 * prefs. Loads the stored file first, so search sees it before any check. Safe to call again.
 */
export function startListUpdates(): () => void {
  if (started) return () => {};
  started = true;
  const prefs = refreshListPrefs();
  setAppliedFile(prefs.sourcesFile);
  sendListWork();
  const stopFilters = startFilters();
  if (AppState.currentState === 'active') foreground.active();
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'active') {
      syncListWork();
      foreground.active();
    } else foreground.stop();
  });
  return () => {
    sub.remove();
    foreground.stop();
    stopFilters();
    started = false;
  };
}
