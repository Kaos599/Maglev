import { maglevEngine } from 'maglev-engine';
// The watch list for the app: expo-sqlite kv-store, a live hook, and the sync to the background job.
import { useSyncExternalStore } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { createWatchStore, WATCH_KEY } from './storeCore';
import { cancelWatchNotification } from './native';
import { MAX_WATCHES, checkedWatches, watchIdentity, sameWatch, type AddResult, type Watch, type WatchInput } from './logic';

const core = createWatchStore(Storage);

let cache: Watch[] | null = null;
const listeners = new Set<() => void>();
/** Set by task.ts so this file does not import the background task (and the whole search stack) at startup. */
let afterChange: ((list: Watch[]) => void) | null = null;

export function onWatchesChanged(fn: (list: Watch[]) => void): void {
  afterChange = fn;
}

function commit(next: Watch[]): Watch[] {
  cache = next;
  listeners.forEach((l) => l());
  try {
    afterChange?.(next);
  } catch {
    // The job is re-synced at the next app start.
  }
  return next;
}

function getWatches(): Watch[] {
  if (!cache) cache = core.list();
  return cache;
}

/** The background job writes from another JS context: call this when the app comes to the front. */
export function refreshWatches(): void {
  cache = core.list();
  listeners.forEach((l) => l());
}

export function addWatchToStore(input: WatchInput): AddResult {
  const r = core.add(input);
  if (r.ok) {
    void maglevEngine.noteNewsUse('watches');
    commit(core.list());
  }
  return r;
}

export function updateWatchInStore(id: string, patch: Partial<Watch>): void {
  commit(core.update(id, patch));
}

export function removeWatchFromStore(id: string): void {
  cancelWatchNotification(id);
  commit(core.remove(id));
}

/** Restore is never permission for a background search or a mobile data request. */
export function importWatches(raw: unknown): void {
  const saved = Storage.getItemSync(WATCH_KEY);
  const parsed = saved === null ? [] : JSON.parse(saved);
  const current = checkedWatches(parsed);
  const added: Watch[] = [];
  for (const w of checkedWatches(raw)) {
    const match = current.find(x => x.id === w.id || watchIdentity(x) === watchIdentity(w));
    if (match) {
      if (match.id !== w.id || watchIdentity(match) !== watchIdentity(w)) throw new Error('Conflicting watch');
      continue;
    }
    added.push({ ...w, paused: true, mobileData: false, seen: [], lastCheckedAt: 0, lastNewAt: 0, lastNewName: '' });
  }
  if (!added.length) return;
  if (current.length + added.length > MAX_WATCHES) throw new Error('Watch list full');
  // Keep local rows byte-for-field, including fields unknown to this version.
  const encoded = JSON.stringify([...parsed, ...added]);
  Storage.setItemSync(WATCH_KEY, latest => {
    if (latest !== saved) throw new Error('Watches changed during restore');
    return encoded;
  });
  if (Storage.getItemSync(WATCH_KEY) !== encoded) throw new Error('Watch write failed');
  commit([...current, ...added]);
  void maglevEngine.noteNewsUse('watches');
}

/** What the Assistant's runner needs (ToolRunnerDeps.watch). */
export const watchApi = {
  count: () => core.list().length,
  has: (query: string, category: string) => core.list().some((w) => sameWatch(w, { query, category })),
  add: (input: WatchInput): { ok: true } | { ok: false; error: string } => {
    const r = addWatchToStore(input);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  },
};

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useWatches(): Watch[] {
  return useSyncExternalStore(subscribe, getWatches, getWatches);
}
