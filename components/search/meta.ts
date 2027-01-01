import { resultsCopy } from '../../constants/resultsCopy.ts';
import { joinList } from '../../constants/joinedListCopy.ts';
import { createWebProvider, readsWebFiles, type WebSource } from '../../utils/search/web';
import { PROVIDERS } from '../../utils/search/aggregate';
import type { Category, SearchProvider } from '../../utils/search/types';
import type { SearchPrefs } from '../../utils/prefs/search';
import { applyListOverrides, listDisabled } from '../../utils/lists/store';

export const CATEGORY_LABEL: Record<Category, string> = resultsCopy.categories;

/** The part of a provider the UI needs. Built-ins and user Torznab entries both fit. */
export type ProviderInfo = Pick<
  SearchProvider,
  'id' | 'name' | 'abbr' | 'method' | 'categories' | 'nsfw' | 'unsafeReason' | 'mirrors' | 'enabledByDefault' | 'cloudflare'
> & {
  custom?: boolean;
  /** Turned off by the source list: `note` is shown with the row, and the toggle can't be used. */
  turnedOff?: { note: string | null };
};

export const TORZNAB_PREFIX = 'torznab:';

/** Built-in providers followed by the user's Torznab indexers. */
export function allProviderInfo(prefs: SearchPrefs): ProviderInfo[] {
  const custom: ProviderInfo[] = prefs.torznab.map((t) => ({
    id: `${TORZNAB_PREFIX}${t.id}`,
    name: t.name,
    abbr: t.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'TZ',
    method: 'torznab',
    categories: t.categories,
    nsfw: t.categories.includes('adult'),
    mirrors: [t.url],
    enabledByDefault: false,
    custom: true,
  }));
  const builtIn: ProviderInfo[] = PROVIDERS.map((p) => {
    const q: ProviderInfo = applyListOverrides(p);
    const off = listDisabled(p.id);
    return off ? { ...q, turnedOff: off } : q;
  });
  return [...builtIn, ...custom];
}

export function providerMap(prefs: SearchPrefs, web: WebSource[] = []): Map<string, ProviderInfo> {
  const rows = allProviderInfo(prefs);
  for (const source of web.filter(readsWebFiles)) rows.push({ ...createWebProvider(source), custom: true });
  return new Map(rows.map((p) => [p.id, p]));
}

export function methodLine(method: SearchProvider['method']): string {
  return resultsCopy.providers.method[method];
}

/** Short plain-English summary of what a provider covers. */
export function coverage(p: ProviderInfo): string {
  const cats = p.categories.filter((c) => c !== 'all');
  if (cats.length === 0) return resultsCopy.providers.everythingElse;
  const nonAdult = cats.filter((c) => c !== 'adult');
  if (nonAdult.length >= 8) return resultsCopy.providers.everything;
  if (nonAdult.length === 0) return CATEGORY_LABEL.adult;
  const shown = joinList(nonAdult.slice(0, 3).map((c) => CATEGORY_LABEL[c]));
  return nonAdult.length > 3 ? resultsCopy.providers.moreCategories({ categories: shown }) : shown;
}

const MIN = 60_000;
const DAY = 86_400_000;

/** Compact age: "3 d", "2 mo", "3 yr". Empty when unknown. */
export function formatAge(publishedAt: number | undefined, now = Date.now()): string {
  if (!publishedAt || publishedAt > now + DAY) return '';
  const diff = now - publishedAt;
  if (diff < 60 * MIN) return resultsCopy.compactAge.minutes({ minutes: Math.max(1, Math.round(diff / MIN)) });
  if (diff < DAY) return resultsCopy.compactAge.hours({ hours: Math.round(diff / (60 * MIN)) });
  const days = Math.round(diff / DAY);
  if (days < 30) return resultsCopy.compactAge.days({ days });
  if (days < 365) return resultsCopy.compactAge.months({ months: Math.round(days / 30) });
  return resultsCopy.compactAge.years({ years: Math.round(days / 365) });
}

export function formatSeconds(ms: number): string {
  return resultsCopy.compactAge.seconds({ seconds: (ms / 1000).toFixed(1) });
}
