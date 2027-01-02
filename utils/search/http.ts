// Thin fetch wrapper: generic User-Agent, no cookies, Cloudflare/blocked detection.
// Exception: a host the user passed a Cloudflare check on gets the WebView's
// User-Agent and the shared cookie jar (credentials 'include'), for that site only (its own host or another
// host of the same site, as example.org and www.example.org): asked again on every redirect hop, so another
// site gets neither.

import type { SourceFailureReason } from './types.ts';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { resultsCopy } from '../../constants/resultsCopy.ts';
import { isCloudflareChallenge } from './challenge.ts';
import { clearanceForSite, type Clearance } from './clearance.ts';
import { decodeWindows1251, isWindows1251 } from './charset.ts';
import { guardedFetch, readCapped, stoppable } from '../guardedFetch.ts';

export const APP_VERSION = '0.1.0';
export const USER_AGENT = `Maglev/${APP_VERSION} (Android)`;

export type ProviderErrorKind = 'network' | 'http' | 'blocked' | 'challenge' | 'parse' | 'timeout' | 'cancelled';

export class ProviderError extends Error {
  kind: ProviderErrorKind;
  status?: number;
  /** True when trying the next mirror makes sense (network error or 5xx). */
  retryable: boolean;
  /** The page that refused, for a check or a refusal: the last address asked, after any redirect. */
  page?: string;
  /** The pass of a check that page was asked with, if any. */
  cleared?: Clearance;
  reason?: SourceFailureReason;
  constructor(kind: ProviderErrorKind, message: string, status?: number, page?: string, cleared?: Clearance, reason?: SourceFailureReason) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = status;
    this.page = page;
    this.cleared = cleared;
    this.reason = reason ?? (kind === 'network' ? 'network' : undefined);
    this.retryable = kind === 'network' || (kind === 'http' && (status ?? 0) >= 500);
  }
}

export interface HttpOptions {
  signal: AbortSignal;
  accept: string;
  method?: 'GET' | 'POST';
  body?: string;
  contentType?: string;
  /** Extra request headers (for example X-Requested-With). */
  headers?: Record<string, string>;
  /** True when the request carries a key the user entered for this source (a user-added Torznab source). */
  hasApiKey?: boolean;
  /**
   * True only when the address is built on one the user set (a mirror they typed, a Torznab server): it may then be on
   * the own network. Never for an address read from a site's answer.
   */
  allowOwnStart?: boolean;
}

/** The plain notice for a source that answered a search with a refusal (a 401/403 that is no bot check). */
export const REFUSED_MESSAGE = resultsCopy.providers.refused;
/** A 401 from a user-added source that was sent an API key: the key is the likely cause, so the notice says so. */
export const API_KEY_REFUSED_MESSAGE = resultsCopy.providers.keyRefused;

/** Words a bot-check page carries (DDoS-Guard, Cloudflare, captcha walls). A plain maintenance page has none. */
const BOT_CHECK_MARKERS = /ddos-guard|ddos guard|cloudflare|cf-chl|challenge-platform|just a moment|checking your browser|captcha|attention required|enable javascript and cookies|sucuri|verify you are human/i;

/** The most one page or JSON answer may hold, so an endless or huge reply never fills the phone's memory. */
const MAX_TEXT_BYTES = 32 * 1024 * 1024;

export async function httpText(url: string, opts: HttpOptions): Promise<string> {
  const headers: Record<string, string> = { ...opts.headers, Accept: opts.accept };
  if (opts.contentType) headers['Content-Type'] = opts.contentType;
  // The address the answering hop asked, and the check it used, if any.
  const last: { url: string; cleared?: Clearance } = { url };
  let res: Response;
  const request = stoppable(opts.signal);
  try {
    res = await guardedFetch(url, {
      method: opts.method ?? 'GET',
      signal: request.signal,
      headers,
      body: opts.body,
      allowOwnStart: opts.allowOwnStart,
      perHop: (hopUrl) => {
        const cleared = clearanceForSite(hopUrl);
        last.url = hopUrl;
        last.cleared = cleared;
        return { headers: { 'User-Agent': cleared?.userAgent ?? USER_AGENT }, credentials: cleared ? 'include' : 'omit' };
      },
    });
  } catch (e) {
    if (opts.signal.aborted) throw new ProviderError('cancelled', resultsCopy.providers.canceled);
    throw new ProviderError('network', e instanceof Error ? e.message : resultsCopy.providers.networkError);
  }
  const type = res.headers.get('content-type') ?? '';
  let text: string;
  try {
    const bytes = await readCapped(res, MAX_TEXT_BYTES, request.stop);
    if (!bytes) throw new ProviderError('parse', resultsCopy.providers.unexpectedResponse);
    // Decoded once, from all the bytes, so a character split between two pieces stays whole. UTF-8 unless the site
    // says otherwise: some Cyrillic sites still answer in windows-1251.
    text = isWindows1251(type) ? decodeWindows1251(bytes) : new TextDecoder().decode(bytes);
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (opts.signal.aborted) throw new ProviderError('cancelled', resultsCopy.providers.canceled);
    throw new ProviderError('network', e instanceof Error ? e.message : resultsCopy.providers.networkError);
  }
  if (isCloudflareChallenge(res.status, res.headers, text)) {
    // The pass this request used stays: a site may guard this page and not its search. Only a search drops it (runProvider).
    throw new ProviderError('challenge', discoveryCopy.search.needsQuickCheck, res.status, last.url, last.cleared);
  }
  const isHtml = /html/i.test(type) || /^\s*<(!doctype|html)/i.test(text);
  const botCheck = isHtml && BOT_CHECK_MARKERS.test(text);
  // A 401/403 is a refusal whatever its body: say so in plain words instead of "HTTP 403". Only a page that
  // shows a bot check (and is no Cloudflare check Maglev can open, caught above) reads as one.
  if (res.status === 401 || res.status === 403) {
    const keyRefused = res.status === 401 && opts.hasApiKey;
    const refused = keyRefused ? API_KEY_REFUSED_MESSAGE : REFUSED_MESSAGE;
    throw new ProviderError('blocked', botCheck ? discoveryCopy.search.blockedByBotCheck : refused,
      res.status, last.url, last.cleared, botCheck ? undefined : keyRefused ? 'key-refused' : 'refused');
  }
  if (res.status === 503 && botCheck) throw new ProviderError('blocked', discoveryCopy.search.blockedByBotCheck, res.status, last.url, last.cleared);
  // A 502/503/504 without bot-check markers is the site being down (a maintenance page), not a bot check.
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    throw new ProviderError('http', res.status === 503 ? discoveryCopy.search.downForMaintenance : discoveryCopy.search.notAnswering, res.status);
  }
  if (!res.ok) throw new ProviderError('http', `HTTP ${res.status}`, res.status);
  return text;
}

export function parseJson(body: string): any {
  try {
    return JSON.parse(body);
  } catch {
    // An HTML page where JSON was asked for: a bot check, or a page that is not the search at all (a source whose
    // address now redirects to a "we moved" page). Only the first is a bot check.
    if (/^\s*<(!doctype|html)/i.test(body)) {
      const botCheck = BOT_CHECK_MARKERS.test(body);
      throw new ProviderError('blocked', botCheck ? discoveryCopy.search.blockedByBotCheck : REFUSED_MESSAGE,
        undefined, undefined, undefined, botCheck ? undefined : 'refused');
    }
    throw new ProviderError('parse', resultsCopy.providers.unexpectedResponse);
  }
}

/**
 * True when `url` sits on the same scheme, host and port as the address the user set for this source. A detail page read from
 * a result may then reach the own network; any other host a source's answer names stays outside it.
 */
export function onUserHost(url: string, userBase: string | undefined): boolean {
  if (!userBase) return false;
  try {
    const a = new URL(url);
    const b = new URL(userBase);
    // The scheme counts: an http mirror must not clear an https page on the same host, or the reverse.
    return a.protocol === b.protocol && a.host.toLowerCase() === b.host.toLowerCase();
  } catch {
    return false;
  }
}

export function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + path;
}
