// The background job. Import this file once for its side effect, at the top of app/_layout.tsx, so the task is defined
// in the global scope in the app and in the headless run. WorkManager runs it as one periodic job, at the shortest
// interval among the active watches.
//   The Kotlin scheduler and headless service: modules/maglev-engine/android/.../platform/work/
import {
  BackgroundTaskResult,
  defineTask,
  isTaskRegisteredAsync,
  registerTaskAsync,
  unregisterTaskAsync,
} from '../../modules/maglev-engine/src/platform/work.ts';
import Storage from '../../modules/maglev-engine/src/platform/kv.ts';
import { loadExtraProviders } from '../../components/search/extra';
import { providerMap } from '../../components/search/meta';
import { getSearchPrefs } from '../prefs/search';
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
async function searchOnce(query: string, category: Watch['category']) {
  const prefs = getSearchPrefs();
  const providers = providerMap(prefs);
  const extraProviders = await loadExtraProviders(prefs.torznab);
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
  return {
    now: () => Date.now(),
    list: store.list,
    save: store.save,
    network: watchNetwork,
    search: searchOnce,
    notify: postWatchNotification,
    safety: watchSafety,
  };
}

defineTask(WATCH_TASK, async () => {
  try {
    await runWatchCycle(liveDeps());
    return BackgroundTaskResult.Success;
  } catch {
    return BackgroundTaskResult.Failed;
  }
});

/** Registers the job at the shortest active interval, or removes it when nothing is being watched. Safe to call often. */
async function syncWatchTask(list: Watch[]): Promise<void> {
  try {
    if (hasActive(list)) {
      await registerTaskAsync(WATCH_TASK, { minimumInterval: jobIntervalMinutes(list) });
    } else if (await isTaskRegisteredAsync(WATCH_TASK)) {
      await unregisterTaskAsync(WATCH_TASK);
    }
  } catch {
    // Background work is unavailable (for example a restricted device). The list still works; the next change retries.
  }
}

onWatchesChanged((list) => void syncWatchTask(list));
