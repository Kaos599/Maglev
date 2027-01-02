#!/usr/bin/env node
// Run with node --experimental-strip-types scripts/test-backup-preservation.js
// Keep export read failures in the existing backup check chain.
require('./test-backup-read-errors.js');
require('./test-backup-history-retention.js');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const F = require('../utils/backup/format.ts');
const K = F.PREF_KEYS;
const H = require('../utils/backup/history.ts');
const A = require('../utils/prefs/assistant.ts');
const { createHistoryStore } = require('../utils/history/store.ts');

function compile(path) {
  const js = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  return (imports) => {
    const out = {};
    new Function('require', 'exports', js)((id) => imports[id] ?? {}, out);
    return out;
  };
}
const storageModule = compile('node_modules/expo-sqlite/src/Storage.ts');
const ioModule = compile('utils/backup/io.ts');
const feedsModule = compile('utils/feeds.ts');
const rulesModule = compile('utils/prefs/feedAutomation.ts');
const searchModule = compile('utils/prefs/search.ts');
const browserModule = compile('utils/prefs/browser.ts');
const scheduleModule = compile('utils/prefs/schedule.ts');

const statsPrefsModule = compile('utils/stats/prefs.ts');
const clipboardModule = compile('utils/prefs/clipboard.ts');
const settingsModule = compile('modules/maglev-engine/src/MaglevSettingsStore.ts');
const types = require('../modules/maglev-engine/src/MaglevSettings.types.ts');

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const faults = {};
  // Use the actual Expo updater transaction. Only the native SQLite driver is
  // replaced, with a private database and failures at individual SQL statements.
  const driver = {
    execSync: (sql) => db.exec(sql),
    getFirstSync(sql, ...args) {
      if (faults.read && faults.read === args[0]) throw Error('unavailable');
      return db.prepare(sql).get(...args);
    },
    runSync(sql, ...args) {
      if (faults.write && faults.write === args[0]) throw Error('full');
      return db.prepare(sql).run(...args);
    },
    withTransactionSync(fn) {
      db.exec('BEGIN');
      try {
        fn();
        if (faults.commit) throw Error('commit failed');
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  const storage = storageModule({
    'await-lock': { default: class {} }, './index': { openDatabaseSync: () => driver },
  }).default;
  storage.getItemSync('initialize');
  const set = (key, value) => db.prepare('INSERT OR REPLACE INTO storage VALUES (?, ?)').run(key, value);
  const seed = (key, value) => set(key, JSON.stringify(value));
  const read = (key) => JSON.parse(db.prepare('SELECT value FROM storage WHERE key = ?').get(key)?.value ?? null);
  const kv = {
    kvGet(key) { try { return storage.getItemSync(key); } catch { return null; } },
    kvSet(key, value) { try { storage.setItemSync(key, value); } catch { /* The real wrapper keeps only memory. */ } },
  };
  const history = {
    exec: async (sql) => db.exec(sql),
    run: async (sql, args = []) => db.prepare(sql).run(...args),
    all: async (sql, args = []) => db.prepare(sql).all(...args),
  };
  let openWriters = 0;
  const sqlite = {
    async closeAsync() { openWriters--; },
    async withExclusiveTransactionAsync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        await fn({ runAsync: history.run, getFirstAsync: async (sql, args) => (await history.all(sql, args))[0] });
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  const secure = { getItemAsync: async () => null };
  const assistant = A.createAssistantPrefsStore({ getItem: kv.kvGet, setItem: kv.kvSet }, {});
  const sent = [], files = [];
  const stats = { records: [], daily: [], monthly: [] };
  const engine = { setFeedAutomation: async (config) => { sent.push(config); return { ok: true }; }, debridAccounts: async () => ({ ok: true, accounts: [] }) };
  const mocks = {
    'expo-constants': { default: { expoConfig: {} } },
    'expo-sqlite/kv-store': { default: storage, Storage: storage },
    'expo-secure-store': secure, 'expo-sqlite': { openDatabaseAsync: async () => { openWriters++; return sqlite; } },
    'expo-file-system': { Directory: { pickDirectoryAsync: async () => ({
      uri: 'content://fixture', list: () => [], createFile: name => {
        const file = { name, size: 0, uri: 'content://fixture/test', write(text) { this.written = text; }, text() { return this.written; } };
        files.push(file);
        return file;
      },
    }) } },
    'maglev-engine': { maglevEngine: engine, settingsStore: { getSettings: () => null } },
    '../stats': { getStatsStore: async () => ({ exportSection: async () => stats }) },
    '../stats/backup': require('../utils/stats/backup.ts'),
    '../prefs/kv.ts': kv, '../prefs/kv': kv, './kv.ts': kv, './kv': kv,
    '../history/db': { openHistoryDb: async () => history }, './history': H,
    '../prefs/assistant': A, '../prefs/assistantApp': { assistantPrefs: assistant },
    '../../constants/settingsBCopy.ts': require('../constants/settingsBCopy.ts'),
    react: { useSyncExternalStore: (_, get) => get() },
    './feedsBadge': { countNewFromStored: () => 0, setFeedsNewCount() {} },
    '../search/aggregate.ts': { PROVIDERS: [] },
    '../search/clearance.ts': { hydrateClearances() {}, onClearancesChange() {} },
    '../linkRecognised': require('../utils/linkRecognised.ts'),
    './format': F, './export': require('../utils/backup/export.ts'), './import': require('../utils/backup/import.ts'),
  };
  mocks['../feeds'] = feedsModule(mocks);
  const rules = mocks['../prefs/feedAutomation'] = rulesModule(mocks);
  const search = mocks['../prefs/search'] = searchModule(mocks);
  const browser = mocks['../prefs/browser'] = browserModule(new Proxy(mocks, {
    get(target, key) {
      if (key in target) return target[key];
      if (key.endsWith('.ts')) return require('../utils/prefs/' + key);
    },
  }));
  const schedule = mocks['../prefs/schedule'] = scheduleModule(mocks);
  const reopenSchedule = () => scheduleModule(mocks);
  const statsPrefs = mocks['../stats/prefs'] = statsPrefsModule(mocks);
  const clipboard = mocks['../prefs/clipboard'] = clipboardModule(mocks);
  const loadSettings = () => settingsModule({
    ...mocks, './MaglevSettings.types.ts': types,
    './savedFolders.ts': require('../modules/maglev-engine/src/savedFolders.ts'),
    './sortFolders.ts': require('../modules/maglev-engine/src/sortFolders.ts'),
  });
  const reboot = () => Object.assign(mocks['maglev-engine'], types, loadSettings());
  reboot();
  const io = ioModule(mocks);
  const restore = (part, prefs, extra = {}) => io.applyBackup({
    settings: null, prefs, torrents: [], downloads: [], parts: [part], ...extra,
  }, new Set([part]));
  const restart = () => rulesModule({ ...mocks, '../feeds': feedsModule(mocks) });
  return { storage, statsPrefs, clipboard, reboot, loadSettings, mocks, db, history, seed, read, set, faults, secure, assistant, sent, files, rules, search, browser, io, restore,
    engine, stats, schedule, reopenSchedule, restart, writers: () => openWriters };
}

const page = (i) => ({ url: 'https://incoming.example/' + i, title: '', host: 'incoming.example',
  firstVisited: Date.now(), lastVisited: Date.now(), visits: 1 });
const feed = (id, host = id) => ({ id, name: id, url: 'https://' + host + '.example/rss' });
const source = (id, host) => ({ ...feed(id, host), categories: ['tv', 'movies'] });
const rule = (id, feedIds) => ({ id, name: id, feedIds, enabled: true, include: 'test', exclude: '', episodes: 'all', startPaused: false });
const automation = (rules) => ({ enabled: true, intervalMins: 30, rules });

test('overflow fails the whole history transaction and local pages survive restart and periodic pruning', async (t) => {
  const { db, history, restore } = fixture(t);
  const open = () => createHistoryStore(history, () => ({ saveHistory: true, clearHistoryOnClose: false }));
  const store = open();
  await store.init();
  await store.recordVisit({ url: 'https://local.example/', title: 'local' }, Date.now() - 5000);
  const result = await restore('history', {}, { history: Array.from({ length: 10000 }, (_, i) => page(i)) });
  const restarted = open();
  await restarted.init();
  for (let i = 0; i < 50; i++) await restarted.recordVisit({ url: 'https://visit.example/' + i, title: '' });
  assert.equal(db.prepare("SELECT title FROM pages WHERE host = 'local.example'").get()?.title, 'local');
  assert.equal(db.prepare("SELECT count(*) AS n FROM pages WHERE host = 'incoming.example'").get().n, 0);
  assert.equal(result.historyFailed, true);
  assert.equal((await restore('history', {}, { history: [page(1)] })).historyAdded, 1);
});

test('an expired visit still on disk is neither exported nor removed from local history', async (t) => {
  const f = fixture(t);
  const then = Date.now() - 91 * 86400000;
  const store = createHistoryStore(f.history, () => ({ saveHistory: true, clearHistoryOnClose: false }));
  await store.init(then);
  await store.recordVisit({ url: 'https://retention.example/path', title: 'Old' }, then);
  assert.equal((await f.io.exportBackup({ parts: ['history'] })).reason, 'empty');
  assert.equal(f.files.length, 0);
  await store.recordVisit({ url: 'https://current.example/path', title: 'Current' });
  assert.equal((await f.io.exportBackup({ parts: ['history'] })).ok, true);
  assert.doesNotMatch(f.files.at(-1).written, /retention.example/);
  const parsed = require('../utils/backup/migrate.ts').parseBackup(f.files.at(-1).written);
  assert.equal((await fixture(t).io.applyBackup(parsed.backup, new Set(['history']))).historyAdded, 1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM pages').get().n, 2);
});

test('a stream without a saved page keeps its expired receipt and never starts', async (t) => {
  const f = fixture(t);
  const stream = { id: 'dl_a', name: 'example.mp4', state: 'paused', privateTab: false, stream: true,
    backupLinkWhole: true, urlDisplay: 'https://example.test/file.m3u8' };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [], downloads: [stream] });
  assert.equal((await f.io.exportBackup({ parts: ['downloads'] })).ok, true);
  const parsed = require('../utils/backup/migrate.ts').parseBackup(f.files.at(-1).written);
  const dest = fixture(t);
  dest.engine.listTorrents = async () => ({ ok: true, torrents: [], downloads: [] });
  const result = await dest.io.applyBackup(parsed.backup, new Set(['downloads']));
  assert.equal(result.downloadsExpired, 1);
  assert.equal(result.downloadsAdded + result.downloadsQueued + result.downloadsFailed, 0);
});

test('history receipt reports expired and future rows without crediting them as restored', async (t) => {
  const { db, restore } = fixture(t);
  const now = Date.now();
  const day = 86_400_000;
  const expired = { ...page(1), firstVisited: now - 91 * day, lastVisited: now - 91 * day };
  const future = { ...page(2), firstVisited: now + day, lastVisited: now + day };
  const current = page(3);
  const result = await restore('history', {}, { history: [expired, future, current] });
  assert.equal(result.historyFailed, false);
  assert.equal(result.historyAdded, 1);
  assert.equal(result.historySkipped, 2);
  assert.deepEqual(db.prepare('SELECT url FROM pages').all().map((row) => row.url), [current.url]);
});

test('exact fit, duplicates at capacity and no replacement of local visits', async (t) => {
  const { db, history, restore } = fixture(t);
  await createHistoryStore(history, () => ({})).init();
  db.exec(`WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i<9998)
    INSERT INTO pages SELECT 'https://incoming.example/'||i,'local','incoming.example',1,2,3 FROM n`);
  for (const expected of [1, 0]) {
    const r = await restore('history', {}, { history: [page(0), page(9999)] });
    assert.equal(r.historyFailed, false);
    assert.equal(r.historyAdded, expected);
  }
  assert.equal(db.prepare('SELECT visits FROM pages WHERE url=?').get(page(0).url).visits, 3);
});

const listed = { id: 'a'.repeat(40), name: 'Public', metadataKnown: true, privateDiscovery: false, addedAt: 100, backupInstanceId: 'e'.repeat(32) };
for (const mode of ['failed', 'thrown', 'partial']) {
  test('unreadable public detail stops export before file creation and Last backup: ' + mode, async (t) => {
    const { engine, files, seed, io } = fixture(t);
    seed('maglev.backup.lastAt.v1', 312);
    const rows = [listed, { ...listed, id: 'b'.repeat(40) }];
    engine.listTorrents = async () => ({ ok: true, torrents: mode === 'partial' ? rows : [listed] });
    engine.getDetail = async (id) => {
      if (mode === 'thrown') throw Error('unavailable');
      if (mode === 'partial' && id === listed.id) return { ok: true, snapshot: listed, trackers: [], files: [] };
      return { ok: false, code: 'ENGINE_UNAVAILABLE' };
    };
    const opts = { parts: ['torrents'] };
    await assert.rejects(io.collectBackup(opts));
    const result = await io.exportBackup(opts);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'transfers');
    assert.equal(files.length, 0);
    assert.equal(io.getLastBackupAt(), 312);
  });
}

test('a missing transfer list cannot be hidden by successful browser collection', async (t) => {
  const { engine, io, seed, files } = fixture(t);
  seed(K.browser, { desktopMode: true });
  seed('maglev.backup.lastAt.v1', 123);
  for (const list of [() => { throw Error('unavailable'); }, () => ({ ok: false }),
    () => ({ ok: true, torrents: [] }), () => ({ ok: true, downloads: [] })]) {
    engine.listTorrents = list;
    const r = await io.exportBackup({ parts: ['browser', 'torrents', 'downloads'] });
    assert.deepEqual(r, { ok: false, folder: false, reason: 'transfers' });
    assert.equal(files.length, 0);
    assert.equal(io.getLastBackupAt(), 123);
  }
});

test('empty and privacy-only exports are refused while eligible selections still save', async (t) => {
  const { engine, io, seed, files, stats } = fixture(t);
  seed('maglev.backup.lastAt.v1', 150);
  seed(K.bookmarks, []);
  seed(K.bookmarkFolders, []);
  let reads = 0;
  engine.listTorrents = async () => ({ ok: true, torrents: [{ ...listed, privateDiscovery: true }], downloads: [] });
  engine.getDetail = async () => { reads++; throw Error('private'); };
  for (const opts of [{ parts: ['torrents'] }, { parts: ['downloads'] }, { parts: ['browser'] }, { parts: ['bookmarks'] }, { parts: [], includeStats: true }]) {
    assert.equal((await io.exportBackup(opts)).reason, 'empty');
  }
  assert.equal(io.getLastBackupAt(), 150);
  assert.equal(files.length, 0);
  assert.equal(reads, 0);
  seed(K.browser, { desktopMode: true });
  assert.equal((await io.exportBackup({ parts: ['browser', 'torrents'] })).ok, true);
  assert.deepEqual(F.availableParts(JSON.parse(files[0].written)), ['browser']);
  assert.ok(io.getLastBackupAt() > 150);
  stats.daily.push({ day: '2026-01-01', downloaded: 70 });
  assert.equal((await io.exportBackup({ parts: [], includeStats: true })).ok, true);
  assert.equal(JSON.parse(files[1].written).stats.daily[0].downloaded, 70);
  assert.equal(reads, 0);
});

test('an explicitly empty torrent file selection is a usable backup', async (t) => {
  const { engine, io, files } = fixture(t);
  engine.listTorrents = async () => ({ ok: true, torrents: [listed] });
  engine.getDetail = async () => ({ ok: true, snapshot: listed, trackers: [], files: [{ index: 0, included: false }] });
  assert.equal((await io.exportBackup({ parts: ['torrents'] })).ok, true);
  assert.deepEqual(JSON.parse(files[0].written).torrents[0].onlyFiles, []);
});

test('device collection requires the same public finish in both snapshots and the stored record', async (t) => {
  const { io, engine, stats } = fixture(t);
  const snapshot = { id: 'c'.repeat(40), name: 'Public', metadataKnown: true, privateDiscovery: false, addedAt: 100, finishedAt: 125, backupInstanceId: 'd'.repeat(32) };
  engine.listTorrents = async () => ({ ok: true, torrents: [snapshot] });
  stats.records.push({ ...snapshot, kind: 'torrent', noSite: 0, source: 'selected', backupPublic: true });
  for (const change of [{}, { finishedAt: 126 }, { stats: { noSite: true } }]) {
    engine.getDetail = async () => ({ ok: true, snapshot: { ...snapshot, ...change }, files: [], trackers: [] });
    const b = await io.collectBackup({ parts: ['torrents'], includeStats: true });
    assert.equal(b.stats.records.length, Object.keys(change).length ? 0 : 1);
    assert.equal('publicStats' in b.torrents[0], !Object.keys(change).length);
  }
  const off = await io.collectBackup({ parts: ['torrents'], includeStats: false });
  assert.equal('publicStats' in off.torrents[0], false);
});

test('export during a private session leaves the live site choices on this phone', async (t) => {
  const { browser, io, read, files } = fixture(t);
  const changes = { allowAdsHosts: ['private-ads.example'], popupAllowHosts: ['private-allow.example'],
    popupBlockHosts: ['private-block.example'], redirectBlockHosts: ['private-from.example'],
    redirectAllowPairs: [['private-from.example', 'private-to.example']] };
  const current = browser.updateBrowserPrefs({ privateBrowsing: true, keepPrivateSiteChoices: false,
    desktopMode: true, browserTextZoom: 125, blockThirdPartyCookies: false, ...changes });
  assert.deepEqual(current.allowAdsHosts, changes.allowAdsHosts);
  // The separate undo record may never have reached storage. A false mode
  // flag during teardown is not evidence that the lists were restored.
  for (const privateBrowsing of [true, false]) {
    const before = browser.updateBrowserPrefs({ privateBrowsing });
    assert.equal((await io.exportBackup({ parts: ['browser'] })).ok, true);
    const text = files.at(-1).written;
    assert.doesNotMatch(text, /private-(ads|block|allow|from|to)\.example/);
    const portable = JSON.parse(text).prefs[K.browser];
    assert.equal(portable.desktopMode, true);
    assert.equal(portable.browserTextZoom, 125);
    assert.equal(portable.blockThirdPartyCookies, false);
    assert.deepEqual(read(K.browser), before);
    assert.deepEqual(browser.getBrowserPrefs(), before);
  }
});

test('browser restore keeps the local privacy choices, saved history and open tabs', async (t) => {
  const { db, history, browser, restore } = fixture(t);
  const local = { saveHistory: true, clearHistoryOnClose: false, suggestFromHistory: false, privateBrowsing: false,
    keepPrivateSiteChoices: false, globalPrivacyControl: true, blockThirdPartyCookies: true, showFrequentSites: false };
  browser.updateBrowserPrefs(local);
  const open = () => createHistoryStore(history, browser.getBrowserPrefs);
  await open().init();
  db.exec("INSERT INTO pages VALUES ('https://local.example/', 'local','local.example',1,unixepoch()*1000,3); INSERT INTO tabs VALUES ('id','https://local.example/','tab',0,NULL,1,NULL)");
  const incoming = Object.fromEntries(Object.entries(local).map(([k, v]) => [k, !v]));
  const r = await restore('browser', { [K.browser]: { ...incoming, browserTextZoom: 125 } });
  await open().init();
  assert.equal(db.prepare('SELECT count(*) n FROM tabs').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM pages').get().n, 1);
  for (const [k,v] of Object.entries(local)) assert.equal(browser.getBrowserPrefs()[k], v, k);
  assert.ok(!r.prefsApplied.includes(K.browser), 'preserved conflicting choices are reported as incomplete');
  assert.equal(browser.getBrowserPrefs().browserTextZoom, 125);
});

test('browser restore applies explicit Dark pages and rejects invalid portable values', async (t) => {
  const f = fixture(t);
  const before = f.browser.updateBrowserPrefs({ privateBrowsing: true, browserTextZoom: 125 });
  const { parseBackup } = require('../utils/backup/migrate.ts');
  const parsed = parseBackup(JSON.stringify({
    format: 'maglev-backup', v: 2, parts: ['browser'],
    prefs: { [K.browser]: { darkPages: false, browserTextZoom: 175 } },
  }));
  assert.equal(parsed.ok, true);
  const result = await f.io.applyBackup(parsed.backup, new Set(['browser']));
  assert.deepEqual(result.prefsApplied, [K.browser]);
  const expected = { ...before, darkPages: false, browserTextZoom: 175 };
  assert.deepEqual(f.read(K.browser), expected);
  assert.deepEqual(f.browser.getBrowserPrefs(), expected);
  const invalid = await f.restore('browser', { [K.browser]: { darkPages: 'true', browserTextZoom: 201 } });
  assert.deepEqual(invalid.prefsApplied, []);
  assert.deepEqual(f.read(K.browser), expected);
  assert.deepEqual(f.browser.getBrowserPrefs(), expected);
});

test('browser restore reports skipped choices and keeps safe changes and local privacy', async (t) => {
  const f = fixture(t);
  const before = f.browser.getBrowserPrefs();
  const r = await f.restore('browser', { [K.browser]: { searchEngine: 'bing', showFilesButton: false, saveHistory: !before.saveHistory } });
  assert.equal(r.prefsApplied.includes(K.browser), false);
  assert.equal(f.browser.getBrowserPrefs().searchEngine, before.searchEngine);
  assert.equal(f.browser.getBrowserPrefs().saveHistory, before.saveHistory);
  assert.equal(f.browser.getBrowserPrefs().showFilesButton, false);
});

test('browser restore cannot discard unknown local fields', async (t) => {
  const f = fixture(t);
  const stored = { ...f.browser.getBrowserPrefs(), futureMetadata: { keep: 'local' } };
  f.seed(K.browser, stored);
  const r = await f.restore('browser', { [K.browser]: { desktopMode: true } });
  assert.equal(r.prefsApplied.includes(K.browser), false);
  assert.deepEqual(f.read(K.browser), stored);
});

test('browser restore cannot discard unknown nested local fields', async (t) => {
  const f = fixture(t);
  const prefs = f.browser.getBrowserPrefs();
  const stored = { ...prefs, filesButtonSpot: { ...prefs.filesButtonSpot, futureField: 'keep' } };
  f.seed(K.browser, stored);
  const r = await f.restore('browser', { [K.browser]: { desktopMode: true } });
  assert.equal(r.prefsApplied.includes(K.browser), false);
  assert.deepEqual(f.read(K.browser), stored);
});

test('browser restore preserves an unknown local scalar choice', async (t) => {
  const f = fixture(t);
  const stored = { ...f.browser.getBrowserPrefs(), searchEngine: 'future-engine' };
  f.seed(K.browser, stored);
  const result = await f.restore('browser', { [K.browser]: { desktopMode: true } });
  assert.equal(result.prefsApplied.includes(K.browser), false);
  assert.deepEqual(f.read(K.browser), stored);
});

test('a changed torrent instance fails export before creating a file', async (t) => {
  const f = fixture(t);
  const original = { ...listed, finishedAt: 125 };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [original] });
  f.seed('maglev.backup.lastAt.v1', 123);
  for (const change of [{ id: 'b'.repeat(40) }, { addedAt: 101 }]) {
    f.engine.getDetail = async () => ({ ok: true, snapshot: { ...original, ...change }, files: [{ index: 1, included: true }], trackers: [] });
    assert.deepEqual(await f.io.exportBackup({ parts: ['torrents'] }), { ok: false, folder: false, reason: 'transfers' });
    assert.equal(f.files.length, 0);
    assert.equal(f.io.getLastBackupAt(), 123);
  }
});

test('same-second replacement cannot mix one torrent with another selection', async (t) => {
  const f = fixture(t);
  const original = { ...listed, name: 'Original', addedAt: 100, finishedAt: 100 };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [original] });
  f.engine.getDetail = async () => ({ ok: true, snapshot: { ...original, name: 'Replacement', backupInstanceId: 'b'.repeat(32) },
    files: [{ index: 0, included: false }, { index: 1, included: true }], trackers: [] });
  f.seed('maglev.backup.lastAt.v1', 123);
  const result = await f.io.exportBackup({ parts: ['torrents'] });
  assert.deepEqual(result, { ok: false, folder: false, reason: 'transfers' });
  assert.equal(f.files.length, 0);
  assert.equal(f.io.getLastBackupAt(), 123);
});

test('same-second old restricted stats cannot be credited to a public torrent', async (t) => {
  const f = fixture(t);
  const original = { ...listed, name: 'Public', addedAt: 100, finishedAt: 100 };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [original] });
  f.engine.getDetail = async () => ({ ok: true, snapshot: original, files: [], trackers: [] });
  f.stats.records.push({ id: original.id, kind: 'torrent', name: 'old restricted name', source: 'old restricted source',
    noSite: 0, addedAt: 100, finishedAt: 100 });
  const b = await f.io.collectBackup({ parts: ['torrents'], includeStats: true });
  assert.equal(b.stats.records.length, 0);
  assert(!JSON.stringify(b).includes('old restricted'));
});

test('same-second stats from another known instance stay private', async (t) => {
  const f = fixture(t);
  const current = { ...listed, addedAt: 100, finishedAt: 100 };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [current] });
  f.engine.getDetail = async () => ({ ok: true, snapshot: current, files: [], trackers: [] });
  f.stats.records.push({ id: current.id, kind: 'torrent', name: 'restricted old name', noSite: 0, addedAt: 100, finishedAt: 100,
    backupInstanceId: 'b'.repeat(32), backupPublic: true });
  const b = await f.io.collectBackup({ parts: ['torrents'], includeStats: true });
  assert.equal(b.torrents.length, 1);
  assert.equal(b.stats.records.length, 0);
  assert(!JSON.stringify(b).includes('restricted old name'));
});

test('same-second replacement with identical public snapshot is still ambiguous', async (t) => {
  const f = fixture(t);
  const original = { ...listed, name: 'Same name', addedAt: 100, finishedAt: 100, backupInstanceId: undefined };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [original] });
  // A replacement can reuse every field exposed here while choosing different files.
  f.engine.getDetail = async () => ({ ok: true, snapshot: { ...original },
    files: [{ index: 0, included: false }, { index: 1, included: true }], trackers: [] });
  const result = await f.io.exportBackup({ parts: ['torrents'] });
  assert.deepEqual(result, { ok: false, folder: false, reason: 'transfers' });
  assert.equal(f.files.length, 0);
});

test('matching public instance and recorded provenance retain stats without exposing the identity', async (t) => {
  const f = fixture(t);
  const current = { ...listed, addedAt: 100, finishedAt: 100 };
  f.engine.listTorrents = async () => ({ ok: true, torrents: [current] });
  f.engine.getDetail = async () => ({ ok: true, snapshot: current, files: [{ index: 1, included: true }], trackers: [] });
  f.stats.records.push({ id: current.id, kind: 'torrent', name: 'public name', noSite: 0, addedAt: 100, finishedAt: 100, format: 'old private format',
    backupInstanceId: current.backupInstanceId, backupPublic: true });
  const b = await f.io.collectBackup({ parts: ['torrents'], includeStats: true });
  assert.equal(b.torrents.length, 1);
  assert.equal(b.stats.records.length, 1);
  assert(!JSON.stringify(b).includes(current.backupInstanceId));
  assert(!JSON.stringify(b).includes('backupPublic'));
  assert(!JSON.stringify(b).includes('old private format'));
});

test('an older file cannot reset private browsing or consent to record history', async (t) => {
  const { browser, restore } = fixture(t);
  browser.updateBrowserPrefs({ privateBrowsing: true, saveHistory: false, clearHistoryOnClose: true });
  await restore('browser', { [K.browser]: { darkPages: true } });
  assert.equal(browser.getBrowserPrefs().privateBrowsing, true);
  assert.equal(browser.getBrowserPrefs().saveHistory, false);
  assert.equal(browser.getBrowserPrefs().clearHistoryOnClose, true);
});

test('conflicting feed identities refuse the batch and its rules', async (t) => {
  const { seed, read, sent, restore } = fixture(t);
  const local = [feed('x')], config = automation([rule('local', ['x'])]);
  seed(K.feeds, local);
  seed(K.feedAutomation, config);
  for (const feeds of [[feed('x', 'other')], [feed('a'), feed('a', 'other')], [feed('a'), feed('b', 'a')], []]) {
    const r = await restore('feeds', { [K.feeds]: feeds, [K.feedAutomation]: automation([rule('incoming', ['x'])]) });
    assert.ok(!r.prefsApplied.includes(K.feedAutomation));
    assert.deepEqual(read(K.feedAutomation), config);
    assert.deepEqual(read(K.feeds), local);
    assert.ok(sent.every(c => !c.rules.some(x => x.id === 'incoming')));
  }
});

test('map one unambiguous address, narrow imported wildcards and keep local rules and automation choices', async (t) => {
  const { seed, read, restore } = fixture(t);
  const localRule = rule('local', ['x']);
  seed(K.feeds, [feed('x'), feed('local')]);
  seed(K.feedAutomation, { enabled: false, intervalMins: 60, rules: [localRule] });
  const data = { [K.feeds]: [feed('alias', 'x'), feed('new')], [K.feedAutomation]: automation([rule('one', ['alias']), rule('all', [])]) };
  for (let i = 0; i < 2; i++) {
    const r = await restore('feeds', data);
    assert.ok(r.prefsApplied.includes(K.feedAutomation));
    assert.deepEqual(read(K.feeds).map(f => f.id), ['x', 'local', 'new']);
    const config = read(K.feedAutomation);
    assert.deepEqual(config.rules.map(x => x.feedIds), [['x'], ['x'], ['x', 'new']]);
    assert.deepEqual(config.rules[0], localRule);
    assert.ok(config.rules.slice(1).every(r => !r.enabled));
    assert.equal(config.enabled, false);
    assert.equal(config.intervalMins, 60);
  }
});

test('refuse a rule collision, local wildcard expansion or a reference without a feed list', async (t) => {
  for (const [config, prefs] of [
    [automation([rule('r', ['x'])]), { [K.feeds]: [feed('a')], [K.feedAutomation]: automation([rule('r', ['a'])]) }],
    [automation([rule('r', [])]), { [K.feeds]: [feed('a')] }],
    [automation([rule('r', ['a'])]), { [K.feeds]: [feed('a')] }],
    [automation([]), { [K.feedAutomation]: automation([rule('incoming', ['x'])]) }],
  ]) {
    const { seed, restore, read } = fixture(t);
    seed(K.feeds, [feed('x')]);
    seed(K.feedAutomation, config);
    const r = await restore('feeds', prefs);
    assert.deepEqual(r.prefsApplied, []);
    assert.deepEqual(read(K.feeds), [feed('x')]);
    assert.deepEqual(read(K.feedAutomation), config);
  }
});

test('a failed, malformed or missing-shape local feed read prevents replacement', async (t) => {
  const { faults, set, db, restore } = fixture(t);
  for (const raw of [JSON.stringify([feed('x')]), '{', '{}', '[null]']) {
    set(K.feeds, raw);
    faults.read = raw.includes('example') ? K.feeds : null;
    const r = await restore('feeds', { [K.feeds]: [feed('y')], [K.feedAutomation]: automation([rule('x', ['y'])]) });
    assert.deepEqual(r.prefsApplied, []);
    assert.equal(db.prepare('SELECT value FROM storage WHERE key=?').get(K.feeds).value, raw);
  }
});

test('a failed feed write is reported and never installs dependent rules', async (t) => {
  const { faults, seed, read, restore } = fixture(t);
  seed(K.feeds, [feed('x')]);
  faults.write = K.feeds;
  const r = await restore('feeds', { [K.feeds]: [feed('y')], [K.feedAutomation]: automation([rule('y', ['y'])]) });
  assert.deepEqual(r.prefsApplied, []);
  assert.deepEqual(read(K.feeds), [feed('x')]);
  assert.equal(read(K.feedAutomation), null);
});

test('a pending search restore cannot resurrect, overwrite or enable edited sources', async (t) => {
  const { secure, search, restore } = fixture(t);
  search.updateSearchPrefs({ torznab: [source('old')], enabled: [] });
  const gate = Promise.withResolvers();
  secure.getItemAsync = () => gate.promise;
  const pending = restore('search', { [K.search]: { torznab: [source('incoming')] } });
  const edited = search.updateSearchPrefs({ torznab: [source('edited')], enabled: ['torznab:edited'] });
  gate.resolve(null);
  const r = await pending;
  assert.deepEqual(search.getSearchPrefs(), edited);
  assert.deepEqual(r.prefsApplied, []);
});

test('overlapping search restores cannot commit stale snapshots', async (t) => {
  const { secure, search, restore } = fixture(t);
  const gate = Promise.withResolvers();
  secure.getItemAsync = key => key.endsWith('first') ? gate.promise : Promise.resolve(null);
  const add = id => restore('search', { [K.search]: { torznab: [source(id)] } });
  const first = add('first');
  assert.deepEqual((await add('second')).prefsApplied, [K.search]);
  gate.resolve(null);
  assert.deepEqual((await first).prefsApplied, []);
  assert.deepEqual(search.getSearchPrefs().torznab.map(s => s.id), ['second']);
});

test('source collisions preserve local restrictions, enabled state and search policy', async (t) => {
  const { search, restore } = fixture(t);
  const local = search.updateSearchPrefs({ enabled: [], torznab: [source('x')], useFor: { 'torznab:x': ['tv'] } });
  const conflicting = { torznab: [source('x', 'other')], enabled: ['torznab:x'], useFor: { 'torznab:x': ['movies'] }, adult: true };
  const r = await restore('search', { [K.search]: conflicting });
  assert.deepEqual(r.prefsApplied, []);
  assert.deepEqual(search.getSearchPrefs(), local);
});

test('remapped sources are idempotent, carry category limits and retain local settings', async (t) => {
  const { secure, search, restore } = fixture(t);
  search.updateSearchPrefs({ torznab: [source('x')], enabled: [], useFor: { 'torznab:x': ['tv'] } });
  secure.getItemAsync = async k => k === 'torznab.a' ? 'occupied' : null;
  const data = { torznab: [source('a')], enabled: ['torznab:a'], useFor: { 'torznab:a': ['movies'] }, adult: true };
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await restore('search', { [K.search]: data })).prefsApplied, [K.search]);
    const p = search.getSearchPrefs();
    assert.deepEqual(p.torznab.map(x => x.id), ['x', 'a-import-1']);
    assert.deepEqual(p.enabled, [], 'restored endpoints cannot receive local searches without consent');
    assert.deepEqual(p.useFor, { 'torznab:x': ['tv'], 'torznab:a-import-1': ['movies'] });
    assert.equal(p.adult, false);
  }
});

test('assistant disclosures stay local and conflicts are reported', async (t) => {
  const { assistant, restore } = fixture(t);
  for (const at of [null, 55]) {
    assistant.update({ warningAcceptedAt: at, capabilitiesSeenAt: at, enabled: false });
    const result = await restore('assistant', { [K.assistant]: { enabled: true, warningAcceptedAt: 42, capabilitiesSeenAt: 42 } });
    assert.deepEqual(result.prefsApplied, []);
    assert.equal(assistant.get().warningAcceptedAt, at);
    assert.equal(assistant.get().capabilitiesSeenAt, at);
    assert.equal(assistant.get().enabled, false);
  }
  const local = assistant.update({ presetId: 'custom', baseUrl: 'https://local.example', keyRef: 'assistant.custom' });
  const result = await restore('assistant', { [K.assistant]: { presetId: 'custom', baseUrl: 'https://other.example' } });
  assert.deepEqual(result.prefsApplied, []);
  assert.deepEqual(assistant.get(), local);
});

test('all selected preference read failures stop export before file creation and timestamp update', async (t) => {
  const { files, set, read, faults, io } = fixture(t);
  for (const [part, keys] of Object.entries(F.PART_PREFS)) {
    for (const key of keys) {
      faults.read = key;
      assert.deepEqual(await io.exportBackup({ parts: [part] }), { ok: false, folder: false }, key);
      faults.read = null;
      set(key, '{');
      assert.deepEqual(await io.exportBackup({ parts: [part] }), { ok: false, folder: false }, key);
      const scalar = [K.clipboard, K.transfersNameLines, K.filesNameLines].includes(key);
      const list = [K.feeds, K.watch, K.bookmarks, K.bookmarkFolders].includes(key);
      set(key, scalar ? '1' : list ? '[]' : '{}');
      await io.collectBackup({ parts: [part] });
    }
  }
  assert.equal(files.length, 0);
  assert.equal(read('maglev.backup.lastAt.v1'), null);
});

test('genuinely absent preferences are optional and unselected failures are isolated', async (t) => {
  const { faults, io } = fixture(t);
  faults.read = K.search;
  const b = await io.collectBackup({ parts: ['browser'] });
  assert.deepEqual(b.prefs, {});
});

test('a rule write failure rolls back the feed list and does not notify the worker', async (t) => {
  const { faults, seed, read, restore, sent } = fixture(t);
  seed(K.feeds, [feed('x')]);
  faults.write = K.feedAutomation;
  const r = await restore('feeds', { [K.feeds]: [feed('y')], [K.feedAutomation]: automation([rule('new', ['y'])]) });
  assert.deepEqual(r.prefsApplied, []);
  assert.deepEqual(read(K.feeds), [feed('x')]);
  assert.equal(read(K.feedAutomation), null);
  assert.deepEqual(sent, []);
});

test('a stale durable search snapshot is refused even when the JS cache has not changed', async (t) => {
  const { seed, read, search, restore } = fixture(t);
  const initial = search.updateSearchPrefs({ enabled: ['torznab:x'], torznab: [source('x')] });
  const latest = { ...initial, enabled: [], useFor: { 'torznab:x': ['tv'] } };
  seed(K.search, latest);
  const r = await restore('search', { [K.search]: { torznab: [source('y')] } });
  assert.deepEqual(r.prefsApplied, []);
  assert.deepEqual(read(K.search), latest);
});

test('an unreadable policy or disclosure is never replaced by defaults', async (t) => {
  const { seed, read, faults, restore } = fixture(t);
  for (const [key, part, local, change] of [
    [K.browser, 'browser', { saveHistory: false, privateBrowsing: true }, { darkPages: false }],
    [K.assistant, 'assistant', { warningAcceptedAt: 77, enabled: false }, { model: 'demo' }],
  ]) {
    seed(key, local);
    faults.read = key;
    const r = await restore(part, { [key]: change });
    assert.deepEqual(r.prefsApplied, []);
    assert.deepEqual(read(key), local);
  }
});

for (const which of ['browser', 'assistant']) {
  for (const fail of ['write', 'commit']) {
    test(which + ' restore publishes only after ' + fail + ' succeeds and cannot leak through later edits', async (t) => {
      const { browser, assistant, faults, restore, read } = fixture(t);
      const key = K[which];
      const store = which === 'browser' ? { get: browser.getBrowserPrefs, update: browser.updateBrowserPrefs,
        subscribe: browser.subscribeBrowserPrefs } : assistant;
      const change = which === 'browser' ? { desktopMode: true } : { model: 'restore-test' };
      const edit = which === 'browser' ? { browserTextZoom: 125 } : { capabilitiesSeenAt: 501 };
      const previous = store.update(which === 'browser' ? { privateBrowsing: true } : { model: 'local' });
      const saved = read(key);
      const notices = [];
      store.subscribe(() => notices.push({ view: store.get(), disk: read(key) }));
      faults[fail] = key;
      const failed = await restore(which, { [key]: change });
      assert.deepEqual(failed.prefsApplied, []);
      assert.equal(store.get(), previous);
      assert.deepEqual(read(key), saved);
      assert.deepEqual(notices, []);
      faults[fail] = null;
      store.update(edit);
      assert.deepEqual(read(key), { ...saved, ...edit });
      const success = await restore(which, { [key]: change });
      assert.deepEqual(success.prefsApplied, [key]);
      assert.deepEqual(notices.at(-1), { view: { ...previous, ...edit, ...change }, disk: { ...saved, ...edit, ...change } });
      assert.equal(notices.length, 2);
    });
  }
}

const pause = { enabled: true, rules: [{ id: 'night', days: [0, 2], start: '22:00', end: '06:00', action: 'pause' }] };
const disabled = { enabled: false, rules: [] };
for (const part of ['browser', 'assistant', 'schedule']) {
  test(part + ' requires a matching durable value before publishing, even if SQLite reports no error', async (t) => {
    const { db, browser, assistant, schedule, engine, restore, read, seed } = fixture(t);
    const key = K[part];
    const view = { browser: browser.getBrowserPrefs, assistant: assistant.get, schedule: () => schedule.useSchedule()[0] }[part];
    const change = { browser: { desktopMode: true }, assistant: { model: 'incoming' }, schedule: pause }[part];
    seed(key, { browser: { desktopMode: false }, assistant: { model: 'local' }, schedule: disabled }[part]);
    const previous = view(), saved = read(key), sends = [];
    engine.setSchedule = async config => { sends.push(config); return { ok: true }; };
    db.exec('CREATE TEMP TRIGGER ignored BEFORE UPDATE ON storage BEGIN SELECT RAISE(IGNORE); END');
    const failed = await restore(part, { [key]: change });
    assert.deepEqual(failed.prefsApplied, []);
    assert.deepEqual(read(key), saved);
    assert.equal(view(), previous);
    assert.deepEqual(sends, []);
  });
}

test('a partial legacy schedule keeps the local switch and cannot turn a malformed limit into a pause', async (t) => {
  const { engine, restore, read, seed } = fixture(t);
  seed(K.schedule, disabled);
  const sent = [];
  engine.setSchedule = async config => { sent.push(config); return { ok: true }; };
  const rule = { ...pause.rules[0], action: 'limit', downBps: 4096 };
  const failed = await restore('schedule', { [K.schedule]: { enabled: true, rules: [{ ...rule, action: 'unknown' }] } });
  assert.deepEqual(failed.prefsApplied, []);
  assert.deepEqual(read(K.schedule), disabled);
  assert.deepEqual(sent, []);
  const result = await restore('schedule', { [K.schedule]: { rules: [rule] } });
  const expected = { enabled: false, rules: [{ ...rule, upBps: 0 }] };
  assert.deepEqual(result.prefsApplied, [K.schedule]);
  assert.deepEqual(read(K.schedule), expected);
  assert.deepEqual(sent.at(-1), expected);
});

test('a schedule rule Android would discard cannot be credited or replace the local schedule', async (t) => {
  const { engine, restore, read, seed } = fixture(t);
  seed(K.schedule, disabled);
  const sent = [];
  engine.setSchedule = async config => { sent.push(config); return { ok: true }; };
  const result = await restore('schedule', { [K.schedule]: { enabled: true, rules: [{ ...pause.rules[0], days: [] }] } });
  assert.deepEqual(result.prefsApplied, []);
  assert.deepEqual(read(K.schedule), disabled);
  assert.deepEqual(sent, []);
});

test('schedule persistence failure never publishes the new schedule or sends it to native', async (t) => {
  const { schedule, engine, restore, read, seed, faults } = fixture(t);
  seed(K.schedule, disabled);
  const before = schedule.useSchedule()[0];
  const calls = [];
  engine.setSchedule = async config => { calls.push(config); return { ok: true }; };
  for (const failure of ['read', 'write', 'commit']) {
    faults[failure] = K.schedule;
    const result = await restore('schedule', { [K.schedule]: pause });
    assert.deepEqual(result.prefsApplied, []);
    assert.equal(schedule.useSchedule()[0], before);
    assert.deepEqual(read(K.schedule), disabled);
    assert.deepEqual(calls, []);
    faults[failure] = null;
  }
});

for (const mode of ['reject', 'throw', 'missing', 'mismatch']) {
  test('schedule waits for native confirmation and can retry after ' + mode, async (t) => {
    const { engine, restore, read, seed, schedule, reopenSchedule } = fixture(t);
    seed(K.schedule, disabled);
    const calls = [];
    engine.setSchedule = async config => {
      calls.push({ config, disk: read(K.schedule) });
      if (mode === 'throw') throw Error('unavailable');
      if (mode === 'mismatch') return { ok: true, enabled: false };
      return mode === 'reject' ? { ok: false } : undefined;
    };
    const failed = await restore('schedule', { [K.schedule]: pause });
    assert.deepEqual(failed.prefsApplied, []);
    assert.deepEqual(read(K.schedule), pause);
    assert.deepEqual(schedule.useSchedule()[0], pause);
    assert.ok(calls.length);
    for (const call of calls) assert.deepEqual(call, { config: pause, disk: pause });
    const retried = [];
    engine.setSchedule = async config => { retried.push(config); return { ok: true }; };
    await reopenSchedule().syncScheduleToNative();
    assert.deepEqual(retried, [pause]);
    const gate = Promise.withResolvers();
    engine.setSchedule = async () => gate.promise;
    let complete = false;
    const pending = restore('schedule', { [K.schedule]: pause }).then(r => { complete = true; return r; });
    await new Promise(setImmediate);
    assert.equal(complete, false);
    gate.resolve({ ok: true });
    assert.deepEqual((await pending).prefsApplied, [K.schedule]);
  });
}

test('a later schedule edit wins while the restore awaits its acknowledgement', async (t) => {
  const { engine, restore, read, schedule } = fixture(t);
  const gate = Promise.withResolvers();
  const sent = [];
  engine.setSchedule = async config => { sent.push(config); return config.enabled ? gate.promise : { ok: true }; };
  const pending = restore('schedule', { [K.schedule]: pause });
  await new Promise(setImmediate);
  schedule.updateSchedule(disabled);
  gate.resolve({ ok: true });
  assert.deepEqual((await pending).prefsApplied, []);
  assert.deepEqual(read(K.schedule), disabled);
  assert.deepEqual(sent.at(-1), disabled);
});

test('a failed preference write cannot be reported as a durable restore', async (t) => {
  const { faults, restore } = fixture(t);
  for (const [key, part, change] of [
    [K.browser, 'browser', { darkPages: false }], [K.assistant, 'assistant', { model: 'demo' }],
    [K.search, 'search', { torznab: [source('x')] }],
  ]) {
    faults.write = key;
    const r = await restore(part, { [key]: change });
    assert.deepEqual(r.prefsApplied, []);
  }
});

test('malformed search restrictions cannot silently widen the selected categories', async (t) => {
  const { search, restore } = fixture(t);
  const before = search.getSearchPrefs();
  const r = await restore('search', { [K.search]: { torznab: [source('x')], enabled: ['torznab:x'], useFor: { 'torznab:x': 'tv' } } });
  assert.deepEqual(r.prefsApplied, []);
  assert.deepEqual(search.getSearchPrefs(), before);
});

test('history releases its writer on rollback and on retry', async (t) => {
  const { db, restore, writers } = fixture(t);
  const run = () => restore('history', {}, { history: [page(2)] });
  await run();
  assert.equal(writers(), 0);
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON pages BEGIN SELECT RAISE(ABORT, 'full'); END");
  assert.equal((await run()).historyFailed, true);
  assert.equal(writers(), 0);
  db.exec('DROP TRIGGER stop');
  assert.equal((await run()).historyFailed, false);
  assert.equal(writers(), 0);
});

test('a failed source lookup or ambiguous identities never publish a partial source list', async (t) => {
  const { secure, search, restore } = fixture(t);
  const local = search.updateSearchPrefs({ torznab: [source('mine')], enabled: [] });
  secure.getItemAsync = async id => { if (id === 'torznab.blocked') throw Error('unavailable'); return null; };
  for (const torznab of [[source('new'), source('blocked')], [source('new'), source('mine', 'other')],
    [source('x'), source('x', 'other')], [source('x'), source('alias', 'x')]]) {
    const r = await restore('search', { [K.search]: { torznab } });
    assert.deepEqual(r.prefsApplied, []);
    assert.deepEqual(search.getSearchPrefs(), local);
  }
});

test('failure to inspect existing automation blocks a feed-only merge', async (t) => {
  const { faults, seed, read, restore, sent } = fixture(t);
  seed(K.feeds, [feed('x')]);
  seed(K.feedAutomation, automation([rule('wildcard', [])]));
  faults.read = K.feedAutomation;
  const r = await restore('feeds', { [K.feeds]: [feed('y')] });
  assert.deepEqual(r.prefsApplied, []);
  assert.deepEqual(read(K.feeds), [feed('x')]);
  assert.deepEqual(sent, []);
});

test('a scrubbed search address never identifies a different account, even with the same id', async (t) => {
  const { search, restore, read } = fixture(t);
  const local = { ...source('local'), url: 'https://index.example/api?token=here' };
  const before = search.updateSearchPrefs({ torznab: [local], enabled: [] });
  for (const id of ['other', 'local']) {
    const remote = { ...source(id), url: 'https://index.example/api?token=there' };
    for (const row of [remote, F.scrubSecrets(remote)]) {
      const r = await restore('search', { [K.search]: { torznab: [source('new'), row], enabled: ['torznab:' + id] } });
      assert.deepEqual(r.prefsApplied, []);
      assert.deepEqual(read(K.search), before);
      assert.equal(search.getSearchPrefs(), before);
    }
  }
});

test('the device export preserves evidence of redaction without exporting the private URL', async (t) => {
  const from = fixture(t), to = fixture(t);
  from.search.updateSearchPrefs({ torznab: [{ ...source('x'), url: source('x').url + '?token=private' }] });
  const file = await from.io.collectBackup({ parts: ['search'] });
  assert.ok(!JSON.stringify(file).includes('private'));
  const before = to.search.updateSearchPrefs({ torznab: [source('x')] });
  const parsed = require('../utils/backup/migrate.ts').parseBackup(require('../utils/backup/export.ts').serializeBackup(file));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.backup.prefs[K.search].torznab[0].needsLink, true);
  const result = await to.restore('search', parsed.backup.prefs);
  assert.deepEqual(result.prefsApplied, []);
  assert.equal(to.search.getSearchPrefs(), before);
});

test('reject malformed source categories before any source or portable setting is written', async (t) => {
  const { search, read, restore } = fixture(t);
  const before = search.getSearchPrefs();
  for (const categories of [['movie'], ['movies', 'invalid'], [null], 'movies', null, undefined]) {
    const prefs = { torznab: [source('ok'), { ...source('x'), categories }], sort: 'newest', enabled: ['torznab:x'] };
    assert.deepEqual((await restore('search', { [K.search]: prefs })).prefsApplied, []);
    assert.deepEqual(read(K.search), before);
  }
  const valid = { torznab: [{ ...source('x'), categories: [] }] };
  assert.deepEqual((await restore('search', { [K.search]: valid })).prefsApplied, [K.search]);
});

test('a fresh store accepts portable search choices and keeps all policy, site and consent defaults', async (t) => {
  const { search, read, restore } = fixture(t);
  const portable = { sort: 'seeders', limit: 25, waitSeconds: 15, hideDead: false, resultNameLines: 3 };
  const saved = { ...portable, adult: true, adultInAll: true, lastCategory: 'adult', warnUnsafe: false,
    trustedUploadersOnly: false, watchRiskySources: true, enabled: ['adult-site'], recents: ['remote'],
    mirrorOverride: { demo: 'https://remote.example/' }, clearances: [{ host: 'demo', userAgent: 'agent' }] };
  const r = await restore('search', { [K.search]: saved });
  assert.deepEqual(r.prefsApplied, [K.search]);
  const expected = { ...search.normalizeSearchPrefs({}, []), ...portable };
  assert.deepEqual(read(K.search), expected);
  assert.deepEqual(search.getSearchPrefs(), expected);
});

test('policy-only, unsupported, conflicting or skipped choices never count as a restored search', async (t) => {
  const { search, restore, read } = fixture(t);
  const before = search.updateSearchPrefs({ sort: 'name', enabled: [], recents: ['local'], torznab: [source('x')] });
  for (const saved of [{}, { adult: true }, { watchRiskySources: true }, { enabled: ['torznab:missing'] },
    { sort: 'invalid' }, { sort: 'size' }, { sort: 'name', adult: true },
    { torznab: [source('x')], enabled: ['torznab:x'] },
    { torznab: [{ ...source('x'), categories: ['tv'] }] },
    { torznab: [source('x')], useFor: { 'torznab:x': ['movies'] } }]) {
    assert.deepEqual((await restore('search', { [K.search]: saved })).prefsApplied, [], JSON.stringify(saved));
    assert.deepEqual(read(K.search), before);
  }
});

test('restoring a source cannot switch on an adult provider or change local automation policy', async (t) => {
  const { search, restore } = fixture(t);
  const local = search.updateSearchPrefs({ adult: true, adultInAll: false, watchRiskySources: false, enabled: [] });
  const saved = { torznab: [{ ...source('x'), categories: ['adult'] }], enabled: ['torznab:x'],
    adult: false, adultInAll: true, watchRiskySources: true };
  await restore('search', { [K.search]: saved });
  const after = search.getSearchPrefs();
  assert.deepEqual(after.enabled, []);
  for (const key of ['adult', 'adultInAll', 'watchRiskySources']) assert.equal(after[key], local[key]);
});

test('a negative or missing native acknowledgement fails both feed keys and startup retries the durable pair', async (t) => {
  for (const reject of [async () => ({ ok: false }), async () => { throw Error('offline'); }, async () => undefined]) {
    const { seed, read, restore, engine, restart } = fixture(t);
    const local = { enabled: false, intervalMins: 60, rules: [] };
    seed(K.feedAutomation, local);
    const calls = [];
    engine.setFeedAutomation = config => { calls.push(config); return reject(); };
    const prefs = { [K.feeds]: [feed('x')], [K.feedAutomation]: automation([rule('r', ['x'])]) };
    const result = await restore('feeds', prefs);
    assert.deepEqual(result.prefsApplied, []);
    assert.equal(calls.length, 1);
    assert.deepEqual(read(K.feeds), [feed('x')]);
    assert.deepEqual(read(K.feedAutomation), { ...local, rules: [{ ...rule('r', ['x']), enabled: false }] });
    engine.setFeedAutomation = async config => { calls.push(config); return { ok: true }; };
    await restart().syncFeedAutomationToNative();
    assert.deepEqual(calls[1], { ...read(K.feedAutomation), feeds: read(K.feeds) });
    assert.deepEqual((await restore('feeds', prefs)).prefsApplied, [K.feeds, K.feedAutomation]);
    assert.equal(calls.length, 3);
  }
});

test('feed-only restore waits for native acknowledgement and can retry the same list', async (t) => {
  const { restore, engine, read } = fixture(t);
  const gate = Promise.withResolvers();
  engine.setFeedAutomation = () => gate.promise;
  const prefs = { [K.feeds]: [feed('x')] };
  const pending = restore('feeds', prefs);
  assert.deepEqual(read(K.feeds), [feed('x')]);
  gate.resolve({ ok: false });
  assert.deepEqual((await pending).prefsApplied, []);
  engine.setFeedAutomation = async () => ({ ok: true });
  assert.deepEqual((await restore('feeds', prefs)).prefsApplied, [K.feeds]);
});

test('an older pending push cannot land after a successful feed restore', async (t) => {
  const { rules, engine, restore } = fixture(t);
  const gate = Promise.withResolvers();
  const calls = [];
  engine.setFeedAutomation = async config => {
    calls.push(config);
    return calls.length === 1 ? gate.promise : { ok: true };
  };
  const old = rules.syncFeedAutomationToNative();
  const merging = restore('feeds', { [K.feeds]: [feed('new')], [K.feedAutomation]: automation([rule('r', ['new'])]) });
  await Promise.resolve();
  assert.equal(calls.length, 1);
  gate.resolve({ ok: false });
  await old;
  assert.deepEqual((await merging).prefsApplied, [K.feeds, K.feedAutomation]);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].feeds, [feed('new')]);
  assert.equal(calls[1].rules[0].enabled, false);
});

test('an unsynced private feed still discloses the missing link and keeps the saved list', async (t) => {
  const { engine, read, restore } = fixture(t);
  engine.setFeedAutomation = async () => ({ ok: false });
  const result = await restore('feeds', { [K.feeds]: [{ ...feed('private'), needsLink: true }] });
  assert.deepEqual(result.prefsApplied, []);
  assert.deepEqual(result.secretsRemoved, ['feedKey']);
  assert.deepEqual(read(K.feeds), [feed('private')]);
  engine.setFeedAutomation = async () => ({ ok: true });
  for (const saved of [{ ...feed('private'), needsLink: true },
    { ...feed('private'), url: feed('private').url + '?cookie=SYNTHETIC' }]) {
    const again = await restore('feeds', { [K.feeds]: [saved] });
    assert.deepEqual(again.prefsApplied, [K.feeds]);
    assert.deepEqual(again.secretsRemoved, ['feedKey']);
    assert.deepEqual(read(K.feeds), [feed('private')]);
  }
});

test('an automation-only opt-in is never reported as applied', async (t) => {
  const { read, restore, sent } = fixture(t);
  const result = await restore('feeds', { [K.feedAutomation]: automation([]) });
  assert.deepEqual(result.prefsApplied, []);
  assert.equal(read(K.feedAutomation), null);
  assert.deepEqual(sent, []);
});

test('exact portable replay succeeds without rewriting the settings', async (t) => {
  const { restore, faults, search } = fixture(t);
  const prefs = { [K.search]: { sort: 'size', hideDead: false } };
  assert.deepEqual((await restore('search', prefs)).prefsApplied, [K.search]);
  const current = search.getSearchPrefs();
  faults.write = K.search;
  assert.deepEqual((await restore('search', prefs)).prefsApplied, [K.search]);
  assert.equal(search.getSearchPrefs(), current);
});

test('normalizing unreadable local categories cannot erase them during a merge', async (t) => {
  for (const local of [
    { torznab: [{ ...source('local'), categories: ['typo'] }] },
    { torznab: [source('local')], useFor: { 'torznab:local': ['typo'] } },
  ]) {
    const { restore, seed, read } = fixture(t);
    seed(K.search, local);
    assert.deepEqual((await restore('search', { [K.search]: { sort: 'size' } })).prefsApplied, []);
    assert.deepEqual(read(K.search), local);
  }
});

test('a fresh startup can push the saved pair before the interrupted restore receives a reply', async (t) => {
  const { restore, engine, restart, read } = fixture(t);
  const gate = Promise.withResolvers();
  const pushes = [];
  engine.setFeedAutomation = async c => {
    pushes.push(c);
    return pushes.length === 1 ? gate.promise : { ok: true };
  };
  const pending = restore('feeds', { [K.feeds]: [feed('x')], [K.feedAutomation]: automation([rule('r', ['x'])]) });
  await restart().syncFeedAutomationToNative();
  assert.equal(pushes.length, 2);
  assert.deepEqual(pushes[1], { ...read(K.feedAutomation), feeds: read(K.feeds) });
  assert.equal(pushes[1].enabled, false);
  assert.equal(pushes[1].rules[0].enabled, false);
  gate.resolve({ ok: false });
  assert.deepEqual((await pending).prefsApplied, []);
});

test('a saved list with only a skipped automation opt-in credits the list alone', async (t) => {
  const { read, restore, sent } = fixture(t);
  const result = await restore('feeds', { [K.feeds]: [feed('x')], [K.feedAutomation]: automation([]) });
  assert.deepEqual(result.prefsApplied, [K.feeds]);
  assert.equal(read(K.feedAutomation), null);
  assert.equal(sent[0].enabled, false);
});

test('the standalone feed preference path also waits for its native result on device', async (t) => {
  const { io, engine, read } = fixture(t);
  engine.setFeedAutomation = async () => ({ ok: false });
  await assert.rejects(io.applyPref(K.feeds, [feed('x')]), /not synced/);
  assert.deepEqual(read(K.feeds), [feed('x')]);
});

test('R3.1 a transient second search read cannot migrate away the local source or recents', async t => {
  const f = fixture(t);
  const local = { torznab: [source('local')], enabled: ['torznab:local'], sortMigrated: true,
    useFor: { 'torznab:local': ['tv'] }, recents: ['local title'] };
  f.seed(K.search, local);
  const get = f.storage.getItemSync.bind(f.storage);
  let reads = 0;
  f.storage.getItemSync = key => {
    if (key === K.search && ++reads === 2) throw Error('transient');
    return get(key);
  };
  const run = () => f.restore('search', { [K.search]: { sort: 'size' } });
  assert.deepEqual((await run()).prefsApplied, []);
  assert.deepEqual(f.read(K.search), local);
  assert.deepEqual((await run()).prefsApplied, [K.search]);
  assert.deepEqual(f.read(K.search), { ...f.search.normalizeSearchPrefs(local, []), sort: 'size' });
});

test('R3.2 stats opt-out survives cold, failed, stale and malformed local reads', async t => {
  for (const mode of ['cold', 'warm fallback', 'malformed']) {
    const f = fixture(t);
    const local = { keepStats: mode === 'malformed' ? 'no' : false, mobileLimitMb: 1024 };
    f.seed(K.statsPrefs, local);
    if (mode !== 'malformed') f.faults.read = K.statsPrefs;
    if (mode === 'warm fallback') { f.statsPrefs.getStatsPrefs(); f.faults.read = null; }
    const result = await f.restore('settings', { [K.statsPrefs]: { keepStats: true, mobileLimitMb: 600 } });
    assert.deepEqual(result.prefsApplied, [], mode);
    assert.deepEqual(f.read(K.statsPrefs), local);
    if (mode === 'cold') {
      f.faults.read = null;
      assert.deepEqual((await f.restore('settings', { [K.statsPrefs]: { keepStats: true, mobileLimitMb: 600 } })).prefsApplied, [K.statsPrefs]);
      assert.deepEqual(statsPrefsModule(f.mocks).getStatsPrefs(), { keepStats: false, mobileLimitMb: 600 });
    }
  }
});

const settingsKey = 'maglev_settings';
function localSettings(f) {
  const s = f.loadSettings().defaultSettings();
  s.appearance.fontStyle = 'mono';
  s.network.wifiOnly = true;
  Object.assign(s.network.proxy, { host: 'local.invalid', port: 4444, username: 'synthetic' });
  f.seed(settingsKey, { version: types.SETTINGS_SCHEMA_VERSION, settings: s });
  return s;
}
test('R3.3 strict settings export refuses a fallback snapshot and missing account information', async t => {
  for (const mode of ['failed', 'recovered', 'malformed', 'accounts']) {
    const f = fixture(t);
    localSettings(f);
    if (mode === 'malformed') f.set(settingsKey, '{');
    else if (mode === 'accounts') f.engine.debridAccounts = async () => ({ ok: false });
    else f.faults.read = settingsKey;
    f.reboot();
    if (mode === 'recovered') f.faults.read = null;
    const out = await f.io.exportBackup({ parts: ['settings'] });
    assert.equal(out.ok, false, mode);
    assert.equal(f.files.length, 0);
    assert.equal(f.io.getLastBackupAt(), 0);
  }
});

test('R3.3 a failed initial settings read cannot lose the local login on restore', async t => {
  const f = fixture(t), local = localSettings(f);
  f.faults.read = settingsKey; f.reboot(); f.faults.read = null;
  const incoming = f.loadSettings().defaultSettings();
  incoming.network.proxy.host = 'incoming.invalid';
  const result = await f.restore('settings', {}, { settings: incoming });
  assert.equal(result.settingsApplied, false);
  assert.deepEqual(f.read(settingsKey).settings, local);
});

test('R3.4 restore never grants a new endpoint, automatic subtitle search or mobile access', async t => {
  const f = fixture(t), local = localSettings(f);
  f.reboot();
  const s = f.loadSettings().defaultSettings();
  s.network.seedOnMobileData = true; s.network.boost.enabled = true;
  s.subtitles.autoNewVideos = true; s.subtitles.privacyAck = true;
  const result = await f.restore('settings', {}, { settings: s });
  assert.equal(result.settingsApplied, true);
  const fresh = f.loadSettings().settingsStore.getSettings();
  assert.equal(fresh.appearance.fontStyle, s.appearance.fontStyle);
  for (const k of ['wifiOnly','seedOnMobileData','boost','proxy']) assert.deepEqual(fresh.network[k], local.network[k], k);
  for (const k of ['autoNewVideos','privacyAck']) assert.equal(fresh.subtitles[k], local.subtitles[k]);
  const incoming = { torznab: [source('added')], enabled: ['torznab:added'] };
  for (let i=0; i<2; i++) {
    assert.deepEqual((await f.restore('search', { [K.search]: incoming })).prefsApplied, [K.search]);
    assert.equal(f.read(K.search).enabled.includes('torznab:added'), false);
  }
});

test('R3.5 thrown engine write never reaches listeners, memory or success credit', async t => {
  const f = fixture(t), before = localSettings(f);
  const {settingsStore} = f.reboot();
  const received = [];
  settingsStore.subscribe(s => received.push(s.appearance.fontStyle));
  f.faults.write = settingsKey;
  const r = await f.restore('settings', {}, {settings: f.loadSettings().defaultSettings()});
  assert.equal(r.settingsApplied, false);
  assert.deepEqual(received, ['mono']);
  assert.deepEqual(f.read(settingsKey).settings, before);
});
test('R3.5 ordinary preferences require validated input and durable writes', async t => {
  const f = fixture(t);
  f.seed(K.clipboard, 0);
  for (const on of [true, 'no']) {
    f.faults.write = on === true ? K.clipboard : null;
    const r = await f.restore('settings', { [K.clipboard]: { on } });
    assert.deepEqual(r.prefsApplied, []);
    assert.equal(f.read(K.clipboard), 0);
    assert.equal(f.clipboard.getCatchCopiedLinks(), false);
  }
  assert.deepEqual((await f.restore('settings',{[K.clipboard]:{on:true}})).prefsApplied,[K.clipboard]);
  assert.equal(f.read(K.clipboard),1);
});
for (const part of ['search', 'feeds', 'feedAutomation']) {
  test('R3.6 ignored SQLite update rolls back before publication: ' + part, async t => {
    const f = fixture(t);
    f.seed(K.feeds, [feed('old')]);
    f.seed(K.feedAutomation, { enabled:false, intervalMins:30, rules:[] });
    const previous = f.search.updateSearchPrefs({torznab:[source('old')]});
    const before = f.db.prepare('SELECT * FROM storage ORDER BY key').all();
    f.db.exec("CREATE TEMP TRIGGER ignored BEFORE UPDATE ON storage WHEN NEW.key = '" + K[part] + "' BEGIN SELECT RAISE(IGNORE); END");
    const r = part === 'search' ? await f.restore('search',{[K.search]:{torznab:[source('added')]}})
      : await f.restore('feeds',{[K.feeds]:[feed('added')],[K.feedAutomation]:automation([rule('r',['added'])])});
    assert.deepEqual(r.prefsApplied, []);
    assert.deepEqual(f.db.prepare('SELECT * FROM storage ORDER BY key').all(), before);
    assert.deepEqual(f.sent, []);
    assert.equal(f.search.getSearchPrefs(), previous);
    assert.deepEqual(f.rules.getFeedAutomation().rules, []);
  });
}
test('R3.7 same-id redacted account cannot acquire another account’s rules', async t => {
  const f = fixture(t), old = [{ ...feed('x'), url: 'https://x.example/rss?token=synthetic' }];
  f.seed(K.feeds,old);
  for (const ids of [['x'], []]) {
    const r = await f.restore('feeds',{[K.feeds]:[{...feed('x'),needsLink:true}], [K.feedAutomation]:automation([rule('r',ids)])});
    assert.deepEqual(r.prefsApplied, []);
    assert.deepEqual(f.read(K.feeds),old);
    assert.equal(f.read(K.feedAutomation),null);
    assert.deepEqual(f.sent,[]);
  }
});
test('R3.7 a running feed worker must not automatically poll an imported endpoint', async t => {
  const f = fixture(t);
  f.seed(K.feedAutomation,automation([rule('local',['old'])]));
  f.seed(K.feeds,[feed('old')]);
  const r = await f.restore('feeds',{[K.feeds]:[feed('added')]});
  assert.deepEqual(r.prefsApplied,[]);
  assert.deepEqual(f.read(K.feeds),[feed('old')]);
  assert.deepEqual(f.sent,[]);
});

function ordinary(f) {
  const m = f.mocks;
  m['../prefs/update'] = compile('utils/prefs/update.ts')(m);
  m['./autoPartsUpgrade.ts'] = compile('utils/prefs/autoPartsUpgrade.ts')(m);
  m['../prefs/linkDownloads'] = compile('utils/prefs/linkDownloads.ts')(m);
  m['../prefs/transfers'] = compile('utils/prefs/transfers.ts')(m);
  m['../prefs/lists'] = compile('utils/prefs/lists.ts')({...m,'./browser.ts':{DEFAULT_BLOCKLIST_URL:'https://list.invalid'}});
  m['../lists'] = {setListsAutoCheck: on=>m['../prefs/lists'].updateListPrefs({listsAutoCheck:on})};
  m['../../components/tabs/tabPrefs'] = require('../components/tabs/tabPrefs.ts');
  m['../../components/tabs/tabPrefsStore'] = compile('components/tabs/tabPrefsStore.ts')({
    ...m, './tabPrefs.ts':m['../../components/tabs/tabPrefs'], '../../utils/prefs/kv.ts':m['../prefs/kv'],
  });
  const subs = require('../utils/subtitles/opensubtitlesPrefs.ts');
  const kv=m['../prefs/kv'];
  m['../subtitles/opensubtitlesApp']={openSubtitlesPrefs:subs.createOpenSubtitlesPrefsStore({getItem:kv.kvGet,setItem:kv.kvSet},{})};
  return prefs => ioModule(m).applyBackup({prefs,settings:null,torrents:[],downloads:[]},new Set(['settings']));
}
test('restoring Auto applies the explicit choice and rejects a stored wire value', async t => {
  const f = fixture(t);
  f.seed(K.linkDownloads, { downloadParts: 16, streamChunks: 9 });
  const restore = ordinary(f);
  const prefs = f.mocks['../prefs/linkDownloads'];
  const changes = [];
  prefs.subscribeLinkDownloadPrefs(() => changes.push(prefs.partsSegments().segments));
  const put = downloadParts => restore({ [K.linkDownloads]: { downloadParts } });
  assert.deepEqual((await put('auto')).prefsApplied, [K.linkDownloads]);
  assert.deepEqual(f.read(K.linkDownloads), { downloadParts: 'auto', streamChunks: 9 });
  assert.deepEqual((await put(0)).prefsApplied, []);
  assert.deepEqual(f.read(K.linkDownloads), { downloadParts: 'auto', streamChunks: 9 });
  assert.deepEqual((await put(4)).prefsApplied, [K.linkDownloads]);
  assert.deepEqual(f.read(K.linkDownloads), { downloadParts: 4, streamChunks: 9 });
  for (const count of [64, 128, 256]) {
    assert.deepEqual((await put(count)).prefsApplied, [K.linkDownloads]);
    assert.deepEqual(f.read(K.linkDownloads), { downloadParts: 32, streamChunks: 9 });
    assert.deepEqual((await put(4)).prefsApplied, [K.linkDownloads]);
  }
  assert.deepEqual(changes, [0, 4, 32, 4, 32, 4, 32, 4]);
});

test('restoring a sort updates the mounted Transfers preference', async t => {
  const f = fixture(t);
  const restore = ordinary(f);
  const changes = [];
  const transferPrefs = f.mocks['../prefs/transfers'];
  f.mocks.react.useSyncExternalStore = (subscribe, get) => {
    subscribe(() => changes.push(get()));
    return get();
  };
  assert.deepEqual(transferPrefs.useTransferSort(), {key:'recent',dir:'desc'});
  assert.deepEqual((await restore({[K.transfersSort]:{key:'name',dir:'asc'}})).prefsApplied, [K.transfersSort]);
  assert.deepEqual(changes, [{key:'name',dir:'asc'}]);
  assert.strictEqual(transferPrefs.loadTransferSort(), changes[0]);
});

test('R3.5 ordinary settings preserve mobile and automatic lookup consent', async t=>{
  const f=fixture(t);
  const restore=ordinary(f);
  const r=await restore({[K.update]:{videoSitesMobile:true,showHighlights:false},[K.openSubtitles]:{useForAuto:true}});
  assert.deepEqual(r.prefsApplied,[K.update]);
  assert.equal(f.read(K.update).videoSitesMobile,false);
  assert.equal(f.read(K.update).showHighlights,false);
  assert.equal(f.read(K.openSubtitles),null);
});
test('R3.5 every ordinary setter checks reads and commits and survives restart',async t=>{
  for(const [key,value] of [
    [K.update,{showHighlights:false}], [K.tabs,{order:['index','settings'],hidden:[],showNames:false}],
    [K.lists,{listsAutoCheck:false}], [K.linkDownloads,{downloadParts:4,streamChunks:6}],
    [K.openSubtitles,{useForAuto:false}],[K.transfersSort,{key:'name',dir:'asc'}],
    [K.transfersNameLines,{lines:3}],[K.filesNameLines,{lines:1}],[K.statsPrefs,{mobileLimitMb:450}],
  ]){
    const f=fixture(t),run=ordinary(f);
    for (const fault of ['read','write','commit']) {
      f.faults[fault]=key;
      assert.deepEqual((await run({[key]:value})).prefsApplied,[],key+' '+fault);
      assert.equal(f.read(key),null,key);
      f.faults[fault]=null;
    }
    assert.deepEqual((await run({[key]:value})).prefsApplied,[key],key);
    const stored=f.read(key);
    if ('lines' in value) assert.equal(stored,value.lines);
    else for (const field of Object.keys(value)) if (field!=='order') assert.deepEqual(stored[field],value[field],key);
  }
});

test('R3.1 deleted local search data cannot return from a stale warm cache', async t => {
  const f=fixture(t);
  f.search.updateSearchPrefs({torznab:[source('old')],recents:['old']});
  f.db.prepare('DELETE FROM storage WHERE key=?').run(K.search);
  const r=await f.restore('search',{[K.search]:{sort:'size'}});
  assert.deepEqual(r.prefsApplied,[]);
  assert.equal(f.read(K.search),null);
});

test('R3.2 a transient second read never publishes stats fallback defaults', async t => {
  const f=fixture(t);
  const local={keepStats:false,mobileLimitMb:1024};
  f.seed(K.statsPrefs,local);
  const get=f.storage.getItemSync.bind(f.storage);
  let reads=0;
  f.storage.getItemSync=key=>{
    if (key===K.statsPrefs && ++reads===2) throw Error('temporary');
    return get(key);
  };
  const r=await f.restore('settings',{[K.statsPrefs]:{mobileLimitMb:600}});
  assert.deepEqual(r.prefsApplied,[]);
  assert.deepEqual(f.read(K.statsPrefs),local);
  assert.deepEqual(f.statsPrefs.getStatsPrefs(),local);
});

test('R3.7 imported rules require a complete feed identity even on an empty destination', async t=>{
  const f=fixture(t);
  const r=await f.restore('feeds',{[K.feeds]:[{...feed('x'),needsLink:true}], [K.feedAutomation]:automation([rule('r',[])])});
  assert.deepEqual(r.prefsApplied,[]);
  assert.equal(f.read(K.feeds),null);
  assert.equal(f.read(K.feedAutomation),null);
  assert.deepEqual(f.sent,[]);
});

test('R3.1 a stale recents-only cache cannot repopulate a deleted search key', async t=>{
  const f=fixture(t);
  f.search.updateSearchPrefs({recents:['stale']});
  f.db.prepare('DELETE FROM storage WHERE key=?').run(K.search);
  assert.deepEqual((await f.restore('search',{[K.search]:{sort:'size'}})).prefsApplied,[]);
  assert.equal(f.read(K.search),null);
});
test('R3.1 never replace unreadable local restrictions with provider defaults', async t=>{
  for (const local of [{enabled:'bad'}, {recents:[12]}, {adult:'yes'}, {watchRiskySources:1}]) {
    const f=fixture(t);
    f.seed(K.search,local);
    const r=await f.restore('search',{[K.search]:{sort:'size'}});
    assert.deepEqual(r.prefsApplied,[]);
    assert.deepEqual(f.read(K.search),local);
  }
});
test('R3.6 restoring rules cannot resurrect a deleted automation config from memory', async t=>{
  const f=fixture(t);
  f.seed(K.feeds,[feed('x')]);
  f.seed(K.feedAutomation,automation([rule('local',['x'])]));
  f.rules.getFeedAutomation();
  f.db.prepare('DELETE FROM storage WHERE key=?').run(K.feedAutomation);
  const r=await f.restore('feeds',{[K.feeds]:[feed('x')],[K.feedAutomation]:automation([rule('new',['x'])])});
  assert.deepEqual(r.prefsApplied,[]);
  assert.equal(f.read(K.feedAutomation),null);
  assert.deepEqual(f.sent,[]);
});

test('R3.3 malformed stored network permissions cannot be replaced by migration defaults',async t=>{
  for (const change of [{wifiOnly:'yes'}, {seedOnMobileData:1}, {boost:{enabled:'no'}}]) {
    const f=fixture(t);
    const settings=localSettings(f);
    Object.assign(settings.network,change);
    const raw={version:types.SETTINGS_SCHEMA_VERSION,settings};
    f.seed(settingsKey,raw);
    f.reboot();
    assert.equal((await f.io.exportBackup({parts:['settings']})).ok,false);
    const r=await f.restore('settings',{}, {settings:f.loadSettings().defaultSettings()});
    assert.equal(r.settingsApplied,false);
    assert.deepEqual(f.read(settingsKey),raw);
  }
});

test('unknown local Search fields leave the entire section untouched', async t => {
  for (const local of [{futureOption: 12}, {sort: 'custom', sortMigrated: true},
    {torznab: [{id: 'q', url: 'https://q.invalid', name: 'q', categories: [], futureOption: 12}]}]) {
    const f = fixture(t);
    f.seed(K.search, local);
    const result = await f.restore('search', {[K.search]: {sort: 'size'}});
    assert.deepEqual(result.prefsApplied, []);
    assert.deepEqual(f.read(K.search), local);
  }
});

for (const rejected of [K.bookmarks, K.bookmarkFolders]) {
  test(`a rejected ${rejected} leaves both lists intact while a missing legacy key permits a merge`, async t => {
    const f = fixture(t);
    const bookmarks = compile('utils/browser/bookmarks.ts')(f.mocks);
    const io = ioModule({ ...f.mocks, '../browser/bookmarks': bookmarks });
    const pages = [{ id: 'local', url: 'https://local.invalid/' }];
    const folders = ['Local'];
    f.seed(K.bookmarks, pages);
    f.seed(K.bookmarkFolders, folders);
    const sibling = rejected === K.bookmarks ? K.bookmarkFolders : K.bookmarks;
    const incoming = sibling === K.bookmarks ? [{ id: 'new', url: 'https://new.invalid/' }] : ['New'];
    const { parseBackup } = require('../utils/backup/migrate.ts');
    const restore = async (v, prefs) => {
      const parsed = parseBackup(JSON.stringify({ format: 'maglev-backup', v, prefs }));
      assert.equal(parsed.ok, true);
      assert.deepEqual(F.availableParts(parsed.backup), ['bookmarks']);
      return io.applyBackup(parsed.backup, new Set(['bookmarks']));
    };
    const result = await restore(2, { [sibling]: incoming, [rejected]: null });
    assert.deepEqual(f.read(K.bookmarks), pages);
    assert.deepEqual(f.read(K.bookmarkFolders), folders);
    assert.deepEqual(result.prefsApplied, []);
    const legacy = await restore(1, { [sibling]: incoming });
    assert.deepEqual(legacy.prefsApplied, [sibling]);
    assert.equal(f.read(sibling).length, 2);
  });
}

for (const v of [1, 2]) {
  test(`v${v} rejects a paired restore object in the folders field and still restores Browser`, async t => {
    const f = fixture(t);
    const bookmarks = compile('utils/browser/bookmarks.ts')(f.mocks);
    const io = ioModule({ ...f.mocks, '../browser/bookmarks': bookmarks });
    const pages = [{ id: 'local', url: 'https://local.invalid/' }];
    const folders = ['Local'];
    f.seed(K.bookmarks, pages);
    f.seed(K.bookmarkFolders, folders);
    const prefs = {
      [K.bookmarkFolders]: {
        kind: 'maglev-bookmark-restore-v1',
        bookmarks: [{ id: 'new', url: 'https://new.invalid/', folder: 'New' }],
        folders: ['New'],
      },
      [K.browser]: { desktopMode: true },
    };
    const { parseBackup } = require('../utils/backup/migrate.ts');
    const parsed = parseBackup(JSON.stringify({ format: 'maglev-backup', v, prefs }));
    assert.equal(parsed.ok, true);
    const result = await io.applyBackup(parsed.backup, new Set(F.availableParts(parsed.backup)));
    assert.deepEqual(f.read(K.bookmarks), pages);
    assert.deepEqual(f.read(K.bookmarkFolders), folders);
    assert.deepEqual(result.prefsApplied, [K.browser]);
    assert.equal(f.read(K.browser).desktopMode, true);
    assert.deepEqual(parsed.backup.rejectedPrefs, [K.bookmarkFolders]);
    assert.ok(F.availableParts(parsed.backup).includes('bookmarks'));
  });
}

test('discarded bookmark writes roll back both lists without publishing', async t => {
  for (const key of [K.bookmarks, K.bookmarkFolders]) {
    const f = fixture(t);
    const bookmarks = compile('utils/browser/bookmarks.ts')(f.mocks);
    const io = ioModule({...f.mocks, '../browser/bookmarks': bookmarks});
    f.db.exec(`CREATE TRIGGER ignored BEFORE INSERT ON storage WHEN NEW.key = '${key}' BEGIN SELECT RAISE(IGNORE); END`);
    const prefs = {[K.bookmarks]: [{id: 'first', url: 'https://first.invalid/x', folder: 'news', title: 'First', addedAt: 5}],
      [K.bookmarkFolders]: ['news']};
    const result = await io.applyBackup({settings: null, prefs, torrents: [], downloads: []}, new Set(['bookmarks']));
    assert.deepEqual(result.prefsApplied, []);
    assert.deepEqual(bookmarks.listBookmarks(), []);
    assert.deepEqual(bookmarks.listFolders(), []);
    assert.equal(f.read(K.bookmarks), null);
    assert.equal(f.read(K.bookmarkFolders), null);
  }
});

test('schema 5 preserves legacy portable preferences and keeps device readings local', async t => {
  const { parseBackup } = require('../utils/backup/migrate.ts');
  const { serializeBackup } = require('../utils/backup/export.ts');
  const f = fixture(t);
  const local = f.loadSettings().defaultSettings();
  local.network.ipFilterPath = '/keep/blocklist';
  local.network.ipFilterEnabled = true;
  local.network.listeningPort = 7123;
  Object.assign(local.network.proxy, { scope: 'PEERS_ONLY', remoteDns: false });
  Object.assign(local.network, { networkType: 'CELLULAR', mappedPort: 7123, portForwardingStatus: 'MAPPED', ipFilterRulesCount: 12 });
  Object.assign(local.storage, { autoMoveCompleted: true, autoMoveDestinationPath: '/old/local', preAllocateDisk: true });
  Object.assign(local.power, { isCharging: false, batteryPercentage: 42 });
  local.bandwidth.globalPeerCeiling = 333;
  f.seed('maglev_settings', { version: 5, settings: local });
  f.reboot();
  const io = ioModule({ ...f.mocks, 'expo-modules-core': { requireOptionalNativeModule: () => f.engine } });
  const exported = serializeBackup(await io.collectBackup({ parts: ['settings'], scheduled: true }));
  const envelope = JSON.parse(exported);
  assert.equal(envelope.settings.version, 5);
  const incoming = parseBackup(exported).backup;
  assert.equal(incoming.settings.network.proxy.scope, 'PEERS_ONLY');
  assert.equal(incoming.settings.network.proxy.remoteDns, false);
  assert.equal(incoming.settings.bandwidth.globalPeerCeiling, 333);
  assert.equal(incoming.settings.storage.autoMoveDestinationPath, '/old/local');
  const target = f.loadSettings().defaultSettings();
  target.network.ipFilterPath = '/keep/blocklist';
  target.network.ipFilterEnabled = true;
  f.seed('maglev_settings', { version: 5, settings: target });
  f.reboot();
  assert.equal((await f.io.applyBackup(incoming, new Set(['settings']))).settingsApplied, true);
  const stored = f.read('maglev_settings');
  assert.equal(stored.version, 5);
  assert.equal(stored.settings.network.listeningPort, 7123);
  assert.equal(stored.settings.network.ipFilterPath, '/keep/blocklist');
  assert.equal(stored.settings.network.ipFilterEnabled, true);
  assert.deepEqual(stored.settings.power, target.power);
  assert.equal(stored.settings.network.networkType, target.network.networkType);
  assert.equal(stored.settings.network.mappedPort, target.network.mappedPort);
  assert.equal(stored.settings.network.ipFilterRulesCount, target.network.ipFilterRulesCount);
  assert.equal(stored.settings.network.proxy.scope, 'PEERS_ONLY');
  assert.equal(stored.settings.network.proxy.remoteDns, false);
  assert.equal(stored.settings.bandwidth.globalPeerCeiling, 333);
  assert.equal(stored.settings.storage.autoMoveDestinationPath, '/old/local');
  for (const [version, field] of [[5, 'futureProxyChoice'], [6, 'remoteDns']]) {
    const extra = structuredClone(stored);
    extra.version = version;
    extra.settings.network.proxy[field] = true;
    f.seed('maglev_settings', extra);
    f.reboot();
    assert.equal((await f.io.applyBackup(incoming, new Set(['settings']))).settingsApplied, false);
    assert.deepEqual(f.read('maglev_settings'), extra);
  }
});

test('empty and future settings envelopes cannot reset the phone', async t => {
  const {parseBackup} = require('../utils/backup/migrate.ts');
  const f = fixture(t);
  const local = f.loadSettings().defaultSettings();
  local.appearance.fontStyle = 'mono';
  local.bandwidth.stopWhenDone = true;
  const stored = {version: types.SETTINGS_SCHEMA_VERSION, settings: local};
  f.seed('maglev_settings', stored);
  f.reboot();

  for (const settings of [
    {version: types.SETTINGS_SCHEMA_VERSION, settings: {}},
    {version: types.SETTINGS_SCHEMA_VERSION, settings: {network: null}},
    {version: types.SETTINGS_SCHEMA_VERSION, settings: {...local, appearance: {...local.appearance, fontStyle: 42}}},
    {version: types.SETTINGS_SCHEMA_VERSION, settings: {...local, appearance: {...local.appearance, fontStyle: 'unsupported'}}},
    {version: types.SETTINGS_SCHEMA_VERSION + 1, settings: local},
  ]) {
    const parsed = parseBackup(JSON.stringify({format: 'maglev-backup', v: 2, settings}));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.backup.settings, null);
    assert.equal((await f.io.applyBackup(parsed.backup, new Set(['settings']))).settingsApplied, false);
    assert.deepEqual(f.read('maglev_settings'), stored);
  }
  for (const v of [1, 2]) {
    const parsed = parseBackup(JSON.stringify({format: 'maglev-backup', v, settings: stored}));
    assert.equal(parsed.backup.settings.appearance.fontStyle, 'mono');
  }
});

test('a selected settings export round trips with device-bound fields omitted', async t => {
  const {parseBackup} = require('../utils/backup/migrate.ts');
  const {serializeBackup} = require('../utils/backup/export.ts');
  const from = fixture(t);
  const source = from.loadSettings().defaultSettings();
  source.appearance.fontStyle = 'mono';
  source.bandwidth.stopWhenDone = true;
  source.network.proxy.username = 'source';
  source.network.proxy.password = 'source-password';
  source.downloadFolder = {uri: 'content://source', displayName: 'Source', mode: 'direct'};
  from.seed('maglev_settings', {version: types.SETTINGS_SCHEMA_VERSION, settings: source});
  from.reboot();

  const text = serializeBackup(await from.io.collectBackup({parts: ['settings']}));
  assert.doesNotMatch(text, /content:\/\/source|source-password/);
  const parsed = parseBackup(text);
  assert.equal(parsed.ok, true);

  const to = fixture(t);
  const local = to.loadSettings().defaultSettings();
  local.downloadFolder = {uri: 'content://local', displayName: 'Local', mode: 'direct'};
  local.network.proxy.username = 'local';
  local.network.proxy.password = 'local-password';
  to.seed('maglev_settings', {version: types.SETTINGS_SCHEMA_VERSION, settings: local});
  to.reboot();
  assert.equal((await to.io.applyBackup(parsed.backup, new Set(['settings']))).settingsApplied, true);
  const restored = to.read('maglev_settings').settings;
  assert.equal(restored.appearance.fontStyle, 'mono');
  assert.equal(restored.bandwidth.stopWhenDone, true);
  assert.deepEqual(restored.downloadFolder, local.downloadFolder);
  assert.equal(restored.network.proxy.password, 'local-password');
});

test('restoring old settings preserves local choices absent from the file', async t => {
  const {parseBackup} = require('../utils/backup/migrate.ts');
  for (const v of [1, 2]) {
    const f = fixture(t);
    const local = f.loadSettings().defaultSettings();
    local.appearance.fontStyle = 'mono';
    local.bandwidth.stopWhenDone = true;
    f.seed('maglev_settings', {version: types.SETTINGS_SCHEMA_VERSION, settings: local});
    f.reboot();
    const incoming = structuredClone(local);
    delete incoming.appearance.fontStyle;
    if (v === 1) delete incoming.bandwidth.stopWhenDone;
    else delete incoming.bandwidth;
    incoming.appearance.accent = 'cyan';
    const parsed = parseBackup(JSON.stringify({format: 'maglev-backup', v, settings: {version: 5, settings: incoming}}));
    assert.equal((await f.io.applyBackup(parsed.backup, new Set(['settings']))).settingsApplied, true);
    const restored = f.read('maglev_settings').settings;
    assert.equal(restored.appearance.accent, 'cyan');
    assert.equal(restored.appearance.fontStyle, 'mono');
    assert.equal(restored.bandwidth.stopWhenDone, true);
  }
});

test('settings that would change meaning across the bridge cannot be restored', async t => {
  const {parseBackup} = require('../utils/backup/migrate.ts');
  for (const settings of [
    {network: {listeningPort: 65536}},
    {network: {encryption: 'invalid'}},
    {network: {proxy: {port: 0}}},
    {network: {proxy: {port: 443.5}}},
    {network: {proxy: {host: 'example.invalid/other'}}},
    {bandwidth: {maxActiveDownloads: -1}},
    {bandwidth: {maxActiveUploads: 2 ** 32}},
    {bandwidth: {maxConnectionsPerTorrent: 2.5}},
    {bandwidth: {downloadPreset: 'invalid'}},
    {bandwidth: {uploadLimitBytesPerSec: -5}},
    {bandwidth: {seedingRatioLimit: -1}},
    {bandwidth: {seedingDurationLimitSeconds: 1}},
    {appearance: {mode: 'invalid'}},
    {power: {batteryCutoffThreshold: 101}},
  ]) {
    const f = fixture(t);
    const local = f.loadSettings().defaultSettings();
    const stored = {version: 5, settings: local};
    f.seed('maglev_settings', stored);
    f.reboot();
    const parsed = parseBackup(JSON.stringify({format: 'maglev-backup', v: 2, settings: {version: 5, settings}}));
    assert.equal((await f.io.applyBackup(parsed.backup, new Set(['settings']))).settingsApplied, false, JSON.stringify(settings));
    assert.deepEqual(f.read('maglev_settings'), stored);
  }
});

test('malformed saved folder entries cannot erase a remembered list', async t => {
  const {parseBackup} = require('../utils/backup/migrate.ts');
  for (const savedFolders of [[null], ['relative/path'], ['/storage/emulated/0/Download/../Private'], ['/storage/emulated/0/Download/New', null]]) {
    const f = fixture(t);
    const local = f.loadSettings().defaultSettings();
    local.storage.savedFolders = ['/storage/emulated/0/Download/Trips'];
    const stored = {version: 5, settings: local};
    f.seed('maglev_settings', stored);
    f.reboot();
    const parsed = parseBackup(JSON.stringify({format: 'maglev-backup', v: 2, settings: {version: 5, settings: {storage: {savedFolders}}}}));
    assert.equal((await f.io.applyBackup(parsed.backup, new Set(['settings']))).settingsApplied, false);
    assert.deepEqual(f.read('maglev_settings'), stored);
  }

  const f = fixture(t);
  const local = f.loadSettings().defaultSettings();
  local.storage.savedFolders = ['/storage/emulated/0/Download/Trips'];
  f.seed('maglev_settings', {version: 5, settings: local});
  f.reboot();
  const parsed = parseBackup(JSON.stringify({
    format: 'maglev-backup', v: 2, settings: {version: 5, settings: {storage: {savedFolders: []}}},
  }));
  assert.equal((await f.io.applyBackup(parsed.backup, new Set(['settings']))).settingsApplied, true);
  assert.deepEqual(f.read('maglev_settings').settings.storage.savedFolders, []);
});

test('sparse type-folder settings only edit supplied choices and reject local name collisions', async t => {
  const {parseBackup} = require('../utils/backup/migrate.ts');
  for (const v of [1, 2]) {
    const f = fixture(t);
    const local = f.loadSettings().defaultSettings();
    local.storage.sortByType.folders.videos = 'Personal';
    const stored = {version: 5, settings: local};
    f.seed('maglev_settings', stored);
    f.reboot();
    const parse = sortByType => parseBackup(JSON.stringify({
      format: 'maglev-backup', v, settings: {version: 5, settings: {storage: {sortByType}}},
    })).backup;
    const collided = await f.io.applyBackup(parse({folders: {music: 'personal'}}), new Set(['settings']));
    assert.equal(collided.settingsApplied, false);
    assert.deepEqual(f.read('maglev_settings'), stored);
    const toggled = await f.io.applyBackup(parse({enabled: false}), new Set(['settings']));
    assert.equal(toggled.settingsApplied, true);
    const renamed = await f.io.applyBackup(parse({folders: {music: 'Tunes'}}), new Set(['settings']));
    assert.equal(renamed.settingsApplied, true);
    assert.deepEqual(f.read('maglev_settings').settings.storage.sortByType, {
      enabled: false, folders: {...local.storage.sortByType.folders, music: 'Tunes'},
    });
    f.reboot();
    assert.equal(f.loadSettings().settingsStore.getSettings().storage.sortByType.folders.videos, 'Personal');
  }
});

test('malformed download snapshot addresses block only download restore', async t => {
  const row = {id: 'existing', urlDisplay: 'https://files.invalid/a'};
  for (const bad of ['http://?', 'https://:', 'https://! malformed', 'https://files.invalid:abc/a']) {
    for (const field of ['urlDisplay', 'pageUrl']) {
      const f = fixture(t);
      f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads: [{...row, [field]: bad}]});
      let adds = 0;
      f.engine.addDownload = async () => { adds++; return {ok: true, id: 'new'}; };
      const result = await f.io.applyBackup({
        settings: null, prefs: {[K.browser]: {desktopMode: true}}, torrents: [],
        downloads: [{url: 'https://other.invalid/a'}],
      }, new Set(['downloads', 'browser']));
      assert.equal(adds, 0);
      assert.equal(result.downloadsFailed, 1);
      assert.deepEqual(result.prefsApplied, [K.browser]);
    }
  }
});

test('missing or unreadable download snapshot does not prevent independent browser restore', async t => {
  for (const downloads of [undefined, [null], [{urlDisplay: 4}]]) {
    const f = fixture(t);
    f.engine.listTorrents = async () => ({ok: true, downloads});
    f.engine.addDownload = async () => { throw new Error('unsafe admission'); };
    const result = await f.io.applyBackup({
      settings: null, prefs: {[K.browser]: {desktopMode: true}},
      torrents: [{infoHash: 'a'.repeat(40)}], downloads: [{url: 'https://example.invalid/file'}],
    }, new Set(['downloads', 'torrents', 'browser']));
    assert.equal(result.downloadsAdded, 0);
    assert.equal(result.downloadsFailed, 1);
    assert.equal(result.torrentsFailed, 1);
    assert.deepEqual(result.prefsApplied, [K.browser]);
  }
});

test('a backup saves a repeated link once, and counts an unproved address without writing it', async t => {
  const plain = {id: 'a', name: 'File', state: 'paused', urlDisplay: 'https://example.invalid/file', backupLinkWhole: true};
  for (const [downloads, count, omitted] of [
    [[plain, {...plain, id: 'b', name: 'Another file'}], 1, undefined],
    [[{...plain, backupLinkWhole: undefined}], 0, 1],
    [[{...plain, backupLinkWhole: false}], 0, 1],
  ]) {
    const f = fixture(t);
    f.seed(K.browser, {desktopMode: true});
    f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads});
    const receipt = await f.io.exportBackup({parts: ['browser', 'downloads']});
    assert.equal(receipt.ok, true);
    assert.equal(receipt.count, count);
    assert.equal(receipt.omittedDownloadLinks, omitted);
    const {written} = f.files.at(-1);
    assert.equal(JSON.parse(written).omittedDownloadLinks, omitted);
    assert.equal(written.split('example.invalid').length - 1, count);
    assert.doesNotMatch(written, /savedLinkUnsure|"ids"/);
  }
  const f = fixture(t);
  f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads: [
    plain,
    {...plain, id: 'b', urlDisplay: 'https://example.invalid/other'},
    {...plain, id: 'c', privateTab: true, backupLinkWhole: false},
  ]});
  assert.equal((await f.io.collectBackup({parts: ['downloads']})).downloads.length, 2);
  f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads: [
    {...plain, urlDisplay: 'https://example.invalid/file?token=synthetic'},
  ]});
  f.seed('maglev.backup.lastAt.v1', 123);
  assert.deepEqual(await f.io.exportBackup({parts: ['downloads']}), {ok: false, folder: false, reason: 'empty'});
  assert.equal(f.files.length, 0);
  assert.equal(f.io.getLastBackupAt(), 123);

  f.seed(K.browser, {desktopMode: true});
  const mixed = await f.io.exportBackup({parts: ['browser', 'downloads']});
  assert.equal(mixed.ok, true);
  assert.equal(mixed.count, 0);
  const file = f.files.at(-1);
  assert.equal(JSON.parse(file.written).prefs[K.browser].desktopMode, true);
  assert.equal(JSON.parse(file.written).omittedDownloadLinks, 1);
  assert.doesNotMatch(file.written, /synthetic|example\.invalid/);

});

test('a successful mixed backup reports media links it could not include', async (t) => {
  const source = fixture(t);
  source.seed(K.browser, { desktopMode: true });
  source.engine.listTorrents = async () => ({
    ok: true,
    torrents: [],
    downloads: [{
      id: 'dl_a', name: 'example.mp4', state: 'paused', privateTab: false,
      fromRead: true, pageUrl: 'https://omitted.example/watch', backupPageWhole: false,
      urlDisplay: 'https://omitted.example/file', backupLinkWhole: false,
    }],
  });
  const receipt = await source.io.exportBackup({ parts: ['browser', 'downloads'] });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.count, 0);
  const written = source.files.at(-1).written;
  assert.doesNotMatch(written, /omitted\.example/);
  const parsed = require('../utils/backup/migrate.ts').parseBackup(written);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.backup.omittedDownloadLinks, 1);
  const receiver = fixture(t);
  receiver.engine.listTorrents = async () => ({ ok: true, torrents: [], downloads: [] });
  const result = await receiver.io.applyBackup(parsed.backup, new Set(['downloads']));
  assert.equal(result.downloadsFailed, 1);
  assert.equal(receipt.omittedDownloadLinks, 1);
});

test('restore leaves future local fields on disk and applies independent preferences', async t => {
  const { parseBackup } = require('../utils/backup/migrate.ts');
  const f = fixture(t);
  const local = f.loadSettings().defaultSettings();
  local.appearance.futureOption = 12;
  const stored = { version: 5, settings: local };
  f.seed('maglev_settings', stored);
  f.reboot();
  const { backup } = parseBackup(JSON.stringify({
    format: 'maglev-backup', v: 2, settings: { version: 5, settings: { appearance: { fontStyle: 'retro' } } },
    prefs: { [K.clipboard]: { on: true } },
  }));
  const result = await f.io.applyBackup(backup, new Set(['settings']));
  assert.equal(result.settingsApplied, false);
  assert.deepEqual(result.prefsApplied, [K.clipboard]);
  assert.deepEqual(f.read('maglev_settings'), stored);
  f.reboot();
  assert.deepEqual(f.read('maglev_settings'), stored);
});

test('protected-only settings are uncredited and nullable debrid choices restore', async t => {
  const { parseBackup } = require('../utils/backup/migrate.ts');
  const f = fixture(t);
  const local = f.loadSettings().defaultSettings();
  local.network.wifiOnly = true;
  local.network.proxy.host = 'local.example';
  local.network.proxy.password = 'local-password';
  const stored = { version: 5, settings: local };
  f.seed('maglev_settings', stored);
  f.reboot();
  const parse = settings => parseBackup(JSON.stringify({
    format: 'maglev-backup', v: 2, settings: { version: 5, settings },
  })).backup;
  for (const settings of [
    { network: { wifiOnly: false } },
    { network: { boost: { enabled: true } } },
    { network: { proxy: { host: 'other.example' } } },
    { subtitles: { privacyAck: true } },
    { power: { batteryPercentage: 42 } },
  ]) {
    const result = await f.io.applyBackup(parse(settings), new Set(['settings']));
    assert.equal(result.settingsApplied, false, JSON.stringify(settings));
    assert.deepEqual(f.read('maglev_settings'), stored);
  }
  for (const enabled of [true, false, null]) {
    const result = await f.io.applyBackup(parse({ debrid: { enabled } }), new Set(['settings']));
    assert.equal(result.settingsApplied, true);
    f.reboot();
    assert.equal(f.loadSettings().settingsStore.getSettings().debrid.enabled, enabled);
  }
});

test('ordinary preference restore preserves absent and unfamiliar local choices', async t => {
  for (const [key, local, patch] of [
    [K.tabs, { order: ['index', 'settings'], hidden: [], showNames: false }, { order: ['settings', 'index'], hidden: [] }],
    [K.update, { showHighlights: true }, { showHighlights: false }],
    [K.lists, { listsAutoCheck: true }, { listsAutoCheck: false }],
    [K.linkDownloads, { downloadParts: 4, streamChunks: 6 }, { downloadParts: 6 }],
  ]) {
    const f = fixture(t);
    f.seed(key, { ...local, future: 11 });
    const run = ordinary(f);
    assert.deepEqual((await run({ [key]: patch })).prefsApplied, [], key);
    assert.deepEqual(f.read(key), { ...local, future: 11 }, key);
  }
  const f = fixture(t);
  const tabs = require('../components/tabs/tabPrefs.ts');
  f.seed(K.tabs, tabs.normalizeTabPrefs({ showNames: false }));
  assert.deepEqual((await ordinary(f)({ [K.tabs]: { hidden: [] } })).prefsApplied, [K.tabs]);
  assert.equal(f.read(K.tabs).showNames, false);
});

test('malformed desktop mode cannot replace a local choice', async t => {
  const f = fixture(t);
  f.browser.updateBrowserPrefs({ desktopMode: true });
  const before = f.read(K.browser);
  assert.deepEqual((await f.restore('browser', { [K.browser]: { desktopMode: 'bad' } })).prefsApplied, []);
  assert.deepEqual(f.read(K.browser), before);
  assert.deepEqual((await f.restore('browser', { [K.browser]: { desktopMode: false } })).prefsApplied, [K.browser]);
  assert.equal(f.read(K.browser).desktopMode, false);
});

for (const patch of [{}, { saveHistory: true }, { saveHistory: false }]) {
  test(`browser restore leaves no row or credit without a portable choice ${JSON.stringify(patch)}`, async t => {
    const f = fixture(t);
    const result = await f.restore('browser', { [K.browser]: patch });
    assert.deepEqual({ row: f.read(K.browser), applied: result.prefsApplied }, { row: null, applied: [] });
  });
}

test('browser restore accepts an explicit portable default on a new phone', async t => {
  const f = fixture(t);
  const result = await f.restore('browser', { [K.browser]: { desktopMode: false } });
  assert.deepEqual(result.prefsApplied, [K.browser]);
  assert.equal(f.read(K.browser).desktopMode, false);
});

test('browser toolbar choices survive backup restore', async t => {
  const f = fixture(t);
  const result = await f.restore('browser', { [K.browser]: { toolbarPosition: 'bottom', toolbarShortcut: 'found' } });
  assert.deepEqual(result.prefsApplied, [K.browser]);
  assert.equal(f.read(K.browser).toolbarPosition, 'bottom');
  assert.equal(f.read(K.browser).toolbarShortcut, 'found');
});

test('browser restore refuses malformed values across the portable schema', async t => {
  for (const field of F.BROWSER_RESTORE_KEYS) {
    const f = fixture(t);
    const base = f.browser.getBrowserPrefs();
    f.browser.updateBrowserPrefs({ [field]: typeof base[field] === 'boolean' ? !base[field] : base[field] });
    const before = f.read(K.browser);
    const result = await f.restore('browser', { [K.browser]: { [field]: 'invalid' } });
    assert.deepEqual(result.prefsApplied, [], field);
    assert.deepEqual(f.read(K.browser), before, field);
  }
});

test('browser restore merges supplied valid choices and keeps the rest', async t => {
  const f = fixture(t);
  f.browser.updateBrowserPrefs({ filesButtonSpot: { side: 'left', y: 0.25 }, streamQuality: '360' });
  const run = patch => f.restore('browser', { [K.browser]: patch });
  assert.deepEqual((await run({ filesButtonSpot: { side: 'right' }, desktopMode: true, streamQuality: 'invalid' })).prefsApplied, []);
  let restored = f.read(K.browser);
  assert.deepEqual(restored.filesButtonSpot, { side: 'right', y: 0.25 });
  assert.equal(restored.desktopMode, true);
  assert.equal(restored.streamQuality, '360');
  for (const invalid of [{}, { y: 5 }, { side: 'left', y: null }, { future: true }]) {
    assert.deepEqual((await run({ filesButtonSpot: invalid })).prefsApplied, []);
    assert.deepEqual(f.read(K.browser), restored);
  }
  assert.deepEqual((await run({ streamQuality: 'best' })).prefsApplied, [K.browser]);
  restored = f.read(K.browser);
  assert.equal(restored.streamQuality, '1080');
});

test('assistant backup preserves absent choices and refuses malformed and unknown fields', async (t) => {
  const f = fixture(t);
  const { parseBackup } = require('../utils/backup/migrate.ts');
  const apply = async (incoming) => {
    const parsed = parseBackup(JSON.stringify({
      format: 'maglev-backup', v: 2, parts: ['assistant'], prefs: { [K.assistant]: incoming },
    }));
    assert.equal(parsed.ok, true);
    return f.io.applyBackup(parsed.backup, new Set(['assistant']));
  };
  const local = f.assistant.update({
    presetId: 'custom', baseUrl: 'https://local.example', model: 'Old', modelName: 'Old label',
    enabled: true, warningAcceptedAt: 10, capabilitiesSeenAt: 12, tokensUsed: { input: 4, output: 8 },
  });
  const saved = f.read(K.assistant);
  for (const incoming of [{}, { enabled: false }, { model: 22 }, { presetId: 'invalid' },
    { baseUrl: 'bad' }, { model: 'New', modelName: false }, { model: 'New', unknown: true },
    { presetId: 'openai' }]) {
    assert.deepEqual((await apply(incoming)).prefsApplied, [], JSON.stringify(incoming));
    assert.deepEqual(f.read(K.assistant), saved);
    assert.deepEqual(f.assistant.get(), local);
  }
  assert.deepEqual((await apply({ model: 'New' })).prefsApplied, [K.assistant]);
  const edited = { ...local, model: 'New', modelName: null };
  assert.deepEqual(f.read(K.assistant), { version: 1, ...edited });
  assert.deepEqual(f.assistant.get(), edited);

  const provider = { presetId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5-mini', modelName: 'GPT-5 mini' };
  assert.deepEqual((await apply({ version: 1, enabled: false, ...provider })).prefsApplied, [K.assistant]);
  const switched = { ...local, ...provider };
  assert.deepEqual(f.assistant.get(), switched);
  const builtIn = f.read(K.assistant);
  assert.deepEqual((await apply({ baseUrl: 'bad' })).prefsApplied, []);
  assert.deepEqual(f.read(K.assistant), builtIn);
  assert.deepEqual(f.assistant.get(), switched);
  const future = { ...f.read(K.assistant), futureField: true };
  f.seed(K.assistant, future);
  assert.deepEqual((await apply({ model: 'Another' })).prefsApplied, []);
  assert.deepEqual(f.read(K.assistant), future);
  assert.deepEqual(f.assistant.get(), switched);
});

test('cold assistant restore requires a usable address when switching to custom', async (t) => {
  const f = fixture(t);
  const { parseBackup } = require('../utils/backup/migrate.ts');
  const apply = async (incoming, v = 2) => {
    const parsed = parseBackup(JSON.stringify({
      format: 'maglev-backup', v, parts: ['assistant'], prefs: { [K.assistant]: incoming },
    }));
    assert.equal(parsed.ok, true);
    return f.io.applyBackup(parsed.backup, new Set(['assistant']));
  };
  const saved = { version: 1, presetId: 'openai', model: 'Old' };
  f.seed(K.assistant, saved);
  for (const address of [{ baseUrl: '' }, { baseUrl: ' ' }, { baseUrl: 'bad' }, { baseUrl: null }, {}]) {
    assert.deepEqual((await apply({ presetId: 'custom', model: 'New', ...address })).prefsApplied, [], JSON.stringify(address));
    assert.deepEqual(f.read(K.assistant), saved);
    assert.equal(f.assistant.get().presetId, 'openai');
    assert.equal(f.assistant.get().model, 'Old');
  }
  const baseUrl = 'https://assistant.example/v1';
  assert.deepEqual((await apply({ presetId: 'custom', model: 'New', baseUrl })).prefsApplied, [K.assistant]);
  const custom = f.assistant.get();
  assert.equal(custom.presetId, 'custom');
  assert.equal(custom.model, 'New');
  assert.equal(custom.baseUrl, baseUrl);
  for (const blank of ['', ' ', 'bad', null]) {
    assert.deepEqual((await apply({ baseUrl: blank })).prefsApplied, []);
    assert.deepEqual(f.read(K.assistant), { version: 1, ...custom });
    assert.deepEqual(f.assistant.get(), custom);
  }
  assert.deepEqual((await apply({ model: 'Legacy' }, 1)).prefsApplied, [K.assistant]);
  assert.deepEqual(f.assistant.get(), { ...custom, model: 'Legacy' });
});

test('retry queues the missing audio without enqueueing the successful video again', async t => {
  const f = fixture(t);
  const page = 'https://video.example/watch?v=retry';
  const requests = [];
  const queues = [];
  const downloads = [];
  f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads});
  f.engine.videoWorkList = async () => ({ok: true, queues, jobs: []});
  let allowAudio = false;
  f.engine.videoQueueStart = async request => {
    requests.push(request.quality);
    if (request.quality === 'audio' && !allowAudio) return {ok: false, code: 'IO'};
    const id = 'queue' + requests.length;
    queues.push({...request, id, state: 'running', entries: request.entries.map(entry => ({...entry, result: 'waiting'}))});
    return {ok: true, id};
  };
  const backup = { settings: null, prefs: {}, torrents: [], downloads: [
    {url: page, name: 'Video.mp4', video: {page, kind: 'video'}},
    {url: page, name: 'Audio.mp3', video: {page, kind: 'audio', audio: {format: 'mp3', mp3Bitrate: 192}}},
  ] };
  const parts = new Set(['downloads']);
  const first = await f.io.applyBackup(backup, parts);
  assert.equal(first.downloadsQueued, 1);
  assert.equal(first.downloadsFailed, 1);
  allowAudio = true;
  const second = await f.io.applyBackup(backup, parts);
  assert.equal(second.downloadsQueued, 1);
  assert.equal(second.downloadsSkipped, 1);
  assert.equal(second.downloadsFailed, 0);
  assert.deepEqual(second.addedQueueIds, ['queue3']);
  assert.deepEqual(requests, ['1080p', 'audio', 'audio']);
  // Once the active queues reach Transfers, the same media choices are still represented.
  queues.length = 0;
  downloads.push(
    {id: 'video', name: 'Video.mp4', urlDisplay: 'https://cdn.example/video', pageUrl: page, fromRead: true, backupPageWhole: true},
    {id: 'audio', name: 'Audio.mp3', urlDisplay: 'https://cdn.example/audio', pageUrl: page, fromRead: true, sound: true, backupPageWhole: true},
  );
  const third = await f.io.applyBackup(backup, parts);
  assert.equal(third.downloadsSkipped, 2);
  assert.equal(third.downloadsQueued, 0);
  downloads.pop();
  const fourth = await f.io.applyBackup(backup, parts);
  assert.equal(fourth.downloadsSkipped, 1);
  assert.equal(fourth.downloadsQueued, 1);
  assert.equal(requests.at(-1), 'audio');
});

test('unreadable video work blocks only new video queues', async t => {
  const f = fixture(t);
  const page = 'https://video.example/watch?v=retry';
  f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads: []});
  f.engine.videoWorkList = async () => ({ok: false, code: 'IO'});
  f.engine.videoQueueStart = async () => { throw Error('unexpected queue'); };
  f.engine.addDownload = async () => ({ok: true, id: 'dl_' + 'd'.repeat(32), transferInstance: 'a'.repeat(32)});
  const backup = { settings: null, prefs: {}, torrents: [], downloads: [
    {url: page, name: 'Video.mp4', video: {page, kind: 'video'}},
    {url: 'https://files.example/zip', name: 'data.zip'},
  ] };
  const result = await f.io.applyBackup(backup, new Set(['downloads']));
  assert.equal(result.downloadsQueued, 0);
  assert.equal(result.downloadsAdded, 1);
  assert.equal(result.downloadsFailed, 1);
});

test('download restore requires whole local links to report duplicates', async t => {
  const f = fixture(t);
  const page = 'https://video.example/watch?v=42';
  const direct = 'https://cdn.example/clip';
  const videoRow = {id: 'video', name: 'Video.mp4', urlDisplay: 'https://cdn.example/media',
    pageUrl: page, fromRead: true, state: 'paused'};
  const directRow = {id: 'direct', name: 'File.zip', urlDisplay: direct, state: 'paused'};
  f.engine.videoWorkList = async () => ({ok: true, queues: [], jobs: []});
  const calls = [];
  f.engine.addDownload = async url => {
    calls.push(url);
    return {ok: true, id: 'dl_' + 'e'.repeat(32), transferInstance: 'a'.repeat(32)};
  };
  f.engine.videoQueueStart = async request => {
    calls.push(request.entries[0].url);
    return {ok: true, id: 'queue'};
  };
  const backup = {settings: null, prefs: {}, torrents: [], downloads: [
    {url: direct, name: 'File.zip'},
    {url: page, name: 'Video.mp4', video: {page, kind: 'video'}},
  ]};
  const restore = async (downloads, input = backup) => {
    f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads});
    const result = await f.io.applyBackup(input, new Set(['downloads']));
    return [result.downloadsSkipped, result.downloadsFailed, result.downloadsAdded, result.downloadsQueued];
  };
  for (const proof of [undefined, false, true]) {
    const rows = [
      {...directRow, backupLinkWhole: proof, backupPageWhole: true},
      {...videoRow, backupLinkWhole: true, backupPageWhole: proof},
    ];
    assert.deepEqual(await restore(rows), proof === true ? [2, 0, 0, 0] : [0, 2, 0, 0]);
    assert.deepEqual(calls, []);
  }
  assert.deepEqual(await restore([
    directRow, videoRow,
    {...directRow, id: 'whole-link', backupLinkWhole: true},
    {...videoRow, id: 'whole-page', backupPageWhole: true},
  ]), [2, 0, 0, 0]);
  assert.deepEqual(await restore([directRow], {...backup, downloads: [
    {url: direct + '?part=2', name: 'File.zip'},
  ]}), [0, 1, 0, 0]);
  assert.deepEqual(await restore([
    {...directRow, urlDisplay: 'https://cdn.example', secretLink: true},
    {...videoRow, pageUrl: 'https://video.example/watch'},
  ]), [0, 2, 0, 0]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await restore([]), [0, 0, 1, 1]);
  assert.deepEqual(calls, [direct, page]);
});

test('download restore distinguishes preserved cloud file IDs on the same path', async t => {
  const f = fixture(t);
  const added = [];
  f.engine.addDownload = async url => {
    added.push(url);
    return {ok: true, id: 'dl_' + 'e'.repeat(32), transferInstance: 'a'.repeat(32)};
  };
  for (const [path, localId, otherId] of [
    ['https://drive.google.com/uc', 'id=AAAAAAAAAAAAAAAAAAAA', 'id=BBBBBBBBBBBBBBBBBBBB'],
    ['https://www.mediafire.com/', 'abcdefgh', 'bcdefghi'],
    ['https://onedrive.live.com/download', 'resid=1234%21567', 'resid=1234%21890'],
    ['https://provider.example/uc', 'id=AAAAAAAAAAAAAAAAAAAA', 'id=BBBBBBBBBBBBBBBBBBBB'],
  ]) {
    const local = path + '?' + localId;
    const other = path + '?' + otherId;
    const row = {id: 'local', name: 'Local.zip', urlDisplay: local, state: 'paused', backupLinkWhole: false};
    const restore = async (url, rows = [row]) => {
      added.length = 0;
      f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads: rows});
      const backup = {settings: null, prefs: {}, torrents: [], downloads: [{url, name: 'File.zip'}]};
      const result = await f.io.applyBackup(backup, new Set(['downloads']));
      return [result.downloadsAdded, result.downloadsSkipped, result.downloadsFailed];
    };
    assert.deepEqual(await restore(local), [0, 0, 1]);
    assert.deepEqual(await restore(local + '&part=2'), [0, 0, 1]);
    assert.deepEqual(await restore(path), [0, 0, 1]);
    assert.deepEqual(await restore(other, [{...row, urlDisplay: path}]), [0, 0, 1]);
    assert.deepEqual(added, []);
    if (path.includes('provider.example')) {
      assert.deepEqual(await restore(other), [0, 0, 1]);
      assert.deepEqual(added, []);
    } else {
      assert.deepEqual(await restore(other + '&part=2'), [1, 0, 0], path);
      assert.deepEqual(added, [other + '&part=2']);
    }
  }
});

test('download restore checks the portable projection of a locally redacted video page', async t => {
  const f = fixture(t);
  const page = 'https://video.example/watch?v=42';
  const queued = [];
  f.engine.videoWorkList = async () => ({ok: true, queues: []});
  f.engine.videoQueueStart = async request => {
    queued.push(request.entries[0].url);
    return {ok: true, id: 'queue'};
  };
  const backup = {settings: null, prefs: {}, torrents: [], downloads: [
    {url: page, name: 'Video.mp4', video: {page, kind: 'video'}},
  ]};
  const restore = async pageUrl => {
    const row = {id: 'video', name: 'Video.mp4', urlDisplay: 'https://cdn.example/media',
      pageUrl, fromRead: true, state: 'paused', backupPageWhole: false};
    f.engine.listTorrents = async () => ({ok: true, torrents: [], downloads: [row]});
    const result = await f.io.applyBackup(backup, new Set(['downloads']));
    return [result.downloadsSkipped, result.downloadsFailed, result.downloadsQueued];
  };
  for (const key of ['jwt', 'token']) {
    assert.deepEqual(await restore(page + '&' + key + '=synthetic'), [0, 1, 0], key);
    assert.deepEqual(queued, []);
  }
  assert.deepEqual(await restore('https://video.example/watch?v=43&jwt=synthetic'), [0, 0, 1]);
  assert.deepEqual(queued, [page]);
});

for (const enabled of [false, true]) {
  test(`Site icons ${enabled ? 'On' : 'Off'} survive a Browser backup and restore without transferring History`, async (t) => {
    const source = fixture(t);
    const receiver = fixture(t);
    const sourceHistory = createHistoryStore(source.history, () => ({ saveHistory: true, clearHistoryOnClose: false }));
    const receiverHistory = createHistoryStore(receiver.history, () => ({ saveHistory: true, clearHistoryOnClose: false }));
    await sourceHistory.init();
    await receiverHistory.init();
    await sourceHistory.recordVisit({ url: 'https://source.example/', title: 'source' });
    await receiverHistory.recordVisit({ url: 'https://receiver.example/', title: 'receiver' });
    source.browser.updateBrowserPrefs({ showSiteIcons: enabled, hideTabPreviews: enabled });
    source.seed('synthetic.icon.cache', { 'source.example': 'sensitive icon bytes' });
    receiver.browser.updateBrowserPrefs({ showSiteIcons: !enabled, hideTabPreviews: !enabled });

    assert.equal((await source.io.exportBackup({ parts: ['browser'] })).ok, true);
    const exported = JSON.parse(source.files[0].written);
    assert.equal(exported.prefs[K.browser].showSiteIcons, enabled);
    assert.equal(Object.hasOwn(exported.prefs[K.browser], 'groupTabIcons'), false);
    assert.equal(exported.history, undefined);
    assert.equal(source.files[0].written.includes('source.example'), false);
    assert.equal(Object.hasOwn(exported.prefs, 'synthetic.icon.cache'), false);
    const backup = require('../utils/backup/migrate.ts').parseBackup(source.files[0].written).backup;
    const result = await receiver.io.applyBackup(backup, new Set(['browser']));
    assert.deepEqual(result.prefsApplied, [K.browser]);
    assert.equal(receiver.read(K.browser).showSiteIcons, enabled);
    assert.equal(receiver.browser.getBrowserPrefs().showSiteIcons, enabled);
    assert.equal(receiver.browser.getBrowserPrefs().hideTabPreviews, enabled);
    assert.deepEqual(receiver.db.prepare('SELECT host FROM pages').all().map((row) => row.host), ['receiver.example']);
  });
}

test('a legacy local icon preference survives restoring unrelated Browser choices and reexports canonically', async (t) => {
  const f = fixture(t);
  const local = { groupTabIcons: false, desktopMode: false };
  f.seed(K.browser, local);
  assert.equal(f.browser.getBrowserPrefs().showSiteIcons, false);
  assert.equal((await f.io.exportBackup({ parts: ['browser'] })).ok, true);
  const exported = JSON.parse(f.files[0].written).prefs[K.browser];
  assert.equal(exported.showSiteIcons, false);
  assert.equal(Object.hasOwn(exported, 'groupTabIcons'), false);
  assert.deepEqual(f.read(K.browser), local);
  const result = await f.restore('browser', { [K.browser]: { desktopMode: true } });
  assert.deepEqual(result.prefsApplied, [K.browser]);
  const after = f.read(K.browser);
  assert.equal(after.desktopMode, true);
  assert.equal(after.showSiteIcons, false);
  assert.equal(Object.hasOwn(after, 'groupTabIcons'), false);
});

test('older Browser backups migrate only a Boolean legacy icon setting, with canonical precedence', async (t) => {
  for (const [stored, expected] of [
    [{ groupTabIcons: false }, false],
    [{ groupTabIcons: true }, true],
    [{ showSiteIcons: false, groupTabIcons: true }, false],
    [{ showSiteIcons: true, groupTabIcons: false }, true],
  ]) {
    const f = fixture(t);
    f.browser.updateBrowserPrefs({ showSiteIcons: !expected });
    const result = await f.restore('browser', { [K.browser]: stored });
    assert.deepEqual(result.prefsApplied, [K.browser]);
    const after = f.read(K.browser);
    assert.equal(after.showSiteIcons, expected);
    assert.equal(Object.hasOwn(after, 'groupTabIcons'), false);
  }
});

test('omitted, invalid and unselected icon settings leave the local choice intact', async (t) => {
  const f = fixture(t);
  f.browser.updateBrowserPrefs({ showSiteIcons: false, showFilesButton: true });
  assert.deepEqual((await f.restore('browser', { [K.browser]: { showFilesButton: false } })).prefsApplied, [K.browser]);
  const before = f.read(K.browser);
  assert.equal(before.showFilesButton, false);
  assert.equal(before.showSiteIcons, false);
  assert.equal(f.browser.getBrowserPrefs().showSiteIcons, false);
  for (const supplied of [{ showSiteIcons: null, groupTabIcons: true }, { showSiteIcons: 'off' }, { groupTabIcons: 'off' }]) {
    assert.deepEqual((await f.restore('browser', { [K.browser]: supplied })).prefsApplied, []);
    assert.deepEqual(f.read(K.browser), before);
  }
  assert.deepEqual((await f.io.applyBackup({
    settings: null, prefs: { [K.browser]: { showSiteIcons: true } }, torrents: [], downloads: [], parts: ['browser'],
  }, new Set())).prefsApplied, []);
  assert.deepEqual(f.read(K.browser), before);
});

test('legacy icon migration does not erase unknown local Browser settings', async (t) => {
  const f = fixture(t);
  const local = { groupTabIcons: false, futureBrowserChoice: true };
  f.seed(K.browser, local);
  const result = await f.restore('browser', { [K.browser]: { desktopMode: true } });
  assert.deepEqual(result.prefsApplied, []);
  assert.deepEqual(f.read(K.browser), local);
});

test('legacy icon normalization still compares the raw SQLite row before writing', async (t) => {
  const f = fixture(t);
  f.seed(K.browser, { groupTabIcons: false });
  assert.equal(f.browser.getBrowserPrefs().showSiteIcons, false);
  const write = f.storage.setItemSync.bind(f.storage);
  f.storage.setItemSync = (key, value) => {
    if (key === K.browser && typeof value === 'function') f.seed(K.browser, { showSiteIcons: false });
    return write(key, value);
  };
  const result = await f.restore('browser', { [K.browser]: { desktopMode: true } });
  assert.deepEqual(result.prefsApplied, []);
  assert.deepEqual(f.read(K.browser), { showSiteIcons: false });
  assert.equal(f.browser.getBrowserPrefs().desktopMode, false);
});

test('a cold settings wake reads account names without starting the downloader and fails closed on read errors', async t => {
  const f = fixture(t);
  localSettings(f);
  f.reboot();
  f.engine.debridAccounts = async () => ({ ok: false, code: 'NOT_INITIALIZED' });
  const native = { debridAccounts: async () => ({ ok: true, accounts: [
    { service: 'torbox', connected: true }, { service: 'alldebrid', connected: false },
  ] }) };
  const io = ioModule({ ...f.mocks, 'expo-modules-core': {
    requireOptionalNativeModule: name => name === 'MaglevEngine' ? native : null,
  } });
  const collect = () => io.collectBackup({ parts: ['settings'], scheduled: true });
  const result = await collect();
  assert.deepEqual(result.debridServices, ['torbox']);
  assert.equal(result.settings.network.wifiOnly, true);
  native.debridAccounts = async () => ({ ok: false });
  await assert.rejects(collect, /Accounts unavailable/);
});

test('cold scheduled settings never retire a backup using silent loader defaults', async t => {
  const { publishPeriodicBackup } = require('../utils/backup/rotation.ts');
  for (const mode of ['missing row', 'bad group', 'invalid font', 'invalid folder']) {
    const f = fixture(t);
    if (mode !== 'missing row') {
      const settings = localSettings(f);
      if (mode === 'bad group') settings.appearance = null;
      if (mode === 'invalid font') settings.appearance.fontStyle = 'broken';
      if (mode === 'invalid folder') settings.storage.savedFolders = ['/valid', null];
      f.seed(settingsKey, { version: types.SETTINGS_SCHEMA_VERSION, settings });
    }
    f.reboot();
    const io = ioModule({ ...f.mocks, 'expo-modules-core': { requireOptionalNativeModule: () => f.engine } });
    const store = {
      load: async () => ({ enabled: true, revision: 1, current: { id: 'good' } }),
      create: async () => assert.fail('Created a replacement for ' + mode),
    };
    await assert.rejects(publishPeriodicBackup(store, {
      revision: 1, collect: io.collectBackup, options: { parts: ['settings'], includeStats: false },
    }), /local settings/, mode);
    assert.ok((await io.collectBackup({ parts: ['settings'] })).settings);
  }
});

test('scheduled settings keep valid legacy migrations and omit device-only proxy credentials', async t => {
  const { collectScheduledBackup } = require('../utils/backup/scheduled.ts');
  const f = fixture(t);
  const settings = localSettings(f);
  settings.bandwidth.maxConnectionsPerTorrent = 40;
  settings.network.proxy.password = '';
  delete settings.storage.sortByType;
  f.mocks['expo-constants'].default.expoConfig.extra = { defaultListenPort: 6882 };
  f.seed(settingsKey, { version: 3, settings });
  f.reboot();
  const io = ioModule({ ...f.mocks, 'expo-modules-core': { requireOptionalNativeModule: () => f.engine } });
  const { serialized: text } = await collectScheduledBackup(io.collectBackup, { parts: ['settings'], includeStats: false });
  const saved = JSON.parse(text).settings.settings;
  assert.equal(saved.bandwidth.maxConnectionsPerTorrent, 60);
  assert.equal(saved.network.listeningPort, 6882);
  assert.equal(saved.appearance.fontStyle, 'mono');
  assert.equal(saved.storage.sortByType.enabled, false);
  assert.equal(saved.network.proxy.username, undefined);
  assert.equal(saved.network.proxy.password, undefined);
});

test('scheduled settings compare nested proxy choices by value and still detect changed credentials', async t => {
  const f = fixture(t);
  const { settingsStore } = f.reboot();
  settingsStore.updateSettings({ network: { proxy: { password: 'local-only' } } });
  settingsStore.updateSettings({ network: { proxy: { username: 'synthetic' } } });
  const stored = f.read(settingsKey);
  assert.notEqual(JSON.stringify(stored.settings.network.proxy), JSON.stringify(f.loadSettings().settingsStore.getSettings().network.proxy));
  const io = ioModule({ ...f.mocks, 'expo-modules-core': { requireOptionalNativeModule: () => f.engine } });
  const collect = () => io.collectBackup({ parts: ['settings'], scheduled: true });
  const backup = await collect();
  assert.equal(backup.settings.network.proxy.password, undefined);
  stored.settings.network.proxy.password = 'changed';
  f.seed(settingsKey, stored);
  await assert.rejects(collect, /Settings changed/);
});

test('cleared proxy credentials are absent from storage and allow scheduled backup', async t => {
  const f = fixture(t);
  localSettings(f);
  const { settingsStore } = f.reboot();
  settingsStore.updateSettings({ network: { proxy: { username: undefined, password: undefined } } });
  assert.equal(Object.hasOwn(f.read(settingsKey).settings.network.proxy, 'username'), false);
  const io = ioModule({ ...f.mocks, 'expo-modules-core': { requireOptionalNativeModule: () => f.engine } });
  const backup = await io.collectBackup({ parts: ['settings'], scheduled: true });
  assert.equal(backup.settings.network.proxy.username, undefined);
});
