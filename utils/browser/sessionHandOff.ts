/**
 * A download a site stopped (a check for a person, a sign-in, a page in place of the file) goes on with the session the
 * site gives you in Maglev's browser (`specs/link-downloads/PassedCheck.tla`). Maglev answers no check and signs in
 * nowhere: this only decides which page to open, and when the engine is told that the browser's session changed.
 * Pure: the browser, the cookie reader and the engine are passed in, so scripts run it without React.
 */
import type { DownloadSnapshot } from 'maglev-engine';
import { originOf, type HeaderMap } from '../../components/browser/downloadHeaders.ts';

/** What the page is opened for. It picks the words of the strip over the page, nothing else. */
export type SessionWhy = 'check' | 'signin' | 'page';

type Waiting = Pick<DownloadSnapshot, 'state' | 'sessionWait' | 'debridJobId'>;

/** True while the engine takes a try with the browser's session for this download. */
export function sessionOpen(d: Waiting): boolean {
  return d.state === 'needs_link' && d.sessionWait === 'open' && !d.debridJobId;
}

/** True once the tries are used up: only a new link helps. */
export function sessionOver(d: Waiting): boolean {
  return d.state === 'needs_link' && d.sessionWait === 'over' && !d.debridJobId;
}

export function sessionWhy(d: Pick<DownloadSnapshot, 'error'>): SessionWhy {
  if (d.error?.code === 'SITE_CHECK') return 'check';
  return d.error?.code === 'AUTH_REQUIRED' ? 'signin' : 'page';
}

/** The page the download came from or, with none, the front page of its link's site. Null when neither is a web address. */
export function sessionPage(d: Pick<DownloadSnapshot, 'pageUrl' | 'urlDisplay'>): string | null {
  if (d.pageUrl && /^https?:\/\//i.test(d.pageUrl)) return d.pageUrl;
  const origin = originOf(d.urlDisplay);
  return origin ? `${origin}/` : null;
}

/**
 * What makes two sessions the same: the cookies with their scope and the user agent, never the referer or the origin.
 * Compared as a set, because the browser may hand the same cookies over in another order.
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
}

/**
 * What to do about the session: `ask` the engine once, `wait` for the next page load, look again `later` (when the
 * running try ends), or `stop` (a private tab, or a download that takes no more tries).
 */
export function nextStep(s: SessionStep): 'ask' | 'wait' | 'later' | 'stop' {
  if (s.tabPrivate || s.state !== 'needs_link' || s.sessionWait !== 'open') return 'stop';
  if (s.busy) return 'later';
  return s.key !== null && s.key === s.lastSent ? 'wait' : 'ask';
}

export interface SessionView {
  state: DownloadSnapshot['state'];
  sessionWait: DownloadSnapshot['sessionWait'];
  tabPrivate: boolean;
}

export interface SessionHandOffDeps {
  /** The download and the tab now, or null while the download isn't known yet. */
  view: () => SessionView | null;
  /** The headers for the download's own link, from this tab. Null when they can't be read. */
  readHeaders: () => Promise<HeaderMap | null>;
  /** One try. The engine counts it and answers `INVALID_STATE` when it asked nothing. */
  ask: (headers: HeaderMap) => Promise<{ ok: boolean; code?: string }>;
  /** The engine took the session and the download goes on. */
  onTaken: () => void;
}

/**
 * One open page of one download. `looked()` after each finished load in its tab: a session that differs from the last one
 * sent is sent once. Never two at a time: loads during a try are one more look when it ends. It never starts by itself.
 */
export function createSessionHandOff(deps: SessionHandOffDeps): { looked: () => void; known: () => void; close: () => void } {
  let busy = false;
  let again = false;
  let closed = false;
  let early = false;
  let lastSent: string | null = null;

  const step = (key: string | null, running: boolean) => {
    const v = deps.view();
    return v ? nextStep({ ...v, busy: running, lastSent, key }) : 'stop';
  };

  const run = async () => {
    busy = true;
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
        const res = await deps.ask(headers).catch(() => ({ ok: false }));
        if (closed) return;
        if (res.ok) {
          closed = true;
          deps.onTaken();
          return;
        }
      } while (again);
    } finally {
      busy = false;
    }
  };

  const looked = () => {
    if (closed) return;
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
