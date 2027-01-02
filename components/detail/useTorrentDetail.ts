import { engineText } from '../../utils/engineText';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { maglevEngine, type Detail } from 'maglev-engine';
import { notices } from '../../constants/copy';
import { useForegroundPoll } from '../../utils/useForegroundPoll';
import { sameCells, shareInPlace } from '../transfers/snapshots';

export type DetailStatus = 'loading' | 'ready' | 'missing' | 'error';

const POLL_MS = 1000;

/** The new sample, with every file, peer and tracker that did not change as the object it was, so its row is not drawn again. */
function shareDetail(prev: Detail | null, next: Detail): Detail {
  if (!prev) return next;
  return {
    ...next,
    files: shareInPlace(prev.files, next.files),
    peers: shareInPlace(prev.peers, next.peers),
    trackers: shareInPlace(prev.trackers, next.trackers),
  };
}

/**
 * Polls getDetail every second while the screen is focused and the app is in the foreground (and only then).
 * Piece cells are fetched on the same tick when `wantPieces` is true.
 * `tick` increments on every successful sample so charts can append real history.
 */
export function useTorrentDetail(id: string | undefined, wantPieces: boolean) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [pieces, setPieces] = useState<number[] | null>(null);
  const [status, setStatus] = useState<DetailStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const wantRef = useRef(wantPieces);
  wantRef.current = wantPieces;
  const idRef = useRef(id);
  idRef.current = id;
  const runRef = useRef<(() => Promise<void>) | null>(null);
  // The sample now under way. A new id (or a screen that was left and re-entered) must not wait behind one whose
  // answer will be dropped, or its first sample is lost and the screen sits on stale data for a full tick.
  const inFlight = useRef<{ id: string; alive: () => boolean } | null>(null);
  const hasData = useRef(false);
  const focused = useIsFocused();
  const enabled = !!id && focused;

  const sample = useCallback(async (sampleId: string, alive: () => boolean) => {
    const cur = inFlight.current;
    if (cur && cur.id === sampleId && cur.alive()) return;
    const mine = { id: sampleId, alive };
    inFlight.current = mine;
    try {
      const res = await maglevEngine.getDetail(sampleId);
      if (!alive()) return;
      if (res.ok) {
        hasData.current = true;
        setDetail((prev) => shareDetail(prev, res));
        setStatus('ready');
        setError(null);
        setTick((t) => t + 1);
        if (wantRef.current) {
          try {
            const cells = await maglevEngine.getPieceBitfield(sampleId);
            if (alive()) setPieces((prev) => (sameCells(prev, cells) ? prev : cells));
          } catch {
            // pieces are optional; keep the last grid
          }
        }
      } else if (res.code === 'NOT_FOUND') {
        setStatus('missing');
      } else {
        setError(engineText(res, notices.addError.tryAgain));
        if (!hasData.current) setStatus('error');
      }
    } catch (e) {
      if (!alive()) return;
      setError(e instanceof Error ? e.message : notices.inline.readInfoFailed);
      if (!hasData.current) setStatus('error');
    } finally {
      if (inFlight.current === mine) inFlight.current = null;
    }
  }, []);

  // Samples every second only while this screen is in front and the app is on screen: a backgrounded app has no
  // one to read the numbers, and each sample is a native call plus a render.
  useForegroundPoll((alive) => (id ? sample(id, alive) : undefined), { enabled, intervalMs: POLL_MS, resetKey: id });

  // Retry and the Pieces tab sample on demand, under the same rule as the poll: only while the screen is in front.
  useEffect(() => {
    if (!enabled || !id) return undefined;
    let live = true;
    runRef.current = () => sample(id, () => live && idRef.current === id);
    return () => {
      live = false;
      runRef.current = null;
    };
  }, [enabled, id, sample]);

  // Fetch the grid right away when the Pieces tab opens instead of waiting a tick.
  useEffect(() => {
    if (wantPieces) void runRef.current?.();
  }, [wantPieces]);

  const retry = useCallback(() => {
    setStatus('loading');
    void runRef.current?.();
  }, []);

  return { detail, pieces, status, error, tick, retry };
}
