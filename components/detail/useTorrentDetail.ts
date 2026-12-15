import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { maglevEngine, type Detail } from 'maglev-engine';
import { notices } from '../../constants/copy';

export type DetailStatus = 'loading' | 'ready' | 'missing' | 'error';

const POLL_MS = 1000;
const IDLE_POLL_MS = 5000;

function isSettled(d: Detail | null): boolean {
  if (!d) return false;
  const s = d.snapshot;
  if (s.state !== 'PAUSED' && s.state !== 'COMPLETED' && s.state !== 'ERROR') return false;
  return (s.checkingFiles?.length ?? 0) === 0 && !s.takingOver;
}

/**
 * Polls getDetail while the screen is focused and the app is active (1 s for active states,
 * 5 s for settled states). Piece cells are fetched on the same tick when `wantPieces` is true.
 * `tick` increments on every applied sample so charts can append real history.
 */
export function useTorrentDetail(id: string | undefined, wantPieces: boolean) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [pieces, setPieces] = useState<number[] | null>(null);
  const [status, setStatus] = useState<DetailStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const wantRef = useRef(wantPieces);
  wantRef.current = wantPieces;
  const runRef = useRef<(() => Promise<void>) | null>(null);
  const hasData = useRef(false);
  const hasPieces = useRef(false);
  const lastJson = useRef<string | null>(null);
  const lastId = useRef(id);
  if (lastId.current !== id) {
    lastId.current = id;
    hasData.current = false;
    hasPieces.current = false;
    lastJson.current = null;
  }

  useFocusEffect(
    useCallback(() => {
      if (!id) return undefined;
      let alive = true;
      let active = AppState.currentState === 'active';
      let inFlight = false;
      let queued = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const clearTimer = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
      };

      const schedule = (delayMs: number) => {
        clearTimer();
        if (!alive || !active) return;
        timer = setTimeout(() => {
          timer = undefined;
          void run();
        }, delayMs);
      };

      const run = async () => {
        if (!alive || !active) return;
        if (inFlight) {
          queued = true;
          return;
        }
        clearTimer();
        inFlight = true;
        let nextDelay = POLL_MS;
        try {
          const res = await maglevEngine.getDetail(id);
          if (!alive) return;
          if (res.ok) {
            hasData.current = true;
            const settled = isSettled(res);
            nextDelay = settled ? IDLE_POLL_MS : POLL_MS;
            const needsFileHealthPoll =
              res.snapshot.health === 'files_missing' || res.snapshot.health === 'files_changed';
            const json = settled && !needsFileHealthPoll ? JSON.stringify(res) : null;
            const unchanged = json !== null && json === lastJson.current;
            lastJson.current = json;
            if (!unchanged) {
              setDetail(res);
              setTick((t) => t + 1);
            }
            setStatus('ready');
            setError(null);
            if (wantRef.current && (!unchanged || !hasPieces.current)) {
              try {
                const cells = await maglevEngine.getPieceBitfield(id);
                if (alive) {
                  hasPieces.current = true;
                  setPieces(cells);
                }
              } catch {
                // pieces are optional; keep the last grid
              }
            }
          } else if (res.code === 'NOT_FOUND') {
            lastJson.current = null;
            setStatus('missing');
          } else {
            lastJson.current = null;
            setError(res.debugMessage);
            if (!hasData.current) setStatus('error');
          }
        } catch (e) {
          if (!alive) return;
          lastJson.current = null;
          setError(e instanceof Error ? e.message : notices.inline.readInfoFailed);
          if (!hasData.current) setStatus('error');
        } finally {
          inFlight = false;
          if (alive && active) {
            if (queued) {
              queued = false;
              void run();
            } else {
              schedule(nextDelay);
            }
          }
        }
      };

      runRef.current = run;
      if (active) void run();
      const sub = AppState.addEventListener('change', (st) => {
        active = st === 'active';
        if (active) {
          void run();
        } else {
          queued = false;
          clearTimer();
        }
      });
      return () => {
        alive = false;
        queued = false;
        clearTimer();
        sub.remove();
        runRef.current = null;
      };
    }, [id]),
  );

  // Fetch the grid right away when the Pieces tab opens instead of waiting a tick.
  useEffect(() => {
    if (wantPieces) void runRef.current?.();
  }, [wantPieces]);

  const refresh = useCallback(() => {
    void runRef.current?.();
  }, []);

  const retry = useCallback(() => {
    setStatus('loading');
    void runRef.current?.();
  }, []);

  return { detail, pieces, status, error, tick, retry, refresh };
}
