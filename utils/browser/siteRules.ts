import { siteKey } from '../browserUrl.ts';
import { addSiteHost, hostAllowed, hostFrom, normalizeSiteHost, registrablePart } from './popups.ts';

/** Hosting providers whose subdomains are separate sites. Mirrors RegistrableHost.siteOf on Android. */
const SHARED_SUFFIXES = new Set([
        'github.io', 'gitlab.io', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev', 'herokuapp.com',
        'web.app', 'firebaseapp.com', 'blogspot.com', 'wordpress.com', 'tumblr.com', 'azurewebsites.net',
        'onrender.com', 'fly.dev', 'glitch.me', 'repl.co', 'surge.sh', 'neocities.org', 'bitbucket.io',
]);

/**
 * Whether the entry `site` allows cookies from other sites on `host`: the site itself and everything under it, as in
 * Allowed sites. A host whose subdomains belong to different people (tumblr.com) covers only itself, since the switch
 * says it is on for one site. Mirrors SiteCookies.allowed on Android.
 */
export function cookieSiteCovers(site: string, host: string): boolean {
  const h = siteKey(host);
  return h !== '' && (h === site || (!SHARED_SUFFIXES.has(site) && h.endsWith(`.${site}`)));
}

/**
 * Blocking on the page's site, for "Blocking on this site" in Site settings and "Block ads" in the ⋮ menu: whether it is
 * on, and what a tap changes. During "Reload without blocking" it is off though the site is not an Allowed site, so a
 * tap ends that visit; adding the site there would turn blocking off for good.
 */
export function siteBlocking(allowed: boolean, visitExempt: boolean): { on: boolean; tap: 'site' | 'visit' } {
  return { on: !allowed && !visitExempt, tap: visitExempt && !allowed ? 'visit' : 'site' };
}

export function redirectSiteKey(address: string): string {
  const host = hostFrom(address, true);
  const base = registrablePart(host);
  if (!SHARED_SUFFIXES.has(base)) return base;
  return host.split('.').filter(Boolean).slice(-(base.split('.').length + 1)).join('.');
}

export function setRedirectBlock(sites: string[], key: string, blocked: boolean): string[] {
  if (!key) return sites;
  return blocked ? [...new Set([...sites, key])] : sites.filter((site) => site !== key);
}

type PopupRules = { popupAllowHosts: string[]; popupBlockHosts: string[] };
type SiteRules = PopupRules & { redirectBlockHosts: string[]; crossSiteAllowHosts?: string[] };
export type PopupOverride = 'default' | 'allow' | 'block';

export function configuredSiteHosts(prefs: SiteRules): string[] {
  const cookies = (prefs.crossSiteAllowHosts ?? []).map(cookieSiteKey);
  return [...new Set([...prefs.popupAllowHosts, ...prefs.popupBlockHosts, ...prefs.redirectBlockHosts, ...cookies])].sort();
}

/** The site whose settings page an "Allow cookies from other sites" entry is on: m.example.com is on example.com's. */
const cookieSiteKey = (entry: string) => hostFromAddress(entry) || entry;

/** The entries of `list` that belong on the settings page of `host`: its own, and those that cover it. */
export function cookieSitesOf(list: readonly string[], host: string): string[] {
  return list.filter((entry) => cookieSiteKey(entry) === siteKey(host) || cookieSiteCovers(entry, host));
}

/** What the browser does for this host: any covering entry counts, a block beating an allow, as in the page menu. */
export function popupOverride(prefs: PopupRules, host: string): PopupOverride {
  if (hostAllowed(host, prefs.popupBlockHosts)) return 'block';
  return hostAllowed(host, prefs.popupAllowHosts) ? 'allow' : 'default';
}

export function popupOverridePatch(prefs: PopupRules, host: string, mode: PopupOverride): PopupRules {
  // Drop every entry that covers this host (a parent site too), or a parent block would still win over a child allow.
  const elsewhere = (list: string[]) => list.filter((entry) => !hostAllowed(host, [entry]));
  const allow = elsewhere(prefs.popupAllowHosts);
  const block = elsewhere(prefs.popupBlockHosts);
  return {
    popupAllowHosts: mode === 'allow' ? addSiteHost(allow, host) : allow,
    popupBlockHosts: mode === 'block' ? addSiteHost(block, host) : block,
  };
}

export function hostFromAddress(raw: string, exact = false): string {
  // The detail page gets the bracket-free form back through its route, so a bare IPv6 address must parse too.
  if (/^[a-f\d:]*:[a-f\d:]*:[a-f\d:.]*$/i.test(raw.trim())) return raw.trim().toLowerCase();
  const match = /^(?:https?:\/\/)?(\[[a-f\d:.]+\]|[\w.-]+)(?::\d{1,5})?(?:[/?#][^\s\\]*)?$/i.exec(raw.trim());
  if (!match) return '';
  const host = hostFrom(match[1], true);
  return exact || SHARED_SUFFIXES.has(registrablePart(host)) ? host : normalizeSiteHost(host);
}
