/**
 * The headers a found file or stream is downloaded with. Pure (the cookie reader is passed in), so scripts run it
 * without React or native modules.
 */
import { hostOf } from '../../utils/browserUrl.ts';

export interface HeaderTarget {
  url: string;
  pageUrl: string;
  userAgent: string;
  referer?: string | null;
  /** The browser's own request carried no Referer (a typed address): send none, so a hotlink check sees what it saw. */
  noReferer?: boolean;
  /** From a private tab: the normal session never goes with it. Required, so a new kind of save has to say which it is. */
  isPrivate: boolean;
  /**
   * The private session its page belonged to. Its own cookies go along while that session is open. Without one, or once it
   * closed, a private request goes without any.
   */
  session?: string | null;
}

/** Cookies for a host, and where a browser would send them. See `DownloadOptions.headers.Cookies`. */
export interface HostCookie {
  host: string;
  cookie: string;
  /** Only that host. False: every host below it too, because the site set the cookie for the whole domain. */
  hostOnly?: boolean;
  /** Only addresses at or below this path. */
  path?: string;
  /** Never over plain http. */
  secure?: boolean;
}

export interface HeaderMap {
  Cookie?: string;
  Cookies?: HostCookie[];
  Referer?: string;
  Origin?: string;
  /** The page's origin for a direct file: never sent first, only on the engine's one retry after a refusal. */
  RetryOrigin?: string;
  'User-Agent'?: string;
}

/** "https://host" for a page link, or '' when it has none. */
export function originOf(url: string): string {
  const m = /^(https?:\/\/(?:[^/?#@]*@)?(?:\[[^\]]+\]|[^/?#]+))/i.exec((url ?? '').trim());
  return m ? m[1].replace(/\/\/[^/@]*@/, '//') : '';
}

/** True when two URLs refer to the same resource (ignoring any `#fragment`). */
function isSameLink(a: string, b: string): boolean {
  return a.trim().split('#')[0] === b.trim().split('#')[0];
}

type CookieReader = (url: string) => Promise<string | null | undefined>;
/**
 * The browser's cookies for some addresses, each with its scope, and the plain header of the first address. Null: this
 * WebView can't tell. `page` adds the hosts the browser loaded media from while it showed that page. `session` reads the jar
 * of that private session instead.
 */
export type JarReader = (urls: string[], page?: string, session?: string) => Promise<{ cookie: string; cookies: HostCookie[] } | null | undefined>;
/** `also`: more addresses whose cookies go along, each to its own host only. */
type HeaderOptions = { stream?: boolean; isStale?: () => boolean; jarFor?: JarReader; also?: readonly (string | undefined)[] };

/**
 * Headers that make the download look like the request the WebView actually sent: the cookies, the referer and the
 * user agent. `Cookie` is the target link's own cookie; `Cookies` holds the WebView jar's cookies (link, request referer,
 * and outer page) with the scope each was set for, and the engine sends each host its own on every request.
 *
 * Without `jarFor`'s answer the scope of a cookie is unknown, so it gets the narrowest one: the host that was asked, and
 * https only when it came from an https address.
 *
 * `Origin` is left out unless `stream` is set. A browser does not send it on a plain media or file request, and a
 * server that sees it there may refuse the request as a cross-site fetch. A stream's playlist, key and segment
 * requests are script fetches in the page's own player, which always send it, and some hosts check it. A direct file
 * hands the same value over as `RetryOrigin` instead: the engine keeps it off the first request and sends it once
 * when the server refuses with 400, 401 or 403, so a host that insists on Origin still serves the file.
 */
export function buildDownloadHeaders(t: HeaderTarget, cookieFor: CookieReader, opts?: Omit<HeaderOptions, 'isStale'> & { isStale?: never }): Promise<HeaderMap>;
export function buildDownloadHeaders(t: HeaderTarget, cookieFor: CookieReader, opts: HeaderOptions): Promise<HeaderMap | null>;
export async function buildDownloadHeaders(
  t: HeaderTarget,
  cookieFor: CookieReader,
  opts: HeaderOptions = {},
): Promise<HeaderMap | null> {
  if (opts.isStale?.()) return null;
  const headers: HeaderMap = {};
  // Include the request's own referer host (for example an embedded player iframe) alongside url and pageUrl.
  const asked = [t.url, t.referer, t.pageUrl].concat(opts.also ?? []).filter((u): u is string => !!u);
  // A stream's pieces and keys can lie on hosts its playlist's address says nothing about.
  const page = opts.stream ? t.pageUrl : undefined;
  // Something private never falls through to `cookieFor`: that is the normal session's.
  const jar = t.isPrivate
    ? ((t.session ? await opts.jarFor?.(asked, page, t.session) : null) ?? { cookie: '', cookies: [] })
    : await opts.jarFor?.(asked, page);
  if (opts.isStale?.()) return null;
  const cookie = jar ? jar.cookie : await cookieFor(t.url);
  if (opts.isStale?.()) return null;
  if (cookie) headers.Cookie = cookie;
  const cookies: HostCookie[] = jar ? jar.cookies : [];
  const seen = new Set<string>();
  for (const u of jar ? [] : asked) {
    const host = hostOf(u);
    if (!host || seen.has(host)) continue;
    seen.add(host);
    const c = u === t.url ? cookie : await cookieFor(u);
    if (opts.isStale?.()) return null;
    if (c) cookies.push({ host, cookie: c, hostOnly: true, secure: /^https:/i.test(u.trim()) });
  }
  if (cookies.length) headers.Cookies = cookies;
  // Cross-origin iframe players send the iframe's own Referer/Origin, never the outer page's.
  // A direct link opened in its own tab has pageUrl (and WebView's referer) equal to url itself;
  // never send a file as its own Referer, since anti-hotlink servers redirect self-referers to an HTML page.
  const candidate = t.referer && !isSameLink(t.url, t.referer) ? t.referer : t.pageUrl;
  const referer = !t.noReferer && candidate && !isSameLink(t.url, candidate) ? candidate : '';
  if (referer) {
    headers.Referer = referer;
    const origin = originOf(referer);
    if (origin) {
      if (opts.stream) headers.Origin = origin;
      else headers.RetryOrigin = origin;
    }
  }
  if (t.userAgent) headers['User-Agent'] = t.userAgent;
  return headers;
}
