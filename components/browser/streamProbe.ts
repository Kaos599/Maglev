/**
 * Reading a found stream with the right User-Agent.
 *
 * Some hosts tie a playlist link to the exact User-Agent their player page was served to, and refuse any other with
 * 401 or 403. The WebView's requests do not always show which one that was, so a found item carries a few candidates.
 * We try each once, stop at the first that answers, and keep that pair for the download. When all are refused we read
 * a non-private player page once with one UA. Its link is tried only when its address still matches the selection.
 * Each round is bounded: at most MAX_USER_AGENTS probes, one page read and one more probe.
 * The engine and the header builder are passed in so the function runs without React or native modules.
 */
import type { DownloadOptions, EngineResult, StreamProbe } from '../../modules/maglev-engine/src/MaglevEngine.types';
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';

/** The most User-Agent candidates tried in one round. */
export const MAX_STREAM_UAS = 3;

type Headers = NonNullable<DownloadOptions['headers']>;
export type StreamProbeResult = EngineResult<StreamProbe>;

export interface StreamProbeDeps {
  headersFor: (t: { url: string; pageUrl: string; userAgent: string; referer?: string | null; noReferer?: boolean; isPrivate: boolean; session?: string | null }, isStale: () => boolean) => Promise<Headers | null>;
  probeStream: (url: string, options?: DownloadOptions) => Promise<StreamProbeResult>;
  resolveFreshStreamLink: (
    frameUrl: string,
    foundUrl: string,
    userAgent: string,
    options?: { cookie?: string | null; referer?: string | null },
  ) => Promise<EngineResult<{ url: string; userAgent: string; referer?: string }>>;
  /** The cookie for one page. `session`: from the jar of that private session, never the normal one. */
  cookieFor: (url: string, session?: string) => Promise<string | null | undefined>;
}

/** The link and UA that were accepted (or the last answer when none was), to use again for the download. */
export interface StreamProbeOutcome {
  res: StreamProbeResult;
  url: string;
  userAgent: string;
  referer?: string | null;
}

/** The item's candidates, best first, then the WebView's own UA; deduped and capped. */
export function userAgentCandidates(item: Pick<FoundItem, 'userAgent' | 'userAgents'>, settingsUa: string): string[] {
  const out: string[] = [];
  for (const u of [...(item.userAgents ?? []), item.userAgent, settingsUa]) {
    const t = typeof u === 'string' ? u.trim() : '';
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, MAX_STREAM_UAS);
}

/** A 401 or 403: the server saw the request and said no, so another User-Agent may get a yes. */
export function isRefused(res: StreamProbeResult): boolean {
  if (res.ok) return false;
  return res.httpStatus === 401 || res.httpStatus === 403 || res.code === 'LINK_REFUSED' || res.code === 'AUTH_REQUIRED';
}

// The native resolver checks uniqueness across the page and its frames. Recheck the selected
// asset here before rebuilding headers for the new URL. Keep raw parameter order and values.
function signedManifest(raw: string) {
  if (raw.length > 2048 || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/(?:[a-z0-9_-]+\/)+[a-z0-9_.-]+\.(?:m3u8|mpd)\?[^<>\s]+$/i.test(raw)) return null;
  const at = raw.indexOf('?');
  let token = '', expires = 0;
  const path = raw.slice(0, at).replace(/\/(token|signature)\/([a-z0-9_~-]{16,512})(?=\/[^/]+\/)/i,
    (_, label, value) => { token = value; return '/' + label + '/<signature>'; });
  const fields: string[] = [];
  for (const field of raw.slice(at + 1).split('&')) {
    const exp = /^(exp|expires)=(\d{10})$/i.exec(field);
    const sig = /^(signature|sig|token)=([a-z0-9_~-]{16,512}={0,2})$/i.exec(field);
    if (exp) {
      if (expires) return null;
      expires = Number(exp[2]);
      fields.push(exp[1] + '=<value>');
    } else if (sig) {
      if (token) return null;
      token = sig[2];
      fields.push(sig[1] + '=<value>');
    } else fields.push(field);
  }
  return token && expires ? { key: path + '?' + fields.join('&'), expires, token } : null;
}

function sameSelection(original: string, fresh: string): boolean {
  const before = original.split('#', 1)[0], after = fresh.split('#', 1)[0];
  if (before === after) return true;
  const a = signedManifest(before), b = signedManifest(after);
  return !!a && !!b && a.key === b.key && b.expires > a.expires && b.token !== a.token;
}

// A resolved iframe may correct the request context, but cannot add another
// origin to the header builder or send a frame path to a different site.
function resolvedReferer(hint: string | undefined, url: string, frame: string): string | undefined {
  if (!hint || hint.length > 2048 || /[\\\s#]/.test(hint)) return;
  try {
    const source = new URL(hint);
    const target = new URL(url);
    if (source.protocol !== 'https:' || source.username || source.password) return;
    if (source.origin === target.origin) return source.href !== target.href.split('#')[0] ? source.href : undefined;
    if (target.protocol === 'https:' && source.origin === new URL(frame).origin) return source.origin + '/';
  } catch { return; }
}

export async function probeStreamWithAgents(
  deps: StreamProbeDeps,
  t: { url: string; pageUrl: string; referer?: string | null; noReferer?: boolean; isPrivate: boolean; session?: string | null; userAgents: string[]; settingsUa: string; allowLan?: boolean },
  /** True once the caller no longer wants the answer: no further request is made. */
  isStale: () => boolean = () => false,
  /** True once another page replaced the one the stream came from: the attempt under way finishes and nothing more is tried. */
  pageLeft: () => boolean = () => false,
): Promise<StreamProbeOutcome | null> {
  const agents = t.userAgents.slice(0, t.isPrivate ? 1 : MAX_STREAM_UAS);
  const base = { pageUrl: t.pageUrl, isPrivate: t.isPrivate, ...(t.session ? { session: t.session } : {}), ...(t.noReferer ? { noReferer: true } : {}) };
  const stopped = () => isStale() || pageLeft();
  const probeWith = async (url: string, userAgent: string, stop: () => boolean, referer = t.referer): Promise<StreamProbeOutcome | null> => {
    if (stop()) return null;
    const headers = await deps.headersFor({ url, userAgent, ...base, referer }, stop);
    if (!headers || stop()) return null;
    // A local-network link the user already approved must be approved again for every probe, or the engine refuses it.
    return { res: await deps.probeStream(url, { headers, ...(t.allowLan ? { allowLan: true } : {}) }), url, userAgent, referer };
  };
  let last: StreamProbeOutcome | null = null;
  for (const ua of agents.length ? agents : [t.settingsUa]) {
    // The first attempt is the one that was asked for, so it goes ahead even if the page has just been replaced.
    const next = await probeWith(t.url, ua, last ? stopped : isStale);
    if (isStale()) return null;
    if (!next) return last;
    last = next;
    if (last.res.ok || !isRefused(last.res)) return last;
  }
  const failed = last as StreamProbeOutcome;
  // Every candidate was refused. One page read, with the one UA the app can name for sure.
  // The referer is the player frame, or only its origin when the playlist is on another site; then the native read
  // goes to the tab's page (passed as `referer`) and its iframes instead of the origin's home page.
  // A typed playlist has no page behind it: the tab's page is an unrelated earlier one, so there is nothing to read.
  if (t.noReferer || t.isPrivate || pageLeft()) return failed;
  const frameUrl = t.referer || t.pageUrl;
  const ua = t.settingsUa || agents[agents.length - 1] || '';
  if (!frameUrl || !ua) return failed;
  const cookie = await deps.cookieFor(frameUrl);
  if (isStale()) return null;
  if (pageLeft()) return failed;
  const fresh = await deps.resolveFreshStreamLink(frameUrl, t.url, ua, { cookie: cookie || null, referer: frameUrl === t.pageUrl ? null : t.pageUrl });
  if (isStale()) return null;
  if (!fresh.ok || !sameSelection(t.url, fresh.url)) return failed;
  const second = await probeWith(fresh.url, fresh.userAgent || ua, stopped, resolvedReferer(fresh.referer, fresh.url, frameUrl));
  if (isStale()) return null;
  if (!second) return failed;
  // The new result belongs to the same selection, even if the playlist now fails during parsing.
  return second;
}
