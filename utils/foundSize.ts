/**
 * Sizes for the files the browser finds. Runs in JS, with no native change: the view leaves
 * `size` null when the page gave none. Direct files: HEAD, then a one-byte ranged GET. Streams: the engine's
 * probeStream gives an estimate. Anything unknown stays null and the UI shows an em dash.
 */
import type { StreamVariant } from '../modules/maglev-engine/src/MaglevEngine.types';
import { pickStreamVariant } from '../components/browser/streamChoice.ts';
import { guardedFetch } from './guardedFetch.ts';
import { hostOf, isOwnNetworkHost } from './ownNetwork.ts';
import { getBrowserPrefs, type StreamQuality } from './prefs/browser.ts';

// Not the plain `fetch`: Android adds the normal session's cookies to that by itself, also for a file of a private tab, and
// it follows a redirect with a Cookie header set by hand. This one sends only the headers given, and drops the login
// headers on the way to another site.
const askServer = guardedFetch as unknown as FetchLike;

/** How long one size request may take before it counts as unknown. */
export const PROBE_TIMEOUT_MS = 6000;
/** How long a server that answers "too many requests" is left alone when it doesn't say, and at most. */
export const REST_MS = 60_000;
export const REST_MAX_MS = 10 * 60_000;
/** How many size requests run at once. */
export const PROBE_CONCURRENCY = 3;
const CACHE_LIMIT = 600;

/** Only http(s) to a public host. A page must not make the app poke at the user's own network. */
export function isProbeable(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  const host = hostOf(url);
  return host !== '' && !host.endsWith('.internal') && !isOwnNetworkHost(host);
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
}>;

const positive = (v: string | null | undefined): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * How long a 429 or 503 answer asks to be left alone: its Retry-After, in seconds or as a date. One that is missing,
 * unreadable or already over gives REST_MS. Null for any other answer.
 */
export function restAfter(res: { status: number; headers: { get(name: string): string | null } }, now: number = Date.now()): number | null {
  if (res.status !== 429 && res.status !== 503) return null;
  const after = (res.headers.get('retry-after') ?? '').trim();
  const ms = /^\d+$/.test(after) ? Number(after) * 1000 : /[a-z]/i.test(after) ? Date.parse(after) - now : 0;
  return ms > 0 ? Math.min(ms, REST_MAX_MS) : REST_MS;
}

/** After this many refusals in a row a server is not asked for sizes any more. */
const REFUSALS_MAX = 3;

/**
 * The servers that asked for a break, by host, until it is over. Each break is twice as long as the server asked for
 * after the one before, and a server that only ever refuses is given up: its sizes stay unknown until `forget`.
 */
export function createHostRests(now: () => number = Date.now) {
  const hosts = new Map<string, { until: number; refusals: number }>();
  // Mostly no server asked for a break, and then no address has to be read.
  const gaveUp = (url: string): boolean => hosts.size > 0 && (hosts.get(hostOf(url))?.refusals ?? 0) >= REFUSALS_MAX;
  return {
    rest(url: string, ms: number): void {
      const host = hostOf(url);
      const was = hosts.get(host) ?? { until: 0, refusals: 0 };
      // Requests that ran side by side are refused together: that is one refusal.
      const refusals = Math.max(1, now() >= was.until ? was.refusals + 1 : was.refusals);
      const wait = Math.max(ms, Math.min(ms * 2 ** (refusals - 1), REST_MAX_MS));
      hosts.set(host, { until: Math.max(was.until, now() + wait), refusals });
    },
    /** The server told a size: it is not one that only refuses. A break it asked for goes on. */
    answered(url: string): void {
      const host = hosts.get(hostOf(url));
      if (host) host.refusals = 0;
    },
    gaveUp,
    /** Milliseconds left of the break, 0 when there is none or the server is not asked again anyway. */
    left(url: string): number {
      return hosts.size === 0 || gaveUp(url) ? 0 : Math.max(0, (hosts.get(hostOf(url))?.until ?? 0) - now());
    },
    /** Every server may be asked again, after the break it asked for last. */
    forget(): void {
      for (const host of hosts.values()) host.refusals = 0;
    },
  };
}

/** A web page's type: a link answered with one is a page that only looks like a file by its address. */
export function isPageType(contentType: string | null | undefined): boolean {
  return /^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType ?? '');
}

/**
 * The size from a HEAD request, else the total in Content-Range of a `bytes=0-0` GET, and whether the answer was a web
 * page (a wiki page named "File:Clip.webm" answers with HTML). Size null when unknown. `restMs` when the server asked
 * for a break instead: it gets no second request, and should get no other until then.
 */
export async function fetchFileInfo(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike = askServer,
  timeoutMs: number = PROBE_TIMEOUT_MS,
): Promise<{ size: number | null; page: boolean; restMs?: number }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    try {
      const head = await fetchImpl(url, { method: 'HEAD', headers, signal: ctl.signal });
      const restMs = restAfter(head);
      if (restMs !== null) return { size: null, page: false, restMs };
      if (head.ok) {
        const n = positive(head.headers.get('content-length'));
        const page = isPageType(head.headers.get('content-type'));
        if (n != null || page) return { size: n, page };
      }
    } catch {
      if (ctl.signal.aborted) return { size: null, page: false };
    }
    const res = await fetchImpl(url, { method: 'GET', headers: { ...headers, Range: 'bytes=0-0' }, signal: ctl.signal });
    const restMs = restAfter(res);
    if (restMs !== null) return { size: null, page: false, restMs };
    const page = res.ok && isPageType(res.headers.get('content-type'));
    if (res.status === 206) return { size: positive(/\/(\d+)\s*$/.exec(res.headers.get('content-range') ?? '')?.[1]), page };
    // A 200 ignored the range: its Content-Length is the whole file.
    return { size: res.ok ? positive(res.headers.get('content-length')) : null, page };
  } catch {
    return { size: null, page: false };
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
}

/** Content-Length from a HEAD request, else the total in Content-Range of a `bytes=0-0` GET. Null when unknown. */
export async function fetchContentLength(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike = askServer,
  timeoutMs: number = PROBE_TIMEOUT_MS,
): Promise<number | null> {
  return (await fetchFileInfo(url, headers, fetchImpl, timeoutMs)).size;
}

/**
 * The estimated size and height of the quality the stream sheet preselects, so the row promises what a tap then offers.
 * With "Ask for quality" the sheet preselects none, and the biggest estimate stands for the stream. Null when the
 * manifest has no estimate for it: another quality's size would be wrong.
 */
export function streamEstimate(variants: readonly StreamVariant[], quality: StreamQuality = getBrowserPrefs().streamQuality): { bytes: number; height: number | null } | null {
  const biggest = () => variants.reduce<StreamVariant | null>((a, b) => ((b.estBytes ?? 0) > (a?.estBytes ?? 0) ? b : a), null);
  const shown = quality === 'ask' ? biggest() : pickStreamVariant(variants, quality);
  return shown?.estBytes != null && shown.estBytes > 0 ? { bytes: shown.estBytes, height: shown.height ?? null } : null;
}

export interface SizeProber {
  /**
   * Runs `task` for `key` once: later calls share its answer, cached for good (an unknown answer too, but not
   * undefined: that is no answer, and the next call asks again). A call still queued when nobody `wanted`s it any more never
   * starts, and resolves undefined.
   */
  run<T>(key: string, task: () => Promise<T>, wanted?: () => boolean): Promise<T>;
  /** Forgets the answers that found no size, so they are asked again. */
  forgetUnknown(): void;
  /** Forgets the answers whose key `match`es, so they are asked again. */
  forget(match: (key: string) => boolean): void;
  /** Forgets every address and answer. */
  clear(): void;
  /** The cached answer, or undefined when `run` has not finished for this key. */
  peek<T>(key: string): T | undefined;
  /** Calls `listener` after new answers land (several close together make one call). Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Goes up each time `subscribe` listeners are called, so a screen can tell the answers changed. */
  version(): number;
}

/** How long answers that land close together wait, so a list of rows looking up sizes re-renders once, not per row. */
const NOTIFY_MS = 150;

/** Limits how many size tasks run at once, gives up on slow ones, and remembers answers per key. */
export function createSizeProber({ concurrency = PROBE_CONCURRENCY, timeoutMs = PROBE_TIMEOUT_MS * 2, limit = CACHE_LIMIT }: { concurrency?: number; timeoutMs?: number; limit?: number } = {}): SizeProber {
  const cache = new Map<string, unknown>();
  const inflight = new Map<string, Promise<unknown>>();
  const wanting = new Map<string, (() => boolean)[]>();
  const waiting: (() => void)[] = [];
  let active = 0;
  const listeners = new Set<() => void>();
  // An answer to a question asked before `clear` is dropped, or it would bring back an address that was to be forgotten.
  let era = 0;
  let version = 0;
  let notifyTimer: ReturnType<typeof setTimeout> | null = null;
  const changed = () => {
    if (notifyTimer || listeners.size === 0) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      version++;
      for (const l of [...listeners]) l();
    }, NOTIFY_MS);
  };

  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < concurrency) {
        active++;
        resolve();
      } else waiting.push(() => { active++; resolve(); });
    });
  const release = () => {
    active--;
    waiting.shift()?.();
  };

  return {
    peek: <T,>(key: string) => {
      const value = cache.get(key) as T | undefined;
      // Read last, forgotten last: the files of the open list keep their sizes however many pages were seen before.
      if (value !== undefined) {
        cache.delete(key);
        cache.set(key, value);
      }
      return value;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    forgetUnknown() {
      for (const [key, value] of [...cache]) {
        const v = value as { size?: number | null; page?: boolean } | null;
        if (!v || (v.size == null && !v.page)) cache.delete(key);
      }
      changed();
    },
    forget(match) {
      for (const key of [...cache.keys()]) if (match(key)) cache.delete(key);
      changed();
    },
    clear() {
      era++;
      cache.clear();
      inflight.clear();
      wanting.clear();
      changed();
    },
    run<T>(key: string, task: () => Promise<T>, wanted: () => boolean = () => true): Promise<T> {
      if (cache.has(key)) return Promise.resolve(cache.get(key) as T);
      const open = inflight.get(key);
      if (open) {
        wanting.get(key)?.push(wanted);
        return open as Promise<T>;
      }
      const born = era;
      const askers = [wanted];
      wanting.set(key, askers);
      const p = (async () => {
        await acquire();
        try {
          if (born !== era || !askers.some((ask) => ask())) return undefined as T;
          const value = await Promise.race([task(), new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
          if (born !== era) return undefined as T;
          if (value !== undefined) {
            if (cache.size >= limit) cache.delete(cache.keys().next().value as string);
            cache.set(key, value);
          }
          changed();
          return value as T;
        } catch {
          if (born === era) cache.set(key, null);
          return null as T;
        } finally {
          release();
          if (born === era) {
            inflight.delete(key);
            wanting.delete(key);
          }
        }
      })();
      inflight.set(key, p);
      return p;
    },
  };
}
