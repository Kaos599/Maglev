/**
 * Small synchronous string store over expo-sqlite/kv-store.
 * Falls back to memory when the native module is missing (Node tests, web).
 */
interface SyncKv {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync?(key: string): boolean | void;
}

const memory = new Map<string, string>();
let kv: SyncKv | null | undefined;
let recoveredKv: SyncKv | null = null;

function openKv(): SyncKv | null {
  const mod = require('expo-sqlite/kv-store');
  const candidate = mod?.default ?? mod?.Storage ?? mod;
  if (!candidate || typeof candidate.getItemSync !== 'function' || typeof candidate.setItemSync !== 'function') return null;
  candidate.getItemSync('__probe__');
  return candidate as SyncKv;
}

function getKv(): SyncKv | null {
  if (kv !== undefined) return kv;
  try {
    kv = openKv();
  } catch {
    kv = null;
  }
  return kv;
}

function durableKv(): SyncKv {
  if (kv) return kv;
  const store = recoveredKv ?? openKv();
  if (!store) throw new Error('The preferences store is unavailable');
  // Other preference modules may already have cached defaults after a failed probe.
  // Keep their writes on the session fallback so they cannot overwrite saved records.
  recoveredKv = store;
  return store;
}

/** Reads native storage even when the earlier best-effort open fell back to memory. */
export function kvGetDurable(key: string): string | null {
  return durableKv().getItemSync(key);
}

/** Acknowledges a write only after native storage succeeded. */
export function kvSetDurable(key: string, value: string): void {
  durableKv().setItemSync(key, value);
  memory.set(key, value);
}

export function kvGet(key: string): string | null {
  try {
    const store = getKv();
    if (store) return store.getItemSync(key);
  } catch {
    // use the memory copy
  }
  return memory.get(key) ?? null;
}

export function kvRemove(key: string): void {
  memory.delete(key);
  try {
    getKv()?.removeItemSync?.(key);
  } catch {
    // The memory copy is already gone.
  }
}

export function kvSet(key: string, value: string): void {
  memory.set(key, value);
  try {
    getKv()?.setItemSync(key, value);
  } catch {
    // memory copy already holds it
  }
}
