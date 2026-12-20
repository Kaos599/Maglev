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

  async function read(): Promise<Login[]> {
    const raw = await store.getItemAsync(key);
    if (raw === null) return [];
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows) || !rows.every((r) => r && [r.origin, r.realm, r.username, r.password].every((v) => typeof v === 'string'))) {
      throw new Error('Unreadable sign-ins');
    }
    return rows;
  }

  function change(site: Site, login?: Login) {
    const next = pending.then(async () => {
      const rows = (await read()).filter((r) => !matches(r, site));
      if (login) {
        const { origin, realm, username, password } = login;
        rows.push({ origin, realm, username, password });
      }
      if (rows.length) await store.setItemAsync(key, JSON.stringify(rows));
      else await store.deleteItemAsync(key);
    });
    pending = next.catch(() => {});
    return next;
  }

  return {
    list: () => pending.then(read),
    async lookup(site: Challenge) {
      if (!canRemember(site) || !site.reuse) return undefined;
      return (await pending.then(read)).find((r) => matches(r, site));
    },
    save: (login: Login) => change(login, login),
    remove: (site: Site) => change(site),
  };
}
