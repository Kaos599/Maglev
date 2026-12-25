#!/usr/bin/env node
// Opening a page over the tabs costs one draw of that page and little else. Everything it does while the page slides in
// is a chance to drop frames, so each cost has a budget: draws, style sheets and questions to Android, never time, which
// says more about the machine than about the app. Draws the real root layout, the real pages and the real components/ui.
// What it can't show: the slide itself, and how long Android takes to lay the page out.
process.removeAllListeners('warning');
const { createApp } = require('./lib/render-screen');
const { DatabaseSync } = require('node:sqlite');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra === undefined ? '' : `: ${JSON.stringify(extra)}`}`); }
}
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 16);
globalThis.cancelAnimationFrame ??= clearTimeout;
globalThis.requestIdleCallback ??= (fn) => setTimeout(fn, 1);
globalThis.cancelIdleCallback ??= clearTimeout;
globalThis.ErrorUtils ??= { getGlobalHandler: () => null, setGlobalHandler() {} };
globalThis.fetch = async () => { throw new Error('offline'); };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** The Stats tables in memory, behind the calls utils/stats/db.ts makes. */
function openDatabase() {
  const db = new DatabaseSync(':memory:');
  const api = {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, params = []) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
    getAllAsync: async (sql, params = []) => db.prepare(sql).all(...params),
    withExclusiveTransactionAsync: async (fn) => { db.exec('BEGIN'); try { await fn(api); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
  return api;
}

const ID = 'a'.repeat(40);
const FOLDER = '/storage/emulated/0/Download/Maglev';
const torrent = { id: ID, infoHash: ID, name: 'Film', state: 'DOWNLOADING', progress: 0.4, totalBytes: 1e9, includedBytes: 1e9, downloadedBytes: 4e8, progressBytes: 4e8, uploadedBytes: 1e6, downloadSpeedBytes: 1e6, uploadSpeedBytes: 0, peersConnected: 4, peersTotal: 9, seedsConnected: 2, eta: 900, error: null, outputFolder: FOLDER, savePath: FOLDER, addedAt: 1.79e12, fileCount: 30, trackers: [] };
const download = { id: 'd1', urlDisplay: 'https://example.org/f1.zip', name: 'f1.zip', state: 'downloading', pausedBy: null, size: 1e8, downloaded: 4e7, downBps: 1e6, eta: 60, segmentsActive: 4, downLimitBps: 0, resumable: true, folder: FOLDER, addedAt: 1.79e12, error: null };
const files = Array.from({ length: 30 }, (_, index) => ({ index, path: `Film/${index}.mkv`, name: `${index}.mkv`, size: 3e7, sizeBytes: 3e7, progressBytes: index < 12 ? 3e7 : 0, priority: 'normal', included: true, onDiskBytes: 0 }));
const engine = {
  getDetail: async () => ({ ok: true, snapshot: torrent, files, peers: [], trackers: [], pieceCount: 256, pieceLength: 4194304 }),
  getPieceBitfield: async () => Array(256).fill(1),
  getEffectiveConfig: async () => ({ ok: true, restartPending: false, blocklist: { state: 'off', rules: 0 } }),
};

const SETTINGS = 'app/(tabs)/settings.tsx';
const TRANSFERS = 'app/(tabs)/index.tsx';
/**
 * `redraw` is how much of the page may be drawn a second time before it settles, as a share of what is on it. A page that
 * already has its data needs none. Stats and a torrent read theirs, and draw the part that shows it once more.
 * `BEHIND` is what the screen left behind may draw: Transfers draws its frame, not its list, once to stop its train and polls.
 */
const BEHIND = { [SETTINGS]: 0, [TRANSFERS]: 70 };
const PAGES = [
  { name: 'stats', file: 'app/stats.tsx', from: SETTINGS, redraw: 0.65 },
  { name: 'settings/updates', file: 'app/settings/updates.tsx', from: SETTINGS, redraw: 0 },
  { name: 'settings/speed', file: 'app/settings/speed.tsx', from: SETTINGS, redraw: 0.05 },
  { name: 'settings/network', file: 'app/settings/network.tsx', from: SETTINGS, redraw: 0.05 },
  { name: 'settings/browser', file: 'app/settings/browser.tsx', from: SETTINGS, redraw: 0 },
  { name: 'download/[id]', file: 'app/download/[id].tsx', from: TRANSFERS, params: { id: 'd1' }, redraw: 0.15 },
  { name: 'torrent/[id]', file: 'app/torrent/[id].tsx', from: TRANSFERS, params: { id: ID }, redraw: 0.05 },
];
const PIECES = ['View', 'Text', 'Pressable', 'ScrollView', 'Svg'];

(async () => {
  for (const { name, file, from, params, redraw } of PAGES) {
    console.log(name);
    const app = createApp({ realUi: true, params, engine, stubs: { 'expo-sqlite': { openDatabaseAsync: async () => openDatabase() }, 'expo-constants': { __esModule: true, default: { expoConfig: { version: '1.0', extra: {} } } } } });
    Object.assign(app.rows, { torrents: [torrent], downloads: [download] });
    app.use('modules/maglev-engine/src/MaglevSettingsStore').settingsStore.updateSettings({ onboarded: true });
    app.use('utils/prefs/highlights').setLastSeenVersion('99.0');
    await app.mountApp('(tabs)', from);
    await app.run(() => wait(300));
    await app.tick({});
    await app.run(() => wait(100));

    const drawn = () => PIECES.reduce((n, k) => n + (app.draws[k] ?? 0), 0);
    const onScreen = () => PIECES.reduce((n, k) => n + app.all(k).length, 0);
    const before = { drawn: drawn(), onScreen: onScreen(), root: app.draws.StatusBar };
    app.asked.length = 0;
    app.sheetsBuilt.length = 0;
    await app.openPage(name, file);
    // Past the last thing a page waits for on its own (Speed asks the downloader again after 700 ms).
    await app.run(() => wait(900));

    const page = onScreen() - before.onScreen;
    const again = drawn() - before.drawn - page;
    check('the page is drawn', page > 40, page);
    check(`no more than ${Math.round(redraw * 100)}% of it is drawn twice`, again <= page * redraw + BEHIND[from], { page, again, behind: BEHIND[from] });
    check('the app around it is not drawn again', app.draws.StatusBar === before.root, app.draws.StatusBar - before.root);
    const repeats = app.sheetsBuilt.filter((f, i, all) => all.indexOf(f) !== i);
    check('no part builds the same style sheet twice', repeats.length === 0, repeats.reduce((n, f) => ({ ...n, [f]: (n[f] ?? 1) + 1 }), {}));
    const reader = app.asked.filter((q) => /screenReader/i.test(q));
    check('Android is asked about the screen reader once at most, not by every button', reader.length <= 2, reader);
    await app.unmount();
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
