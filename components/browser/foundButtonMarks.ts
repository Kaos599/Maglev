/**
 * What the Found button remembers, for every tab and browser screen (specs/found-button): which failures nobody has
 * opened the list on, which checks are still up, and the page each download was started from. In memory only.
 */
import type { DownloadSnapshot } from 'maglev-engine';
import { endChecks, foundPageKey, foundPhase, hearDownloads, newMarks, nextCheckEnd, openFound, type FoundMarks } from '../../utils/browser/foundButton';
import { getBrowserPrefs } from '../../utils/prefs/browser';

let marks = newMarks(Date.now());

/** The private session a download is started in: null for a normal tab, 0 for one that is over. */
export type Visit = number | null;

/**
 * Download id to page. The engine keeps the page of a download too, but without a query that looks like a secret, none at
 * all for a private tab, and the video's own page for a player in another site's page.
 */
const startedFrom = new Map<string, { page: string; visit: Visit }>();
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

/** Taken when the start begins: adding can take longer than the private session lasts. */
export const visitOf = (isPrivate: boolean): Visit => (isPrivate ? (getBrowserPrefs().privateBrowsing ? privateSession : 0) : null);

/** A download was started from a file of this page. Not kept once the private session it was started in is over. */
export function noteStarted(id: string, pageUrl: string | null | undefined, visit: Visit): void {
  const page = foundPageKey(pageUrl);
  if (!page || (visit !== null && visit !== privateSession)) return;
  startedFrom.set(id, { page, visit });
  changed();
}

/**
 * Private browsing was turned off or the browser was closed: the pages of the private session go. The others stay, or a
 * start in Add a link would be lost at once with the Browser tab hidden: it closes the browser.
 */
export function forgetStartedPages(): void {
  privateSession++;
  let gone = false;
  for (const [id, { visit }] of startedFrom) if (visit !== null) gone = startedFrom.delete(id);
  if (gone) changed();
}

/** Was this download started from the page (a `foundPageKey`)? */
export const isFromPage = (id: string, page: string): boolean => startedFrom.get(id)?.page === page || savedPages.get(id) === page;

/** The list of this page was opened, with these downloads on it. */
export function foundListOpened(pageUrl: string | null | undefined): void {
  const page = foundPageKey(pageUrl);
  if (page) keep(openFound(marks, (id) => isFromPage(id, page)));
}
