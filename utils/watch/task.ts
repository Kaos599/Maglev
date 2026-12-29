// The background job. Import this file once for its side effect, at the top of app/_layout.tsx, so the task is defined
// in the global scope in the app and in the headless run. WorkManager runs it as one periodic job, at the shortest
// interval among the active watches.
//   TaskManager.defineTask: https://docs.expo.dev/versions/v58.0.0/sdk/task-manager/
//   BackgroundTask:         https://docs.expo.dev/versions/v58.0.0/sdk/background-task/
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import Storage from 'expo-sqlite/kv-store';
import type { SearchPrefs } from '../prefs/search';
import { runWatchCycle, type CycleDeps } from './cycle';
import { hasActive, jobIntervalMinutes, type Watch, type WatchSafety } from './logic';
import { postWatchNotification, watchNetwork } from './native';
import { onWatchesChanged } from './store';
import { createWatchStore } from './storeCore';

const WATCH_TASK = 'maglev-watch-check';

// Registration must run in the global scope, but the provider catalog is only needed by the job.
async function liveDeps(): Promise<CycleDeps> {
  const [{ loadExtraProviders }, { providerMap }, { getSearchPrefs, getTorznabApiKey }, { searchAll }, { riskySources }] =
    await Promise.all([
      import('../../components/search/extra'),
      import('../../components/search/meta'),
      import('../prefs/search'),
      import('../search/aggregate'),
      import('../search/safety'),
    ]);

  /**
   * Searches the way the Search tab does, never adult, and fails when no source answered. The prefs go in whole, so
   * "Trusted uploaders only" drops the same uploads here as in Search.
   */
  async function searchOnce(query: string, category: Watch['category'], prefs: SearchPrefs, loadKey: typeof getTorznabApiKey) {
    const providers = providerMap(prefs);
    const extraProviders = await loadExtraProviders(prefs.torznab, loadKey);
    const ac = new AbortController();
    const update = await searchAll(query, category === 'adult' ? 'all' : category, {
      ...prefs,
      adult: false,
      enabled: prefs.enabled.filter((id) => !providers.get(id)?.nsfw),
      extraProviders,
      signal: ac.signal,
    });
    const answered = update.sources.some((s) => s.state === 'done' || s.state === 'empty');
    if (!answered) throw new Error('no source answered');
    return update.results;
  }

  /** Judges copies with Search's own rule and provider list, so a watch calls risky exactly what Search marks. */
  function watchSafety(): WatchSafety {
    const prefs = getSearchPrefs();
    const providers = providerMap(prefs);
    return {
      riskyOf: (r) => (riskySources(r, providers, prefs.warnUnsafe) ? [...r.sources] : null),
      allowRisky: prefs.watchRiskySources,
    };
  }

  const store = createWatchStore(Storage);
  // Read credentials only when a due search needs them. Changes to the source list or a new cycle drop the keys.
  let sources: SearchPrefs['torznab'] | undefined;
  let keys = new Map<string, Promise<string>>();
  function keyReader(cache: typeof keys) {
    return async (id: string) => {
      const pending = cache.get(id);
      if (pending) return pending;
      const lookup = getTorznabApiKey(id);
      cache.set(id, lookup);
      try {
        const value = await lookup;
        if (!value) cache.delete(id);
        return value;
      } catch (error) {
        cache.delete(id);
        throw error;
      }
    };
  }
  return {
    now: () => Date.now(),
    list: store.list,
    save: store.save,
    network: watchNetwork,
    search: (query, category) => {
      const prefs = getSearchPrefs();
      if (prefs.torznab !== sources) {
        sources = prefs.torznab;
        keys = new Map();
      }
      return searchOnce(query, category, prefs, keyReader(keys));
    },
    notify: postWatchNotification,
    safety: watchSafety,
  };
}

TaskManager.defineTask(WATCH_TASK, async () => {
  try {
    await runWatchCycle(await liveDeps());
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/**
 * Registers the job at the shortest active interval, or removes it when nothing is being watched. Runs on every change
 * and once at each app start, for a job Android refused before. Safe to call often: a job already waiting keeps its time.
 */
export async function syncWatchTask(list: Watch[] = createWatchStore(Storage).list()): Promise<void> {
  try {
    if (hasActive(list)) {
      await BackgroundTask.registerTaskAsync(WATCH_TASK, { minimumInterval: jobIntervalMinutes(list) });
    } else if (await TaskManager.isTaskRegisteredAsync(WATCH_TASK)) {
      await BackgroundTask.unregisterTaskAsync(WATCH_TASK);
    }
  } catch {
    // Background work is unavailable (for example in Expo Go). The list still works; the next change or app start retries.
  }
}

onWatchesChanged((list) => void syncWatchTask(list));
