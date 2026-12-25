import { useEffect } from 'react';
import Constants from 'expo-constants';
import Storage from 'expo-sqlite/kv-store';
import { maglevEngine } from 'maglev-engine';
import { RELEASE_NOTES } from '../constants/releaseNotes.generated';
import { parseReleaseNotes } from '../utils/releaseNotesParse';
import { newsHistory } from '../utils/news';
import { STAR_KEY } from '../utils/prefs/star';
import { WATCH_KEY } from '../utils/watch/storeCore';
import { hasBrowserHistory } from '../utils/history';
import { getStatsStore } from '../utils/stats';

async function syncHistory() {
  const version = Constants.expoConfig?.version;
  if (!version) return;
  const hasNotes = parseReleaseNotes(RELEASE_NOTES[version] ?? '').length > 0;
  const browser = await hasBrowserHistory().catch(() => null);
  const video = await getStatsStore().then(store => store.hasVideoUse()).catch(() => null);
  // Read directly so a storage error can't be mistaken for a new installation.
  try {
    const history = newsHistory(Storage.getItemSync(STAR_KEY), Storage.getItemSync(WATCH_KEY), browser, video);
    await maglevEngine.newsReady(version, hasNotes, history.knownHistory, history.used);
  } catch {
    await maglevEngine.newsReady(version, hasNotes, false, []);
  }
}

/** After first paint, give Android only the installed version and local eligibility signals. */
export function NewsSync() {
  useEffect(() => { void syncHistory(); }, []);
  return null;
}
