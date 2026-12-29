import { requireOptionalNativeModule } from 'expo-modules-core';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { parseTrackerImport, validateTrackerUrl } from '../modules/maglev-engine/src/trackerUrl';
import { DEFAULT_TRACKERS, setBuiltInTrackers } from './search/magnet';
import { listTrackers, subscribeLists } from './lists/store';
import { guardedFetch, readCapped } from './guardedFetch';
import { catalogAllowed } from './lists/network';

const native = requireOptionalNativeModule<{
  trackerDefaults(): string | null;
  saveTrackerDefaults(json: string): boolean;
}>('MaglevEngine');
const task = 'maglev-tracker-refresh';
const day = 86400000;
const initial = { scheduleFailed: false, builtIn: true, manual: '', source: '', imported: [] as string[], updated: 0, auto: true, failed: false };
export type Defaults = typeof initial;
export function trackerSettings(): Defaults {
  const raw = native?.trackerDefaults?.();
  return raw ? JSON.parse(raw) : initial;
}

export function trackerUrls(state: Defaults) {
  const urls = new Set<string>();
  const builtIn = state.builtIn ? listTrackers() ?? DEFAULT_TRACKERS : [];
  for (const value of [...builtIn, ...state.manual.split(/\s+/), ...state.imported]) {
    const result = validateTrackerUrl(value);
    if (result.ok) urls.add(result.url);
  }
  return [...urls];
}

function persist(state: Defaults) {
  const effective = trackerUrls(state);
  if (!native?.saveTrackerDefaults?.(JSON.stringify({ ...state, effective }))) throw new Error('Storage unavailable');
  setBuiltInTrackers(state.builtIn);
  return state;
}

export async function changeTrackers(patch: Partial<Defaults>) {
  const next = persist({ ...trackerSettings(), ...patch });
  let scheduleFailed = false;
  try {
    if (next.auto && next.source) {
      await BackgroundTask.registerTaskAsync(task, { minimumInterval: 60 });
    } else if (await TaskManager.isTaskRegisteredAsync(task)) {
      await BackgroundTask.unregisterTaskAsync(task);
    }
  } catch {
    scheduleFailed = true;
  }
  const latest = trackerSettings();
  if (latest.source !== next.source || latest.auto !== next.auto || latest.scheduleFailed === scheduleFailed) return latest;
  return persist({ ...latest, scheduleFailed });
}

export async function refreshTrackers(source: string, manual = true) {
  const start = trackerSettings();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await guardedFetch(source, {
      signal: controller.signal, credentials: 'omit', allowOwnStart: true,
      beforeRequest: async () => {
        if (!await catalogAllowed(manual)) throw new Error('Network unavailable');
      },
      perHop: url => {
        if (!url.startsWith('https://')) throw new Error('Use HTTPS');
        return { credentials: 'omit' };
      },
    });
    if (!res.ok) throw new Error();
    const bytes = await readCapped(res, 524288, () => controller.abort());
    if (!bytes) throw new Error();
    const imported = parseTrackerImport(new TextDecoder().decode(bytes));
    if (!imported) throw new Error();
    const latest = trackerSettings();
    if (latest.source !== start.source || latest.updated !== start.updated || (!manual && !latest.auto)) return latest;
    const result = { source, imported, updated: Date.now(), failed: false };
    return manual ? await changeTrackers(result) : persist({ ...latest, ...result });
  } catch (error) {
    const latest = trackerSettings();
    if (latest.source === start.source && latest.updated === start.updated) persist({ ...latest, failed: true });
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function refreshIfDue() {
  const state = trackerSettings();
  if (state.auto && state.source && Date.now() - state.updated >= day) await refreshTrackers(state.source, false);
}

if (native?.trackerDefaults) {
  setBuiltInTrackers(trackerSettings().builtIn);
  subscribeLists(() => {
    // A failed native write must not interrupt installation of a signed source list.
    try { persist(trackerSettings()); } catch { /* Retry at startup. */ }
  });
}
TaskManager.defineTask(task, async () => {
  try {
    await refreshIfDue();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function syncTrackers() {
  if (!native?.trackerDefaults) return;
  await changeTrackers({});
  await refreshIfDue();
}
