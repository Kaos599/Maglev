/**
 * A stand-in for the Kotlin store, for looking at the screens on the web in development. bridge.ts loads it only under
 * __DEV__ on the web, so no release has it. Every site, name and password here is made up. Nothing is written anywhere.
 */
import type { PasswordEvents, PasswordFailure, PasswordOffer, PasswordRow, PasswordsApi, PasswordsStatus } from './types';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';

type Entry = PasswordRow & { password: string; previous: string[] };
const at = 1766620800000;
const entry = (id: string, host: string, username: string, password: string, more: Partial<Entry> = {}): Entry => ({
  id, origin: `https://${host}`, host, username, password, previous: [], realm: null, lost: false, hasPrevious: false, worked: true, addedBy: 'page', changedAt: at, usedAt: null, ...more,
});

let rows: Entry[] = [
  entry('p1', 'cloud.example.com', 'anna@example.org', 'green-bicycle-77'),
  entry('p2', 'forum.example.net', 'anna_reads', 'paper-lantern-08', { previous: ['old-lantern-07'], hasPrevious: true, worked: false }),
  entry('p3', 'nas.example.com', 'admin', 'quiet-harbour-3', { realm: 'Media', addedBy: 'box' }),
  entry('p4', 'shop.example.org', 'anna@example.org', 'blue-kettle-41', { previous: ['blue-kettle-40'], hasPrevious: true }),
  entry('p5', 'shop.example.org', 'work@example.org', '', { lost: true }),
];
let never = ['https://bank.example.com'];
let status: Omit<PasswordsStatus, 'saved' | 'lost' | 'never'> = {
  inCharge: 'maglev', chosen: null, phoneApp: { set: true, name: 'Example Keys' }, canSave: true, whyNot: null, asking: true, firstLine: true, undo: null, revision: 1,
};
let offer: PasswordOffer | null = { offerId: 'o1', kind: 'save', origin: 'https://news.example.org', username: 'anna@example.org', accounts: [] };
let nextId = 10;

const listeners = new Map<string, Set<(e: never) => void>>();
const emit = <K extends keyof PasswordEvents>(name: K, e: PasswordEvents[K]) => listeners.get(name)?.forEach((fn) => fn(e as never));
const changed = () => {
  status = { ...status, revision: status.revision + 1 };
  emit('onPasswordsChanged', { revision: status.revision });
};
const ok = <T extends object>(value: T = {} as T) => ({ ok: true as const, ...value });
const fail = (code: string, details?: Record<string, unknown>): PasswordFailure => ({ ok: false, code, details });
const now = () => ok({ ...status, saved: rows.length, lost: rows.filter((r) => r.lost).length, never: never.length });
const wait = () => new Promise((r) => setTimeout(r, 300));
const endOffer = () => {
  offer = null;
  emit('onPasswordOffer', { offer });
};

export const mockPasswords: PasswordsApi & { addListener<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): { remove(): void } } = {
  addListener(name, fn) {
    const set = listeners.get(name) ?? new Set();
    listeners.set(name, set);
    set.add(fn as never);
    return { remove: () => void set.delete(fn as never) };
  },
  passwordsStatus: async () => now(),
  passwordsSetCharge: async (who) => {
    status = { ...status, inCharge: who, chosen: who };
    endOffer();
    changed();
    return now();
  },
  passwordsSetAsking: async (asking) => {
    status = { ...status, asking };
    if (!asking) endOffer();
    return ok();
  },
  passwordsLineShown: async () => {
    status = { ...status, firstLine: false };
    return ok();
  },
  passwordsList: async () => ok({ entries: rows.map(({ password: _p, previous: _q, ...row }) => row), never }),
  passwordAdd: async ({ address, username, password }) => {
    const host = address.trim().replace(/^https:\/\//, '').split('/')[0];
    if (/^http:/.test(address.trim())) return fail('PW_NOT_SECURE');
    if (!/^[^\s.]+(\.[^\s.]+)+$/.test(host)) return fail('PW_BAD_ADDRESS');
    if (!password) return fail('PW_EMPTY');
    const same = rows.find((r) => r.host === host && r.username === username);
    if (same) return fail('PW_EXISTS', { id: same.id });
    const id = `p${nextId++}`;
    rows = [...rows, entry(id, host, username, password, { addedBy: 'hand', worked: false })].sort((a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username));
    changed();
    return ok({ id });
  },
  passwordShow: async (id) => {
    await wait();
    const r = rows.find((x) => x.id === id);
    return !r ? fail('PW_GONE') : r.lost ? fail('PW_KEY_LOST') : ok({ password: r.password });
  },
  passwordCopy: async (id) => (rows.find((x) => x.id === id)?.lost ? fail('PW_KEY_LOST') : ok()),
  passwordEditBegin: async (id) => {
    const r = rows.find((x) => x.id === id);
    return r ? ok({ ticket: id, username: r.username, password: r.lost ? null : r.password }) : fail('PW_GONE');
  },
  passwordEditSave: async (id, { username, password }) => {
    const r = rows.find((x) => x.id === id);
    if (!r) return fail('PW_GONE');
    const other = rows.find((x) => x.id !== id && x.host === r.host && x.username === username);
    if (other) return fail('PW_EXISTS', { id: other.id });
    if (password === '' || (r.lost && !password)) return fail('PW_EMPTY');
    rows = rows.map((x) => (x.id !== id ? x : { ...x, username, lost: false, password: password ?? x.password, previous: password && x.password ? [x.password, ...x.previous] : x.previous, hasPrevious: !!password || x.hasPrevious, worked: false }));
    changed();
    return ok();
  },
  passwordEditDrop: async () => ok(),
  passwordRestorePrevious: async (id) => {
    rows = rows.map((x) => (x.id === id && x.previous.length ? { ...x, password: x.previous[0], previous: [...x.previous.slice(1), x.password], worked: false } : x));
    changed();
    return ok();
  },
  passwordDelete: async (id) => {
    rows = rows.filter((x) => x.id !== id);
    changed();
    return ok();
  },
  passwordsNeverRemove: async (origin) => {
    never = never.filter((x) => x !== origin);
    changed();
    return ok();
  },
  passwordsFinishClearReview: async () => ok({}),
  // This store can always be read, so there is nothing this may delete.
  passwordsClearUnreadable: async () => fail('PW_CLEAR_CHANGED'),
  passwordsClear: async () => {
    const removed = rows.length;
    rows = [];
    never = [];
    status = { ...status, undo: null };
    endOffer();
    changed();
    return ok({ removed });
  },
  passwordOffer: async () => ok({ offer }),
  passwordOfferSeen: async () => ok(),
  passwordOfferShow: async () => ok({ password: 'copper-window-12' }),
  passwordOfferAnswer: async (_id, { answer, username }) => {
    if (!offer) return fail('PW_OFFER_GONE');
    const { origin } = offer;
    if (answer === 'never') never = [...never, origin];
    if (answer === 'save') rows = [...rows, entry(`p${nextId++}`, origin.slice(8), username ?? '', 'copper-window-12')];
    endOffer();
    changed();
    return ok(answer === 'save' ? { result: 'saved' as const } : {});
  },
  passwordFill: async (_f, id, other) => {
    const r = rows.find((x) => x.id === id);
    if (r?.lost) return fail('PW_KEY_LOST');
    return r && r.host !== 'shop.example.org' && !other ? fail('PW_OTHER_ADDRESS', { savedFor: r.origin, fillOn: 'https://shop.example.org' }) : ok();
  },
  passwordsForSite: async (origin) => ok({ names: rows.filter((r) => r.origin === origin).map(({ id, origin: from, username, realm, lost }) => ({ id, origin: from, username, realm, lost })), canSave: origin.startsWith('https://'), inCharge: status.inCharge }),
  // The engine's stand-in keeps such a download waiting, so the site's no is the answer to look at.
  passwordsForDownload: async () => ok({ answered: true, names: rows.filter((r) => r.realm === 'Media').map(({ id, username }) => ({ id, username })) }),
  passwordsForLink: async () => ok({ answered: true, names: rows.filter((r) => r.realm === 'Media').map(({ id, username }) => ({ id, username })) }),
  passwordSignInDownload: async () => {
    await wait();
    return fail('AUTH_REQUIRED');
  },
  passwordsImportOpen: async () => {
    await wait();
    return ok({
      importId: 'i1', new: 112, same: 9, differsCount: 4,
      differs: [{ origin: 'https://shop.example.org', username: 'anna@example.org', realm: null }, { origin: 'https://nas.example.com', username: 'admin', realm: 'Media' }],
      leftOut: [{ line: 14, why: 'app', origin: null, title: 'Example Notes' }, { line: 20, why: 'app', origin: null, title: 'Example Mail' }, { line: 31, why: 'http', origin: 'http://router.example', title: 'Router' }], // i18n-ok: Fixed sample document titles.
      leftOutCounts: { app: 2, http: 1 }, repeated: 0, severalAccounts: 1, alsoHas: { note: 3 }, cut: false,
    });
  },
  passwordsImportApply: async (_id, differs) => {
    await wait();
    const undo = { at, added: 112, replaced: differs === 'replace' ? 4 : 0 };
    status = { ...status, undo };
    changed();
    return ok({ added: 112, replaced: differs === 'replace' ? 4 : 0, kept: differs === 'replace' ? 0 : 4, same: 9, keepFileFirst: true, undo });
  },
  passwordsImportDrop: async () => ok(),
  passwordsImportUndo: async () => {
    status = { ...status, undo: null };
    changed();
    return ok({ removed: 112, restored: 0, kept: 0 });
  },
  passwordsImportDeleteFile: async () => ok({ result: 'deleted' as const }),
  passwordsExport: async () => ok({ name: 'maglev-passwords-2026-01-01.csv', count: rows.length, lost: 1, unopened: 0 }),
  passwordsMoveOld: async () => ok({ moved: 0, kept: 0 }),
};
