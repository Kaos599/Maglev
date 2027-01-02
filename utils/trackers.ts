import { syncBackgroundJobs, TRACKER_TASK } from './backgroundJobs';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { parseTrackerImport, validateTrackerUrl } from '../modules/maglev-engine/src/trackerUrl';
import { defaultTrackers } from './search/magnet';
import { subscribeLists } from './lists/store';
import { guardedFetch, readCapped } from './guardedFetch';
import { catalogAllowed } from './lists/network';

const native = requireOptionalNativeModule<{
  trackerDefaults(): string | null;
  saveTrackerDefaults(json: string): boolean;
}>('MaglevEngine');

const day = 86400000;
const initial = { scheduleFailed: false, builtIn: true, manual: '', source: '', imported: [] as string[], updated: 0, auto: true, failed: false };
export type Defaults = typeof initial;
const listeners = new Set<(state: Defaults) => void>();
let active: { manual: boolean; controller: AbortController } | undefined;
let scheduling = Promise.resolve(initial);

export function trackerSettings(): Defaults {
  const raw = native?.trackerDefaults?.();
  return raw ? JSON.parse(raw) : initial;
}

/** Include any change that landed between the first render and subscription. */
export function subscribeTrackers(listener: (state: Defaults) => void) {
  listeners.add(listener);
  listener(trackerSettings());
  return () => { listeners.delete(listener); };
}

export function trackerUrls(state: Defaults) {
  const urls = new Set<string>();
  const builtIn = state.builtIn ? defaultTrackers() : [];
  for (const value of [...builtIn, ...state.manual.split(/\s+/), ...state.imported]) {
    const result = validateTrackerUrl(value);
    if (result.ok) urls.add(result.url);
  }
  return [...urls];
}

function persist(state: Defaults) {
  const effective = trackerUrls(state);
  if (!native?.saveTrackerDefaults?.(JSON.stringify({ ...state, effective }))) throw new Error('Storage unavailable');
  listeners.forEach(listener => listener(state));
  return state;
}

function cancelRefresh() {
  const previous = active;
  active = undefined;
  previous?.controller.abort();
}

export async function changeTrackers(patch: Partial<Defaults>) {
  persist({ ...trackerSettings(), ...patch });
  if (patch.source === '' || (patch.auto === false && !active?.manual)) cancelRefresh();
  // Android can finish an older unregister after a new register. Run one at a time, even after a failed write.
  scheduling = scheduling.then(reconcileSchedule, reconcileSchedule);
  return scheduling;
}

async function reconcileSchedule() {
  const next = trackerSettings();
  let scheduleFailed = false;
  try {
    await syncBackgroundJobs({ task: TRACKER_TASK, enabled: async () => {
      const latest = trackerSettings();
      return latest.auto && !!latest.source;
    } });
  } catch {
    scheduleFailed = true;
  }
  const latest = trackerSettings();
  if (latest.source !== next.source || latest.auto !== next.auto || latest.scheduleFailed === scheduleFailed) return latest;
  return persist({ ...latest, scheduleFailed });
}

export async function refreshTrackers(source: string, manual = true) {
  const start = trackerSettings();
  if (!manual && (active || !start.auto || source !== start.source)) return start;
  // An import owns its result even if a cancelled background fetch still returns bytes.
  cancelRefresh();
  const controller = new AbortController();
  active = { manual, controller };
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
    if (active?.controller !== controller || latest.source !== start.source ||
        (!manual && (!latest.auto || latest.updated !== start.updated))) return latest;
    const result = { source, imported, updated: Date.now(), failed: false };
    return manual ? await changeTrackers(result) : persist({ ...latest, ...result });
  } catch (error) {
    const latest = trackerSettings();
    if (active?.controller !== controller) return latest;
    // A saved warning offers Retry for the saved URL. A replacement error belongs only to the open editor.
    if ((!latest.source || source === latest.source) && latest.source === start.source && latest.updated === start.updated) {
      persist({ ...latest, failed: true });
    }
    throw error;
  } finally {
    if (active?.controller === controller) active = undefined;
    clearTimeout(timer);
    controller.abort();
  }
}

async function refreshIfDue() {
  const state = trackerSettings();
  if (state.auto && state.source && Date.now() - state.updated >= day) await refreshTrackers(state.source, false);
}

if (native?.trackerDefaults) {
  subscribeLists(() => {
    // A failed native write must not interrupt installation of a signed source list.
    try { persist(trackerSettings()); } catch { /* Retry at startup. */ }
  });
}
TaskManager.defineTask(TRACKER_TASK, async () => {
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
