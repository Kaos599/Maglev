import type { DownloadSnapshot } from 'maglev-engine';

type Result = {ok:true; sha256: string; bytes: number; kind: string} | {ok:false};
type Snapshot = { checking: boolean; result: Result | null };
const empty: Snapshot = { checking: false, result: null };
const ready = (d: DownloadSnapshot) => d.state === 'finished' && !d.copyPending && !d.copyFailed && !d.fileMissing;
const identity = (d: DownloadSnapshot) => JSON.stringify([d.id, d.transferInstance, d.addedAt]);
const key = (d: DownloadSnapshot) => JSON.stringify([identity(d), d.folder, d.name, d.finishedAt, d.downloaded]);

/** Serialize disk reads and keep only recent results for the same saved transfer in memory. */
export function createFileChecks(read: (id: string) => Promise<Result>, enabled: () => boolean) {
  const listeners = new Set<() => void>();
  const snapshots = new Map<string, Snapshot>();
  const pending = new Map<string, { id: string; manual: boolean }>();
  let lastRows: readonly DownloadSnapshot[] | null = null;
  let busy = false;
  function notify() {
    for (const listener of listeners) listener();
  }
  async function drain() {
    if (busy) return;
    busy = true;
    try {
      while (pending.size) {
        const [k, job] = pending.entries().next().value!;
        pending.delete(k);
        const current = snapshots.get(k);
        if (!job.manual && !enabled()) {
          snapshots.delete(k);
          notify();
          continue;
        }
        let result: Result;
        try {
          result = await read(job.id);
        } catch {
          result = { ok: false };
        }
        if (current && snapshots.get(k) === current) {
          snapshots.set(k, { checking: false, result });
          if (snapshots.size > 64) {
            for (const [oldKey, snapshot] of snapshots) {
              if (!snapshot.checking && oldKey !== k) {
                snapshots.delete(oldKey);
                break;
              }
            }
          }
          notify();
        }
      }
    } finally {
      busy = false;
    }
  }
  function check(d: DownloadSnapshot, manual = true) {
    if (!ready(d)) return;
    const k = key(d);
    if (snapshots.get(k)?.checking) {
      const job = pending.get(k);
      if (job && manual) job.manual = true;
      return;
    }
    snapshots.set(k, { checking: true, result: null });
    pending.set(k, { id: d.id, manual });
    notify();
    void drain();
  }
  return {
    check,
    get: (d: DownloadSnapshot) => ready(d) ? snapshots.get(key(d)) ?? empty : empty,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    observe(rows: readonly DownloadSnapshot[]) {
      const previous = lastRows;
      lastRows = rows;
      const auto = previous !== null && enabled();
      if (previous === rows || (!auto && !snapshots.size)) return;
      // A small file can arrive already finished. Suppress the initial history and returning missing files.
      const seen = auto ? new Set(previous.filter(d => ready(d) || d.fileMissing).map(identity)) : null;
      const stale = new Set(snapshots.keys());
      for (const row of rows) {
        if (!ready(row)) continue;
        if (stale.size) stale.delete(key(row));
        if (seen && !seen.has(identity(row))) check(row, false);
      }
      for (const k of stale) {
        snapshots.delete(k);
        pending.delete(k);
      }
      if (stale.size) notify();
    },
  };
}
