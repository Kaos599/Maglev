// Watch list persistence with an injected storage, so it runs in Node tests. The app binds expo-sqlite in store.ts.
import { addWatch, normalizeWatches, type AddResult, type Watch, type WatchInput } from './logic.ts';

export const WATCH_KEY = 'maglev.watch.v1';

export interface SyncStorage {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string | ((previous: string | null) => string)): void;
}

export interface WatchStore {
  list(): Watch[];
  save(list: readonly Watch[]): void;
  add(input: WatchInput, now?: number): AddResult;
  update(id: string, patch: Partial<Watch>): Watch[];
  remove(id: string): Watch[];
}

export function createWatchStore(storage: SyncStorage, key = WATCH_KEY): WatchStore {
  const read = (): Watch[] => {
    try {
      const raw = storage.getItemSync(key);
      return raw ? normalizeWatches(JSON.parse(raw)) : [];
    } catch {
      return [];
    }
  };
  const write = (list: readonly Watch[]): void => {
    try {
      storage.setItemSync(key, JSON.stringify(list));
    } catch {
      // Storage unavailable: the change lasts until the app closes.
    }
  };
  return {
    list: read,
    // A background check owns only the progress fields. Merge into the latest
    // list inside SQLite so it cannot revert a restore, pause or removal.
    save(list) {
      storage.setItemSync(key, latest => {
        const raw = latest === null ? [] : JSON.parse(latest);
        const current = normalizeWatches(raw);
        if (!Array.isArray(raw) || current.length !== raw.length) throw new Error('Unreadable watches');
        return JSON.stringify(current.map((w, index) => {
          const check = list.find(row => row.id === w.id && row.query === w.query && row.category === w.category);
          if (!check || w.paused || check.lastCheckedAt <= w.lastCheckedAt) return raw[index];
          const { lastCheckedAt, lastNewAt, lastNewName, seen } = check;
          return { ...raw[index], lastCheckedAt, lastNewAt, lastNewName, seen };
        }));
      });
    },
    add(input, now = Date.now()) {
      const r = addWatch(read(), input, now);
      if (r.ok) write(r.list);
      return r;
    },
    update(id, patch) {
      const next = read().map((w) => (w.id === id ? { ...w, ...patch, id: w.id } : w));
      write(next);
      return next;
    },
    remove(id) {
      const next = read().filter((w) => w.id !== id);
      write(next);
      return next;
    },
  };
}
