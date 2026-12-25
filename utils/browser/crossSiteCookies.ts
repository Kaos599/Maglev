import { toggleAllowedHost } from '../browserUrl.ts';

/**
 * "Allow cookies from other sites", by tab. A normal tab follows the list in the browser prefs. A private tab has a list
 * of its own, in memory: a site allowed there is allowed for that tab only, and the saved list means nothing in it.
 */
const privateTabs = new Map<string, string[]>();
/** One empty list for every private tab, so a tab's props don't change on each render. */
const NONE: string[] = [];

export function crossSiteHosts(tabId: string, privateTab: boolean, saved: string[]): string[] {
  return privateTab ? (privateTabs.get(tabId) ?? NONE) : saved;
}

export function toggleInPrivateTab(tabId: string, host: string): void {
  privateTabs.set(tabId, toggleAllowedHost(privateTabs.get(tabId) ?? NONE, host));
}

/** Drops the lists of tabs that are closed. A tab that sleeps keeps its list. */
export function forgetPrivateTabs(open: (tabId: string) => boolean): void {
  for (const id of [...privateTabs.keys()]) if (!open(id)) privateTabs.delete(id);
}
