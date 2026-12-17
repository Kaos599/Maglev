/**
 * Last-known Transfers list. Written while the
 * app runs and read at boot so the list paints before the engine answers.
 * Only facts the engine reported are stored; speeds and peers are never cached.
 */
import type { TorrentState, TorrentTelemetry, PausedBy } from 'maglev-engine';
import { kvGet, kvSet, kvSetAsync } from './prefs/kv';

export interface CachedTorrent {
  id: string;
  name: string;
  state: TorrentState;
  pausedBy: PausedBy | null;
  progressPercent: number;
  downloadedBytes: number;
  uploadedBytes: number;
  totalSizeBytes: number;
  ratio: number;
  finished: boolean;
  addedAt: number | null;
}

const KEY = 'maglev.transfers.cache.v1';
const STATES: readonly string[] = ['INITIALIZING', 'QUEUED', 'DOWNLOADING', 'SEEDING', 'PAUSED', 'CHECKING', 'ERROR', 'COMPLETED', 'MOVING'];

let lastSaved: CachedTorrent[] | null = null;
let writeSeq = 0;
let asyncPending = false;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

function toCached(t: TorrentTelemetry): CachedTorrent {
  return {
    id: t.id,
    name: t.name,
    state: t.state,
    pausedBy: t.pausedBy ?? null,
    progressPercent: t.progressPercent,
    downloadedBytes: t.downloadedBytes,
    uploadedBytes: t.uploadedBytes,
    totalSizeBytes: t.totalSizeBytes,
    ratio: t.ratio,
    finished: t.finished === true,
    addedAt: t.addedAt ?? null,
  };
}

function sameCachedList(prev: readonly CachedTorrent[], next: readonly TorrentTelemetry[]): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.name !== b.name ||
      a.state !== b.state ||
      a.pausedBy !== (b.pausedBy ?? null) ||
      a.progressPercent !== b.progressPercent ||
      a.downloadedBytes !== b.downloadedBytes ||
      a.uploadedBytes !== b.uploadedBytes ||
      a.totalSizeBytes !== b.totalSizeBytes ||
      a.ratio !== b.ratio ||
      a.finished !== (b.finished === true) ||
      a.addedAt !== (b.addedAt ?? null)
    ) {
      return false;
    }
  }
  return true;
}

function sanitizeCache(arr: unknown[]): CachedTorrent[] {
  const out: CachedTorrent[] = [];
  const seen = new Set<string>();
  for (const raw of arr) {
    const e = raw as Record<string, unknown> | null | undefined;
    if (!e || typeof e.id !== 'string' || !e.id || seen.has(e.id) || typeof e.name !== 'string' || typeof e.state !== 'string' || !STATES.includes(e.state)) continue;
    seen.add(e.id);
    out.push({
      id: e.id,
      name: e.name,
      state: e.state as TorrentState,
      pausedBy: typeof e.pausedBy === 'string' ? (e.pausedBy as PausedBy) : null,
      progressPercent: Math.min(100, num(e.progressPercent)),
      downloadedBytes: num(e.downloadedBytes),
      uploadedBytes: num(e.uploadedBytes),
      totalSizeBytes: num(e.totalSizeBytes),
      ratio: num(e.ratio),
      finished: e.finished === true,
      addedAt: typeof e.addedAt === 'number' ? e.addedAt : null,
    });
  }
  return out;
}

/** A cached row as a telemetry row. Rates are zero and the time left is unknown. */
export function fromCached(c: CachedTorrent): TorrentTelemetry {
  return {
    id: c.id,
    name: c.name,
    state: c.state,
    pausedBy: c.pausedBy,
    finished: c.finished,
    downloadSpeedBytes: 0,
    uploadSpeedBytes: 0,
    progressPercent: c.progressPercent,
    downloadedBytes: c.downloadedBytes,
    uploadedBytes: c.uploadedBytes,
    totalSizeBytes: c.totalSizeBytes,
    etaSeconds: -1,
    peersConnected: 0,
    peersTotal: null,
    seedsConnected: null,
    ratio: c.ratio,
    addedAt: c.addedAt ?? undefined,
  };
}

/**
 * The saved list, or null when no list was ever saved (first launch, or the cache is unreadable).
 * A saved empty list is `[]`: the engine had no torrents last time, which is a fact worth showing.
 */
export function readTransferCache(): CachedTorrent[] | null {
  const raw = kvGet(KEY);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const cached = sanitizeCache(parsed);
  lastSaved = cached;
  return cached;
}

export function saveTransferCache(list: readonly TorrentTelemetry[], options?: { async?: boolean }): void {
  const isAsync = options?.async === true;
  if (lastSaved !== null && (isAsync || !asyncPending) && sameCachedList(lastSaved, list)) return;
  try {
    const next = list.map(toCached);
    const payload = JSON.stringify(next);
    if (isAsync) {
      lastSaved = next;
      const seq = ++writeSeq;
      asyncPending = true;
      void kvSetAsync(KEY, payload).finally(() => {
        if (writeSeq === seq) asyncPending = false;
      });
    } else {
      kvSet(KEY, payload);
      lastSaved = next;
      ++writeSeq;
      asyncPending = false;
    }
  } catch {
    // the cache is an optimisation only
  }
}
