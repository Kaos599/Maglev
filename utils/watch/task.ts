// The background job. Import this file once for its side effect, at the top of app/_layout.tsx, so the task is defined
// in the global scope in the app and in the headless run. WorkManager runs it as one periodic job, at the shortest
// interval among the active watches.
//   TaskManager.defineTask: https://docs.expo.dev/versions/v58.0.0/sdk/task-manager/
//   BackgroundTask:         https://docs.expo.dev/versions/v58.0.0/sdk/background-task/
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import Storage from 'expo-sqlite/kv-store';
import { loadExtraProviders } from '../../components/search/extra';
import { providerMap } from '../../components/search/meta';
import { getSearchPrefs, getTorznabApiKey, type SearchPrefs } from '../prefs/search';
import { searchAll } from '../search/aggregate';
import { riskySources } from '../search/safety';
import { runWatchCycle, type CycleDeps } from './cycle';
import { hasActive, jobIntervalMinutes, type Watch, type WatchSafety } from './logic';
import { postWatchNotification, watchNetwork } from './native';
import { onWatchesChanged } from './store';
import { createWatchStore } from './storeCore';

const WATCH_TASK = 'maglev-watch-check';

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

function liveDeps(): CycleDeps {
  const store = createWatchStore(Storage);
  // Read credentials only when a due search needs them. Changes to the source list or a new cycle drop the keys.
  let sources: SearchPrefs['torznab'] | undefined;
  const keys = new Map<string, string>();
  const loadKey = async (id: string) => {
    const cached = keys.get(id);
    if (cached !== undefined) return cached;
    const key = await getTorznabApiKey(id);
    // An empty read can also be a temporary failure to reach secure storage.
    if (key) keys.set(id, key);
    return key;
  };
  return {
    now: () => Date.now(),
    list: store.list,
    save: store.save,
    network: watchNetwork,
    search: (query, category) => {
      const prefs = getSearchPrefs();
      if (prefs.torznab !== sources) {
        sources = prefs.torznab;
        keys.clear();
      }
      return searchOnce(query, category, prefs, loadKey);
    },
    notify: postWatchNotification,
    safety: watchSafety,
  };
}

TaskManager.defineTask(WATCH_TASK, async () => {
  try {
    await runWatchCycle(liveDeps());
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
