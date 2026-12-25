/**
 * A download a site stopped (a check for a person, a sign-in, a page in place of the file) goes on with the session the
 * site gives you in Maglev's browser (`specs/link-downloads/PassedCheck.tla`). Maglev answers no check and signs in
 * nowhere: this only decides which page to open, and when the engine is told that the browser's session changed.
 * Pure: the browser, the cookie reader and the engine are passed in, so scripts run it without React.
 */
import type { DownloadSnapshot } from 'maglev-engine';
import { originOf, type HeaderMap } from '../../components/browser/downloadHeaders.ts';
import { sameSite } from './popups.ts';

/**
 * What the page is opened for: a check, a sign-in, a web page that came in place of the file (often the sign-in), a plain
 * refusal, or only to find the file on it. It picks the words of the strip and what the tab lets through (`opensUp`).
 */
export type SessionWhy = 'check' | 'signin' | 'page' | 'refused' | 'find';

/**
 * True where a check or a sign-in may run: the tab then allows ads, cookies of other sites and a window opened on a tap. A
 * plain refusal, a page opened to find the file and anything else keep your own settings.
 */
export function opensUp(why: string | undefined): boolean {
  return why === 'check' || why === 'signin' || why === 'page';
}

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
  if (d.error?.code === 'AUTH_REQUIRED') return 'signin';
  return d.error?.code === 'PAGE_INSTEAD' ? 'page' : 'refused';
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
  return url ? { url, why: url === own ? sessionWhy(d) : 'find' } : null;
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
  /** You tapped Try the download again: neither a changed session nor a try that is left is needed. */
  tapped?: boolean;
}

/** The answers the engine counts as the site's no (`is_a_no` in driver/session.rs), without the plain statuses. */
export const SITE_SAID_NO: ReadonlySet<string> = new Set([
  'SITE_CHECK', 'AUTH_REQUIRED', 'LINK_REFUSED', 'NOT_A_FILE', 'PAGE_INSTEAD', 'FILE_CHANGED', 'ADD_AGAIN', 'IS_STREAM',
  'STREAM_PROTECTED', 'STREAM_LIVE', 'STREAM_UNSUPPORTED',
  'SHARE_PRIVATE', 'SHARE_NOT_A_FILE', 'SHARE_FOLDER', 'SHARE_GONE', 'SHARE_CHANGED',
]);

type Answer = { ok: boolean; code?: string; httpStatus?: number | null; retryAfterSecs?: number; debugMessage?: string };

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
  const taken = s.sessionWait === 'open' || (s.sessionWait === 'over' && (s.more === true || s.tapped === true));
  if (s.tabPrivate || s.state !== 'needs_link' || !taken) return 'stop';
  if (s.busy) return 'later';
  return !s.tapped && s.key !== null && s.key === s.lastSent ? 'wait' : 'ask';
}

export interface SessionView {
  state: DownloadSnapshot['state'];
  sessionWait: DownloadSnapshot['sessionWait'];
  tabPrivate: boolean;
  /** See `SessionStep.more`. */
  more?: boolean;
}

/** The tries on their way to the engine, by download. One goes on when you leave the page it came from. */
const onTheWay = new Map<string, Promise<void>>();

/** Sends a try, and notes until its answer that this download has one. */
export function sendAsk<T>(download: string, send: () => Promise<T>): Promise<T> {
  const sent = send();
  const over = () => {
    if (onTheWay.get(download) === ended) onTheWay.delete(download);
  };
  const ended: Promise<void> = sent.then(over, over);
  onTheWay.set(download, ended);
  return sent;
}

/** Resolves once no try of this download is on its way: the engine takes one at a time and refuses another meanwhile. */
export function askEnded(download: string): Promise<void> {
  return onTheWay.get(download) ?? Promise.resolve();
}

/**
 * What came of a tap on Try the download again: it is on its way, the site said no, the site is left alone for `wait` more
 * seconds, or something else came (`failed` is the code, `message` the engine's words). The file itself is `onTaken`. Null:
 * the wait it named is over.
 */
export type TapStep = 'asking' | 'no' | { wait: number } | { failed: string | undefined; message?: string } | null;

export interface SessionHandOffDeps {
  /** The download and the tab now, or null while the download isn't known yet. */
  view: () => SessionView | null;
  /** Resolves when no earlier try of this download is on its way, also one from before the page was opened again. */
  ready?: () => Promise<void> | undefined;
  /** The headers for the download's own link, from this tab. Null when they can't be read. */
  readHeaders: () => Promise<HeaderMap | null>;
  /** One try. The engine counts it and answers `INVALID_STATE` when it asked nothing. */
  ask: (headers: HeaderMap, tapped: boolean) => Promise<Answer>;
  /** The engine took the session and the download goes on. */
  onTaken: () => void;
  /** The site said no to a session that was asked by itself. */
  onNo?: () => void;
  /** See `TapStep`. */
  onTap?: (step: TapStep) => void;
  /** Runs `fn` once after `ms`. Returns what cancels it. */
  later?: (ms: number, fn: () => void) => () => void;
}

/**
 * Why the session is looked at: something happened on a page already looked at (`same`), a page finished loading, or the time
 * of a busy site is over (`late`).
 */
type Look = 'none' | 'same' | 'late' | 'page';
const LOOKS: readonly Look[] = ['none', 'same', 'late', 'page'];

/**
 * One open page of one download. `looked()` after each finished load in its tab, with the page's own id. A page that says so
 * again, because its title or its #fragment changed, is asked for only when its session changed. A session that differs from
 * the last one sent is sent once. Never two at a time: loads during a try are one more look when it ends. When the site never
 * answered, the same session is sent again at the next load, and once by itself when a busy site's time is over.
 *
 * `tap()` is Try the download again: one try with the session of now, whatever was sent before. Taps until its answer are the
 * same one.
 */
export function createSessionHandOff(deps: SessionHandOffDeps): { looked: (page?: string) => void; tap: () => void; known: () => void; close: () => void } {
  let busy = false;
  let closed = false;
  let early = false;
  let look: Look = 'none';
  let tap: 'no' | 'want' | 'sent' = 'no';
  let lastSent: string | null = null;
  let lastRead: string | null = null;
  let lastPage: string | undefined;
  let cancelLate: (() => void) | null = null;
  let cancelWords: (() => void) | null = null;

  const step = (key: string | null, tapped: boolean) => {
    const v = deps.view();
    return v ? nextStep({ ...v, busy: false, lastSent, key, tapped }) : 'stop';
  };

  const dropLate = () => {
    cancelLate?.();
    cancelLate = null;
  };

  const lookLater = (secs: number) => {
    dropLate();
    cancelLate = deps.later?.(secs * 1000, () => {
      cancelLate = null;
      want('late');
    }) ?? null;
  };

  const dropWords = () => {
    cancelWords?.();
    cancelWords = null;
  };

  /** Reads the session and asks once, or not at all. The answer, or null when nothing was asked. */
  const once = async (tapped: boolean, why: Look): Promise<Answer | null> => {
    if (step(null, tapped) !== 'ask') return null;
    await deps.ready?.();
    if (closed || step(null, tapped) !== 'ask') return null;
    const headers = await deps.readHeaders().catch(() => null);
    if (closed || !headers) return null;
    const key = sessionKey(headers);
    const same = key === lastRead;
    if (!tapped) lastRead = key;
    if (why === 'same' && same) return null;
    // Asked after the cookies are read: the download may have moved on meanwhile.
    if (step(key, tapped) !== 'ask') return null;
    lastSent = key;
    return deps.ask(headers, tapped).catch(() => ({ ok: false }));
  };

  const run = async () => {
    busy = true;
    let answered = true;
    try {
      while (!closed && (tap === 'want' || look !== 'none')) {
        const tapped = tap === 'want';
        const why = tapped ? 'none' : look;
        if (tapped) tap = 'sent';
        else look = 'none';
        const res = await once(tapped, why);
        if (closed) return;
        if (res?.ok) {
          close();
          deps.onTaken();
          return;
        }
        if (res) answered = saidNo(res);
        const wait = res && !answered ? res.retryAfterSecs : undefined;
        if (tapped) {
          tap = 'no';
          // Nothing asked because the download moved on: what it says now is the answer.
          const code = !res && step(null, true) !== 'ask' ? 'INVALID_STATE' : res?.code;
          deps.onTap?.(res && answered ? 'no' : wait ? { wait } : { failed: code, message: res?.debugMessage });
          if (wait) {
            cancelWords = deps.later?.(wait * 1000, () => {
              cancelWords = null;
              deps.onTap?.(null);
            }) ?? null;
          }
        } else if (res && answered) {
          dropWords();
          deps.onNo?.();
        }
        // The one look after the wait asks for no other.
        else if (wait && why !== 'late') lookLater(wait);
      }
    } finally {
      if (!answered) lastSent = null;
      busy = false;
    }
  };

  const start = () => {
    if (!busy) void run().catch(() => undefined);
  };

  const want = (next: Look) => {
    if (closed) return;
    if (LOOKS.indexOf(next) > LOOKS.indexOf(look)) look = next;
    start();
  };

  const close = () => {
    closed = true;
    dropLate();
    dropWords();
  };

  return {
    looked: (page) => {
      if (closed) return;
      const same = page !== undefined && page === lastPage;
      if (page) lastPage = page;
      if (deps.view()) want(same ? 'same' : 'page');
      else early = true;
    },
    tap: () => {
      if (closed || tap !== 'no' || step(null, true) !== 'ask') return;
      tap = 'want';
      dropWords();
      deps.onTap?.('asking');
      start();
    },
    /** The list has the download now: a page that finished loading before that is looked at once. */
    known: () => {
      if (!early || !deps.view()) return;
      early = false;
      want('page');
    },
    close,
  };
}
