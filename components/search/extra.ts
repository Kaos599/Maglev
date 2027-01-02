import { createTorznabProvider } from '../../utils/search/aggregate';
import type { SearchProvider } from '../../utils/search/types';
import { createWebProvider, readsWebFiles, type WebSource } from '../../utils/search/web';
import { SearchPrefs, getTorznabApiKey } from '../../utils/prefs/search';

/** Providers without API keys, for category and eligibility checks in the UI. */
export function buildExtraProviders(torznab: SearchPrefs['torznab'], web: WebSource[] = []): SearchProvider[] {
  return [...torznab.map((t) => createTorznabProvider(t, '')), ...web.filter(s => s.enabled && readsWebFiles(s)).map(createWebProvider)];
}

/** Only foreground Search passes web sources. Watches and Assistant receive Torznab alone. */
export async function loadExtraProviders(torznab: SearchPrefs['torznab'], loadKey = getTorznabApiKey, web: WebSource[] = []): Promise<SearchProvider[]> {
  const indexers = await Promise.all(torznab.map(async (t) => createTorznabProvider(t, await loadKey(t.id))));
  return [...indexers, ...web.filter(s => s.enabled && readsWebFiles(s)).map(createWebProvider)];
}
