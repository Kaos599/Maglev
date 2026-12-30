import { kvGet, kvRemove, kvSet } from '../prefs/kv';
import { getBrowserPrefs, updateBrowserPrefs } from '../prefs/browser';
import { PRIVATE_HOSTS_KEY, searchKeepHosts } from './privateHosts';
import { noteBefore, parseSiteChoices, PRIVATE_SITE_CHOICES_KEY, restoreLists, type SiteChoiceRecord } from './privateSiteChoices';

/** Hosts to leave alone when expiring cookies: Search's sources and site checks. */
export function keepHosts(): string[] {
  // Load the catalog only when the user clears a site.
  const { getSearchPrefs } = require('../prefs/search') as typeof import('../prefs/search');
  const { PROVIDERS } = require('../search/aggregate') as typeof import('../search/aggregate');
  const p = getSearchPrefs();
  const enabled = new Set(p.enabled);
  return searchKeepHosts({
    enabledProviders: PROVIDERS.filter((x) => enabled.has(x.id)),
    mirrorOverrides: Object.values(p.mirrorOverride ?? {}),
    torznabUrls: (p.torznab ?? []).map((t) => t.url),
    clearanceHosts: (p.clearances ?? []).map((c) => c.host),
  });
}

/**
 * Older builds recorded private hosts. Android owns cleanup for the actual session, even after a restart.
 * Expiring those hosts in the current default jar could sign the person out of unrelated regular tabs.
 */
export function forgetLegacyPrivateHosts(): void {
  if (kvGet(PRIVATE_HOSTS_KEY) != null) kvRemove(PRIVATE_HOSTS_KEY);
}

let siteChoices: SiteChoiceRecord | null = null;

function saveSiteChoices(rec: SiteChoiceRecord): void {
  try {
    kvSet(PRIVATE_SITE_CHOICES_KEY, JSON.stringify(rec));
  } catch {
    // Kept for this run only: the lists are still put back when the session ends in this run.
  }
}

/**
 * Call before changing a site's pop-up or ad choice. In a private tab with "Keep site choices" off, it saves what the
 * site had first. Does nothing otherwise.
 */
export function beforeSiteChoice(host: string, privateTab: boolean): void {
  const prefs = getBrowserPrefs();
  if (!privateTab || prefs.keepPrivateSiteChoices || !host) return;
  const rec = siteChoices ?? parseSiteChoices(kvGet(PRIVATE_SITE_CHOICES_KEY));
  const next = noteBefore(rec, host, prefs);
  if (next === rec) return;
  siteChoices = next;
  saveSiteChoices(next);
}

/** Puts every recorded site back and clears the record. Safe at any time; does nothing when it is empty. */
export function endPrivateSiteChoices(): void {
  const rec = siteChoices ?? parseSiteChoices(kvGet(PRIVATE_SITE_CHOICES_KEY));
  if (Object.keys(rec).length === 0) return;
  updateBrowserPrefs((p) => restoreLists(rec, p));
  siteChoices = {};
  saveSiteChoices({});
}
