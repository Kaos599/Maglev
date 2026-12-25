/**
 * What the Found button remembers, for every tab and browser screen (specs/found-button): which failures nobody has
 * opened the list on, which checks are still up, and the page each download was started from. In memory only.
 */
import type { DownloadSnapshot } from 'maglev-engine';
import { endChecks, foundPageKey, hearDownloads, newMarks, nextCheckEnd, openFound, type FoundMarks, type FoundRowPhase } from '../../utils/browser/foundButton';

let marks = newMarks(Date.now());
/**
 * Download id to page. The engine keeps the page of a download too, but without a query that looks like a secret, and
 * none at all for a private tab.
 */
const startedFrom = new Map<string, string>();
/** Download id to the page the engine saved, as last heard. */
let savedPages: ReadonlyMap<string, string | null> = new Map();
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

/** The downloads as they are now. */
export function hear(rows: readonly FoundRowPhase[]): void {
  savedPages = new Map(rows.map((r) => [r.id, r.page]));
  const before = marks;
  const next = hearDownloads(before, rows, Date.now());
  if (next !== before) for (const id of before.phases.keys()) if (!next.phases.has(id)) startedFrom.delete(id);
  keep(next);
}

/** A download was started from a file of this page. */
export function noteStarted(id: string, pageUrl: string | null | undefined): void {
  const page = foundPageKey(pageUrl);
  if (!page) return;
  startedFrom.set(id, page);
  changed();
}

/** The private session ended: no page is remembered. A download keeps the page the engine saved for it, if any. */
export function forgetStartedPages(): void {
  if (startedFrom.size === 0) return;
  startedFrom.clear();
  changed();
}

/** Was this download started from the page (a `foundPageKey`)? */
export const isFromPage = (d: Pick<DownloadSnapshot, 'id' | 'pageUrl'>, page: string): boolean =>
  startedFrom.get(d.id) === page || (!!d.pageUrl && foundPageKey(d.pageUrl) === page);

/** The list of this page was opened, with these downloads on it. */
export function foundListOpened(pageUrl: string | null | undefined): void {
  const page = foundPageKey(pageUrl);
  if (page) keep(openFound(marks, (id) => savedPages.get(id) === page || startedFrom.get(id) === page));
}
