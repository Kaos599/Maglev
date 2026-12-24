import { isVideoPageUrl, videoSiteName } from '../videoSites.ts';

// The cap on the browser's early quality read (app/browser.tsx): how many reads one site may start, and how often.
// A pure rule so the limit is tested without a WebView.

/** Early reads one site may start within [EARLY_WINDOW_MS]. */
export const MAX_EARLY_PER_SITE = 5;
/** The window the cap counts over. Even a cache hit counts as a start. */
export const EARLY_WINDOW_MS = 10 * 60 * 1000;

/**
 * The start times to keep for one site when a read starts at [now]: the ones still inside the window plus [now], or
 * null when the site has used its cap (the read is skipped, not queued).
 */
export function earlyStart(starts: readonly number[], now: number): number[] | null {
  const live = starts.filter((t) => now - t < EARLY_WINDOW_MS);
  return live.length >= MAX_EARLY_PER_SITE ? null : [...live, now];
}

type Visit = {
  url: string;
  visible: boolean;
  allowed: string | null;
  privateTab: boolean;
  privateMode: boolean;
  signingIn: boolean;
};

/** The page menu can offer permission without granting it. */
export function earlyCandidate(visit: Omit<Visit, 'allowed'>): string | null {
  const { url } = visit;
  if (!visit.visible || visit.privateTab || visit.privateMode || visit.signingIn) return null;
  // The manual resolver also accepts profiles, albums and short links. Only start automatically
  // for canonical video routes on known hosts, with no redirect lookup or ambiguous video ID.
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[^?#\s\\]*)(?:\?([^#\s\\]*))?(?:#.*)?$/i.exec(url);
  if (!parts || !isVideoPageUrl(url)) return null;
  const host = parts[1].toLowerCase().replace(/^(?:www|m)\./, '');
  const path = parts[2];
  const query = (parts[3] ?? '').split('&');
  if (query.some(q => /^(?:list(?:=|$)|[^=]*%)/i.test(q))) return null;
  const ids = query.filter(q => /^v(?:=|$)/i.test(q));
  const singleId = (pattern: RegExp) => ids.length === 1 && pattern.test(ids[0]);
  let direct = false;
  switch (host) {
    case 'youtube.com':
      direct = /^\/watch\/?$/.test(path) ? singleId(/^v=[\w-]{11}$/) : /^\/(?:shorts|live)\/[\w-]{11}\/?$/.test(path);
      break;
    case 'vimeo.com': direct = /^\/\d{5,}\/?$/.test(path); break;
    case 'snapchat.com': direct = /^\/(?:@[\w.-]+\/)?spotlight\/[\w-]+\/?$/.test(path); break;
    case 'instagram.com': direct = /^\/(?:reel|tv)\/[\w-]+\/?$/.test(path); break;
    case 'facebook.com':
      direct = /^\/(?:video\.php|watch\/?)$/.test(path) ? singleId(/^v=\d+$/) : /^\/(?:reel|[\w.-]+\/videos)\/\d+\/?$/.test(path);
      break;
    case 'tiktok.com': direct = /^\/@[\w.-]+\/video\/\d+\/?$/.test(path); break;
    case 'twitch.tv': direct = /^\/[\w-]+\/clip\/[\w-]+\/?$/.test(path); break;
    case 'clips.twitch.tv': direct = /^\/[\w-]+\/?$/.test(path); break;
    case 'bilibili.com': direct = /^\/video\/(?:BV\w+|av\d+)\/?$/.test(path); break;
    case 'vk.com':
    case 'vk.ru':
    case 'vkvideo.ru': direct = /^\/(?:video|clip)-?\d+_\d+\/?$/.test(path); break;
  }
  return direct ? videoSiteName(url) : null;
}

// A Files tap may open one public video in Add. A route parameter alone never authorizes a read.
let pendingPick: { url: string; from: string; at: number } | undefined;

/** Issue only on a tap. A new pick replaces an undelivered one, including after a failed navigation. */
export function videoPick(visit: Omit<Visit, 'allowed'>, uuid: () => string): { from?: string } {
  pendingPick = undefined;
  if (!earlyCandidate(visit)) return {};
  const from = 'files-' + uuid();
  pendingPick = { url: visit.url, from, at: Date.now() };
  return { from };
}

/** The external intent handler strips from. Also bind it to the exact URL and consume it once. */
export function takeVideoPick(from: unknown, url: unknown): boolean {
  const pick = pendingPick;
  if (!pick || pick.from !== from) return false;
  pendingPick = undefined;
  const age = Date.now() - pick.at;
  return pick.url === url && age >= 0 && age < 30_000;
}

/** Never start a lookup just because a page declared a video or contains an embed. */
export function earlySite(visit: Visit): string | null {
  const site = earlyCandidate(visit);
  return site === visit.allowed ? site : null;
}

// The tab bar and the standalone browser can mount separately. They share the allowance and holder namespace.
const starts = new Map<string, number[]>();
let sequence = 0;
const EARLY_READ_MS = 2000;

/** The cleanup belongs to this visit alone, including a cancel before the native worker claims its reservation. */
export function scheduleEarlyRead(
  visit: Visit,
  current: () => boolean,
  resolve: (url: string, id: string, fresh: false, mode: 'off') => Promise<unknown>,
  cancel: (id: string) => Promise<unknown>,
): () => void {
  const site = earlySite(visit);
  if (!site) return () => {};
  let left = false;
  let holder: string | undefined;
  const timer = setTimeout(() => {
    if (left || !current()) return;
    const times = earlyStart(starts.get(site) ?? [], Date.now());
    if (!times) return;
    starts.set(site, times);
    holder = `early-${++sequence}`;
    // A failed warm-up leaves the normal on-tap read available.
    void resolve(visit.url, holder, false, 'off').catch(() => {}).finally(() => { holder = undefined; });
  }, EARLY_READ_MS);
  return () => {
    if (left) return;
    left = true;
    clearTimeout(timer);
    if (holder) void cancel(holder).catch(() => {});
  };
}
