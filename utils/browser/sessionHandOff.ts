/**
 * A download a site stopped (a check for a person, a sign-in, a page in place of the file) goes on with the session the
 * site gives you in Maglev's browser (`specs/link-downloads/PassedCheck.tla`). Maglev answers no check and signs in
 * nowhere: this only decides which page to open, and when the engine is told that the browser's session changed.
 * Pure: the browser, the cookie reader and the engine are passed in, so scripts run it without React.
 */
import type { DownloadSnapshot } from 'maglev-engine';
import { originOf, type HeaderMap } from '../../components/browser/downloadHeaders.ts';
import { sameSite } from './popups.ts';

/** What the page is opened for. It picks the words of the strip over the page, nothing else. */
export type SessionWhy = 'check' | 'signin' | 'page';

type Waiting = Pick<DownloadSnapshot, 'state' | 'sessionWait' | 'debridJobId'>;

/** True while the engine takes a try with the browser's session for this download. */
export function sessionOpen(d: Waiting): boolean {
  return d.state === 'needs_link' && d.sessionWait === 'open' && !d.debridJobId;
}

/** True once the site said no to every try: a new link helps, or its page opened again, which allows one more. */
export function sessionOver(d: Waiting): boolean {
  return d.state === 'needs_link' && d.sessionWait === 'over' && !d.debridJobId;
}

export function sessionWhy(d: Pick<DownloadSnapshot, 'error'>): SessionWhy {
  if (d.error?.code === 'SITE_CHECK') return 'check';
  return d.error?.code === 'AUTH_REQUIRED' ? 'signin' : 'page';
}

/**
 * The page the download came from or, with none, the front page of its link's site. A check is on the link's own site, so
 * the page of another site has none to do. Null when there is no web address.
 */
export function sessionPage(d: Pick<DownloadSnapshot, 'pageUrl' | 'urlDisplay' | 'error'>): string | null {
  const origin = originOf(d.urlDisplay);
  const elsewhere = d.error?.code === 'SITE_CHECK' && !!origin && !!d.pageUrl && !sameSite(d.pageUrl, origin);
  if (d.pageUrl && !elsewhere && /^https?:\/\//i.test(d.pageUrl)) return d.pageUrl;
  return origin ? `${origin}/` : null;
}

/**
 * What "Find it on the page" opens after the site's last no: the page that has the file, and what it is opened for. A check
 * is not on the page of another site, so that one is opened to find the file only. Null when there is no web address.
 */
export function findPage(d: Pick<DownloadSnapshot, 'pageUrl' | 'urlDisplay' | 'error'>): { url: string; why: SessionWhy } | null {
  const own = sessionPage(d);
  const url = d.pageUrl && /^https?:\/\//i.test(d.pageUrl) ? d.pageUrl : own;
  return url ? { url, why: url === own ? sessionWhy(d) : 'page' } : null;
}

/**
 * What makes two sessions the same: the cookies with their scope and the user agent, never the referer or the origin.
 * Compared as a set, because the browser may hand the same cookies over in another order. It only saves a call: which of
 * these cookies the link's site really gets, and so whether it is asked, the engine decides.
 */
export function sessionKey(h: HeaderMap): string {
  const pairs = (cookie: string) => cookie.split(';').map((p) => p.trim()).filter(Boolean).sort();
  const jar = (h.Cookies ?? []).flatMap((c) => pairs(c.cookie).map((p) => JSON.stringify([c.host, c.path ?? '/', c.hostOnly === true, c.secure === true, p])));
  return JSON.stringify([pairs(h.Cookie ?? ''), [...new Set(jar)].sort(), h['User-Agent'] ?? '']);
}

export interface SessionStep {
  /** A try is on its way to the engine. */
  busy: boolean;
  /** The session last sent in this hand-off. */
  lastSent: string | null;
  /** The browser's session now, or null when it hasn't been read yet. */
  key: string | null;
  tabPrivate: boolean;
  state: DownloadSnapshot['state'];
  sessionWait: DownloadSnapshot['sessionWait'];
  /** The page was opened again after the site's last no, and that one more try isn't used yet. */
  more?: boolean;
}

/** The answers the engine counts as the site's no (`is_a_no` in driver/session.rs), without the plain statuses. */
export const SITE_SAID_NO: ReadonlySet<string> = new Set([
  'SITE_CHECK', 'AUTH_REQUIRED', 'LINK_REFUSED', 'NOT_A_FILE', 'PAGE_INSTEAD', 'FILE_CHANGED', 'IS_STREAM',
  'STREAM_PROTECTED', 'STREAM_LIVE', 'STREAM_UNSUPPORTED', 'LOCAL_REDIRECT',
  'SHARE_PRIVATE', 'SHARE_NOT_A_FILE', 'SHARE_FOLDER', 'SHARE_GONE', 'SHARE_CHANGED',
]);

type Answer = { ok: boolean; code?: string; httpStatus?: number | null };

/** The site's own no to a session. After anything else (no network, a busy server) the same one can be tried again. */
export function saidNo({ code, httpStatus: n }: Pick<Answer, 'code' | 'httpStatus'>): boolean {
  if (code === 'HTTP_STATUS') return n != null && n !== 408 && n !== 429 && !(n >= 500 && n <= 599);
  return SITE_SAID_NO.has(code ?? '');
}

/**
 * What to do about the session: `ask` the engine once, `wait` for the next page load, look again `later` (when the
 * running try ends), or `stop` (a private tab, or a download that takes no more tries).
 */
export function nextStep(s: SessionStep): 'ask' | 'wait' | 'later' | 'stop' {
  const taken = s.sessionWait === 'open' || (s.sessionWait === 'over' && s.more === true);
  if (s.tabPrivate || s.state !== 'needs_link' || !taken) return 'stop';
  if (s.busy) return 'later';
  return s.key !== null && s.key === s.lastSent ? 'wait' : 'ask';
}

export interface SessionView {
  state: DownloadSnapshot['state'];
  sessionWait: DownloadSnapshot['sessionWait'];
  tabPrivate: boolean;
  /** See `SessionStep.more`. */
  more?: boolean;
}

export interface SessionHandOffDeps {
  /** The download and the tab now, or null while the download isn't known yet. */
  view: () => SessionView | null;
  /** The headers for the download's own link, from this tab. Null when they can't be read. */
  readHeaders: () => Promise<HeaderMap | null>;
  /** One try. The engine counts it and answers `INVALID_STATE` when it asked nothing. */
  ask: (headers: HeaderMap) => Promise<Answer>;
  /** The engine took the session and the download goes on. */
  onTaken: () => void;
  /** The site said no to a session. */
  onNo?: () => void;
}

/**
 * One open page of one download. `looked()` after each finished load in its tab, with the page's own id: a page that says
 * so again, because its title changed, gets no second look. A session that differs from the last one
 * sent is sent once. Never two at a time: loads during a try are one more look when it ends. When the site never answered,
 * the same session is sent again at the next load. It never starts by itself.
 */
export function createSessionHandOff(deps: SessionHandOffDeps): { looked: (page?: string) => void; known: () => void; close: () => void } {
  let busy = false;
  let again = false;
  let closed = false;
  let early = false;
  let lastSent: string | null = null;
  let lastPage: string | undefined;

  const step = (key: string | null, running: boolean) => {
    const v = deps.view();
    return v ? nextStep({ ...v, busy: running, lastSent, key }) : 'stop';
  };

  const run = async () => {
    busy = true;
    let answered = true;
    try {
      do {
        again = false;
        if (step(null, false) !== 'ask') return;
        const headers = await deps.readHeaders();
        if (closed) return;
        if (!headers) continue;
        const key = sessionKey(headers);
        // Asked after the cookies are read: the download may have moved on meanwhile.
        const next = step(key, false);
        if (next === 'stop') return;
        if (next === 'wait') continue;
        lastSent = key;
        const res: Answer = await deps.ask(headers).catch(() => ({ ok: false }));
        if (closed) return;
        answered = saidNo(res);
        if (res.ok) {
          closed = true;
          deps.onTaken();
          return;
        }
        if (answered) deps.onNo?.();
      } while (again);
    } finally {
      if (!answered) lastSent = null;
      busy = false;
    }
  };

  const looked = (page?: string) => {
    if (closed || (page && page === lastPage)) return;
    if (page) lastPage = page;
    if (!deps.view()) {
      early = true;
      return;
    }
    const next = step(null, busy);
    if (next === 'later') again = true;
    else if (next === 'ask') void run().catch(() => undefined);
  };

  return {
    looked,
    /** The list has the download now: a page that finished loading before that is looked at once. */
    known: () => {
      if (!early || !deps.view()) return;
      early = false;
      looked();
    },
    close: () => {
      closed = true;
    },
  };
}
