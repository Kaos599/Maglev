import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { getCookies, getDownloadCookies, type DownloadOptions, type DownloadSnapshot, type EngineResult } from 'maglev-engine';
import { getTab } from '../../utils/browser/tabs';
import { tabStore } from '../../utils/browser/tabStore';
import { getTabData } from '../../utils/browser/tabData';
import { askEnded, createSessionHandOff, sendAsk, type SessionWhy, type TapStep } from '../../utils/browser/sessionHandOff';
import { buildDownloadHeaders } from './downloadHeaders';
import { keepOwnSettings, sessionDownloadOf, sessionTabOf } from './useTabs';

/**
 * `waiting`: do what the site asks. `taken`: the engine took the session. `over`: the site said no to the last try.
 * `stopped`: the download ended another way (a web page after all, another file, or stopped again).
 */
export type SessionPhase = 'waiting' | 'taken' | 'over' | 'stopped';

export interface SessionPage {
  id: string;
  /** The open that started it. A second one for the same download is a new hand-off. */
  open: string;
  why: SessionWhy;
  phase: SessionPhase;
  name: string;
  /** Taken, but you or a rule keep it paused. */
  paused: boolean;
  /** What came of the last tap on Try the download again, until something else happens on the page. */
  tap: Exclude<TapStep, { failed: unknown }>;
  /** Grows with each answer to a tap, so the same words are said again. */
  answers: number;
}

const WHYS: readonly string[] = ['check', 'signin', 'page', 'refused', 'find'] satisfies SessionWhy[];

/** A tab that isn't surely a normal one counts as private: nothing is asked for it. */
function isPrivateTab(id: string): boolean {
  const st = tabStore.getState();
  return !st || getTab(st, id)?.private !== false || getTabData(id).page?.private === true;
}

/** Read at each change of the download in the list, and at a page load. */
function phaseOf(d: DownloadSnapshot, taken: boolean, more: boolean): SessionPhase {
  if (d.state === 'error') return 'stopped';
  if (d.state !== 'needs_link') return 'taken';
  // The session was taken and the site stopped it again, perhaps before the list ever showed it running. If the list was
  // only a moment behind, its next change says so.
  if (taken) return 'stopped';
  if (d.sessionWait === 'open' || (d.sessionWait === 'over' && more)) return 'waiting';
  return d.sessionWait === 'over' ? 'over' : 'stopped';
}

/**
 * The browser's side of "Open page" and "Sign in" (`specs/link-downloads/PassedCheck.tla`). It runs beside the hand-off
 * of useRelinkHandOff.ts, started by the same open of the browser, so a file you tap on the page can still be used.
 *
 * After each finished load in the page's own tab the browser's session for the download's link is read. When it
 * changed, the engine asks the same link once with it, and counts. The only timers are due when a busy site's time is
 * over: the one look, and the end of the words that name it. A tap on Try the download again (`tap`) is one try more. It ends, and closes its tab, when the
 * browser loses focus, another open replaces it or the tab is closed.
 */
export function useSessionHandOff(args: {
  open: string | undefined;
  /** The download's id, or null when this open is no such hand-off. */
  download: string | null;
  why: string | undefined;
  tabIds: string[];
  focused: boolean;
  closePage: (download: string) => void;
  refreshDownloadUrl: (id: string, url: string, options?: DownloadOptions) => Promise<EngineResult>;
  /** A tap the site gave no answer to: no network, a rule of yours, a full disk. `message` is the engine's words. */
  onTapFailed: (code: string | undefined, message: string | undefined) => void;
}): {
  page: SessionPage | null;
  /** A page finished loading in this tab (`doc` is its id, looked at once), or a download started in it. */
  looked: (tab: string, doc?: string) => void;
  /** Try the download again. */
  tap: () => void;
  end: () => void;
  downloadRef: MutableRefObject<DownloadSnapshot | null>;
  onDownload: (download: DownloadSnapshot | null) => void;
} {
  const { open, download: id, why, tabIds, focused, closePage, refreshDownloadUrl, onTapFailed } = args;
  const [page, setPage] = useState<SessionPage | null>(null);
  const downloadRef = useRef<DownloadSnapshot | null>(null);
  /** The hand-off now, for callbacks that must not close over a render. */
  const now = useRef<{
    id: string;
    ask: ReturnType<typeof createSessionHandOff>;
    taken: boolean;
    /** The page was opened again after the site's last no, which allows one more. Null until the download is known. */
    more: boolean | null;
    hadTab: boolean;
    /** The last page looked at. */
    doc?: string;
  } | null>(null);

  const end = useCallback(() => {
    const h = now.current;
    if (!h) return;
    now.current = null;
    downloadRef.current = null;
    h.ask.close();
    setPage(null);
    closePage(h.id);
  }, [closePage]);

  const begin = useCallback(
    (downloadId: string, openId: string): ReturnType<typeof createSessionHandOff> =>
      createSessionHandOff({
        view: () => {
          const d = downloadRef.current;
          const tab = sessionTabOf(downloadId);
          const st = tabStore.getState();
          if (!d || d.id !== downloadId || !tab || !st) return null;
          return { state: d.state, sessionWait: d.sessionWait, tabPrivate: isPrivateTab(tab), more: now.current?.more ?? d.sessionWait === 'over' };
        },
        ready: () => askEnded(downloadId),
        readHeaders: async () => {
          const d = downloadRef.current;
          const tab = sessionTabOf(downloadId);
          if (!d || !tab) return null;
          const page = getTabData(tab).page;
          // Cookies go by host and path, which is what the list shows of the link; its secret part stays in the engine.
          return buildDownloadHeaders(
            {
              url: d.urlDisplay,
              pageUrl: d.pageUrl ?? '',
              userAgent: page?.userAgent ?? '',
              isPrivate: isPrivateTab(tab),
            },
            getCookies,
            // The page the tab shows now can be on another host than both, where the sign-in ended.
            { stream: d.stream != null, jarFor: getDownloadCookies, also: [page?.url] },
          );
        },
        ask: (headers, tapped) =>
          sendAsk(downloadId, () => refreshDownloadUrl(downloadId, '', { session: true, sessionOpen: openId, ...(tapped ? { sessionTap: true } : {}), headers })),
        onTaken: () => {
          const h = now.current;
          if (h?.id !== downloadId) return;
          h.taken = true;
          setPage((p) => (p && p.id === downloadId ? { ...p, phase: 'taken' } : p));
        },
        // It ends what an earlier tap said. The one more try was it: the list may not change with it, so this says so.
        onNo: () => {
          const h = now.current;
          if (h?.id !== downloadId) return;
          const last = h.more === true;
          if (last) h.more = false;
          setPage((p) => (p && p.id === downloadId ? { ...p, phase: last ? 'over' : p.phase, tap: p.tap === 'asking' ? p.tap : null } : p));
        },
        onTap: (step) => {
          if (now.current?.id !== downloadId) return;
          const failed = step !== null && typeof step === 'object' && 'failed' in step;
          const tap = failed ? null : step;
          setPage((p) => (p && p.id === downloadId ? { ...p, tap, answers: p.answers + (tap && tap !== 'asking' ? 1 : 0) } : p));
          // The list says it when the download moved on meanwhile.
          if (failed && step.failed !== 'INVALID_STATE') onTapFailed(step.failed, step.message);
        },
        later: (ms, fn) => {
          const t = setTimeout(fn, ms);
          return () => clearTimeout(t);
        },
      }),
    [refreshDownloadUrl, onTapFailed],
  );

  const onDownload = useCallback(
    (d: DownloadSnapshot | null) => {
      const h = now.current;
      if (!h) return;
      if (!d || d.id !== h.id) return end();
      if (d.state !== 'needs_link') h.taken = true;
      h.more ??= d.sessionWait === 'over';
      const phase = phaseOf(d, h.taken, h.more);
      // After the last no a tap still asks. A refusal can also come half way through a sign-in, so what the page lets
      // through stays until the download no longer waits.
      if (phase === 'taken' || phase === 'stopped') {
        h.ask.close();
        keepOwnSettings(d.id);
      }
      const paused = d.state === 'paused';
      setPage((p) =>
        p && p.id === d.id && (p.phase !== phase || p.name !== d.name || p.paused !== paused) ? { ...p, phase, name: d.name, paused } : p,
      );
      h.ask.known();
    },
    [end],
  );

  useEffect(() => {
    if (typeof open !== 'string') return;
    // The same download opened again keeps its tab: the screen loads the page in it once more.
    const before = now.current;
    if (before && before.id === id) {
      before.ask.close();
      now.current = null;
    } else end();
    if (!id) return;
    downloadRef.current = null;
    now.current = { id, ask: begin(id, open), taken: false, more: null, hadTab: sessionTabOf(id) !== null };
    setPage({ id, open, why: WHYS.includes(why ?? '') ? (why as SessionWhy) : 'refused', phase: 'waiting', name: '', paused: false, tap: null, answers: 0 });
    // Only a new open changes the hand-off; its params arrive with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Closing the page's tab ends it.
  const tabKey = tabIds.join(' ');
  useEffect(() => {
    const h = now.current;
    if (!h) return;
    const tab = sessionTabOf(h.id);
    if (tab && tabIds.includes(tab)) h.hadTab = true;
    else if (h.hadTab) end();
    // tabKey stands for tabIds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabKey, end]);

  // So does leaving the browser for another screen, or the screen going away.
  const wasFocused = useRef(focused);
  useEffect(() => {
    if (wasFocused.current && !focused) end();
    wasFocused.current = focused;
  }, [focused, end]);
  useEffect(() => () => end(), [end]);

  const looked = useCallback((tab: string, doc?: string) => {
    const h = now.current;
    if (!h || sessionDownloadOf(tab) !== h.id || sessionTabOf(h.id) !== tab) return;
    if (doc && doc !== h.doc) {
      h.doc = doc;
      setPage((p) => (p?.tap && p.tap !== 'asking' ? { ...p, tap: null } : p));
    }
    h.ask.looked(doc);
    // Refused again with the same words, the list has no change to tell: the next page load does.
    const d = downloadRef.current;
    if (h.taken && d?.id === h.id) onDownload(d);
  }, [onDownload]);

  const tap = useCallback(() => now.current?.ask.tap(), []);

  return useMemo(() => ({ page, looked, tap, end, downloadRef, onDownload }), [page, looked, tap, end, onDownload]);
}
