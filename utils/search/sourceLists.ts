import type { SearchPrefs } from '../prefs/search';
import type { Category } from './types';
import { readsWebFiles, type WebSource } from './web.ts';

/** A saved list refers to sources by ID only. It never owns their settings or credentials. */
export interface SourceList {
  name: string;
  ids: string[];
}

export const LIST_NAME_LIMIT = 32;

/** Keep the first usable entry for each name, preserving unavailable IDs for later edits. */
export function normalizeLists(raw: unknown): SourceList[] {
  if (!Array.isArray(raw)) return [];
  const names = new Set<string>();
  const lists: SourceList[] = [];
  for (const item of raw) {
    if (typeof item?.name !== 'string' || !Array.isArray(item.ids)) continue;
    const name = item.name.trim();
    const key = name.toLowerCase();
    if (!name || name.length > LIST_NAME_LIMIT || key === 'all sources' || names.has(key)) continue;
    const ids = new Set<string>();
    for (const id of item.ids) if (typeof id === 'string' && id.trim()) ids.add(id);
    if (!ids.size) continue;
    names.add(key);
    lists.push({ name, ids: [...ids] });
  }
  return lists;
}

/** Add or replace in place. Reject a stale edit, empty list or duplicate name. */
export function saveList(lists: SourceList[], previous: string | null, draft: SourceList): SourceList[] | null {
  const next = [...lists];
  const index = previous === null ? lists.length : lists.findIndex(list => list.name === previous);
  if (index < 0) return null;
  next[index] = draft;
  const normalized = normalizeLists(next);
  return normalized.length === next.length ? normalized : null;
}

/** Remove only the named list. */
export function deleteList(lists: SourceList[], name: string): SourceList[] {
  return lists.filter(list => list.name !== name);
}

/** A scoped search preserves global priority and never expands an empty intersection. */
export function listSources(enabled: readonly string[], list: SourceList | null): string[] {
  if (!list) return [...enabled];
  const members = new Set(list.ids);
  return enabled.filter(id => members.has(id));
}

/** Signed list updates can replace mirrors even when settings stay the same. Disabled web rows are inert. */
export function sourceKey(
  prefs: Pick<SearchPrefs, 'enabled' | 'torznab' | 'useFor' | 'mirrorOverride' | 'adult' | 'adultInAll'>,
  web: readonly WebSource[],
  listsVersion: number,
): string {
  return JSON.stringify([listsVersion, prefs.enabled, prefs.torznab, prefs.useFor, prefs.mirrorOverride, prefs.adult, prefs.adultInAll,
    web.filter(site => site.enabled && readsWebFiles(site)).map(site => [site.id, site.kind, site.url])]);
}

/** Keep an unavailable category selected so losing its final source cannot widen a query. */
export function searchCategories(available: Category[], selected: Category): Category[] {
  return available.includes(selected) ? available : [...available, selected];
}

/** Only offer a watch if the background search will ask the same sources in the same order. */
export function canWatchSources(
  list: SourceList | null,
  eligible: readonly { id: string }[],
  category: Category,
  background: readonly { id: string }[],
): boolean {
  return !list && category !== 'adult' && eligible.length > 0 && eligible.length === background.length &&
    eligible.every((provider, i) => provider.id === background[i].id);
}
