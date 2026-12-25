// What Maglev remembers about the checks you pass for search sources. In memory only, so it lasts until Maglev closes.
// You pass a check in a web page, but the search goes out through another part of the app, and some sites refuse that
// part whatever you pass. Asking for the same check again would never end, so the first word on a new pass decides:
// an answer means it works, a refusal means the check doesn't help here and Fix leaves the source alone.
// States and rules: specs/search-site-checks. Pure: no network, no React.

import type { SourceState } from './types';
import { hostOf } from './challenge.ts';
import { clearanceFor, type Clearance } from './clearance.ts';
import { redirectSiteKey } from '../browser/siteRules.ts';

/** The part of a source these functions need. Built-in sources and the ones on screen both fit. */
export interface CheckedSource {
  id: string;
  mirrors: string[];
  cloudflare?: { solverUrl: string };
}

/** Cloudflare lets a pass count for half an hour unless the site says otherwise. An older one simply ran out. */
const PASS_MS = 30 * 60_000;

const pages = new Map<string, { address: string; page: string }>();
/** The passes no answer has confirmed yet. Compared by identity: a newer pass is another object. */
const passes = new Map<string, Clearance>();
/**
 * The address each refusing source was asked at, and the site of the page that refused. Another address starts afresh,
 * and so does another site of the source (it has several) that asks for a check of its own.
 */
const refusals = new Map<string, { address: string; site: string }>();
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version++;
  listeners.forEach((l) => l());
}

export function subscribeRefusals(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const getRefusalsVersion = (): number => version;

/** The address a search asks first: the one the user typed, else the source's own. */
export function searchAddress(source: Pick<CheckedSource, 'mirrors'>, typed?: string): string {
  return typed || source.mirrors[0] || '';
}

/** Remembers which page of the source answered with a check or a refusal. */
export function noteCheckPage(id: string, address: string, page: string): void {
  pages.set(id, { address, page });
}

/**
 * The page to open for a source's check, or to search it in the browser: the one that refused the search, since a site
 * may guard only some of its pages. Before any search, the address a search would ask. The built-in check page only
 * counts while the source is still asked on that site.
 */
export function checkPage(source: CheckedSource, typed?: string): string {
  const address = searchAddress(source, typed);
  const seen = pages.get(source.id);
  if (seen && seen.address === address) return seen.page;
  const builtIn = source.cloudflare?.solverUrl;
  return builtIn && (!address || hostOf(builtIn) === hostOf(address)) ? builtIn : address;
}

/** The user passed the check of this source on [page]. Call it once the pass is stored and before the source is asked again. */
export function notePassed(id: string, page: string): void {
  const pass = clearanceFor(page);
  if (pass) passes.set(id, pass);
}

/** The pass of this source that no answer has confirmed yet, as a request that starts now finds it. */
export const newPass = (id: string): Clearance | undefined => passes.get(id);

/**
 * What a source said to a request, whether or not a screen still waits for it. A check or a refusal right after a new
 * pass means the pass doesn't help. After a pass that has worked it only means the pass ran out. [pass] is what newPass
 * gave when the request started, [carried] the pass it really sent to the page that refused: a source has several
 * addresses, and one the pass is not for says nothing about it. [page] is that page.
 */
export function settleCheck(id: string, address: string, pass: Clearance | undefined, state: SourceState, carried?: Clearance, page = ''): void {
  const first = pass !== undefined && passes.get(id) === pass;
  if (state === 'done' || state === 'empty') {
    if (first) passes.delete(id);
    if (refusals.delete(id)) changed();
  } else if (first && carried === pass && (state === 'challenge' || state === 'blocked')) {
    passes.delete(id);
    if (Date.now() - pass.at >= PASS_MS) return;
    refusals.set(id, { address, site: siteOf(page) });
    changed();
  } else if (state === 'challenge' && !carried) {
    const refused = refusals.get(id);
    const asking = siteOf(page);
    if (refused?.site && asking && asking !== refused.site) {
      refusals.delete(id);
      changed();
    }
  }
}

/** The site a page belongs to, as passes see it: `example.org` and `www.example.org` are one. */
function siteOf(page: string): string {
  const host = hostOf(page);
  const site = host && redirectSiteKey(host);
  return site && site.includes('.') ? site : host;
}

/** True once the source refused Maglev right after its check was passed. */
export function refusesAfterCheck(id: string, address: string): boolean {
  return refusals.get(id)?.address === address;
}

/** Names a refusal: a source asked at another address may refuse anew, and that is news again. */
export const refusalKey = (source: Pick<CheckedSource, 'id' | 'mirrors'>, typed?: string): string => `${source.id} ${searchAddress(source, typed)}`;

/** True while the refusal a key names is still remembered. */
export function stillRefused(key: string): boolean {
  const space = key.indexOf(' ');
  return refusesAfterCheck(key.slice(0, space), key.slice(space + 1));
}

/** True while any source is remembered as refusing Maglev, so Settings can offer to forget it. */
export const hasRefusals = (): boolean => refusals.size > 0;

/** Forgets the refusals and unconfirmed passes: the user cleared the checks they passed. */
export function forgetRefusals(): void {
  passes.clear();
  if (!refusals.size) return;
  refusals.clear();
  changed();
}

/**
 * The next source one tap on Fix opens, or null when it is done. `opened` holds the ones this tap already opened, so
 * each opens once however its search ends.
 */
export function nextToFix(waiting: readonly string[], opened: Set<string>): string | null {
  const next = waiting.find((id) => !opened.has(id));
  if (next === undefined) return null;
  opened.add(next);
  return next;
}
