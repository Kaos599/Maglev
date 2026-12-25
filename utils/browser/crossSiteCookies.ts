import { siteKey } from '../browserUrl.ts';
import { isSharedHost } from './siteRules.ts';

/**
 * Whether the entry `site` allows cookies from other sites on `host`: the site itself and everything under it, as in
 * Allowed sites. A host whose subdomains belong to different people (tumblr.com) covers only itself, since the switch
 * says it is on for one site. Mirrors SiteCookies.allowed on Android.
 */
export function cookieSiteCovers(site: string, host: string): boolean {
  const h = siteKey(host);
  return h !== '' && (h === site || (!isSharedHost(site) && h.endsWith(`.${site}`)));
}

/** The page's own switch: off drops every entry that covers `host`, on adds it. */
export function toggleCookieSite(list: readonly string[], host: string): string[] {
  const rest = list.filter((site) => !cookieSiteCovers(site, host));
  return rest.length < list.length ? rest : setCookieSite(list, host, true);
}

/** One entry, switched by its own row in Settings. The others stay as they are. */
export function setCookieSite(list: readonly string[], host: string, on: boolean): string[] {
  const key = siteKey(host);
  const rest = list.filter((site) => site !== key);
  return on && key ? [...rest, key] : rest;
}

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
  privateTabs.set(tabId, toggleCookieSite(privateTabs.get(tabId) ?? NONE, host));
}

/** Drops the lists of tabs that are closed. A tab that sleeps keeps its list. */
export function forgetPrivateTabs(open: (tabId: string) => boolean): void {
  for (const id of [...privateTabs.keys()]) if (!open(id)) privateTabs.delete(id);
}
