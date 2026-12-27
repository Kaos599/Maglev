import { Platform, requireOptionalNativeModule } from 'expo-modules-core';

// Thin access to Android's CookieManager (the WebView cookie jar) for the Cloudflare site checks.
// Native side: MaglevEngineModule.kt getCookies / clearCookies.

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

/** Cookies the WebView jar holds for `url` as "a=1; b=2", or '' (also when the native module is missing). */
export async function getCookies(url: string): Promise<string> {
  try {
    if (typeof Native?.getCookies !== 'function') return '';
    return (await Native.getCookies(url)) ?? '';
  } catch {
    return '';
  }
}

/** Cookies of the WebView jar with the scope a browser keeps to: see `DownloadOptions.headers.Cookies`. */
export type JarCookies = {
  /** What the jar sends to the first address, as one header. */
  cookie: string;
  cookies: { host: string; cookie: string; hostOnly: boolean; path: string; secure: boolean }[];
  /** With a `session` only: that private session is over, so there is nothing to read. */
  closed?: boolean;
  /** With a `session` only: it may be open, but its jar could not be read. */
  unreadable?: boolean;
};

/**
 * The jar's cookies for a download's addresses, each with its scope. Null when this WebView can't tell the scope (then
 * `getCookies` is all there is). Empty while a private session may have used the jar.
 * `page`: also ask for the hosts the browser loaded media from on that page, for the pieces of a stream found there.
 * `session`: what the view named beside `private`. Only that private session's jar is read, and the answer is never null,
 * because `getCookies` reads the normal jar.
 */
export async function getDownloadCookies(urls: string[], page: string | undefined, session: string): Promise<JarCookies>;
export async function getDownloadCookies(urls: string[], page?: string, session?: string): Promise<JarCookies | null>;
export async function getDownloadCookies(urls: string[], page?: string, session?: string): Promise<JarCookies | null> {
  const none = session ? { cookie: '', cookies: [], unreadable: true } : null;
  try {
    if (typeof Native?.getDownloadCookies !== 'function') return none;
    return (await Native.getDownloadCookies(urls, page ?? null, session ?? null)) ?? none;
  } catch {
    return none;
  }
}

/**
 * The in-app browser's sign-in for a pasted or shared file link: its cookies for that exact URL and the browser's user
 * agent. Empty when there is none or the link is not http(s). `private` alone: private browsing holds the sign-in back, and
 * everything asked for this link must then go without it.
 */
export async function getLinkHeaders(url: string): Promise<{ Cookie?: string; 'User-Agent'?: string; private?: boolean }> {
  try {
    if (typeof Native?.getLinkHeaders !== 'function') return {};
    return (await Native.getLinkHeaders(url)) ?? {};
  } catch {
    return {};
  }
}

/** Browser privacy at this instant; unknown never establishes a regular session. */
export async function getLinkPrivacyStatus(): Promise<'regular' | 'private' | 'unknown'> {
  try {
    if (typeof Native?.getLinkPrivacyStatus !== 'function') return 'unknown';
    const status = await Native.getLinkPrivacyStatus();
    return status === 'regular' || status === 'private' ? status : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Expires all cookies the normal jar holds for each URL. Returns how many were removed. */
export async function clearCookies(urls: string[]): Promise<number> {
  try {
    if (typeof Native?.clearCookies !== 'function' || urls.length === 0) return 0;
    return Number((await Native.clearCookies(urls, null)) ?? 0);
  } catch {
    return 0;
  }
}

/**
 * True when the jar still holds a cookie for `url`, or can't say. With a `session` the jar of that private session is asked and
 * no other; once it is over nothing of it is left.
 */
export async function cookiesLeft(url: string, session?: string): Promise<boolean> {
  try {
    if (!session) return (await Native.getCookies(url)) !== '';
    const jar: JarCookies = await Native.getDownloadCookies([url], null, session);
    return jar.closed !== true && (jar.unreadable === true || jar.cookie !== '');
  } catch {
    return true;
  }
}

/** `closed`: that private session is over. `unreadable`: its jar could not be reached. Either way nothing was cleared. */
export type ClearedCookies = { removed: number; closed?: boolean; unreadable?: boolean };

/** The same in the jar of one private session (what the view named beside `private`), and in no other jar. */
export async function clearPrivateCookies(urls: string[], session: string): Promise<ClearedCookies> {
  const failed = { removed: 0, unreadable: true };
  try {
    if (typeof Native?.clearCookies !== 'function') return failed;
    return (await Native.clearCookies(urls, session)) ?? failed;
  } catch {
    return failed;
  }
}
