import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { maglevEngine, type Detail, type DetailFile, type DetailPeer, type DetailTracker } from 'maglev-engine';
import { notices } from '../../constants/copy';
import { useForegroundPoll } from '../../utils/useForegroundPoll';

export type DetailStatus = 'loading' | 'ready' | 'missing' | 'error';

const POLL_MS = 1000;

function sameDetailFile(a: DetailFile, b: DetailFile): boolean {
  return (
    a.index === b.index &&
    a.path === b.path &&
    a.length === b.length &&
    a.progressBytes === b.progressBytes &&
    a.onDiskBytes === b.onDiskBytes &&
    a.included === b.included &&
    a.priority === b.priority &&
    a.streamReadyBytes === b.streamReadyBytes &&
    a.tailReady === b.tailReady
  );
}

function sameDetailPeer(a: DetailPeer, b: DetailPeer): boolean {
  return (
    a.addr === b.addr &&
    a.client === b.client &&
    a.downBps === b.downBps &&
    a.upBps === b.upBps &&
    a.progress === b.progress
  );
}

function sameDetailTracker(a: DetailTracker, b: DetailTracker): boolean {
  return a.url === b.url && a.status === b.status && a.message === b.message;
}

function reconcileFiles(prev: DetailFile[], next: DetailFile[]): DetailFile[] {
  if (prev.length === 0) return next.length === 0 ? prev : next;
  const byIndex = new Map<number, DetailFile>();
  for (const f of prev) byIndex.set(f.index, f);
  let changed = prev.length !== next.length;
  const out = next.map((item, i) => {
    const old = byIndex.get(item.index);
    if (old && sameDetailFile(old, item)) {
      if (prev[i] !== old) changed = true;
      return old;
    }
    changed = true;
    return item;
  });
  return changed ? out : prev;
}

/**
 * Reconciles lists whose primary key can repeat (peers on two ports, duplicate tracker URLs) using
 * occurrence-disambiguated keys matching the detail screen's row keys.
 */
function reconcileByBaseKey<T>(
  prev: T[],
  next: T[],
  baseKey: (item: T) => string,
  same: (a: T, b: T) => boolean,
): T[] {
  if (prev.length === 0) return next.length === 0 ? prev : next;
  const prevByKey = new Map<string, T>();
  const prevSeen = new Map<string, number>();
  for (const item of prev) {
    const base = baseKey(item);
    const n = prevSeen.get(base) ?? 0;
    prevSeen.set(base, n + 1);
    prevByKey.set(n === 0 ? base : `${base}#${n}`, item);
  }
  const nextSeen = new Map<string, number>();
  let changed = prev.length !== next.length;
  const out = next.map((item, i) => {
    const base = baseKey(item);
    const n = nextSeen.get(base) ?? 0;
    nextSeen.set(base, n + 1);
    const old = prevByKey.get(n === 0 ? base : `${base}#${n}`);
    if (old && same(old, item)) {
      if (prev[i] !== old) changed = true;
      return old;
    }
    changed = true;
    return item;
  });
  return changed ? out : prev;
}

function reconcileDetail(prev: Detail | null, next: Detail): Detail {
  if (!prev || prev.snapshot.id !== next.snapshot.id) return next;
  const files = reconcileFiles(prev.files, next.files);
  const peers = reconcileByBaseKey(prev.peers, next.peers, (p) => p.addr, sameDetailPeer);
  const trackers = reconcileByBaseKey(prev.trackers, next.trackers, (t) => t.url, sameDetailTracker);
  if (files === next.files && peers === next.peers && trackers === next.trackers) return next;
  return { ...next, files, peers, trackers };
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
        setDetail((prev) => reconcileDetail(prev, res));
        setStatus('ready');
        setError(null);
        setTick((t) => t + 1);
        if (wantRef.current) {
          try {
            const cells = await maglevEngine.getPieceBitfield(sampleId);
            if (alive()) setPieces(cells);
          } catch {
            // pieces are optional; keep the last grid
          }
        }
      } else if (res.code === 'NOT_FOUND') {
        setStatus('missing');
      } else {
        setError(res.debugMessage);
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
