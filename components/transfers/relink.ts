/**
 * Giving a link download a new link (`specs/link-downloads`): which downloads can take one, how a found file in the
 * browser is matched to the download waiting for it, and what the engine's answer means. Pure, no React.
 *
 * The engine (`refreshDownloadUrl`) has the last word: it compares size and ETag or date. The match here only decides
 * whether the browser offers "Use this link for …" instead of a new download.
 */
import type { ActiveBlock, DownloadSnapshot, StreamKind } from 'maglev-engine';
import { RELINK, allFilesAccessCopy } from '../../constants/copy';
import { displayHold } from '../../utils/blocks/reasons';
import { PERMISSION_TEXT } from '../../utils/downloadCopy';

export { RELINK };

/** Rules that pause a download for storage want a folder or space, not a link. */
const STORAGE_PAUSES = new Set(['storage_full', 'storage_unavailable']);

/**
 * True when the download page offers Change link: a plain file
 * that is downloading or paused. A downloading one is paused first.
 */
export function canUpdateLink(d: Pick<DownloadSnapshot, 'state' | 'pausedBy' | 'stream'>): boolean {
  if (d.stream) return false;
  if (d.state === 'downloading') return true;
  return d.state === 'paused' && !STORAGE_PAUSES.has(d.pausedBy ?? '');
}

type LinkCandidate = Pick<DownloadSnapshot, 'state' | 'pausedBy' | 'stream' | 'pageUrl' | 'privateTab' | 'secretLink' | 'debridJobId' | 'notStarted'>;

/** A paused stream needs an explicit picker and saved segments for the engine to verify. */
export function canReplacePausedHls(d: LinkCandidate): boolean {
  return d.state === 'paused' && d.pausedBy === 'user' && d.stream?.kind === 'hls'
    && d.stream.canVerifyPartial === true && d.stream.segmentsDone > 0 && !d.notStarted && !d.privateTab && !d.secretLink && !d.debridJobId
    && !!d.pageUrl && /^https?:\/\//i.test(d.pageUrl);
}

/** True when "Get a new link from the page" can open the page the download came from. */
export function canOpenPageForLink(d: LinkCandidate): boolean {
  if (!d.pageUrl || !/^https?:\/\//i.test(d.pageUrl)) return false;
  return d.state === 'needs_link' || (d.state === 'paused' && canUpdateLink(d)) || canReplacePausedHls(d);
}

/** True while a download can still take the link the browser was opened for. Anything else ends the hand-off. */
export function waitsForLink(d: LinkCandidate | null | undefined): boolean {
  if (!d) return false;
  return d.state === 'needs_link' || (d.state === 'paused' && canUpdateLink(d)) || canReplacePausedHls(d);
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Does a file the browser found look like this download? The same size (both known), or the same name when neither
 * size says otherwise. Two files of one size are rare enough that the engine's check settles the rest.
 */
export function looksLikeSameFile(d: Pick<DownloadSnapshot, 'name' | 'size'>, found: { name: string; size: number | null }): boolean {
  if (d.size != null && found.size != null) return d.size === found.size;
  return norm(d.name) !== '' && norm(d.name) === norm(found.name);
}

/**
 * The same for a video stream, which has no size to compare until it is saved: the name the browser would give it. The
 * name isn't proof, so a stream that doesn't match still offers the link, as a second choice (StreamSheet).
 */
export function looksLikeSameStream(d: Pick<DownloadSnapshot, 'name'>, foundName: string): boolean {
  const base = (s: string) => norm(s).replace(/\.[a-z0-9]{2,4}$/, '');
  return base(d.name) !== '' && base(d.name) === base(foundName);
}

/** True when a stream of this kind can be the link the download waits for: the kinds must agree. */
export function takesStream(d: LinkCandidate, kind: StreamKind): boolean {
  return d.stream?.kind === kind && (d.state === 'needs_link' || canReplacePausedHls(d));
}

export type RelinkOutcome =
  | { kind: 'updated' }
  /** A paused download: nothing changed; ask Keep the old link or Start over. `message` says why. */
  | { kind: 'choose'; message: string }
  | { kind: 'error'; message: string };

/** What the engine's answer to a new link means for a download that was in `state` when it was sent. */
/** The words come from the code only: an engine message never reaches the screen. */
export function relinkOutcome(res: { ok: boolean; code?: string }, state: DownloadSnapshot['state']): RelinkOutcome {
  if (res.ok) return { kind: 'updated' };
  if (res.code === 'FILE_CHANGED') {
    // needs_link keeps its old meaning: the download moved to "That link points to a different file", whose Start over restarts from 0.
    if (state === 'paused') return { kind: 'choose', message: withStop(RELINK.differentFile) };
    return { kind: 'error', message: RELINK.differentFile };
  }
  if (res.code === 'BLOCKED') return { kind: 'error', message: RELINK.blocked };
  if (res.code === 'ADD_AGAIN') return { kind: 'error', message: RELINK.addAgain };
  if (res.code === 'STORAGE_UNAVAILABLE') return { kind: 'error', message: RELINK.storageFailed };
  if (res.code === 'PERMISSION') return { kind: 'error', message: PERMISSION_TEXT };
  if (res.code === 'ALL_FILES_ACCESS_OFF') return { kind: 'error', message: allFilesAccessCopy.heldSentence };
  return { kind: 'error', message: RELINK.failed };
}

function withStop(s: string): string {
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** Why Change is off while a Wi-Fi-only or VPN-only rule holds the download (the engine can't check a link then), or null. */
export function changeHeldReason(d: Pick<DownloadSnapshot, 'state' | 'pausedBy'>, blocks?: readonly ActiveBlock[]): string | null {
  if (d.state !== 'paused') return null;
  // With no network at all the reason on screen is "No internet connection", so this line says the same thing.
  if (d.pausedBy === 'wifi_only') return displayHold(d.pausedBy, blocks) === 'offline' ? RELINK.heldOffline : RELINK.heldWifi;
  if (d.pausedBy === 'vpn_required') return RELINK.heldVpn;
  return null;
}

/** A download this slow, for this long, is worth a "Try another link". */
export const SLOW_BPS = 64 * 1024;
export const SLOW_MS = 30_000;

/**
 * Next "slow since" timestamp for one tick of telemetry: null while the download is not running slowly, the first tick
 * of the current slow run otherwise. A stalled download counts as slow. Pure: the time is passed in.
 */
export function advanceSlow(since: number | null, d: Pick<DownloadSnapshot, 'state' | 'downBps' | 'stalled'>, now: number): number | null {
  const slow = d.state === 'downloading' && (d.stalled || d.downBps < SLOW_BPS);
  if (!slow) return null;
  return since ?? now;
}

/** The host and file name of a link, for showing the new link without its query string or path. */
export function linkReadout(url: string): { host: string; file: string } {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\s]+)([^?#]*)/i.exec(url.trim());
  if (!m) return { host: url.trim(), file: '' };
  const host = m[1].replace(/^[^@]*@/, '');
  const last = m[2].split('/').filter(Boolean).pop() ?? '';
  let file = last;
  try {
    file = decodeURIComponent(last);
  } catch {
    file = last;
  }
  return { host, file };
}
