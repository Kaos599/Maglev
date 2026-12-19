// Pure TypeScript safe-fetch helper with manual redirect validation.
// Validates every initial URL and redirect target against scheme, local-network,
// downgrade, and hop-count rules before calling global fetch.

import { isOwnNetworkHost } from '../ownNetwork.ts';

export const MAX_REDIRECTS = 10;

export type SafeFetchErrorReason = 'invalid_url' | 'scheme' | 'local_host' | 'downgrade' | 'too_many_redirects';

export class SafeFetchError extends Error {
  reason: SafeFetchErrorReason;
  constructor(reason: SafeFetchErrorReason, message: string) {
    super(message);
    this.name = 'SafeFetchError';
    this.reason = reason;
  }
}

export interface SafeFetchHopContext {
  url: URL;
  initialUrl: URL;
  hopIndex: number;
  headers: Record<string, string>;
  credentials: RequestCredentials;
}

export interface SafeFetchHopOverride {
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
}

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  credentials?: RequestCredentials;
  maxRedirects?: number;
  allowHttpsDowngrade?: boolean;
  /**
   * Only for user-configured self-hosted LAN services (Torznab). When true and the initial URL
   * is a local/LAN host, that same local host is permitted on the initial request and same-host
   * redirects; redirects to any other local host remain blocked.
   */
  allowLanHost?: boolean;
  prepareHop?: (ctx: SafeFetchHopContext) => SafeFetchHopOverride | void;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function defaultPort(protocol: string): string {
  return protocol === 'https:' ? '443' : protocol === 'http:' ? '80' : '';
}

/** Normalized scheme + hostname + effective port, independent of runtime URL.origin support. */
export function originOf(u: URL): string {
  const port = u.port || defaultPort(u.protocol);
  return `${u.protocol}//${u.hostname.toLowerCase()}:${port}`;
}

function canonicalHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
}

function parseHttpUrl(rawUrl: string, base?: URL): URL {
  let parsed: URL;
  try {
    parsed = base ? new URL(rawUrl, base) : new URL(rawUrl);
  } catch {
    throw new SafeFetchError('invalid_url', 'Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SafeFetchError('scheme', `Unsupported URL scheme: ${parsed.protocol}`);
  }
  if (!parsed.hostname) {
    throw new SafeFetchError('invalid_url', 'URL is missing a host');
  }
  return parsed;
}

function assertAllowedHost(parsed: URL, allowedLanHost: string | null): void {
  if (!isOwnNetworkHost(parsed.hostname)) return;
  if (allowedLanHost !== null && canonicalHost(parsed.hostname) === allowedLanHost) return;
  throw new SafeFetchError('local_host', `Blocked local or private host: ${parsed.hostname}`);
}

function deleteHeadersCaseInsensitive(headers: Record<string, string>, names: readonly string[]): void {
  const targets = new Set(names.map((n) => n.toLowerCase()));
  for (const key of Object.keys(headers)) {
    if (targets.has(key.toLowerCase())) delete headers[key];
  }
}

export async function safeFetch(url: string, opts: SafeFetchOptions = {}): Promise<Response> {
  const trimmed = url.trim();
  const initialParsed = parseHttpUrl(trimmed);
  const initialIsLan = isOwnNetworkHost(initialParsed.hostname);
  const allowedLanHost = opts.allowLanHost && initialIsLan ? canonicalHost(initialParsed.hostname) : null;
  assertAllowedHost(initialParsed, allowedLanHost);

  const maxRedirects = opts.maxRedirects ?? MAX_REDIRECTS;
  let currentUrl = trimmed;
  let currentParsed = initialParsed;
  let method = (opts.method ?? 'GET').toUpperCase();
  let body = opts.body;
  let headers: Record<string, string> = { ...opts.headers };
  let credentials: RequestCredentials = opts.credentials ?? 'omit';

  for (let hop = 0; ; hop++) {
    let hopHeaders: Record<string, string> = { ...headers };
    let hopCredentials: RequestCredentials = credentials;
    if (opts.prepareHop) {
      const override = opts.prepareHop({
        url: currentParsed,
        initialUrl: initialParsed,
        hopIndex: hop,
        headers: hopHeaders,
        credentials: hopCredentials,
      });
      if (override?.headers) hopHeaders = override.headers;
      if (override?.credentials) hopCredentials = override.credentials;
    }

    const res = await fetch(currentUrl, {
      method,
      headers: hopHeaders,
      body,
      signal: opts.signal,
      credentials: hopCredentials,
      redirect: 'manual',
    });

    const location = REDIRECT_STATUSES.has(res.status) ? res.headers?.get?.('location') : null;
    if (!location) return res;

    // Drain/cancel any unread redirect body before issuing the next hop.
    res.body?.cancel?.().catch(() => {});

    if (hop >= maxRedirects) {
      throw new SafeFetchError('too_many_redirects', 'Too many redirects');
    }

    const nextParsed = parseHttpUrl(location.trim(), currentParsed);
    assertAllowedHost(nextParsed, allowedLanHost);
    if (!opts.allowHttpsDowngrade && currentParsed.protocol === 'https:' && nextParsed.protocol === 'http:') {
      throw new SafeFetchError('downgrade', 'Redirect from https to http is not allowed');
    }

    // Standard redirect method semantics (RFC 9110 / Fetch).
    if (res.status === 303 && method !== 'GET' && method !== 'HEAD') {
      method = 'GET';
      body = undefined;
      deleteHeadersCaseInsensitive(headers, ['content-type', 'content-length']);
    } else if ((res.status === 301 || res.status === 302) && method === 'POST') {
      method = 'GET';
      body = undefined;
      deleteHeadersCaseInsensitive(headers, ['content-type', 'content-length']);
    }

    // Never forward credentials or auth headers across origins.
    if (originOf(nextParsed) !== originOf(currentParsed)) {
      deleteHeadersCaseInsensitive(headers, ['authorization', 'proxy-authorization', 'cookie']);
      credentials = 'omit';
    }

    currentParsed = nextParsed;
    currentUrl = nextParsed.toString();
  }
}
