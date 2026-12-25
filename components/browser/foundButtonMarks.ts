/**
 * What the Found button remembers, for every tab and browser screen (specs/found-button): which failures nobody has
 * opened the list on, which checks are still up, and the page each download was started from. In memory only.
 */
import type { DownloadSnapshot } from 'maglev-engine';
import { endChecks, foundPageKey, foundPhase, hearDownloads, newMarks, nextCheckEnd, openFound, type FoundMarks } from '../../utils/browser/foundButton';
import { getBrowserPrefs } from '../../utils/prefs/browser';

let marks = newMarks(Date.now());
/**
 * Download id to page. The engine keeps the page of a download too, but without a query that looks like a secret, and
 * none at all for a private tab.
 */
const startedFrom = new Map<string, string>();
/** Download id to the page the engine saved, as last heard. */
let savedPages: ReadonlyMap<string, string | null> = new Map();
/** Counts the private sessions, so a download still being added when one ends is not noted in the next. */
let privateSession = 1;
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  version++;
  listeners.forEach((l) => l());
}

function keep(next: FoundMarks): void {
  if (next === marks) return;
  marks = next;
  if (timer) clearTimeout(timer);
  timer = null;
  const end = nextCheckEnd(marks);
  if (end !== null) timer = setTimeout(() => keep(endChecks(marks, end)), Math.max(0, end - Date.now()));
  changed();
}

export const foundMarks = (): FoundMarks => marks;
export const foundMarksVersion = (): number => version;
export function subscribeFoundMarks(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The downloads as they are now, with those hidden while their removal can be undone. */
export function hear(downloads: readonly DownloadSnapshot[]): void {
  const pages = new Map(downloads.map((d) => [d.id, foundPageKey(d.pageUrl)]));
  const moved = downloads.some((d) => savedPages.get(d.id) !== pages.get(d.id));
  savedPages = pages;
  const before = marks;
  const next = hearDownloads(before, downloads.map((d) => ({ id: d.id, phase: foundPhase(d), addedAt: d.addedAt })), Date.now());
  if (next !== before) for (const id of before.phases.keys()) if (!next.phases.has(id)) startedFrom.delete(id);
  if (next === before && moved) changed();
  else keep(next);
}

/** The private session a download is started in: null for a normal tab, 0 for one that is over. */
export type Visit = number | null;

/** Taken when the start begins: adding can take longer than the private session lasts. */
export const visitOf = (isPrivate: boolean): Visit => (isPrivate ? (getBrowserPrefs().privateBrowsing ? privateSession : 0) : null);

/** A download was started from a file of this page. Not kept once the private session it was started in is over. */
export function noteStarted(id: string, pageUrl: string | null | undefined, visit: Visit): void {
  const page = foundPageKey(pageUrl);
  if (!page || (visit !== null && visit !== privateSession)) return;
  startedFrom.set(id, page);
  changed();
}

/** The private session ended: no page is remembered. A download keeps the page the engine saved for it, if any. */
export function forgetStartedPages(): void {
  privateSession++;
  if (startedFrom.size === 0) return;
  startedFrom.clear();
  changed();
}

/** Was this download started from the page (a `foundPageKey`)? */
export const isFromPage = (id: string, page: string): boolean => startedFrom.get(id) === page || savedPages.get(id) === page;

/** The list of this page was opened, with these downloads on it. */
export function foundListOpened(pageUrl: string | null | undefined): void {
  const page = foundPageKey(pageUrl);
  if (page) keep(openFound(marks, (id) => isFromPage(id, page)));
}
