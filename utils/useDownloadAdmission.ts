import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { maglevEngine, type FreeSpace } from 'maglev-engine';
import { newestEngineRows, useEngineFactWhile, type EngineTelemetryValue } from '../context/EngineContext';
import { admissionSpace, admit, biggestPending, cardOwedOf, pendingNeedOf, pendingOnDrive, tooBigForCard, usableEstimate, type AdmissionSample, type PendingHolder } from './admission';
import { CARD_TOO_BIG_TEXT } from './downloadCopy';
import { noSpaceBody } from './admissionCopy';

/** How often a sheet that says "Not enough space" looks again, so space freed in another app lets the download go. */
export const SPACE_RECHECK_MS = 5000;

/**
 * Free space for a screen or sheet that checks a download against it, on the volume of `folder` when one was picked for
 * this download (it can be an SD card). Read when `active` turns on (and when `folder` changes while it is on), when the app comes back to the front, and when the screen is focused again (back from
 * Free up space). The last answer is kept while `active` is off, so a preview that is starting still shows it.
 * `recheck` reads it at once; only the newest read's answer is kept.
 */
export function useFreeSpace(active: boolean, folder?: string): { free: FreeSpace | null; sample?: AdmissionSample; recheck: () => Promise<void> } {
  const [reading, setReading] = useState<{ free: FreeSpace; sample: AdmissionSample; folder?: string } | null>(null);
  const seq = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const recheck = useCallback(async () => {
    const n = ++seq.current;
    try {
      const { telemetry, downloads } = newestEngineRows();
      const sample = { torrents: telemetry.torrents, downloads };
      const res = await maglevEngine.getFreeSpace(folder ?? null);
      if (n === seq.current) setReading(res.ok ? { free: res, sample, folder } : null);
    } catch {
      if (n === seq.current) setReading(null);
    }
  }, [folder]);
  useEffect(() => {
    if (active) void recheck();
  }, [active, recheck]);
  // An answer that lands after the screen closed is dropped.
  useEffect(() => () => void seq.current++, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && activeRef.current) void recheck();
    });
    return () => sub.remove();
  }, [recheck]);
  useFocusEffect(
    useCallback(() => {
      if (activeRef.current) void recheck();
    }, [recheck]),
  );
  return reading && reading.folder === folder ? { ...reading, recheck } : { free: null, recheck };
}

/**
 * While `when` holds, reads free space again every few seconds, only while the app is in front and this screen is
 * focused (a sheet left open under Free up space or another screen stops; coming back reads at once, see useFreeSpace).
 */
export function useSpaceRecheck(when: boolean, recheck: () => Promise<void>): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (!when || !focused) return;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void recheck();
    }, SPACE_RECHECK_MS);
    return () => clearInterval(id);
  }, [when, focused, recheck]);
}

export interface DownloadAdmission {
  free: FreeSpace | null;
  doesntFit: boolean;
  /** Body for the "Not enough space" banner: the figures and the reason. Undefined unless `doesntFit`. */
  noSpace: string | undefined;
  /** The unfinished download holding the most space, when the pick doesn't fit and other downloads hold any. */
  holder: Pick<PendingHolder, 'kind' | 'id' | 'name'> | null;
  /** Reads free space again now (the banner's Check again). */
  recheck: () => Promise<void>;
  /** The file is over 4 GB and the folder is on a FAT32 SD card: no amount of freed space lets it in. */
  tooBigForCard?: boolean;
}

/** Why a pick doesn't fit, as the banner tells it. */
type Refusal = Required<Pick<DownloadAdmission, 'noSpace' | 'holder'>>;

/**
 * Free space and the admission check for a web-link download (Add download, Download options and the browser's
 * sheets share it). `estimate`: the size is a stream's or a site's guess, so one larger than the whole volume is
 * treated as unknown rather than refused (`usableEstimate`). `folder`: the folder picked for this one download. While the selection doesn't fit, free space is read
 * again every few seconds, so the Start button turns on as soon as there is room.
 */
export function useDownloadAdmission(
  size: number | null | undefined,
  active: boolean,
  opts?: { estimate?: boolean; folder?: string; largestFile?: number | null },
): DownloadAdmission {
  const { free, sample, recheck } = useFreeSpace(active, opts?.folder);
  const selection = opts?.estimate ? usableEstimate(size, free?.totalBytes) : size;
  // Asked again with every list the engine sends. The answer holds only what the sheet shows, so the sheet draws when that
  // changes and not each second; a closed sheet (the browser keeps them mounted) does not follow the rows at all.
  const ask = useCallback(
    ({ telemetry, downloads }: EngineTelemetryValue) => {
      if (!free || !selection) return '';
      const pending = pendingOnDrive(free.path, telemetry.torrents, downloads, free);
      // Staged to an SD card, the card is judged on its own: what is still to be copied there (cardOwedOf).
      const space = admissionSpace(free, pendingNeedOf(pending.torrents, pending.downloads, free.path, sample), cardOwedOf(free, telemetry.torrents, downloads, sample));
      const outcome = admit({
        freeBytes: space.freeBytes,
        pendingNeed: space.pendingNeed,
        stagingFactor: space.stagingFactor,
        selectionBytes: selection,
      });
      if (outcome.result !== 'DoesntFit') return '';
      const most = biggestPending(pending.torrents, pending.downloads);
      const refusal: Refusal = {
        noSpace: noSpaceBody(outcome, space.pendingNeed, most),
        holder: most && { kind: most.kind, id: most.id, name: most.name },
      };
      return JSON.stringify(refusal);
    },
    [free, sample, selection],
  );
  const answer = useEngineFactWhile(active, ask);
  const refused = useMemo(() => (answer ? (JSON.parse(answer) as Refusal) : null), [answer]);
  // A FAT32 card can never hold a file over 4 GB. Only a known size is held to it: a guess could refuse a file that fits.
  // `largestFile`: the biggest file when `size` sums several (a batch); one file's sheet is that file.
  const cardTooBig = !opts?.estimate && tooBigForCard(free, opts && 'largestFile' in opts ? opts.largestFile : size);
  const doesntFit = refused !== null || cardTooBig;
  useSpaceRecheck(active && doesntFit, recheck);
  return {
    free,
    doesntFit,
    tooBigForCard: cardTooBig,
    noSpace: cardTooBig ? CARD_TOO_BIG_TEXT : refused?.noSpace,
    holder: refused?.holder ?? null,
    recheck,
  };
}