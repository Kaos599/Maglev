import type * as SecureStore from 'expo-secure-store';

type Site = { origin: string; realm: string };
export type Login = Site & { username: string; password: string };
type Challenge = Site & { privateMode: boolean; reuse: boolean };
type Store = Pick<typeof SecureStore, 'getItemAsync' | 'setItemAsync' | 'deleteItemAsync'>;

const key = 'browser.httpAuth';
const matches = (a: Site, b: Site) => a.origin === b.origin && a.realm === b.realm;

export function canRemember(site: Challenge) {
  return !site.privateMode && site.origin.startsWith('https://');
}

/** Keep the index encrypted too. Serialize edits from different tabs so one save cannot drop another. */
export function httpAuthStore(store: Store) {
  let pending = Promise.resolve();
  // A lookup or page acceptance can finish after a clear. Invalidate just the affected attempts.
  const attempts = new Set<{ origin: string }>();

  async function unlessCleared<T, R>(origin: string, result: Promise<T>, apply: (value: T) => R) {
    const attempt = { origin };
    attempts.add(attempt);
    try {
      const value = await result;
      if (attempts.has(attempt)) return apply(value);
    } finally {
      attempts.delete(attempt);
    }
  }

  async function read(): Promise<Login[]> {
    const raw = await store.getItemAsync(key);
    if (raw === null) return [];
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows) || !rows.every((r) => r && [r.origin, r.realm, r.username, r.password].every((v) => typeof v === 'string'))) {
      throw new Error('Unreadable sign-ins');
    }
    return rows;
  }

  function enqueue(write: () => Promise<void>) {
    const next = pending.then(write);
    pending = next.catch(() => {});
    return next;
  }

  function change(remove: (row: Login) => boolean, login?: Login) {
    return enqueue(async () => {
      const saved = await read();
      const rows = saved.filter((r) => !remove(r));
      if (!login && rows.length === saved.length) return;
      if (login) {
        const { origin, realm, username, password } = login;
        rows.push({ origin, realm, username, password });
      }
      if (rows.length) await store.setItemAsync(key, JSON.stringify(rows));
      else await store.deleteItemAsync(key);
    });
  }

  const save = (login: Login) => change((row) => matches(row, login), login);
  return {
    list: () => pending.then(read),
    async lookup(site: Challenge) {
      if (!canRemember(site) || !site.reuse) return undefined;
      return unlessCleared(site.origin, pending.then(read), (rows) => rows.find((r) => matches(r, site)));
    },
    save,
    async saveIfAccepted(login: Login, accepted: Promise<boolean>) {
      await unlessCleared(login.origin, accepted, (ok) => ok ? save(login) : undefined);
    },
    remove: (site: Site) => change((row) => matches(row, site)),
    clearAll() {
      attempts.clear();
      // A corrupt or unreadable item must still be erasable.
      return enqueue(() => store.deleteItemAsync(key));
    },
    async clearSite(url: string, privateMode: boolean) {
      if (privateMode || !url) return;
      const { origin, protocol } = new URL(url);
      if (protocol !== 'https:') return;
      for (const attempt of attempts) {
        if (attempt.origin === origin) attempts.delete(attempt);
      }
      await change((row) => row.origin === origin);
    },
  };
}
