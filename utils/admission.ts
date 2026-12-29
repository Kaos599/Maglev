/**
 * Admission check for adding a torrent or a link download. Pure: no React, no react-native.
 *
 * The rule (handbook/engine-boundary.md, "Free space and admission"): a selection is let in when
 * `need <= free - reserve - pendingNeed`, where `reserve` is the storage guard's own pause line
 * (`reserveBytes(total)`, the same number StorageGuard.kt pauses every download under). So a download let in never
 * drops free space below the line that would pause it, and nothing is kept twice: `admissionFree` takes off the
 * part of the reserve above 200 MB and `admit` the 200 MB, which add up to the reserve once. "Tight" leaves under
 * 1 GB over the budget.
 * Kotlin port `Admission.kt` must match `scripts/fixtures/admission-vectors.json`.
 */

import { guardReserveOf } from '../components/transfers/freeSpace.ts';
import { transfersCopy } from '../constants/transfersCopy.ts';

/** The part of the storage reserve `admit` keeps itself; `admissionFree` takes off the rest. */
export const ADMISSION_RESERVE_BYTES = 200 * 1024 * 1024;
/** Tight is the band of less than this left over the budget. */
const ADMISSION_TIGHT_BAND_BYTES = 1024 * 1024 * 1024;

/**
 * The free space to hand to `admit`, from `getFreeSpace`: the smaller of the folder and the SAF target, less the
 * part of the storage rule's reserve (up to 1 GiB, see freeSpace.ts) that admission's own 200 MB doesn't cover.
 * Without it a download admission lets in is paused as Storage full the moment it starts, and the app asked for
 * less than the share card does (QuickShareAdd.lowSpace uses StorageGuard.shareCardFree, the same rule).
 */
export function admissionFree(fs: { freeBytes: number; totalBytes?: number; targetFreeBytes?: number | null }): number {
  const free = Math.min(fs.freeBytes, fs.targetFreeBytes ?? fs.freeBytes);
  const extra = Math.max(0, guardReserveOf(fs) - ADMISSION_RESERVE_BYTES);
  return Math.max(0, free - extra);
}

export type AdmissionResult = 'Fits' | 'Tight' | 'DoesntFit';

export interface AdmissionInput {
  /** Free bytes on the target (the smaller of the folder and SAF target when staged). */
  freeBytes: number;
  /** What unfinished torrents and link downloads still have to write (`pendingNeedOf`). */
  pendingNeed: number;
  /** `stagingFactorOf`: 2 when a staged file and its copy sit on one drive, else 1. */
  stagingFactor: number;
  /** Bytes of the selection being added. */
  selectionBytes: number;
}

export interface AdmissionOutcome {
  result: AdmissionResult;
  /** selectionBytes x stagingFactor. */
  need: number;
  /** freeBytes - pendingNeed - 200 MB. */
  budget: number;
  /** budget - need. Negative only when DoesntFit. */
  leftAfter: number;
}

/** A torrent as pending need sees it. */
export interface PendingTorrent {
  id?: string;
  name?: string;
  finished?: boolean;
  /** `user` when the person paused it: it holds no space, since the engine checks its resume for space again. */
  pausedBy?: string | null;
  /** The engine's state (`DOWNLOADING`, `QUEUED`...): whether a Pause would stop it. */
  state?: string;
  includedBytes?: number;
  downloadedBytes: number;
  /** The folder it writes to. */
  outputFolder?: string;
  /** Staged and finished, its copy into the chosen folder not landed yet, or failed (`cardOwedOf`). */
  copyPending?: boolean;
  copyTargetPath?: string | null;
  copyFailed?: boolean;
  /** `too_big`: a copy the chosen folder's card can never hold, so it is not tried again and owes that drive nothing. */
  copyFailedReason?: string | null;
}

/** A link download (or saved stream) as pending need sees it. `DownloadSnapshot` fits. */
export interface PendingDownload {
  id?: string;
  name?: string;
  state: string;
  /** `user` when the person paused it: it holds no space until they resume it, since that resume is checked for space. */
  pausedBy?: string | null;
  /** Bytes, or null/0 while the server has not said. A stream's size is an estimate. */
  size: number | null;
  downloaded: number;
  error?: { code: string; httpStatus?: number | null } | null;
  /** The folder it writes to. */
  folder?: string;
  copyProgress?: number;
  copyAdmissionProgress?: number;
  copyAttempt?: number;
  /** Staged and finished, its copy into the chosen folder not landed yet, or failed (`cardOwedOf`). */
  copyPending?: boolean;
  copyTargetPath?: string | null;
  copyFailed?: boolean;
  /** `too_big`: a copy the chosen folder's card can never hold, so it is not tried again and owes that drive nothing. */
  copyFailedReason?: string | null;
}

/** The drive a path is on: `internal`, an SD card's or USB drive's name, or null when the path doesn't say. */
function driveOf(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^\/(data|sdcard|storage\/(emulated|self))(\/|$)/.test(path)) return 'internal';
  return /^\/(?:storage|mnt\/media_rw)\/([^/]+)/.exec(path)?.[1].toLowerCase() ?? null;
}

/**
 * How many times a new download's size has to fit in the free space `admissionFree` gives. A staged download is
 * written in the staging folder on the phone and copied to the chosen folder when it finishes. When that folder is on
 * another drive (an SD card), each drive needs the file once, and `admissionFree` already takes the smaller of the two
 * free spaces, so the size is checked against each drive on its own: 1. When both are on one drive, the file and its
 * copy sit there together: 2. A chosen folder whose drive or free space can't be told also counts 2, so a doubt never
 * lets too much in. Not staged: 1. Kotlin `Admission.stagingFactorOf` matches (`admission-vectors.json`).
 */
export function stagingFactorOf(
  fs: { mode?: string; path?: string | null; stagingRoot?: string | null; targetPath?: string | null; targetFreeBytes?: number | null } | null | undefined,
): 1 | 2 {
  if (fs?.mode !== 'staging') return 1;
  if (typeof fs.targetFreeBytes !== 'number') return 2;
  const own = driveOf(fs.stagingRoot ?? fs.path);
  const target = driveOf(fs.targetPath);
  return own && target && own !== target ? 1 : 2;
}

/**
 * The unfinished work that shares a drive with `path`, where free space was measured: 10 GB still going to the phone
 * takes nothing from an SD card. A row or a path whose drive is unknown counts, so a doubt never lets too much in.
 * A staged transfer writes in the staging folder first and is copied to the chosen folder when it finishes, so it also
 * holds room on the chosen folder's drive: `staging` names both places, and a row under the staging folder counts for
 * either drive.
 */
export function pendingOnDrive<T extends PendingTorrent, D extends PendingDownload>(
  path: string | null | undefined,
  torrents: readonly T[],
  downloads: readonly D[],
  staging?: { stagingRoot?: string | null; targetPath?: string | null } | null,
): { torrents: readonly T[]; downloads: readonly D[] } {
  const drive = driveOf(path);
  if (!drive) return { torrents, downloads };
  const root = staging?.stagingRoot?.replace(/\/+$/, '');
  // Staged: copied to the chosen folder later. A chosen folder whose drive can't be told counts, like any doubt.
  const here = (folder: string | undefined, destination: string | null | undefined) => {
    if ((driveOf(folder) ?? drive) === drive) return true;
    if (destination !== undefined) return (driveOf(destination) ?? drive) === drive;
    return !!root && !!folder && (folder === root || folder.startsWith(`${root}/`)) &&
      (driveOf(staging?.targetPath) ?? drive) === drive;
  };
  return {
    torrents: torrents.filter((t) => here(t.outputFolder, t.copyTargetPath)),
    downloads: downloads.filter((d) => here(d.folder, d.copyTargetPath)),
  };
}

/** Immutable engine rows observed before requesting the associated free-space reading. */
export interface AdmissionSample {
  torrents: readonly PendingTorrent[];
  downloads: readonly PendingDownload[];
}

/**
 * What the chosen folder's drive still has to take when staged downloads are copied to another drive (an SD card).
 * A staged item owes its full size until an active copy can claim credit for bytes already reflected in the
 * free-space measurement. A failed copy owes its full size again unless the drive can never hold it (`too_big`).
 * Work written straight to that drive owes what it still has to write. 0 when the drive being checked is unknown. Kotlin
 * `Admission.cardOwedFromList` matches (`admission-vectors.json`).
 */
export function cardOwedOf(
  fs: { stagingRoot?: string | null; targetPath?: string | null } | null | undefined,
  torrents: readonly PendingTorrent[],
  downloads: readonly PendingDownload[],
  sample?: AdmissionSample,
): number {
  const root = fs?.stagingRoot?.replace(/\/+$/, '');
  const target = driveOf(fs?.targetPath);
  if (!target) return 0;
  // Older snapshots can only identify the default tree by the staging root.
  const copiedHere = (folder: string | undefined, destination: string | null | undefined) =>
    destination !== undefined ? (driveOf(destination) ?? target) === target :
      !!root && !!folder && (folder === root || folder.startsWith(`${root}/`));
  const copyOwed = (r: { copyPending?: boolean; copyFailed?: boolean; copyFailedReason?: string | null }) =>
    (!!r.copyPending || !!r.copyFailed) && r.copyFailedReason !== 'too_big';
  const torrentDebt = (t: PendingTorrent) => {
    const direct = (driveOf(t.outputFolder) ?? target) === target ? torrentNeedOf(t) : 0;
    const comes = t.finished ? copyOwed(t) : t.pausedBy !== 'user';
    return direct + (comes && copiedHere(t.outputFolder, t.copyTargetPath) ? Math.max(0, t.includedBytes ?? 0) : 0);
  };
  const downloadDebt = (d: PendingDownload, earlier?: PendingDownload) => {
    const direct = (driveOf(d.folder) ?? target) === target ? downloadNeedOf(d) : 0;
    // Verification has finished writing locally. The entire card copy still lies ahead.
    const comes = d.state === 'finished' ? copyOwed(d) : d.state === 'verifying' || downloadStillWrites(d);
    if (!comes || !d.size || d.size <= 0 || !copiedHere(d.folder, d.copyTargetPath)) return direct;
    const sameCopy = earlier?.copyPending && earlier.copyAttempt === d.copyAttempt &&
      earlier.copyTargetPath === d.copyTargetPath && copiedHere(earlier.folder, earlier.copyTargetPath);
    const knownDestination = d.copyTargetPath === undefined || driveOf(d.copyTargetPath) === target;
    const progress = d.copyAdmissionProgress === undefined ? d.copyProgress : d.copyAdmissionProgress;
    const p = sameCopy && knownDestination && d.state === 'finished' && d.copyPending && !d.copyFailed ? progress : undefined;
    const written = typeof p === 'number' && p >= 0 && p <= 1 ? Math.floor(d.size * p) : 0;
    return direct + d.size - written;
  };
  // A later progress event or publication cannot free space in an older reading.
  // Keep each reservation separately so a new transfer cannot spend another one's credit.
  function reserved<T extends { id?: string }>(
    live: readonly T[], before: readonly T[] | undefined, debt: (row: T, earlier?: T) => number,
  ): number {
    if (!before) return live.reduce((sum, row) => sum + debt(row, row), 0);
    const held = new Map<string, T>();
    for (const row of before) {
      if (row.id) held.set(row.id, row);
    }
    let total = 0;
    for (const row of live) {
      const earlier = row.id ? held.get(row.id) : undefined;
      total += Math.max(earlier ? debt(earlier, earlier) : 0, debt(row, earlier));
      if (row.id) held.delete(row.id);
    }
    for (const row of held.values()) total += debt(row, row);
    return total;
  }
  const owed = reserved(torrents, sample?.torrents, torrentDebt) + reserved(downloads, sample?.downloads, downloadDebt);
  return owed;
}

/**
 * The free space, pending need and staging factor to hand to `admit`. Staged to another drive (`stagingFactorOf` 1),
 * the phone and the card are judged apart: the phone against what is still to download (`pendingNeed`), the card
 * against what is still to be copied there (`cardOwed`), and the one with less room left decides. Otherwise the
 * smaller free space (`admissionFree`) with `pendingNeed`. Kotlin `Admission.spaceFor` matches.
 */
export function admissionSpace(
  fs: { mode?: string; path?: string | null; freeBytes: number; totalBytes?: number; targetFreeBytes?: number | null; stagingRoot?: string | null; targetPath?: string | null },
  pendingNeed: number,
  cardOwed: number,
): { freeBytes: number; pendingNeed: number; stagingFactor: 1 | 2; onCard: boolean } {
  const stagingFactor = stagingFactorOf(fs);
  if (stagingFactor === 2 || fs.mode !== 'staging' || typeof fs.targetFreeBytes !== 'number') {
    return { freeBytes: admissionFree(fs), pendingNeed, stagingFactor, onCard: false };
  }
  const extra = Math.max(0, guardReserveOf(fs) - ADMISSION_RESERVE_BYTES);
  const phone = Math.max(0, fs.freeBytes - extra);
  const card = Math.max(0, fs.targetFreeBytes - extra);
  return card - cardOwed < phone - pendingNeed
    ? { freeBytes: card, pendingNeed: cardOwed, stagingFactor: 1, onCard: true }
    : { freeBytes: phone, pendingNeed, stagingFactor: 1, onCard: false };
}

/** The biggest file FAT32 can hold: 4 GiB less one byte. */
export const FAT32_MAX_FILE = 4294967295;

/**
 * True when the selection holds a file a FAT32 SD card can never hold (over 4 GiB less one byte) and the files end up on
 * one (`getFreeSpace`'s `fatCard`: the chosen folder when staged). Refused before it starts, not after 4 GB were
 * written or copied. `largestFileBytes` is the biggest selected file. Kotlin `Admission.tooBigForCard` matches.
 */
export function tooBigForCard(fs: { fatCard?: boolean } | null | undefined, largestFileBytes: number | null | undefined): boolean {
  return fs?.fatCard === true && typeof largestFileBytes === 'number' && largestFileBytes > FAT32_MAX_FILE;
}

/** Same set as Kotlin `AutoRetry.RETRY_STATUSES`: an error worth another try. */
const RETRYABLE_STATUSES = [408, 429, 500, 502, 503, 504];

/**
 * Will this link download write bytes without the person doing anything? queued, resolving, downloading, and paused
 * by a rule (storage, Wi-Fi, schedule, battery; or no reason given) will: the rule lifts and it goes on by itself.
 * Paused by the user will not: pausing is how someone makes room for something else, and the engine checks a resume
 * for space (`storage_guard::resume_fits`: what is left to write must leave the storage reserve free), holding it as
 * Storage full without that room.
 * `error` will only when auto-retry would retry it. `finished`, `verifying` (everything is written),
 * `needs_link` (waits for the user) and any other error will not.
 */
function downloadStillWrites(d: Pick<PendingDownload, 'state' | 'error' | 'pausedBy'>): boolean {
  switch (d.state) {
    case 'queued':
    case 'resolving':
    case 'downloading':
      return true;
    case 'paused':
      return d.pausedBy !== 'user';
    case 'error': {
      const code = d.error?.code;
      if (code === 'NETWORK' || code === 'STALLED') return true;
      return code === 'HTTP_STATUS' && RETRYABLE_STATUSES.includes(d.error?.httpStatus ?? -1);
    }
    default:
      return false;
  }
}

/**
 * What one torrent still has to write: included minus downloaded, 0 when finished. A torrent the user paused counts
 * as 0, like a link download: the engine checks its resume for space and holds it as Storage full without room, so
 * pausing it really frees its room. A torrent held by a rule (storage, Wi-Fi...) still counts: it goes on by itself.
 */
export function torrentNeedOf(t: PendingTorrent): number {
  if (t.finished || t.pausedBy === 'user') return 0;
  return Math.max(0, (t.includedBytes ?? 0) - t.downloadedBytes);
}

/** What one link download still has to write: size minus downloaded when it will still write and the size is known. */
export function downloadNeedOf(d: PendingDownload): number {
  if (!downloadStillWrites(d) || !d.size || d.size <= 0) return 0;
  return Math.max(0, d.size - d.downloaded);
}

/**
 * pendingNeed: sum of max(0, includedBytes - progressBytes) over unfinished torrents, plus
 * max(0, size - downloaded) over link downloads that will still write and have a known size.
 * A torrent or link download the user paused counts as 0 (see `torrentNeedOf`, `downloadStillWrites`).
 * Streams count with their estimated size, and an unknown size counts as 0.
 * Both lists are required: leaving the downloads out lets two big links be admitted against the same free space.
 * No staging factor here, for either kind: only the new selection can be doubled (`stagingFactorOf`).
 */
export function pendingNeedOf(torrents: readonly PendingTorrent[], downloads: readonly PendingDownload[], path?: string | null, sample?: AdmissionSample): number {
  if (driveOf(path)) return cardOwedOf({ targetPath: path }, torrents, downloads, sample);
  let need = 0;
  for (const t of torrents) need += torrentNeedOf(t);
  for (const d of downloads) need += downloadNeedOf(d);
  return need;
}

/** The unfinished download holding the most space, for "Fedora ISO still needs 1.9 GB". */
export interface PendingHolder {
  kind: 'torrent' | 'download';
  id: string;
  name: string;
  /** Bytes it still has to write. */
  remaining: number;
  /** How many unfinished downloads hold space, this one included. */
  count: number;
  /**
   * The person can pause it, and pausing it gives its room back: a link download that is queued, resolving or
   * downloading, or a torrent that is queued, starting, checking or downloading. Not one already paused, in an error,
   * or moving.
   */
  pausable: boolean;
}

/** Torrent states a Pause stops, so the room the torrent still needs is given back (`torrentNeedOf`). */
const TORRENT_PAUSABLE: ReadonlySet<string> = new Set(['QUEUED', 'INITIALIZING', 'CHECKING', 'DOWNLOADING']);

/** The download with the largest pending need (the same count as `pendingNeedOf`), or null when none holds any. */
export function biggestPending(torrents: readonly PendingTorrent[], downloads: readonly PendingDownload[]): PendingHolder | null {
  let best: PendingHolder | null = null;
  let count = 0;
  const consider = (kind: PendingHolder['kind'], id: string | undefined, name: string | undefined, remaining: number, pausable: boolean) => {
    if (remaining <= 0) return;
    count++;
    if (id && (!best || remaining > best.remaining)) best = { kind, id, name: name || transfersCopy.admission.unnamed, remaining, count: 0, pausable };
  };
  for (const t of torrents) consider('torrent', t.id, t.name, torrentNeedOf(t), TORRENT_PAUSABLE.has(t.state ?? ''));
  for (const d of downloads) consider('download', d.id, d.name, downloadNeedOf(d), d.state === 'queued' || d.state === 'resolving' || d.state === 'downloading');
  const found = best as PendingHolder | null;
  return found ? { ...found, count } : null;
}

/**
 * A size estimate the space check can use, or null to treat the size as unknown. A stream's size is bandwidth times
 * duration; a playlist with a wrong duration or bandwidth can give a number larger than the whole phone, which
 * would refuse a one-minute video. No real file is larger than the volume it is saved on, so such an estimate is
 * dropped, not used to refuse (the engine stops a download that really runs out of room as Storage full).
 * The engine applies the same rule (`stream/plan.rs` `est_bytes` drops a bitrate over 400 Mbit/s or a duration over
 * 24 hours before an estimate reaches the app, and `usable_est` drops one larger than the volume before it is stored
 * as the size), so the app and the engine never disagree on which estimates count.
 * Only for estimates: an exact size larger than the volume really doesn't fit.
 */
export function usableEstimate(bytes: number | null | undefined, totalBytes: number | null | undefined): number | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (typeof totalBytes === 'number' && totalBytes > 0 && bytes > totalBytes) return null;
  return bytes;
}

/** Decide whether a selection fits. Fits: need <= budget - 1 GB. Tight: need <= budget. Else DoesntFit. */
export function admit({ freeBytes, pendingNeed, stagingFactor, selectionBytes }: AdmissionInput): AdmissionOutcome {
  const need = selectionBytes * stagingFactor;
  const budget = freeBytes - pendingNeed - ADMISSION_RESERVE_BYTES;
  const leftAfter = budget - need;
  let result: AdmissionResult;
  if (need <= budget - ADMISSION_TIGHT_BAND_BYTES) result = 'Fits';
  else if (need <= budget) result = 'Tight';
  else result = 'DoesntFit';
  return { result, need, budget, leftAfter };
}
