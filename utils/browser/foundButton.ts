/**
 * What the browser's Found button shows: the downloads started from the page in front, and what it remembers about them
 * (specs/found-button). Pure: no React, no native modules, no clock of its own.
 */
import type { DownloadSnapshot } from '../../modules/maglev-engine/src/MaglevEngine.types';

/** A download as the button sees it. `idle` is one it says nothing about: finished, and its file deleted since. */
export type FoundPhase = 'failed' | 'downloading' | 'waiting' | 'finished' | 'idle';

/** What the button shows, first match wins in this order. `none` is a page with no files. */
export type FoundSign = 'failed' | 'downloading' | 'waiting' | 'finished' | 'found' | 'none';

/** Each sign's icon and theme colour. The icon changes too, so the state is never told by colour alone. */
export const FOUND_SIGNS = {
  failed: { icon: 'warning', color: 'danger' },
  downloading: { icon: 'download', color: 'download' },
  waiting: { icon: 'pause', color: 'paused' },
  finished: { icon: 'check', color: 'accentText' },
  found: { icon: 'download', color: 'text' },
  none: { icon: 'download', color: 'textMuted' },
} as const satisfies Record<FoundSign, { icon: string; color: string }>;

/** How long the check stays after a download finishes. */
export const FINISHED_MS = 4000;

type PhaseInput = Pick<DownloadSnapshot, 'state' | 'debridJobId' | 'keepsPause' | 'copyFailed' | 'copyPending' | 'fileMissing'>;

/** The same split as the bar of a row in Transfers, with a queued download counted as waiting. */
export function foundPhase(d: PhaseInput): FoundPhase {
  switch (d.state) {
    case 'error':
      return 'failed';
    case 'needs_link':
      // Its debrid job gets the new link by itself, and one with a pause kept for it reads as Paused in Transfers.
      return d.debridJobId || d.keepsPause ? 'waiting' : 'failed';
    case 'paused':
    case 'queued':
      return 'waiting';
    case 'finished':
      if (d.copyFailed) return 'failed';
      if (d.fileMissing) return 'idle';
      return d.copyPending ? 'downloading' : 'finished';
    default:
      return 'downloading';
  }
}

/** What the button remembers. Every download is watched, not only those of the page in front. */
export interface FoundMarks {
  /** When Maglev started watching, in Unix seconds. A download added before that and heard of for the first time is no news. */
  since: number;
  phases: ReadonlyMap<string, FoundPhase>;
  /** Failures nobody has opened the list on yet. */
  failed: ReadonlySet<string>;
  /** Downloads whose check is still up, and when it goes (ms). */
  finished: ReadonlyMap<string, number>;
}

export const newMarks = (now: number): FoundMarks => ({ since: Math.floor(now / 1000), phases: new Map(), failed: new Set(), finished: new Map() });

export interface FoundRowPhase {
  id: string;
  phase: FoundPhase;
  /** Unix seconds. */
  addedAt: number;
}

type HeardInput = PhaseInput & Pick<DownloadSnapshot, 'id' | 'addedAt' | 'pageUrl'>;

/** Whether two lists tell the button the same. It runs on every tick, so it builds nothing and skips rows that are the same object. */
export function sameDownloads(a: readonly HeardInput[], b: readonly HeardInput[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x !== y && (x.id !== y.id || x.addedAt !== y.addedAt || x.pageUrl !== y.pageUrl || foundPhase(x) !== foundPhase(y))) return false;
  }
  return true;
}

/**
 * The downloads as they are now, also those hidden while their removal can be undone: one that went and came back would
 * read as news. Returns the same object when nothing the button remembers has changed.
 */
export function hearDownloads(m: FoundMarks, downloads: readonly FoundRowPhase[], now: number): FoundMarks {
  const phases = new Map<string, FoundPhase>();
  const failed = new Set<string>();
  const finished = new Map<string, number>();
  let changed = downloads.length !== m.phases.size;
  for (const d of downloads) {
    const { phase } = d;
    const was = m.phases.get(d.id);
    phases.set(d.id, phase);
    const news = phase !== was && (was !== undefined || d.addedAt >= m.since);
    if (phase !== was) changed = true;
    if (phase === 'failed' && (news || m.failed.has(d.id))) failed.add(d.id);
    if (phase === 'finished') {
      const until = news ? now + FINISHED_MS : m.finished.get(d.id);
      if (until !== undefined) finished.set(d.id, until);
    }
  }
  return changed ? { since: m.since, phases, failed, finished } : m;
}

/** The list of a page was opened: its failures have been shown. A later one of the same download warns again. */
export function openFound(m: FoundMarks, onPage: (id: string) => boolean): FoundMarks {
  const failed = new Set([...m.failed].filter((id) => !onPage(id)));
  return failed.size === m.failed.size ? m : { ...m, failed };
}

/** Takes down the checks whose time is up. */
export function endChecks(m: FoundMarks, now: number): FoundMarks {
  const finished = new Map([...m.finished].filter(([, until]) => until > now));
  return finished.size === m.finished.size ? m : { ...m, finished };
}

/** When the next check goes, or null when none is up. */
export function nextCheckEnd(m: FoundMarks): number | null {
  return m.finished.size === 0 ? null : Math.min(...m.finished.values());
}

/** The page a download belongs to: the address without its fragment, which moves on the page and not away from it. */
export function foundPageKey(url: string | null | undefined): string | null {
  const m = /^(https?:\/\/)([^/?#\s]+)([^#]*)/i.exec((url ?? '').trim());
  return m ? `${m[1].toLowerCase()}${m[2].toLowerCase()}${m[3] || '/'}` : null;
}

export interface FoundCounts {
  failed: number;
  downloading: number;
  waiting: number;
  finished: number;
}

/** How many of one page's downloads the button has to speak of. A failure already shown and an old finish are left out. */
export function foundCounts(downloads: readonly (PhaseInput & Pick<DownloadSnapshot, 'id'>)[], m: FoundMarks): FoundCounts {
  const n: FoundCounts = { failed: 0, downloading: 0, waiting: 0, finished: 0 };
  for (const d of downloads) {
    const phase = foundPhase(d);
    if (phase === 'idle' || (phase === 'failed' && !m.failed.has(d.id)) || (phase === 'finished' && !m.finished.has(d.id))) continue;
    n[phase]++;
  }
  return n;
}

/** The one sign to show, from what the page's downloads do and how many files the page has. */
export function foundSign(n: FoundCounts, found: number): FoundSign {
  if (n.failed > 0) return 'failed';
  if (n.downloading > 0) return 'downloading';
  if (n.waiting > 0) return 'waiting';
  if (n.finished > 0) return 'finished';
  return found > 0 ? 'found' : 'none';
}

/** Whole percent over one page's running downloads. Null while the size of any of them is unknown, or none moves bytes. */
export function foundPercent(downloads: readonly (PhaseInput & Pick<DownloadSnapshot, 'size' | 'downloaded'>)[]): number | null {
  let size = 0;
  let done = 0;
  for (const d of downloads) {
    if (d.state === 'resolving') return null;
    if (d.state !== 'downloading') continue;
    if (d.size == null || !(d.size > 0)) return null;
    size += d.size;
    done += Math.min(d.size, d.downloaded);
  }
  return size > 0 ? Math.max(0, Math.min(100, Math.floor((done / size) * 100))) : null;
}

/** The number in the corner, or null for none. */
export const foundTag = (n: number): string | null => (n > 99 ? '99+' : n > 0 ? String(n) : null);
