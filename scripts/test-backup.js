#!/usr/bin/env node
// Backup and restore. Pure modules under utils/backup run directly.
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

async function main() {
  const F = await import('../utils/backup/format.ts');
  const M = await import('../utils/backup/migrate.ts');
  const E = await import('../utils/backup/export.ts');
  const I = await import('../utils/backup/import.ts');
  const { DEFAULT_SETTINGS } = await import('../modules/maglev-engine/src/MaglevSettings.types.ts');
  const { parseMagnet } = await import('../modules/maglev-engine/src/magnet.ts');

  const H1 = 'a'.repeat(40);
  const H2 = 'b'.repeat(40);
  const H3 = 'c'.repeat(40);
  const FOLDER = '/storage/emulated/0/Download/Maglev';
  const instance = (id) => 'd' + id.slice(0, 31);
  const details = (id, data) => ({ id, addedAt: 1000, backupInstanceId: instance(id), ...data });
  const snap = (id, over = {}) => ({
    backupInstanceId: instance(id),
    id, name: `Name ${id.slice(0, 2)}`, state: 'DOWNLOADING', pausedBy: null, finished: false, progressBytes: 0, totalBytes: 0,
    uploadedBytes: 0, downBps: 0, upBps: 0, peersLive: 0, peersSeen: 0, webSeeds: 0, etaSecs: -1, ratio: 0, seedingSecs: 0,
    addedAt: 1000, outputFolder: FOLDER, error: null, downLimitBps: 0, upLimitBps: 0,
    moveProgress: null, health: null, privateDiscovery: false, metadataKnown: true, includedBytes: 0, resolvingSecs: null, ...over,
  });
  const dl = (url, over = {}) => ({
    id: 'd1', urlDisplay: url, name: 'file.zip', state: 'downloading', pausedBy: null, size: 1, downloaded: 0, downBps: 0, eta: -1,
    segmentsActive: 1, resumable: true, folder: FOLDER, addedAt: 2000, error: null, ...over,
  });

  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.network.proxy = { ...settings.network.proxy, enabled: true, host: 'h', port: 1, username: 'bob', password: 'hunter2' };
  settings.downloadFolder = { uri: 'content://tree/x', displayName: 'X', mode: 'direct' };
  settings.storage.customSafUri = 'content://tree/x';
  settings.network.boost = { enabled: true, limitMb: 2000, period: 'month', monthStartDay: 15, chargingOnly: true };

  const prefs = {
    'maglev.search.prefs.v2': {
      enabled: ['piratebay', 'torznab:abc'], torznab: [{ id: 'abc', name: 'Mine', url: 'https://t.example/api?apikey=SECRET1&t=search', categories: [] }],
      recents: ['private query'], clearances: [{ host: 'x' }],
    },
    'maglev.feeds.list.v1': [{ id: 'f1', name: 'Feed', url: 'https://feed.example/rss?passkey=SECRET2&x=1' }],
    'maglev.assistant.prefs.v1': { presetId: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'm', keyRef: 'assistant.openrouter', tokensUsed: { input: 5, output: 6 }, enabled: true, apiKey: 'sk-LEAK' },
    'maglev.schedule.v1': { enabled: true, rules: [] },
    'maglev.tabs.prefs.v1': { order: ['index'], hidden: [], showNames: false },
    'maglev.browser.prefs.v1': { blockThirdPartyCookies: false, cookieNote: 'x', showFilesButton: false, sayFilesFound: false, allowAdsHosts: ['shop.example'], crossSiteAllowHosts: ['player.example'] },
    'maglev.browser.bookmarks.v1': [{ id: 'bm-1', url: 'https://a.example/x', title: 'A', host: 'a.example', addedAt: 5 }, { id: 'bm-2', url: 'https://b.example/', title: 'B', host: 'b.example', addedAt: 6 }],
    'maglev.browser.history.v1': [{ url: 'https://secret.example/' }],
  };
  const deps = {
    appVersion: '0.19', now: () => 1763000000000, settings, readPref: (k) => prefs[k],
    torrents: [snap(H1, { pausedBy: 'user', state: 'PAUSED' }), snap(H2), snap(H3, { pausedBy: 'wifi_only', state: 'PAUSED' })],
    downloads: [dl('https://host.example/a/file.zip'), dl('https://host.example/b.zip', { state: 'needs_link' }), dl('ftp://x/y', {})],
    torrentData: async (id) => details(id, id === H1
      ? { privateDiscovery: false, metadataKnown: true, trackers: ['udp://t.example:80/announce', 'https://t2.example/announce?x=1'], files: [{ index: 0, included: true }, { index: 1, included: false }, { index: 2, included: true }] }
      : id === H2 ? { privateDiscovery: false, metadataKnown: true, trackers: [], files: [{ index: 0, included: true }] } : { privateDiscovery: false, metadataKnown: true, trackers: [], files: [] }),
  };

  for (const stats of [null, { noSite: false }]) {
    check('private raw torrent download is excluded independently of stats',
      E.downloadToBackup(dl('https://example.org/private.torrent', { privateTab: true, stats })) === null);
  }
  const emptySet = await E.buildBackup({ ...deps, torrents: [snap(H1)],
    torrentData: async () => details(H1, { privateDiscovery: false, metadataKnown: true, trackers: [], files: [{ index: 0, included: false }, { index: 1, included: false }] }) },
    { parts: ['torrents'] });
  const parsedEmptySet = M.parseBackup(E.serializeBackup(emptySet));
  check('an explicit empty file selection never expands to all files', parsedEmptySet.ok &&
    JSON.stringify(parsedEmptySet.backup.torrents[0].onlyFiles) === '[]');
  const unknownSet = await E.buildBackup({ ...deps, torrents: [snap(H1)], torrentData: async () => null }, { parts: ['torrents'] });
  const parsedUnknown = M.parseBackup(E.serializeBackup(unknownSet));
  check('unavailable detail cannot prove a torrent public', parsedUnknown.ok && parsedUnknown.backup.torrents.length === 0);
  const zeroStats = { v: 2, records: [], daily: [], monthly: [], parts: [], best: [], milestones: [], meta: { blocked_since: null } };
  for (const [label, snapshot, detail] of [
    ['pending', { metadataKnown: false }, { privateDiscovery: false, metadataKnown: true, trackers: [], files: [] }],
    ['old engine', { metadataKnown: undefined }, { privateDiscovery: false, metadataKnown: true, trackers: [], files: [] }],
    ['missing detail', { metadataKnown: true }, null],
    ['unknown detail', { metadataKnown: true }, { trackers: [], files: [] }],
    ['detail missing metadata evidence', { metadataKnown: true }, { privateDiscovery: false, trackers: [], files: [] }],
    ['detail became pending', { metadataKnown: true }, { privateDiscovery: false, metadataKnown: false, trackers: [], files: [] }],
    ['newly private detail', { metadataKnown: true }, { privateDiscovery: true, trackers: [], files: [] }],
  ]) {
    const file = await E.buildBackup({ ...deps, torrents: [snap(H1, snapshot)], torrentData: async () => detail && details(H1, detail),
      stats: { ...zeroStats, records: [{ id: H1, name: 'SENSITIVE_TORRENT', kind: 'torrent', noSite: 0 }] } },
    { parts: ['torrents'], includeStats: true });
    check(label + ': unverified torrent and identifiable stats stay out', file.torrents.length === 0 && !E.serializeBackup(file).includes('SENSITIVE_TORRENT'));
  }
  for (const files of [
    [{index: 1, included: true}, {index: 1, included: true}],
    [{index: 0, included: 'false'}, {index: 1, included: true}],
    [{index: Number.MAX_SAFE_INTEGER + 1, included: true}],
  ]) {
    let rejected = false;
    try {
      await E.buildBackup({ ...deps, requireTorrentDetails: true, torrents: [snap(H1)],
        torrentData: async () => details(H1, { privateDiscovery: false, metadataKnown: true, trackers: [], files }) },
      {parts: ['torrents']});
    } catch (error) { rejected = error instanceof E.TransferReadError; }
    check('malformed live detail aborts instead of expanding the selection', rejected);
  }
  const sparseDetail = await E.buildBackup({ ...deps, requireTorrentDetails: true, torrents: [snap(H1)],
    torrentData: async () => details(H1, { privateDiscovery: false, metadataKnown: true, trackers: [], files: [{index: 1, included: true}] }) },
  {parts: ['torrents']});
  check('sparse engine detail carries an explicit selection', JSON.stringify(sparseDetail.torrents[0].onlyFiles) === '[1]');
  const emptyDetail = await E.buildBackup({ ...deps, torrents: [snap(H1, { metadataKnown: true })],
    torrentData: async () => details(H1, { privateDiscovery: false, metadataKnown: true, trackers: [], files: [] }) }, { parts: ['torrents'] });
  check('a public torrent with an empty detail file list keeps an empty selection', JSON.stringify(emptyDetail.torrents[0]?.onlyFiles) === '[]');
  const nativeSnapshots = read('native/maglev-core/src/engine/snapshot.rs');
  check('native public proof uses the live privacy result and synthetic detail fails closed',
    /let privacy = h\.maglev_private\(\);/.test(nativeSnapshots) &&
    /metadata_known:\s*privacy\.is_some\(\)/.test(nativeSnapshots) &&
    (nativeSnapshots.match(/metadata_known:\s*false/g) ?? []).length === 2 &&
    /metadataKnown: d\.snapshot\.metadataKnown/.test(read('utils/backup/io.ts')));
  const { camelizeKeys } = await import('../modules/maglev-engine/src/snapshotMapping.ts');
  check('native metadata-known bit reaches the JS snapshot', camelizeKeys({ metadata_known: true }).metadataKnown === true);
  for (const flag of [true, undefined, null]) {
    const restricted = await E.buildBackup({ ...deps, torrents: flag === null ? [] : [snap(H1, { privateDiscovery: flag })],
      stats: { ...zeroStats, records: [{ id: H1, name: 'SENSITIVE', kind: 'torrent', noSite: 0 }] } }, { parts: [], includeStats: true });
    check('stats cannot identify a private, unknown or removed torrent: ' + flag, !/SENSITIVE/.test(E.serializeBackup(restricted)));
  }
  for (const [category, extra] of [['history', {history: [{url: 'https://example.com/'}]}], ['stats', {stats: zeroStats}],
    ['browser', {prefs: {[F.PREF_KEYS.browser]: {}}}], ['schedule', {prefs: {[F.PREF_KEYS.schedule]: {}}}],
    ['assistant', {prefs: {[F.PREF_KEYS.assistant]: {}}}]]) {
    const single = { ...emptySet, torrents: [], parts: [category], ...extra };
    check(category + '-only preview is not empty', !F.previewSentence(F.previewCounts(single)).includes('empty'));
  }

  // Independent selection must also avoid reading excluded stores.
  const reads = [];
  const historyRows = [
    { url: 'https://user:password@example.com/path?token=PRIVATE_TOKEN#fragment', title: 'PRIVATE_TITLE', firstVisited: deps.now() - 1, lastVisited: deps.now(), visits: 1 },
    { url: 'https://private.example/secret', title: 'Private', firstVisited: deps.now() - 1, lastVisited: deps.now(), visits: 1, private: true },
  ];
  const selectedDeps = { ...deps, readPref: (key) => { reads.push(key); return prefs[key]; },
    torrentData: async () => { throw new Error('unselected torrent was read'); },
    readHistory: async () => { reads.push('history'); return historyRows; } };
  const browserOnly = await E.buildBackup(selectedDeps, { parts: ['browser'] });
  check('browser-only export reads only browser preferences', reads.join(',') === F.PREF_KEYS.browser && browserOnly.settings === null && browserOnly.torrents.length === 0 && browserOnly.downloads.length === 0 && Object.keys(browserOnly.prefs).join(',') === F.PREF_KEYS.browser);
  check('available parts reports browser independently', typeof F.availableParts === 'function' && F.availableParts(browserOnly).join(',') === 'browser');
  {
    const ts = require('typescript');
    const js = ts.transpileModule(read('utils/backup/io.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const forbidden = () => { throw new Error('excluded store was read'); };
    let fileWrites = 0;
    const mock = {
      'expo-file-system': { Directory: { pickDirectoryAsync: async () => ({ list: () => [], createFile: () => { fileWrites++; } }) } },
      'expo-constants': { default: { expoConfig: { version: 'test' } } },
      'maglev-engine': { maglevEngine: { listTorrents: forbidden, debridAccounts: forbidden, getDetail: forbidden }, settingsStore: { getSettings: forbidden } },
      '../prefs/kv': { kvGet: (key) => key === F.PREF_KEYS.browser ? JSON.stringify({ showFilesButton: false }) : forbidden() },
      '../history/db': { openHistoryDb: forbidden }, '../stats': { getStatsStore: forbidden },
      './format': F, './export': E, './migrate': M, './import': I,
    };
    const module = {};
    new Function('require', 'exports', js)((id) => mock[id] ?? {}, module);
    const result = await module.collectBackup({ parts: ['browser'] });
    check('device collection does not query excluded engine, settings, history or stats stores', result.prefs[F.PREF_KEYS.browser].showFilesButton === false && result.settings === null);
    let statsReadFailed = false;
    try { await module.collectBackup({ parts: [], includeStats: true }); } catch { statsReadFailed = true; }
    check('a selected stats read failure fails collection instead of exporting success', statsReadFailed);
    const saveResult = await module.exportBackup({ parts: [], includeStats: true });
    check('a selected stats read failure reports export failure without writing a file', saveResult.ok === false && saveResult.folder === false && fileWrites === 0);
  }
  reads.length = 0;
  const noHistory = await E.buildBackup(selectedDeps, { parts: ['settings'] });
  check('history is not collected without an explicit export selection', !reads.includes('history') && !('history' in noHistory));
  const historyBackup = await E.buildBackup(selectedDeps, { parts: ['history'] });
  const cutoff = deps.now() - 90 * 86400000;
  const timed = await E.buildBackup({ ...selectedDeps, readHistory: async () => [
    ['expired', cutoff - 1, cutoff - 1], ['boundary', cutoff - 2, cutoff],
    ['future', deps.now(), deps.now() + 1], ['reversed', deps.now(), cutoff],
  ].map(([path, firstVisited, lastVisited]) => ({url: 'https://example.com/' + path, firstVisited, lastVisited, visits: 1})) }, { parts: ['history'] });
  check('export only includes pages eligible for restore at creation time', timed.history.length === 1 && timed.history[0].url === 'https://example.com/boundary');
  const historyText = E.serializeBackup(historyBackup);
  check('history export is explicit, excludes private rows and strips sensitive address and title data', reads.includes('history') && !/PRIVATE_TOKEN|PRIVATE_TITLE|password|private\.example|fragment/.test(historyText) && historyBackup.history?.length === 1);
  const pages = F.sanitizeHistory([
    { url: 'https://example.com/articles/first?tracking=one', title: 'First', firstVisited: 1, lastVisited: 2, visits: 1 },
    { url: 'https://example.com/articles/second', title: 'Second', firstVisited: 1, lastVisited: 3, visits: 1 },
    { url: 'https://example.com/reset/SECRET', title: 'Reset', firstVisited: 1, lastVisited: 4, visits: 1 },
    { url: 'https://example.com/articles/private', private: true, firstVisited: 1, lastVisited: 5, visits: 1 },
  ]);
  check('history keeps distinct ordinary page paths while dropping credential paths, queries, titles and private rows', pages.map((p) => p.url).sort().join('|') === 'https://example.com/articles/first|https://example.com/articles/second' && pages.every((p) => p.title === ''));
  const historyParsed = M.parseBackup(historyText);
  check('selected history survives parsing and is independently available', historyParsed.ok && F.availableParts(historyParsed.backup).includes('history'));
  let historyRestores = 0;
  const historyDeps = { ...mkHistoryDeps(), applyHistory: async (rows) => {
    historyRestores += rows.length;
    return { added: rows.length, skipped: 0 };
  } };
  await I.restoreBackup(historyParsed.backup, new Set(['settings']), historyDeps);
  check('history is not restored without a separate choice', historyRestores === 0);
  await I.restoreBackup(historyParsed.backup, new Set(['history']), historyDeps);
  check('history is restored when separately selected', historyRestores === 1);
  const failedStats = await I.restoreBackup({ ...historyParsed.backup, stats: { v: 2, records: [], daily: [], monthly: [], parts: [], best: [], milestones: [], meta: { blocked_since: null } } }, new Set(['stats']), { ...mkHistoryDeps(), applyStats: async () => { throw new Error('unavailable'); } });
  check('a stats restore failure is reported', failedStats.statsFailed === true);
  const legacyParts = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, prefs: { [F.PREF_KEYS.browser]: { saveHistory: true }, [F.PREF_KEYS.bookmarks]: [{ id: 'b', url: 'https://example.com/', title: 'B', host: 'example.com', addedAt: 1 }] } }));
  check('legacy files expose browser preferences and bookmarks independently', legacyParts.ok && F.availableParts(legacyParts.backup).includes('browser') && F.availableParts(legacyParts.backup).includes('bookmarks'));
  const exportedAgain = await E.buildBackup(selectedDeps, { parts: ['browser'] });
  check('history permission is not remembered by the next export', !('history' in exportedAgain));
  const chosenKeys = [];
  await I.restoreBackup(legacyParts.backup, new Set(['browser']), { ...mkHistoryDeps(), applyPref: (k) => chosenKeys.push(k) });
  check('restoring browser preferences does not restore bookmarks', chosenKeys.join(',') === F.PREF_KEYS.browser);
  const privateDownload = E.downloadToBackup(dl('https://example.com/private', { stats: { noSite: true } }));
  check('a download marked as private browsing is not exported', privateDownload === null);
  const privateStats = await E.buildBackup({ ...deps, stats: { v: 2, records: [{ noSite: 1, name: 'PRIVATE_STAT_NAME' }], daily: [], monthly: [], parts: [], best: [], milestones: [], meta: { blocked_since: null } } }, { parts: [], includeStats: true });
  check('private-marked stats records never enter the backup', !E.serializeBackup(privateStats).includes('PRIVATE_STAT_NAME'));
  check('private stats details are explicitly marked as redacted', privateStats.statsRedacted === true);
  const legacyPrivateStats = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, stats: { v: 1, records: [{ id: 'old', kind: 'link', name: 'UNKNOWN_PRIVATE', finishedAt: 1 }], daily: [{ day: '2026-01-01', downloaded: 999 }], monthly: [] } }));
  check('unmarked historical stats details are omitted while daily totals survive', legacyPrivateStats.ok && !JSON.stringify(legacyPrivateStats.backup.stats).includes('UNKNOWN_PRIVATE') && legacyPrivateStats.backup.stats.daily[0]?.downloaded === 999);
  {
    const records = [H1, H2, 'link-1'].map((id, i) => ({ id, addedAt: 1000, finishedAt: 1010,
      kind: i === 2 ? 'link' : 'torrent', name: 'PRIVATE_LEGACY', source: 'PRIVATE_SOURCE', noSite: 0 }));
    const stats = { ...zeroStats, records, daily: [{ day: '2026-01-01', downloaded: 90 }], monthly: [{ month: '2026-01', downloaded: 99 }] };
    for (const v of [1, 2]) {
      const legacy = { format: F.BACKUP_FORMAT, v, stats, statsRedacted: true, parts: ['torrents', 'downloads'],
        torrents: [{ infoHash: H1, addedAt: 1000 }, { infoHash: H2, addedAt: 1000 },
          { infoHash: H1, magnet: F.buildMagnet(H2, '', []) + '&x.maglev.private=1' }],
        downloads: [{ id: 'link-1', url: 'https://example.org/a', addedAt: 1000 }] };
      const parsed = M.parseBackup(JSON.stringify(legacy)).backup;
      check('legacy v' + v + ' drops identities even with noSite zero and an old redaction flag',
        !parsed.torrents.length && !parsed.stats.records.length && !JSON.stringify(parsed).includes('PRIVATE_'));
      for (const data of [parsed, legacy]) {
        let applied;
        await I.restoreBackup(data, new Set(['stats']), { ...mkHistoryDeps(), applyStats: async (s) => { applied = s; } });
        check('legacy v' + v + ' restore hands only totals to the stats store', applied?.records.length === 0 &&
          applied.daily[0].downloaded === 90 && applied.monthly[0].downloaded === 99);
      }
    }
  }
  const mixedTotals = { v: 2, records: [{ noSite: 1, id: 'PRIVATE_ID', name: 'PRIVATE_NAME', host: 'private.example' }], daily: [{ day: '2026-01-01', downloaded: 99 }], monthly: [{ month: '2026-01', downloaded: 99 }], parts: [{ month: '2026-01', dim: 'host', key: 'PRIVATE_HOST', count: 1, bytes: 99, secs: 0 }], best: [{ month: '2026-01', what: 'biggest', value: 99, host: 'PRIVATE_BEST', via: 'video', at: 1 }], milestones: [], meta: { blocked_since: null } };
  const mixedExport = await E.buildBackup({ ...deps, stats: mixedTotals }, { parts: [], includeStats: true });
  const mixedText = E.serializeBackup(mixedExport);
  check('a private-only month has no folded record, source or best time', !mixedExport.stats.best.length && !mixedExport.stats.parts.length && !mixedExport.stats.milestones.length);
  check('a private-only month has readable disclosure', /totals include private activity/i.test(read('constants/copy.ts')));
  check('stats keep aggregate totals but remove linkable private details', mixedExport.stats.daily[0]?.downloaded === 99 && mixedExport.stats.monthly[0]?.downloaded === 99 && !/PRIVATE_ID|PRIVATE_NAME|PRIVATE_HOST|PRIVATE_BEST|private\.example/.test(mixedText));
  const trackerBackup = await E.buildBackup({ ...deps, torrents: [snap(H1)], torrentData: async () => details(H1, { privateDiscovery: false, metadataKnown: true, files: [], trackers: ['https://tracker.example/announce?token=TRACKER_SECRET&x=1'] }) }, { parts: ['torrents'] });
  check('tracker credentials are stripped even for a public torrent', !E.serializeBackup(trackerBackup).includes('TRACKER_SECRET'));
  const legacySecrets = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, downloads: [{ url: 'https://example.com/a?token=OLD_SECRET#x' }], torrents: [] }));
  check('legacy imports cannot retain secret download queries', legacySecrets.ok && !JSON.stringify(legacySecrets.backup).includes('OLD_SECRET'));
  const otherProxy = JSON.parse(JSON.stringify(settings));
  otherProxy.network.proxy.host = 'another-host';
  check('restoring a different proxy does not overwrite existing proxy credentials', F.mergeDeviceBound(otherProxy, settings).network.proxy.host === settings.network.proxy.host && F.mergeDeviceBound(otherProxy, settings).network.proxy.password === settings.network.proxy.password);
  check('a sensitive fragment is removed from an address', !F.scrubUrl('https://example.com/x#access_token=SECRETFRAGMENT').includes('SECRETFRAGMENT'));
  check('session and authorization-code query values are removed', !F.scrubUrl('https://example.com/x?sessionid=SECRET1&code=SECRET2&v=3').includes('SECRET'));
  for (const parameter of ['cookie', 'Cookies', 'session_id', 'SESSION-ID', 'session%5Fid', 'JSESSIONID',
    'PHPSESSID', 'sessionCookie', 'auth_session_id', 'Cookie%5B0%5D', 'set-cookie', 'authorization', 'access_token']) {
    const url = 'https://example.org/rss?view=public&' + parameter + '=HIDDEN_VALUE&page=2';
    const expected = 'https://example.org/rss?view=public&page=2';
    const data = { [F.PREF_KEYS.feeds]: [{ id: 'f', url }], [F.PREF_KEYS.bookmarks]: [{ id: 'b', url, title: 'See ' + url }] };
    const output = await E.buildBackup({ ...deps, readPref: (k) => data[k] }, { parts: ['feeds', 'bookmarks'] });
    const old = M.parseBackup(JSON.stringify({ format: F.BACKUP_FORMAT, v: 1, prefs: data })).backup;
    check('feed and bookmark omit ' + parameter + ' on export and legacy read', [output, old].every((b) =>
      !E.serializeBackup(b).includes('HIDDEN_VALUE') && b.prefs[F.PREF_KEYS.feeds][0].needsLink === true &&
      b.prefs[F.PREF_KEYS.feeds][0].url === expected && b.prefs[F.PREF_KEYS.bookmarks][0].url === expected));
  }
  {
    const url = 'https://a.test/rss;jsessionid=PATH_SECRET/page?open=1';
    const feed = F.scrubPref(F.PREF_KEYS.feeds, [{ url }])[0];
    check('path session parameters are removed and the feed needs its link', feed.needsLink && feed.url === 'https://a.test/rss/page?open=1');
    const asName = 'Saved https://a.test/x?session_id=NAME_SECRET';
    const saved = await E.buildBackup({ ...deps, torrents: [snap(H1, { name: asName })],
      downloads: [dl('https://a.test/file', { name: asName })] }, { parts: ['torrents', 'downloads'] });
    check('a copied URL in a transfer name is cleaned before building the magnet', !E.serializeBackup(saved).includes('NAME_SECRET'));
    check('session credentials in preference fields are removed without losing ordinary settings',
      JSON.stringify(F.scrubSecrets({ session_id: 'HIDDEN', sessionCount: 2, sessionId: 'HIDDEN' })) === '{"sessionCount":2}');
    const portable = E.prefForExport(F.PREF_KEYS.browser, { desktopMode: true, privateSiteChoices: { 'hidden.example': {} } });
    check('unknown browser lists cannot enter a backup', JSON.stringify(portable) === '{"desktopMode":true}');
  }
  check('ordinary query terms survive changes to session detection',
    F.scrubUrl('https://a.test/?q=cookie&sessionCount=2&monkey=3') === 'https://a.test/?q=cookie&sessionCount=2&monkey=3');
  const semicolonUrl = 'https://example.com/x?ordinary=ok;token=SEMICOLON_SECRET&v=3';
  check('semicolon-delimited credentials are detected and removed', F.hasUrlSecret(semicolonUrl) && !F.scrubUrl(semicolonUrl).includes('SEMICOLON_SECRET'));
  const nestedUrl = 'https://example.com/x?next=https%3A%2F%2Fu%3Ap%40other.example%2F%3Ftoken%3DNESTED_SECRET&v=3';
  check('credentials in an encoded nested address are detected and removed', F.hasUrlSecret(nestedUrl) && !F.scrubUrl(nestedUrl).includes('NESTED_SECRET'));
  check('addresses inside other text do not carry secret query values', !F.scrubSecrets({ note: 'see https://example.com/?token=EMBEDDED now' }).note.includes('EMBEDDED'));
  let missingHistoryRejected = false;
  try { await E.buildBackup({ ...deps }, { parts: ['history'] }); } catch { missingHistoryRejected = true; }
  check('an unavailable selected history source does not silently export an empty history', missingHistoryRejected);
  const H = await import('../utils/backup/history.ts');
  const { DatabaseSync } = require('node:sqlite');
  const historyDb = new DatabaseSync(':memory:');
  historyDb.exec("CREATE TABLE pages (url TEXT PRIMARY KEY, title TEXT NOT NULL, host TEXT NOT NULL, first_visited INTEGER NOT NULL, last_visited INTEGER NOT NULL, visits INTEGER NOT NULL)");
  historyDb.prepare('INSERT INTO pages VALUES (?, ?, ?, ?, ?, ?)').run('https://example.com/', 'Here', 'example.com', 1, 9, 4);
  let transactions = 0;
  let failAt = 0;
  const db = { tx: async (fn) => {
    transactions++;
    historyDb.exec('BEGIN');
    try {
      let calls = 0;
      const value = await fn({ run: async (sql, args) => {
        if (++calls === failAt) throw new Error('injected insert failure');
        return { changes: Number(historyDb.prepare(sql).run(...args).changes) };
      } });
      historyDb.exec('COMMIT');
      return value;
    } catch (e) { historyDb.exec('ROLLBACK'); throw e; }
  } };
  const recentVisit = Date.now() - 60_000;
  const restoredRows = [{ url: 'https://example.com/', title: '', host: 'example.com', firstVisited: recentVisit, lastVisited: recentVisit, visits: 1 },
    { url: 'https://new.example/', title: '', host: 'new.example', firstVisited: recentVisit, lastVisited: recentVisit, visits: 1 }];
  const firstImport = await H.insertHistory(db, restoredRows);
  const secondImport = await H.insertHistory(db, restoredRows);
  const keptHistory = historyDb.prepare('SELECT title, visits FROM pages WHERE url = ?').get('https://example.com/');
  check('history restore uses one insert-only SQLite transaction and is idempotent', firstImport.added === 1 && secondImport.added === 0 && firstImport.skipped === 0 && secondImport.skipped === 0 && transactions === 2 && keptHistory.title === 'Here' && keptHistory.visits === 4);
  failAt = 2;
  const failedHistoryRows = [{ ...restoredRows[1], url: 'https://first.example/' }, { ...restoredRows[1], url: 'https://second.example/' }];
  const rollback = await I.restoreBackup({ ...historyParsed.backup, history: failedHistoryRows }, new Set(['history']), { ...mkHistoryDeps(), applyHistory: (rows) => H.insertHistory(db, rows) });
  check('failed history restore reports failure and rolls back every inserted page', rollback.historyFailed === true && historyDb.prepare("SELECT count(*) AS n FROM pages WHERE url IN ('https://first.example/', 'https://second.example/')").get().n === 0);
  {
    const ts = require('typescript');
    const js = ts.transpileModule(read('utils/backup/io.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    let exclusive = 0;
    const mocks = {
      '../history/db': { openHistoryDb: async () => ({ exec: async (sql) => historyDb.exec(sql) }) },
      './history': H,
      'expo-sqlite': { openDatabaseAsync: async () => ({ withExclusiveTransactionAsync: async (fn) => {
        exclusive++;
        historyDb.exec('BEGIN');
        try {
          let writes = 0;
          await fn({ runAsync: async (sql, args) => {
            if (++writes === 2) throw new Error('injected failure');
            return { changes: Number(historyDb.prepare(sql).run(...args).changes) };
          } });
          historyDb.exec('COMMIT');
        } catch (e) { historyDb.exec('ROLLBACK'); throw e; }
      } }) },
    };
    const io = {};
    new Function('require', 'exports', `${js}\nexports.testRestoreHistory = restoreNormalHistory;`)((id) => mocks[id] ?? {}, io);
    let rejected = false;
    try { await io.testRestoreHistory(failedHistoryRows); } catch { rejected = true; }
    check('device history adapter uses the exclusive transaction and leaves no partial pages', rejected && exclusive === 1 && historyDb.prepare("SELECT count(*) AS n FROM pages WHERE url IN ('https://first.example/', 'https://second.example/')").get().n === 0);
  }
  failAt = 0;
  historyDb.exec("CREATE TRIGGER ignore_backup_history BEFORE INSERT ON pages WHEN new.url = 'https://second.example/' BEGIN SELECT RAISE(IGNORE); END");
  const ignored = await I.restoreBackup({ ...historyParsed.backup, history: failedHistoryRows }, new Set(['history']),
    { ...mkHistoryDeps(), applyHistory: (rows) => H.insertHistory(db, rows) });
  check('ignored new History row rolls back its transaction and retains existing pages',
    ignored.historyFailed && historyDb.prepare("SELECT count(*) AS n FROM pages WHERE url IN ('https://first.example/', 'https://second.example/')").get().n === 0 &&
    historyDb.prepare("SELECT visits FROM pages WHERE url = 'https://example.com/'").get().visits === 4);
  historyDb.close();

  function mkHistoryDeps() {
    return { engine: {}, folderExists: () => false, existingHashes: new Set(), existingUrls: [], currentSettings: settings, applySettings() {}, applyPref() {} };
  }

  // ---- Round trip ---------------------------------------------------------------------------
  const backup = await E.buildBackup(deps);
  const unavailable = await E.buildBackup({ ...deps, torrents: [snap(H1, { privateDiscovery: undefined })],
    torrentData: async () => { throw new Error('offline'); } });
  check('unverified torrent privacy cannot enter a backup when the detail read fails', unavailable.torrents.length === 0);
  const lookedUp = [];
  const protectedBackup = await E.buildBackup({
    ...deps,
    torrents: [snap(H1, { privateDiscovery: true }), snap(H2), snap(H3)],
    torrentData: async (id) => {
      lookedUp.push(id);
      return details(id, { privateDiscovery: id === H2, metadataKnown: true, trackers: id === H2 ? ['https://secret.example/private-token'] : [], files: [] });
    },
  });
  check('restricted snapshots skip backup lookup and a newer private detail cannot leak a tracker',
    !lookedUp.includes(H1) && protectedBackup.torrents.length === 1 && protectedBackup.torrents[0].infoHash === H3 &&
    !E.serializeBackup(protectedBackup).includes('private-token'));
  const text = E.serializeBackup(backup);
  const parsed = M.parseBackup(text);
  check('round trip: parse ok', parsed.ok === true);
  const b = parsed.backup;
  check('envelope: format and version', b.format === 'maglev-backup' && b.v === 2 && b.app === '0.19' && b.created === 1763000000000);
  check('round trip: tab names turned off stay off', b.prefs['maglev.tabs.prefs.v1'].showNames === false);
  check('round trip: three torrents', b.torrents.length === 3);
  check('round trip: skipped needs_link and non-http downloads', b.downloads.length === 1 && b.downloads[0].url === 'https://host.example/a/file.zip');
  const t1 = b.torrents.find((t) => t.infoHash === H1);
  const m1 = parseMagnet(t1.magnet);
  check('magnet carries hash, name and trackers', m1 && m1.infoHash === H1 && m1.name === t1.name && m1.trackers.length === 2 && m1.trackers[1] === 'https://t2.example/announce?x=1');
  check('selected files are the included indices', JSON.stringify(t1.onlyFiles) === '[0,2]');
  check('all files included means null', b.torrents.find((t) => t.infoHash === H2).onlyFiles === null);
  check('user pause is kept, rule pause is not', t1.paused === true && b.torrents.find((t) => t.infoHash === H3).paused === false);
  check('public torrent with empty file detail exports a magnet and no files', parseMagnet(b.torrents.find((t) => t.infoHash === H3).magnet)?.infoHash === H3 && JSON.stringify(b.torrents.find((t) => t.infoHash === H3).onlyFiles) === '[]');
  check('folder and added date kept', t1.folder === FOLDER && t1.addedAt === 1000);
  const dlp = (state, pausedBy) => E.downloadToBackup({ id: 'd9', urlDisplay: 'https://a.example/f.zip', name: 'f.zip', state, pausedBy, size: 1, downloaded: 0, downBps: 0, eta: -1, segmentsActive: 0, resumable: true, folder: '/x', addedAt: 1, error: null });
  check('link download: user pause is kept, rule pauses (storage_full, wifi_only) export as not paused', dlp('paused', 'user').paused === true && dlp('paused', 'storage_full').paused === false && dlp('paused', 'wifi_only').paused === false && dlp('paused', null).paused === true && dlp('downloading', null).paused === false);
  check('torrentData failure omits unverifiable torrents without stopping the export', (await E.buildBackup({ ...deps, torrentData: async () => { throw new Error('x'); } })).torrents.length === 0);
  check('file name', E.backupFileName(Date.UTC(2026, 10, 13)) === 'maglev-2026-11-13.maglev-backup.json');

  // ---- Secrets ------------------------------------------------------------------------------
  const keyLike = (obj, trail = '') => {
    const hits = [];
    if (Array.isArray(obj)) obj.forEach((v, i) => hits.push(...keyLike(v, `${trail}[${i}]`)));
    else if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (F.isSecretField(k, v)) hits.push(`${trail}.${k}`);
        hits.push(...keyLike(v, `${trail}.${k}`));
      }
    }
    return hits;
  };
  check('no field named like a key or token anywhere', keyLike(JSON.parse(text)).length === 0, keyLike(JSON.parse(text)).join(', '));
  for (const leak of ['SECRET1', 'SECRET2', 'sk-LEAK', 'hunter2', 'bob', 'assistant.openrouter', 'private query']) {
    check(`file never contains "${leak}"`, !text.includes(leak));
  }
  check('a boolean named like a secret survives (Block cookies from other sites off stays off)', b.prefs['maglev.browser.prefs.v1'].blockThirdPartyCookies === false);
  const { normalizeBrowserPrefs } = await import('../utils/prefs/browser.ts');
  const browserBack = normalizeBrowserPrefs(b.prefs['maglev.browser.prefs.v1']);
  check('Show Found button and Say when files are found come back as they were saved', browserBack.showFilesButton === false && browserBack.sayFilesFound === false);
  check('cookie and ad exceptions stay local on standard and browser-only export',
    !browserBack.crossSiteAllowHosts.length && !browserBack.allowAdsHosts.length &&
    [text, E.serializeBackup(browserOnly)].every((file) => !/player\.example|shop\.example|crossSiteAllowHosts/.test(file)));
  const older = M.parseBackup(JSON.stringify({ format: F.BACKUP_FORMAT, v: 1, prefs: { [F.PREF_KEYS.browser]: prefs[F.PREF_KEYS.browser] } }));
  const olderBrowser = normalizeBrowserPrefs(older.backup.prefs[F.PREF_KEYS.browser]);
  check('older backups still read both public site lists', olderBrowser.allowAdsHosts.join() === 'shop.example' && olderBrowser.crossSiteAllowHosts.join() === 'player.example');
  check('a string named like a secret is still dropped', b.prefs['maglev.browser.prefs.v1'].cookieNote === undefined);
  check('scrubSecrets keeps booleans and numbers, drops strings and objects', JSON.stringify(F.scrubSecrets({ blockThirdPartyCookies: false, maxTokens: 5, apiKey: 'k', tokensUsed: { a: 1 } })) === '{"blockThirdPartyCookies":false,"maxTokens":5}');
  check('torznab URL keeps its non-secret query', text.includes('t.example/api?t=search'));
  check('assistant prefs keep provider choice', b.prefs['maglev.assistant.prefs.v1'].model === 'm' && b.prefs['maglev.assistant.prefs.v1'].enabled === true);
  check('device-bound settings are out of the file', b.settings.downloadFolder === null && b.settings.storage.customSafUri === undefined);
  check('scrubUrl drops credentials and secret params', F.scrubUrl('https://u:p@h.example/x?token=1&a=2') === 'https://h.example/x?a=2');

  // ---- Version and shape --------------------------------------------------------------------
  const future = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 3 }));
  check('future version is refused with a plain message', !future.ok && future.reason === 'too_new' && /newer Maglev/.test(future.message));
  for (const [name, input] of [['not JSON', 'nope{'], ['wrong format', '{"format":"x","v":1}'], ['no version', '{"format":"maglev-backup"}'], ['v0', '{"format":"maglev-backup","v":0}'], ['an array', '[]'], ['null', 'null']]) {
    const r = M.parseBackup(input);
    check(`refuses ${name}`, !r.ok && r.reason === 'not_backup' && r.message === "That isn't a Maglev backup.");
  }
  for (const v of [1, 2]) {
    const archive = { format: F.BACKUP_FORMAT, v, prefs: { [F.PREF_KEYS.browser]: { showFilesButton: false } } };
    const writes = [];
    const selectAndRestore = async (file) => {
      const result = M.parseBackup(JSON.stringify(file));
      if (result.ok) {
        const selected = F.availableParts(result.backup).filter((part) => part !== 'history');
        if (selected.length) {
          await I.restoreBackup(result.backup, new Set(selected), {
            applyPref: async (key) => { writes.push(key); },
          });
        }
      }
      return result;
    };
    for (const parts of [null, 'bookmarks', { bookmarks: true }, 0, false]) {
      const result = await selectAndRestore({ ...archive, parts });
      check(`v${v} refuses malformed categories without writing hidden preferences: ${JSON.stringify(parts)}`,
        !result.ok && result.reason === 'not_backup' && writes.length === 0);
      writes.length = 0;
    }
    const empty = await selectAndRestore({ ...archive, parts: [] });
    check(`v${v} keeps an explicitly empty selection empty`, empty.ok && writes.length === 0);
    const legacy = await selectAndRestore(archive);
    check(`v${v} still restores archived preferences when categories are absent`,
      legacy.ok && writes.length === 1 && writes[0] === F.PREF_KEYS.browser);
  }
  const sparse = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, torrents: [{ infoHash: 'zz' }, null, 5, { infoHash: H1.toUpperCase(), name: 'N', onlyFiles: [2, 2, 0] }], downloads: [{ url: 'file:///x' }, { url: 'https://a.example/f' }] }));
  check('bad entries are dropped, good ones normalised', sparse.ok && sparse.backup.torrents.length === 1 && sparse.backup.torrents[0].infoHash === H1 && JSON.stringify(sparse.backup.torrents[0].onlyFiles) === '[0,2]' && sparse.backup.downloads.length === 1 && sparse.backup.rejectedTorrents === 3 && sparse.backup.rejectedDownloads === 1);
  check('missing parts are empty, not errors', sparse.ok && sparse.backup.settings === null && Object.keys(sparse.backup.prefs).length === 0);

  // ---- Settings go through the store's migrate ----------------------------------------------
  const old = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, settings: { version: 1, settings: { appearance: { fontStyle: 'bogus' }, bandwidth: { maxActiveDownloads: 'many' } } } }));
  check('old or broken settings are migrated to the current schema', old.ok && old.backup.settings.appearance.fontStyle === 'clean' && old.backup.settings.bandwidth.maxActiveDownloads === DEFAULT_SETTINGS.bandwidth.maxActiveDownloads && old.backup.settings.power && old.backup.settings.network.proxy);
  const merged = F.mergeDeviceBound(b.settings, settings);
  check("import keeps this phone's folder and proxy login", merged.downloadFolder.uri === 'content://tree/x' && merged.network.proxy.password === 'hunter2' && merged.storage.customSafUri === 'content://tree/x');
  check('Boost settings survive the backup round trip', JSON.stringify(b.settings.network.boost) === JSON.stringify(settings.network.boost));
  const noBoost = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, settings: { version: 4, settings: { network: { wifiOnly: true } } } }));
  check('a backup without Boost reads as off, 1 GB, per day, day 1', noBoost.ok && JSON.stringify(noBoost.backup.settings.network.boost) === JSON.stringify(DEFAULT_SETTINGS.network.boost) && noBoost.backup.settings.network.boost.limitMb === 1000);
  // The file keeps settings in a { version, settings } envelope, so the check for unusable sort folders must look inside it.
  const clash = JSON.parse(E.serializeBackup(backup));
  clash.settings.settings.storage.sortByType.folders = { ...clash.settings.settings.storage.sortByType.folders, videos: 'Same', music: 'Same' };
  const clashed = M.parseBackup(JSON.stringify(clash));
  check('a restored backup says which sort folders went back to their default', clashed.ok && (clashed.backup.resetSortFolders ?? []).length > 0, JSON.stringify(clashed.backup?.resetSortFolders));
  check('a backup with usable sort folders reports none', parsed.ok && parsed.backup.resetSortFolders === undefined);
  const { toGovernance } = await import('../modules/maglev-engine/src/toNativeConfig.ts');
  const gb = toGovernance(settings).boost;
  check('governance carries Boost and whether a proxy is set', gb && gb.enabled === true && gb.limitMb === 2000 && gb.period === 'month' && gb.monthStartDay === 15 && gb.chargingOnly === true && gb.proxySet === true);
  const oddBoost = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, settings: { version: 4, settings: { network: { boost: { enabled: true, limitMb: 10, period: 'week', monthStartDay: 40, chargingOnly: 'yes' } } } } }));
  const ob = oddBoost.ok && oddBoost.backup.settings.network.boost;
  const noLimitBoost = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, settings: { version: 4, settings: { network: { boost: { enabled: true, limitMb: 0, period: 'day', monthStartDay: 1, chargingOnly: false } } } } }));
  const customBoost = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, settings: { version: 4, settings: { network: { boost: { enabled: true, limitMb: 777, period: 'day', monthStartDay: 1, chargingOnly: false } } } } }));
  check('Boost accepts any whole MB from 50 to 1,000,000', customBoost.ok && customBoost.backup.settings.network.boost.limitMb === 777);
  check('Boost No limit (0) survives a backup read', noLimitBoost.ok && noLimitBoost.backup.settings.network.boost.limitMb === 0);
  check('odd Boost values fall back one by one', ob && ob.enabled === true && ob.limitMb === 1000 && ob.period === 'day' && ob.monthStartDay === 1 && ob.chargingOnly === false);
  check('import does not change onboarding state', F.mergeDeviceBound({ ...b.settings, onboarded: true }, { ...settings, onboarded: false }).onboarded === false);

  // ---- Bookmarks ----------------------------------------------------------------------------
  const bms = b.prefs['maglev.browser.bookmarks.v1'];
  check('bookmarks are exported and survive the round trip', Array.isArray(bms) && bms.length === 2 && bms[0].url === 'https://a.example/x');
  check('bookmarks belong to their own part', F.PART_PREFS.bookmarks.includes('maglev.browser.bookmarks.v1') && !F.PART_PREFS.settings.includes('maglev.browser.bookmarks.v1'));
  check('bookmark folders travel with them, under their own key', F.PART_PREFS.bookmarks.includes('maglev.browser.bookmarkFolders.v1'));
  check('browsing history is excluded by default', !text.includes('secret.example') && !('history' in b));
  check('preview counts bookmarks', F.previewCounts(b).bookmarks === 2 && /2 bookmarks/.test(F.previewSentence(F.previewCounts(b))));
  const narrow = M.parseBackup(JSON.stringify({ ...b, parts: ['browser'] }));
  check('preview ignores payload outside the available categories', narrow.ok &&
    F.availableParts(narrow.backup).join(',') === 'browser' &&
    F.previewSentence(F.previewCounts(narrow.backup)) === 'This backup has browser preferences.');
  const noParts = M.parseBackup(JSON.stringify({ ...b, parts: [] }));
  check('an empty selection cannot preview hidden preferences', noParts.ok &&
    F.previewSentence(F.previewCounts(noParts.backup)) === 'This backup is empty.');
  const noBm = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, prefs: { 'maglev.tabs.prefs.v1': { order: [] } } }));
  check('an older backup without bookmarks parses and previews fine', noBm.ok && noBm.backup.prefs['maglev.browser.bookmarks.v1'] === undefined && F.previewCounts(noBm.backup).bookmarks === 0);

  // ---- Preview ------------------------------------------------------------------------------
  const p = F.previewCounts(b);
  check('preview counts', p.torrents === 3 && p.downloads === 1 && p.hasSettings && p.searchSources === 2 && p.feeds === 1 && p.hasSchedule && p.hasAssistant);
  check('preview sentence', F.previewSentence(p) === 'This backup has 3 torrents, 1 download, your settings, 2 search sources, 1 feed and 2 bookmarks.', F.previewSentence(p));
  check('preview sentence for the spec example', F.previewSentence({ torrents: 12, downloads: 3, hasSettings: true, searchSources: 28, feeds: 0 }) === 'This backup has 12 torrents, 3 downloads, your settings and 28 search sources.');
  check('empty backup says so', F.previewSentence({ torrents: 0, downloads: 0, hasSettings: false, searchSources: 0, feeds: 0 }) === 'This backup is empty.');

  // ---- Restore: duplicates, folders, paused, parts -------------------------------------------
  const calls = [];
  const engine = {
    addTorrent: async (src, o) => { calls.push(['addTorrent', src, o]); const h = parseMagnet(src).infoHash; return { ok: true, id: h, infoHash: h, backupInstanceId: h.slice(0, 32) }; },
    addDownload: async (url, o) => { calls.push(['addDownload', url, o]); return { ok: true, id: `dl_${calls.length.toString(16).padStart(32, '0')}`, transferInstance: 'b'.repeat(32) }; },
    recheckRestoredTorrent: async (id) => { calls.push(['recheck', id]); return { ok: true }; },
    resumeRestoredTorrent: async (id) => { calls.push(['resume', id]); return { ok: true, started: true }; },
    resumeRestoredDownload: async (id) => { calls.push(['resumeDownload', id]); return { ok: true, started: true }; },
  };
  const applied = { settings: null, prefs: [] };
  const mk = (over = {}) => ({
    engine, folderExists: (f) => f === FOLDER, existingHashes: new Set([H2]), existingUrls: ['https://HOST.example/a/file.zip/'],
    currentSettings: settings, applySettings: (s) => { applied.settings = s; }, applyPref: (k) => { applied.prefs.push(k); }, ...over,
  });
  const all = new Set(F.BACKUP_PARTS);
  for (const marker of ['1', 'unknown']) {
    const restricted = { infoHash: H1, magnet: 'magnet:?xt=urn:btih:' + H1 + '&tr=https%3A%2F%2Ft.example%2Fsecret&x.maglev.private=' + marker };
    const alias = { infoHash: H1.toUpperCase() };
    const ordinary = { infoHash: H3, magnet: 'magnet:?xt=urn:btih:' + H3 + '&tr=https%3A%2F%2Ft.example%2Fannounce' };
    const inconsistent = { ...restricted, infoHash: H2 };
    for (const torrents of [[restricted], [alias, restricted], [restricted, alias], [alias, inconsistent, { infoHash: H2 }]]) {
      const parsed = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, torrents: [...torrents, ordinary] }));
      const sent = [];
      if (parsed.ok) await I.restoreBackup(parsed.backup, all, mk({
        engine: { ...engine, recheck: async () => ({ ok: true }), addTorrent: async (src, opts) => {
          sent.push([src, opts.paused]);
          return { ok: true, id: H3, infoHash: H3 };
        } },
      }));
      check('restore excludes ' + marker + ' before magnet normalization, including duplicates',
        parsed.ok && parsed.backup.torrents.length === 1 && parsed.backup.torrents[0].infoHash === H3 &&
        sent.length === 1 && sent[0][1] === true && parseMagnet(sent[0][0])?.infoHash === H3 &&
        parseMagnet(sent[0][0])?.trackers[0] === 'https://t.example/announce');
    }
  }
  const bk = {
    ...b,
    torrents: b.torrents.map((t) => (t.infoHash === H3 ? { ...t, folder: '/sdcard/Gone' } : t)),
    downloads: [...b.downloads, { url: 'https://other.example/z', name: 'z', folder: '/sdcard/Gone', paused: false, state: 'downloading', addedAt: 1 }],
  };
  const r = await I.restoreBackup(bk, all, mk());
  check('a restore with no video downloads adds no queues', Array.isArray(r.addedQueueIds) && r.addedQueueIds.length === 0);
  check('duplicate torrent (same info hash) is skipped', r.torrentsAdded === 2 && r.torrentsSkipped === 1 && !calls.some((c) => c[0] === 'addTorrent' && parseMagnet(c[1]).infoHash === H2));
  check('duplicate download (same URL, any case or slash) is skipped', r.downloadsAdded === 1 && r.downloadsSkipped === 1);
  check('everything is added paused', calls.filter((c) => c[0] === 'addTorrent' || c[0] === 'addDownload').every((c) => c[2].paused === true));
  check('selected files travel with the torrent', JSON.stringify(calls.find((c) => c[0] === 'addTorrent' && c[1].includes(H1))[2].onlyFiles) === '[0,2]');
  const goneT = calls.find((c) => c[0] === 'addTorrent' && c[1].includes(H3));
  check('unknown selection reaches the engine with no files selected', JSON.stringify(goneT[2].onlyFiles) === '[]');
  check('missing folder falls back to the default', goneT[2].outputFolder === undefined);
  check('existing folder is used', calls.find((c) => c[0] === 'addTorrent' && c[1].includes(H1))[2].outputFolder === FOLDER);
  check('folder fallback is counted for the note', r.defaultFolderCount === 2, String(r.defaultFolderCount));
  const refused = await I.restoreBackup(bk, new Set(['torrents']), mk({
    engine: {addTorrent: async () => ({ok: false, code: 'BUSY'})},
  }));
  check('refused torrents do not report a folder fallback', refused.torrentsFailed === 2 && refused.defaultFolderCount === 0);
  check('added torrents are rechecked', calls.filter((c) => c[0] === 'recheck').length === 2);
  check('settings and prefs applied', r.settingsApplied && applied.settings.downloadFolder.uri === 'content://tree/x' && applied.prefs.includes('maglev.search.prefs.v2') && applied.prefs.includes('maglev.tabs.prefs.v1'));
  {
    const calls = [];
    let current = 'b'.repeat(32);
    const resumeRestoredDownload = async (id, instance) => {
      calls.push([id, instance]);
      return current === instance ? { ok: false, code: 'BUSY' } : { ok: false, code: 'NOT_FOUND' };
    };
    const held = await I.startAdded({ ...r, addedTorrents: [], torrentsAdded: 0 }, { resumeRestoredDownload });
    current = 'c'.repeat(32);
    const retry = await I.startAdded(held.pending, { ...engine, resumeRestoredDownload });
    check('Download again cannot inherit a direct restore retry',
      held.pending.addedDownloads.length === 1 && retry.downloadsMissing === 1 && retry.started === 0 &&
      !I.hasStartTargets(retry.pending) && calls.length === 2 && calls.every(([id, instance]) =>
        id === r.addedDownloads[0].id && instance === 'b'.repeat(32)));
    for (const transferInstance of [undefined, '', 'invalid']) {
      const noProof = await I.restoreBackup(bk, new Set(['downloads']), mk({
        engine: { ...engine, addDownload: async () => ({ ok: true, id: 'dl_' + '1'.repeat(32), transferInstance }) },
      }));
      check('a missing or malformed direct receipt cannot start a download', noProof.downloadsFailed === 1 && !I.hasStartTargets(noProof));
    }
  }
  const { started, torrentsNotStarted } = await I.startAdded(r, engine);
  check('Start all resumes only what was added', started === 3 && torrentsNotStarted === 0 && calls.filter((c) => c[0] === 'resume').map((c) => c[1]).sort().join() === [H1, H3].sort().join());

  {
    const duplicate = await I.restoreBackup(bk, new Set(['downloads']), mk({
      engine: { ...engine, addDownload: async (_url, options) => {
        check('restore requests checked direct add', options.restoreFromBackup === true);
        return { ok: true, id: 'existing', refreshed: true };
      } },
    }));
    check('refreshed downloads receive no restore credit or start authority',
      duplicate.downloadsAdded === 0 && duplicate.addedDownloads.length === 0 && duplicate.downloadsSkipped === 1 && duplicate.downloadsFailed === 1);
    const conflict = await I.restoreBackup(bk, new Set(['downloads']), mk({
      engine: { ...engine, addDownload: async () => ({ ok: false, code: 'DUPLICATE' }) },
    }));
    check('an engine conflict without a proven local link is counted as incomplete',
      conflict.downloadsAdded === 0 && conflict.downloadsSkipped === 1 && conflict.downloadsFailed === 1);
    const invalid = await I.restoreBackup(bk, new Set(['downloads']), mk({
      engine: { ...engine, addDownload: async () => ({ ok: true, id: 'dl_short' }) },
    }));
    check('an unverified link add is not credited or started',
      invalid.downloadsAdded === 0 && invalid.downloadsFailed === 1 && invalid.addedDownloads.length === 0);
    const input = { torrentsAdded: 0, addedTorrents: [], addedDownloads: ['started', 'held', 'already-active', 'missing', 'failed', 'thrown'].map(id => ({ id, transferInstance: 'a'.repeat(32) })), addedQueueIds: ['released', 'failed'] };
    const retry = await I.startAdded(input, {
      resumeRestoredDownload: async (id) => {
        if (id === 'thrown') throw new Error('Disconnected');
        if (id === 'failed') return { ok: false, code: 'PERMISSION' };
        if (id === 'missing') return { ok: false, code: 'NOT_FOUND' };
        if (id === 'held') return { ok: true, held: true };
        return id === 'started' ? { ok: true, started: true } : { ok: true };
      },
      videoQueueStartAll: async (id) => id === 'released' ? { ok: true, started: 0 } : { ok: false, code: 'IO' },
    });
    check('Start all credits actual starts and retires accepted holds and retains retryable failures',
      retry.started === 1 && retry.downloadsHeld === 1 && retry.pending?.addedDownloads.map(x => x.id).join() === 'failed' && retry.individualResume && retry.pending?.addedQueueIds.join() === 'failed');
  }

  {
    const direct = (ids) => ({
      torrentsAdded: 0, addedTorrents: [], addedQueueIds: [],
      addedDownloads: ids.map(id => ({ id, transferInstance: 'a'.repeat(32) })),
    });
    for (const code of ['BUSY', 'BLOCKED', 'INVALID_STATE', 'NOT_INITIALIZED', 'ENGINE_UNAVAILABLE', 'STORAGE_UNAVAILABLE', 'PERMISSION']) {
      const refused = await I.startAdded(direct(['one']), { resumeRestoredDownload: async () => ({ ok: false, code }) });
      const retried = await I.startAdded(refused.pending, { resumeRestoredDownload: async () => ({ ok: true, started: true }) });
      check('direct resume retries a confirmed refusal ' + code,
        !refused.individualResume && !refused.downloadsMissing && retried.started === 1 && !I.hasStartTargets(retried.pending));
    }
    for (const reply of ['throw', { ok: false, code: 'INTERNAL' }, { ok: false, code: 'TIMEOUT' },
      { ok: false, code: 'IO' }, null, {}, { ok: true, started: true, held: true }, { ok: false, code: 'BUSY', started: true }]) {
      let paused = true;
      let attempts = 0;
      const first = await I.startAdded(direct(['uncertain', 'held', 'gone']), {
        resumeRestoredDownload: async (id) => {
          if (id === 'held') return { ok: true, held: true };
          if (id === 'gone') return { ok: false, code: 'NOT_FOUND' };
          attempts++;
          paused = false;
          if (reply === 'throw') throw new Error('Lost reply');
          return reply;
        },
      });
      paused = true;
      const next = await I.startAdded(first.pending, {
        resumeRestoredDownload: async (id) => {
          if (id === 'uncertain') { attempts++; paused = false; }
          return { ok: true, started: true };
        },
      });
      check('an uncertain direct resume cannot undo a later pause ' + JSON.stringify(reply),
        first.individualResume && first.started === 0 && first.downloadsMissing === 1 && first.downloadsHeld === 1 &&
        first.pending.addedDownloads.length === 0 && next.started === 0 &&
        !I.hasStartTargets(next.pending) && paused && attempts === 1);
    }
  }

  {
    const queues = { torrentsAdded: 0, addedTorrents: [], addedDownloads: [], addedQueueIds: ['partial', 'done', 'missing'] };
    const releases = [];
    const engine = {
      videoQueueStartAll: async (id) => {
        releases.push(id);
        if (id === 'missing') return { ok: false, code: 'NOT_FOUND' };
        if (id === 'done') return { ok: true, started: 2 };
        return { ok: true, started: 1, pending: releases.length === 1 };
      },
    };
    const first = await I.startAdded(queues, engine);
    check('a partially released queue credits new starts and stays retryable',
      first.started === 3 && first.queuesMissing === 1 && first.pending.addedQueueIds.join() === 'partial');
    const retry = await I.startAdded(first.pending, engine);
    check('a release retry only credits additional starts and excludes completed queues',
      retry.started === 1 && retry.pending.addedQueueIds.length === 0 && releases.join() === 'partial,done,missing,partial');
  }

  {
    const input = { torrentsAdded: 0, addedTorrents: [], addedDownloads: [], addedQueueIds: ['q'] };
    const release = (reply) => I.startAdded(input, { videoQueueStartAll: async () => reply });
    const recovered = await release({ ok: false, code: 'INVALID_STATE' });
    check('a recovered queue needs individual resume and no further queue retry',
      recovered.individualResume && !I.hasStartTargets(recovered.pending) && !recovered.queuesMissing && !recovered.started);
    const mixed = await release({ ok: true, started: 2, individualResume: true, pending: true });
    check('a queue can need both individual resume and a retry for refused siblings',
      mixed.individualResume && mixed.started === 2 && mixed.pending.addedQueueIds.join() === 'q');
    const uncertain = await release({ ok: true, started: 0, individualResume: true });
    check('uncertain starts alone do not keep a queue retry alive',
      uncertain.individualResume && !I.hasStartTargets(uncertain.pending) && !uncertain.started);
    const busy = await release({ ok: false, code: 'BUSY' });
    check('a temporary refusal only needs retry', !busy.individualResume && busy.pending.addedQueueIds.join() === 'q');
  }

  const restoredInstance = '1'.repeat(32);
  const replacementInstance = '2'.repeat(32);
  for (const missing of [false, true]) {
    let liveInstance = replacementInstance;
    const touched = [];
    const race = {
      ...engine,
      addTorrent: async () => ({ ok: true, id: H1, infoHash: H1, ...(missing ? {} : { backupInstanceId: restoredInstance }) }),
      recheckRestoredTorrent: async (id, expected) => {
        if (expected && expected !== liveInstance) return { ok: false, code: 'NOT_FOUND' };
        touched.push(['recheck', id, liveInstance]);
        return { ok: true };
      },
      resumeRestoredTorrent: async (id, expected) => {
        if (expected && expected !== liveInstance) return { ok: false, code: 'NOT_FOUND' };
        touched.push(['resume', id, liveInstance]);
        return { ok: true, started: true };
      },
    };
    const restored = await I.restoreBackup({ ...bk, torrents: bk.torrents.filter((t) => t.infoHash === H1) },
      new Set(['torrents']), mk({ engine: race }));
    const failedStart = await I.startAdded(restored, race);
    check('restore never rechecks or starts a replacement with ' + (missing ? 'no' : 'a stale') + ' receipt',
      restored.torrentsAdded === 1 && failedStart.started === 0 && failedStart.torrentsNotStarted === (missing ? 1 : 0) && failedStart.torrentsMissing === (missing ? 0 : 1) && touched.length === 0);
    if (!missing) {
      liveInstance = restoredInstance;
      const ownStart = await I.startAdded(restored, race);
      check('restore can start the row its receipt names', ownStart.started === 1 && ownStart.torrentsNotStarted === 0 &&
        touched.length === 1 && touched[0][2] === restoredInstance);
    }
  }

  {
    const ids = ['started', 'already-released', 'missing', 'held', 'failed'];
    const result = await I.startAdded({
      torrentsAdded: ids.length, addedTorrents: ids.map((id) => ({ id, backupInstanceId: id })),
      addedDownloads: [], addedQueueIds: [],
    }, {
      ...engine,
      resumeRestoredTorrent: async (id) => {
        if (id === 'started') return { ok: true, started: true };
        if (id === 'held') return { ok: true, held: true };
        if (id === 'missing') return { ok: false, code: 'NOT_FOUND' };
        if (id === 'failed') return { ok: false, code: 'UNSUPPORTED' };
        return { ok: true };
      },
    });
    check('restored torrent receipts credit actual starts, retire stale and no-op targets, and keep retryable targets',
      result.started === 1 && result.torrentsMissing === 1 && result.torrentsNotStarted === 1 && result.torrentsHeld === 1 &&
      result.pending.addedTorrents.map((target) => target.id).join() === 'failed');
  }

  {
    const targets = { torrentsAdded: 0, addedTorrents: [], addedDownloads: ['gone', 'live'].map(id => ({ id, transferInstance: 'a'.repeat(32) })), addedQueueIds: [] };
    const reply = await I.startAdded(targets, {
      resumeRestoredDownload: async (id) => id === 'gone'
        ? { ok: false, code: 'NOT_FOUND' } : { ok: true, started: true },
    });
    check('start receipt names a missing direct download and never retries it',
      reply.started === 1 && reply.downloadsMissing === 1 && reply.pending.addedDownloads.length === 0);
  }

  {
    for (const first of ['torrent', 'download']) {
      let epoch = 7;
      const admitted = [];
      const refused = [];
      const hashes = first === 'torrent' ? [H1, H2] : [];
      const targets = {
        torrentsAdded: hashes.length,
        addedTorrents: hashes.map(id => ({ id, backupInstanceId: id.slice(0, 32) })),
        addedDownloads: ['first-link', 'second-link'].map(id => ({ id, transferInstance: 'b'.repeat(32) })),
        addedQueueIds: ['restored-queue'],
      };
      function resume(id, token, gesture) {
        if (gesture !== undefined && gesture !== epoch) {
          refused.push([id, token]);
          return { ok: false, code: 'BUSY' };
        }
        admitted.push([id, token]);
        if (admitted.length === 1) epoch++;
        return { ok: true, started: true };
      }
      const engine = {
        backupStartPauseEpoch: () => epoch,
        resumeRestoredTorrent: async (id, token, gesture) => resume(id, token, gesture),
        resumeRestoredDownload: async (id, token, gesture) => resume(id, token, gesture),
        videoQueueStartAll: async (id, gesture) => {
          const reply = resume(id, undefined, gesture);
          return reply.ok ? { ...reply, started: 1 } : reply;
        },
      };
      const original = await I.startAdded(targets, engine);
      const total = hashes.length + 3;
      check('one backup gesture preserves Pause all after the first ' + first,
        original.started === 1 && admitted.length === 1 && refused.length === total - 1);
      const retry = await I.startAdded(original.pending, engine);
      check('explicit backup retry uses a new epoch and the original receipt identities after ' + first,
        retry.started === total - 1 && !I.hasStartTargets(retry.pending) &&
        JSON.stringify(admitted.slice(1)) === JSON.stringify(refused));
    }
  }

  {
    for (const reply of ['throw', undefined, {}, { ok: false, code: 'INTERNAL' },
      { ok: false, code: 'IO' }, { ok: false, code: 'TIMEOUT' },
      { ok: false, code: 'NOT_INITIALIZED' }, { ok: false, code: 'PERMISSION' }, { ok: false, code: 'FILES_MISSING' },
      { ok: false, code: 'DISK_FULL' }, { ok: false, code: 'TRACKER' },
      { ok: false, code: 'BUSY', started: true }, { ok: true, held: true, started: true }]) {
      let epoch = 7;
      let manuallyPaused = false;
      let uncertainCalls = 0;
      const target = (id) => ({ id, backupInstanceId: id.repeat(32) });
      const lost = target('a');
      const held = target('b');
      const refused = target('c');
      const retried = [];
      const initial = await I.startAdded({
        torrentsAdded: 3, addedTorrents: [lost, held, refused], addedDownloads: [], addedQueueIds: [],
      }, {
        backupStartPauseEpoch: () => epoch,
        resumeRestoredTorrent: async (id) => {
          if (id === held.id) return { ok: true, held: true };
          if (id === refused.id) return { ok: false, code: 'BUSY' };
          uncertainCalls++;
          if (reply === 'throw') throw new Error('Reply lost after admission');
          return reply;
        },
      });
      manuallyPaused = true;
      epoch++;
      const retry = await I.startAdded(initial.pending, {
        backupStartPauseEpoch: () => epoch,
        resumeRestoredTorrent: async (id, backupInstanceId, pausesBefore) => {
          if (id === lost.id) {
            uncertainCalls++;
            manuallyPaused = false;
          }
          retried.push([id, backupInstanceId, pausesBefore]);
          return { ok: true, started: true };
        },
      });
      check('uncertain torrent reply leaves a later manual pause alone ' + JSON.stringify(reply),
        initial.individualResume && initial.started === 0 && initial.torrentsNotStarted === 1 && initial.torrentsHeld === 1 &&
        initial.pending.torrentsAdded === 1 && retry.started === 1 &&
        !I.hasStartTargets(retry.pending) && uncertainCalls === 1 && manuallyPaused &&
        JSON.stringify(retried) === JSON.stringify([[refused.id, refused.backupInstanceId, 8]]));
    }
  }

  {
    const torrent = { id: 'held-torrent', backupInstanceId: 'a'.repeat(32) };
    const link = { id: 'held-link', transferInstance: 'b'.repeat(32) };
    const refused = { id: 'refused-link', transferInstance: 'c'.repeat(32) };
    const result = await I.startAdded({
      torrentsAdded: 1, addedTorrents: [torrent], addedDownloads: [link, refused], addedQueueIds: [],
    }, {
      resumeRestoredTorrent: async () => ({ ok: true, held: true }),
      resumeRestoredDownload: async id => id === link.id
        ? { ok: true, held: true } : { ok: false, code: 'BUSY' },
    });
    // Governance starts both storage-held rows as room returns and the user pauses both individually.
    const manuallyPaused = new Set([torrent.id, link.id]);
    const resume = async id => {
      manuallyPaused.delete(id);
      return { ok: true, started: true };
    };
    const retry = await I.startAdded(result.pending, {
      resumeRestoredTorrent: resume, resumeRestoredDownload: resume,
    });
    check('a storage-held torrent and link are never replayed after automatic release and a manual pause',
      result.torrentsHeld === 1 && result.downloadsHeld === 1 &&
      result.pending.addedTorrents.length === 0 && result.pending.addedDownloads.length === 1 &&
      result.pending.addedDownloads[0] === refused && retry.started === 1 && manuallyPaused.size === 2);
  }

  calls.length = 0; applied.prefs.length = 0; applied.settings = null;
  const r2 = await I.restoreBackup(bk, new Set(['torrents']), mk());
  check('unticked parts are not touched', !r2.settingsApplied && applied.prefs.length === 0 && r2.downloadsAdded === 0 && !calls.some((c) => c[0] === 'addDownload'));
  const r3 = await I.restoreBackup(bk, new Set(['settings']), mk());
  check('settings only: no torrents added', r3.torrentsAdded === 0 && r3.settingsApplied);
  const r4 = await I.restoreBackup(bk, new Set(['torrents']), mk({ engine: { ...engine, addTorrent: async () => ({ ok: false, code: 'DUPLICATE', message: '' }) } }));
  check('engine DUPLICATE counts as skipped', r4.torrentsSkipped === 3 && r4.torrentsAdded === 0 && r4.torrentsFailed === 0);
  const r5 = await I.restoreBackup(bk, new Set(['torrents']), mk({ engine: { ...engine, addTorrent: async () => { throw new Error('boom'); } } }));
  check('a failing add is counted, not thrown', r5.torrentsFailed === 2);
  check('urlKey ignores case and trailing slash', I.urlKey('https://A.example/x/') === I.urlKey('https://a.example/x'));
  check('urlKey keeps meaningful query distinctions', I.urlKey('https://a.example/file?id=one') !== I.urlKey('https://a.example/file?id=two'));
  {
    const added = [];
    const file = { ...bk, torrents: [], downloads: [
      { url: 'https://a.example/file?id=one', name: 'one', folder: null, paused: true, state: 'paused', addedAt: 1 },
      { url: 'https://a.example/file?id=two', name: 'two', folder: null, paused: true, state: 'paused', addedAt: 2 },
    ] };
    const override = { ...engine, addDownload: async (url) => { added.push(url); return { ok: true, id: `dl_${added.length.toString(16).padStart(32, '0')}`, transferInstance: 'a'.repeat(32) }; } };
    const result = await I.restoreBackup(file, new Set(['downloads']), mk({ engine: override, existingUrls: [] }));
    check('restore retains two file downloads distinguished by query', result.downloadsAdded === 2 && result.downloadsSkipped === 0 && added.length === 2);
    added.length = 0;
    const existing = await I.restoreBackup(file, new Set(['downloads']), mk({ engine: override, existingUrls: [file.downloads[0].url] }));
    check('existing file download skips only its matching query', existing.downloadsSkipped === 1 && added.length === 1 && added[0] === file.downloads[1].url);
  }
  for (const selection of ['[]', {}, 0, false, [1, '2'], ['2'], [-1], [2 ** 32]]) {
    const bad = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, torrents: [{ infoHash: H1, onlyFiles: selection }], downloads: [], prefs: {} }));
    check('malformed explicit file selection never means all files: ' + JSON.stringify(selection),
      bad.ok && bad.backup.rejectedTorrents === 1 && bad.backup.torrents.length === 0 &&
      F.availableParts(bad.backup).includes('torrents'));
  }
  const damagedTransfers = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2,
    torrents: [{ infoHash: H1, magnet: F.buildMagnet(H2, '', []) }],
    downloads: [{ url: 'https://a.example/file', video: 'damaged' }, { url: 'https://' }, { url: 'https://a.example/file', video: null }],
  }));
  check('corrupt transfer identities and video types do not reach restore admission',
    damagedTransfers.ok && damagedTransfers.backup.rejectedTorrents === 1 &&
    damagedTransfers.backup.rejectedDownloads === 3 && !damagedTransfers.backup.torrents.length &&
    !damagedTransfers.backup.downloads.length);
  if (damagedTransfers.ok) {
    const result = await I.restoreBackup(damagedTransfers.backup, new Set(['torrents', 'downloads']), mk());
    check('selected corrupt entries are counted as failed', result.torrentsFailed === 1 && result.downloadsFailed === 3);
  }
  const duplicateSelections = (first, second) => M.parseBackup(JSON.stringify({
    format: 'maglev-backup', v: 2,
    torrents: [{ infoHash: H1, onlyFiles: first }, { infoHash: H1, onlyFiles: second }],
  }));
  for (const [first, second] of [[[1], [2]], [[2], [1]], [null, []]]) {
    const file = duplicateSelections(first, second);
    check('conflicting selections bar every copy of the torrent ' + JSON.stringify([first, second]),
      file.ok && file.backup.torrents.length === 0 && file.backup.rejectedTorrents === 2);
  }
  const sameSelection = duplicateSelections([1, 2], [2, 1]);
  check('equivalent ordered file selections remain readable', sameSelection.ok && !sameSelection.backup.rejectedTorrents &&
    sameSelection.backup.torrents.length === 1 && JSON.stringify(sameSelection.backup.torrents[0].onlyFiles) === '[1,2]');
  const legacyDownloads = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2,
    downloads: [{ url: 'https://a.example/file' }, { url: 'https://a.example/signed', video: { kind: 'video', page: null } }],
  }));
  check('a missing video descriptor and a null page inside a video descriptor remain valid',
    legacyDownloads.ok && !legacyDownloads.backup.rejectedDownloads &&
    legacyDownloads.backup.downloads[0].video === undefined && legacyDownloads.backup.downloads[1].video.page === null);
  for (const [label, body] of [
    ['unsafe public detail bytes', {
      parts: ['downloads'], statsRedacted: true,
      downloads: [{ url: 'https://example.test/file', addedAt: 10, publicStats: { id: 'checked', kind: 'link', finishedAt: 20 } }],
      stats: { v: 2, records: [{ id: 'checked', kind: 'link', addedAt: 10, finishedAt: 20, noSite: 0, sessionBytes: 1e25 }] },
    }],
    ['conflicting monthly duplicates', { stats: { v: 2, monthly: [{ month: '2026-01', downloaded: 100 }, { month: '2026-01', downloaded: 500 }] } }],
  ]) {
    const parsed = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, ...body }));
    check(label + ' is refused before the Stats store is called', parsed.ok && parsed.backup.statsRejected && !parsed.backup.stats);
  }
  {
    const proof = { id: 'checked', kind: 'link', finishedAt: 20 };
    const detail = { ...proof, addedAt: 10, noSite: 0, sessionBytes: 51 };
    const pick = (records) => M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2,
      parts: ['downloads'], statsRedacted: true,
      downloads: [{ url: 'https://example.test/file', addedAt: 10, publicStats: proof }], stats: { v: 2, records },
    }));
    for (const [field, value] of [['sessionBytes', -7], ['sessionBytes', '51'], ['uploaded', -1],
      ['size', '51'], ['activeSecs', -1], ['bytesWifi', -1], ['bytesMobile', -1],
      ['retries', -1], ['boostMobileBytes', -1], ['durationSecs', '4']]) {
      const file = pick([{ ...detail, [field]: value }]);
      check('bad verified raw counter is refused: ' + field + ' ' + value, file.ok && file.backup.statsRejected && !file.backup.stats);
    }
    for (const records of [[detail, { ...detail, sessionBytes: 100 }], [{ ...detail, sessionBytes: 100 }, detail]]) {
      const file = pick(records);
      check('conflicting verified duplicate is refused in either order', file.ok && file.backup.statsRejected && !file.backup.stats);
    }
    const replay = pick([detail, detail, { ...detail, id: 'unmatched', sessionBytes: -7 }]);
    check('verified replay and unrelated dropped rows keep Stats readable', replay.ok && !replay.backup.statsRejected &&
      replay.backup.stats.records.every((row) => row.sessionBytes === 51));
  }
  for (const daily of [[{ day: '2026-12-26', downloaded: 1e25 }], [{ day: '2026-02-30', downloaded: 1 }]]) {
    const file = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, stats: { v: 2, daily } }));
    if (!file.ok) throw Error('Corrupt Stats should leave independent categories readable');
    let imported = false;
    const result = await I.restoreBackup(file.backup, new Set(['stats']), mk({ applyStats: async () => { imported = true; } }));
    check('corrupt Stats cannot merge into local data ' + JSON.stringify(daily), result.statsFailed && !imported);
  }
  for (const torrent of [{ infoHash: H1, onlyFiles: null }, { infoHash: H1 }, { infoHash: H1, onlyFiles: [] }]) {
    const valid = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, torrents: [torrent], downloads: [], prefs: {} }));
    check('valid all, legacy and empty selections remain readable: ' + JSON.stringify(torrent.onlyFiles),
      valid.ok && JSON.stringify(valid.backup.torrents[0].onlyFiles) === JSON.stringify(torrent.onlyFiles ?? null));
  }

  // ---- Include stats ------------------------------------------------------------------------
  const SO = await import('../utils/backup/statsOption.ts');
  const section = { v: 1, records: [], daily: [], monthly: [] };
  const withStats = await E.buildBackup({ ...deps, stats: section });
  const noStats = await E.buildBackup({ ...deps, stats: null });
  check('stats: export without the tick omits stats', !('stats' in noStats) && !('stats' in b));
  check('stats: export with the tick includes stats', 'stats' in withStats && Array.isArray(withStats.stats.records));
  check('stats: the tick is passed to the export', SO.exportOptions(false).includeStats === false && SO.exportOptions(true).includeStats === true);
  check('stats: the pref defaults to off', SO.getIncludeStats() === false);
  SO.setIncludeStats(true);
  check('stats: the pref is remembered', SO.getIncludeStats() === true);
  SO.setIncludeStats(false);
  check('stats: the pref can go back off', SO.getIncludeStats() === false);
  check('stats: restore asks for stats when the file has them and they are ticked', SO.restoreParts(withStats, ['torrents'], true).includes('stats'));
  check('stats: restore skips stats when unticked', !SO.restoreParts(withStats, ['torrents'], false).includes('stats'));
  check('stats: restore skips stats when the file has none', !SO.restoreParts(noStats, ['torrents'], true).includes('stats') && !SO.hasStats(noStats));
  check('stats: the screen passes the tick and offers the restore row', /exportBackup\(\{\s*\.\.\.exportOptions\(includeStats\),\s*parts\s*\}\)/.test(read('app/settings/backup.tsx')) && /hasStats\(step\.backup\)/.test(read('app/settings/backup.tsx')));


  // ---- Video-site downloads (page link, not the signed file address) ------------------------------
  const vid = (over = {}) => ({ ...dl('https://cdn.example/v/clip.mp4', { fromRead: true, backupPageWhole: true, pageUrl: 'https://video.example/watch?v=abc123', name: 'clip.mp4' }), ...over });
  const v1 = E.downloadToBackup(vid());
  check('video site: the page link is saved with its video id, not the file address', v1.url === 'https://video.example/watch?v=abc123' && v1.video.page === v1.url && v1.video.kind === 'video');
  check('video site: a private page link is omitted in full', E.downloadToBackup(vid({ pageUrl: 'https://video.example/watch?v=abc&sig=SECRET9&token=T' })) === null);
  const unsafePage = 'https://video.example/watch?code=episode42';
  const unsafeFile = 'https://example.org/file?code=item42';
  const safePage = 'https://video.example/watch?v=public%2Fclip&&quality=';
  const safeFile = 'https://example.org/file?item=public%2Fone&&size=';
  const safeSnapshot = dl(safeFile, {backupLinkWhole: true});
  const unsafeSnapshot = dl(unsafeFile, {backupLinkWhole: true});
  const restoreTargets = [];
  const restoreTargetDeps = mk({ existingUrls: [], engine: {
    ...engine,
    addDownload: async (url) => {
      restoreTargets.push(url);
      return { ok: true, id: 'dl_' + 'c'.repeat(32), transferInstance: 'a'.repeat(32) };
    },
    videoQueueStart: async (queue) => {
      restoreTargets.push(...queue.entries.map(({url}) => url));
      return { ok: true, id: 'queue-safe-target' };
    },
  }});
  const downloadPart = new Set(['downloads']);
  const identityExport = await E.buildBackup({ ...deps,
    requireWholeDownloadLinks: false,
    downloads: [vid({pageUrl: unsafePage}), unsafeSnapshot, vid({pageUrl: safePage}), safeSnapshot],
  }, {parts: ['downloads']});
  const identityText = E.serializeBackup(identityExport);
  const identityParsed = M.parseBackup(identityText);
  const identityResult = await I.restoreBackup(identityParsed.backup, downloadPart, restoreTargetDeps);
  check('export and restore omit each unsafe target and send byte-for-byte safe targets',
    identityResult.downloadsFailed === 2 && identityResult.downloadsAdded === 1 &&
    identityResult.downloadsQueued === 1 && restoreTargets.join() === [safeFile, safePage].join() &&
    !/episode42|item42/.test(identityText));
  const nativeQueryKeys = ['jwt', 'pwd', 'hm', 'rlkey', 'sas', 'x-amz-date', 'x-goog-algorithm', 'expires'];
  const oldNativeLinks = nativeQueryKeys.map(key => ({url: 'https://example.org/file?' + key + '=SYNTHETIC_PRIVATE'}));
  oldNativeLinks.push(
    {url: 'https://example.org/file?redirect=https%3A%2F%2Fother.example%2F%3Fjwt%3DSYNTHETIC_PRIVATE'},
    {url: 'https://example.org/file;pwd=SYNTHETIC_PRIVATE'},
  );
  const ordinaryNativeLink = 'https://example.org/file?document=abc&album=123&algorithm=original';
  const nativeKeyArchive = M.parseBackup(JSON.stringify({format: F.BACKUP_FORMAT, v: 1,
    downloads: [...oldNativeLinks, {url: ordinaryNativeLink}],
  }));
  restoreTargets.length = 0;
  const nativeKeyResult = await I.restoreBackup(nativeKeyArchive.backup, downloadPart, restoreTargetDeps);
  check('old archives reject native secret query and path names without discarding ordinary locators',
    nativeKeyResult.downloadsFailed === oldNativeLinks.length && nativeKeyResult.downloadsAdded === 1 &&
    restoreTargets.join() === ordinaryNativeLink && !JSON.stringify(nativeKeyArchive.backup).includes('SYNTHETIC_PRIVATE'));
  const nativeKeyExport = await E.buildBackup({...deps,
    downloads: oldNativeLinks.map(({url}) => dl(url, {backupLinkWhole: true})),
    requireWholeDownloadLinks: true,
  }, {parts: ['downloads']});
  check('live export omits whole targets containing native secret names',
    nativeKeyExport.omittedDownloadLinks === oldNativeLinks.length && !nativeKeyExport.downloads.length &&
    !E.serializeBackup(nativeKeyExport).includes('SYNTHETIC_PRIVATE'));
  let strictIdentityExport;
  try {
    strictIdentityExport = await E.buildBackup({ ...deps, requireWholeDownloadLinks: true,
      downloads: [vid({pageUrl: unsafePage}), unsafeSnapshot, vid({pageUrl: safePage}), safeSnapshot],
    }, {parts: ['downloads']});
  } catch { /* The strict path must keep the portable rows. */ }
  check('strict export counts privacy omissions without treating intact safe links as read errors',
    strictIdentityExport?.omittedDownloadLinks === 2 && strictIdentityExport?.downloads.length === 2);
  const secretTrack = 'https://soundcloud.com/user/track/s-SYNTHETIC';
  const publicTrack = 'https://soundcloud.com/user/track';
  const trackBackup = await E.buildBackup({...deps, requireWholeDownloadLinks: true,
    downloads: [vid({pageUrl: secretTrack}), vid({pageUrl: publicTrack, name: 'See ' + secretTrack})],
    readHistory: async () => [
      {url: secretTrack, title: secretTrack, firstVisited: deps.now(), lastVisited: deps.now(), visits: 1},
      {url: publicTrack, title: 'Public', firstVisited: deps.now(), lastVisited: deps.now(), visits: 1},
    ],
  }, {parts: ['downloads', 'history']});
  const trackText = E.serializeBackup(trackBackup);
  const trackParsed = M.parseBackup(trackText);
  restoreTargets.length = 0;
  const trackResult = await I.restoreBackup(trackParsed.backup, downloadPart, restoreTargetDeps);
  check('SoundCloud secret paths never escape into backup rows, names, history or queue entries',
    !trackText.includes('SYNTHETIC') && trackParsed.backup.history.length === 1 &&
    trackParsed.backup.history[0].url === publicTrack && trackResult.downloadsFailed === 1 &&
    trackResult.downloadsQueued === 1 && restoreTargets.join() === publicTrack);
  restoreTargets.length = 0;
  const oldTrack = M.parseBackup(JSON.stringify({format: F.BACKUP_FORMAT, v: 2,
    downloads: [{url: publicTrack, video: {page: secretTrack, kind: 'video'}}, {url: secretTrack}],
  }));
  const oldTrackResult = await I.restoreBackup(oldTrack.backup, downloadPart, restoreTargetDeps);
  check('SoundCloud secret paths from legacy archives are excluded before the engine receives them',
    oldTrackResult.downloadsFailed === 2 && !restoreTargets.length && !JSON.stringify(oldTrack.backup).includes('SYNTHETIC'));
  const unknownPage = 'https://video.example/watch?v=unproven';
  const unknownMedia = [
    vid({pageUrl: unknownPage, backupPageWhole: undefined}),
    vid({pageUrl: unknownPage, backupPageWhole: false}),
    vid({pageUrl: unknownPage, backupPageWhole: false, backupLinkWhole: true}),
  ];
  let provenanceExport;
  try {
    provenanceExport = await E.buildBackup({ ...deps, requireWholeDownloadLinks: true,
      downloads: [...unknownMedia, vid({pageUrl: safePage}), safeSnapshot],
    }, {parts: ['downloads']});
  } catch { /* Unproved media is counted independently of portable rows. */ }
  check('strict backup keeps only video pages proved unchanged by the engine',
    provenanceExport?.omittedDownloadLinks === 3 && provenanceExport.downloads.length === 2 &&
    !E.serializeBackup(provenanceExport).includes('unproven') &&
    provenanceExport.downloads[0].video.page === safePage);
  const missingPage = vid({pageUrl: null, backupPageWhole: false, backupLinkWhole: false,
    urlDisplay: 'https://cdn.example/unproved-download'});
  const unknownSound = vid({pageUrl: 'https://video.example/watch?v=unknown-sound', sound: true, name: 'old.flac'});
  const audioPage = 'https://video.example/watch?v=two-audio-formats';
  const audioFirst = vid({pageUrl: audioPage, sound: true, name: 'first.mp3'});
  const audioSecond = vid({pageUrl: audioPage, sound: true, name: 'second.m4a'});
  const audioBackup = await E.buildBackup({...deps, requireWholeDownloadLinks: true,
    downloads: [missingPage, unknownSound, audioFirst, audioSecond],
  }, {parts: ['downloads']});
  check('strict export excludes unproved CDN links, unknown sound formats and extra audio formats',
    audioBackup.omittedDownloadLinks === 3 && audioBackup.downloads.length === 1 &&
    audioBackup.downloads[0].video.audio.format === 'mp3' &&
    !/unproved-download|unknown-sound/.test(E.serializeBackup(audioBackup)));
  check('an explicitly non-sound transfer keeps its recorded kind regardless of the file name',
    E.downloadToBackup(vid({name: 'clip.m4a', sound: false})).video.kind === 'video');
  const firstChoice = {url: audioPage, video: {page: audioPage, kind: 'audio', audio: {format: 'mp3', mp3Bitrate: 192}}};
  const secondChoice = {url: audioPage, video: {page: audioPage, kind: 'audio', audio: {format: 'm4a'}}};
  const twoFormats = M.parseBackup(JSON.stringify({format: F.BACKUP_FORMAT, v: 2,
    downloads: [firstChoice, firstChoice, secondChoice],
  }));
  restoreTargets.length = 0;
  const audioOutcome = await I.restoreBackup(twoFormats.backup, downloadPart, restoreTargetDeps);
  check('legacy restore queues the first valid audio choice and counts the second format as failed',
    audioOutcome.downloadsQueued === 1 && audioOutcome.downloadsSkipped === 1 &&
    audioOutcome.downloadsFailed === 1 && restoreTargets.join() === audioPage);
  const onlyOmitted = M.parseBackup(E.serializeBackup(await E.buildBackup({ ...deps,
    requireWholeDownloadLinks: true, downloads: [vid({pageUrl: unsafePage})],
  }, {parts: ['downloads']})));
  check('a backup with only a privacy omission still exposes Downloads in preview',
    F.availableParts(onlyOmitted.backup).includes('downloads') &&
    (await I.restoreBackup(onlyOmitted.backup, downloadPart, restoreTargetDeps)).downloadsFailed === 1);
  restoreTargets.length = 0;
  const guarded = await I.restoreBackup({
    ...identityParsed.backup,
    omittedDownloadLinks: undefined,
    downloads: [
      { ...identityParsed.backup.downloads[0], url: unsafePage, video: {page: unsafePage, kind: 'video'} },
      { ...identityParsed.backup.downloads[1], url: unsafeFile },
    ],
  }, downloadPart, restoreTargetDeps);
  check('restore rejects unsafe targets even when given an unparsed in-memory backup',
    guarded.downloadsFailed === 2 && !restoreTargets.length);
  for (const v of [1, 2]) {
    restoreTargets.length = 0;
    const video = { url: 'https://cdn.example/safe-download', video: { page: unsafePage, kind: 'video' } };
    const legacyIdentity = M.parseBackup(JSON.stringify({ format: F.BACKUP_FORMAT, v,
      downloads: [{url: unsafeFile}, {url: safeFile}, ...(v === 2 ? [video] : [])],
    }));
    const outcome = await I.restoreBackup(legacyIdentity.backup, downloadPart, restoreTargetDeps);
    check('legacy v' + v + ' counts unsafe targets without calling the engine with rewritten links',
      outcome.downloadsFailed === v && outcome.downloadsAdded === 1 &&
      outcome.downloadsQueued === 0 && restoreTargets.join() === safeFile &&
      !/episode42|item42/.test(JSON.stringify(legacyIdentity.backup)));
  }
  check('video site: a stream read from a video site keeps its page link', E.downloadToBackup(dl('https://cdn.example/m.m3u8', { fromRead: true, stream: { kind: 'hls', segmentsDone: 0, segmentsTotal: 5 }, pageUrl: 'https://video.example/p/1' })).video.page === 'https://video.example/p/1');
  check('video site: a stream saved from a browser page is not read back by its page (it may hold several videos)', E.downloadToBackup(dl('https://cdn.example/m.m3u8', { stream: { kind: 'hls', segmentsDone: 0, segmentsTotal: 5 }, pageUrl: 'https://video.example/p/1' })).video.page === null);
  check('video site: an item with no page link is kept with page null so restore can count it', E.downloadToBackup(vid({ pageUrl: null })).video.page === null);
  const mp3 = E.downloadToBackup(vid({ audioConvert: { format: 'mp3', kbps: 320, title: '', artist: '', coverPath: '' } })).video;
  const opus = E.downloadToBackup(vid({ audioConvert: { format: 'opus', kbps: 0, title: '', artist: '', coverPath: '' } })).video;
  const m4a = E.downloadToBackup(vid({ extractAudio: true })).video;
  check('video site: audio choices (MP3 bitrate, Opus, M4A) are kept', mp3.kind === 'audio' && mp3.audio.format === 'mp3' && mp3.audio.mp3Bitrate === 320 && opus.audio.format === 'opus' && m4a.audio.format === 'm4a');
  check('video site: an unfinished video whose file link expired is still saved by its page link', E.downloadToBackup(vid({ state: 'needs_link' })).video.page === 'https://video.example/watch?v=abc123');
  check('plain file link has no video part', E.downloadToBackup(dl('https://host.example/a.zip')).video === undefined);
  {
    const post = 'https://video.example/post';
    const second = { urlDisplay: 'https://cdn.example/second' };
    for (const [label, first, next, saved, omitted] of [
      ['the same video listed twice is saved once', { name: 'a.mp4', pageUrl: 'https://VIDEO.example/post/' }, { name: 'b.mp4', pageUrl: post, ...second }, 1, undefined],
      ['the same photo of a post is saved once', { name: 'a.jpg', pageUrl: post + '?img_index=2' }, { name: 'b.jpg', pageUrl: post + '?img_index=2', ...second }, 1, undefined],
      ['two photos that a post link cannot tell apart are not merged: the second counts as left out', { name: 'a.jpg', pageUrl: 'https://VIDEO.example/post/' }, { name: 'b.jpg', pageUrl: post, ...second }, 1, 1],
      ['two photos of one post are both saved', { name: 'a.jpg', pageUrl: post + '?img_index=1' }, { name: 'b.jpg', pageUrl: post + '?img_index=2', ...second }, 2, undefined],
      ['two videos are both saved', { name: 'a.mp4', pageUrl: post + '?v=1' }, { name: 'a.mp4', pageUrl: post + '?v=2', ...second }, 2, undefined],
      ['a video and a photo of one page are both saved', { name: 'a.mp4', pageUrl: post }, { name: 'a.jpg', pageUrl: post, ...second }, 2, undefined],
    ]) {
      const b = await E.buildBackup({ ...deps, requireWholeDownloadLinks: true, downloads: [vid(first), vid(next)] }, {parts: ['downloads']});
      check('manual export: ' + label, b.downloads.length === saved && b.omittedDownloadLinks === omitted && !/"ids"/.test(E.serializeBackup(b)));
    }
  }
  const legacyDuplicates = M.parseBackup(JSON.stringify({
    format: F.BACKUP_FORMAT, v: 2, downloads: ['a', 'b'].map(name => ({
      name, url: 'https://video.example/post', video: {page: 'https://video.example/post/', kind: 'video'},
    })),
  }));
  check('legacy ambiguous rows stay visible so restore can count a skip', legacyDuplicates.ok &&
    legacyDuplicates.backup.downloads.length === 2);
  {
    const file = {url: 'https://files.example/archive.zip'};
    const page = legacyDuplicates.backup.downloads[0];
    const repeated = M.parseBackup(JSON.stringify({format: F.BACKUP_FORMAT, v: 2,
      downloads: [file, page, file, page, file].map(row => ({...row, folder: '/sdcard/Gone'})),
    })).backup;
    for (const reply of ['failure', 'throw', 'no receipt', 'success']) {
      const seen = [];
      const submit = (kind, id) => {
        seen.push(kind);
        if (reply === 'throw') throw new Error('failed admission');
        if (reply === 'failure') return {ok: false, code: 'BUSY'};
        return {ok: true, id: reply === 'success' ? id : '', transferInstance: 'a'.repeat(32)};
      };
      const result = await I.restoreBackup(repeated, downloadPart, mk({existingUrls: [], engine: {
        addDownload: async () => submit('link', 'dl_' + 'd'.repeat(32)),
        videoQueueStart: async q => submit('queue-' + q.entries.length, 'queue'),
      }}));
      const ok = reply === 'success';
      check('only successful direct and queue admissions report a folder fallback on ' + reply,
        result.defaultFolderCount === (ok ? 2 : 0));
      check('archive copies share one admission outcome on ' + reply,
        seen.join() === 'link,queue-1' && result.downloadsSkipped === (ok ? 3 : 0) &&
        result.downloadsFailed === (ok ? 0 : 5) && result.downloadsAdded === Number(ok) &&
        result.downloadsQueued === Number(ok) && result.addedDownloads.length === Number(ok) &&
        result.addedQueueIds.length === Number(ok));
    }
    const stale = '/storage/emulated/0/Android/data/com.maglev/files/Download/Staging/.picked/stale/Film';
    const sound = (format, folder) => ({url: page.url, folder, video: {page: page.url, kind: 'audio', audio: {format}}});
    const choices = {...repeated, downloads: [sound('mp3', stale), sound('opus', FOLDER), sound('opus', FOLDER)]};
    const submitted = [];
    const restoreChoices = existingVideoKeys => I.restoreBackup(choices, downloadPart, mk({
      existingVideoKeys, folderExists: folder => folder === stale ? 'review' : folder === FOLDER,
      engine: {videoQueueStart: async q => { submitted.push(q); return {ok: true, id: 'song'}; }},
    }));
    const selected = await restoreChoices(new Set());
    check('a stale MP3 destination leaves the page available for one eligible Opus queue',
      selected.foldersUnavailable === 1 && selected.downloadsFailed === 1 && selected.downloadsSkipped === 1 &&
      selected.downloadsQueued === 1 && selected.defaultFolderCount === 0 && submitted.length === 1 &&
      submitted[0].audio.audioFormat === 'opus' && submitted[0].folder === FOLDER);
    submitted.length = 0;
    const present = await restoreChoices(new Set([I.videoKindKey(page.url, 'audio')]));
    check('a local audio match still prevents a conflicting choice',
      present.downloadsSkipped === 1 && present.downloadsFailed === 2 && submitted.length === 0);
    const local = await I.restoreBackup(repeated, downloadPart, mk({
      existingUrls: [file.url], existingVideoKeys: new Set([I.videoKindKey(page.video.page, 'video')]),
    }));
    check('all archive copies of proven local entries skip without an add',
      local.downloadsSkipped === 5 && local.downloadsFailed === 0 && !local.addedQueueIds.length && !local.addedDownloads.length);
    const videos = Array.from({length: 501}, (_, n) => {
      const url = 'https://video.example/watch?v=' + n;
      return {url, folder: n === 0 || n === 500 ? '/sdcard/Gone' : null, video: {kind: 'video', page: url}};
    });
    const groups = [];
    const boundary = await I.restoreBackup({...repeated, downloads: [...videos, videos[0], videos[500], videos[500]]},
      downloadPart, mk({existingUrls: [], engine: {videoQueueStart: async q => {
        groups.push(q.entries.length);
        return groups.length === 1 ? {ok: true, id: 'first'} : {ok: false, code: 'BUSY'};
      }}}));
    check('only fallback rows in the accepted batch count toward the folder note', boundary.defaultFolderCount === 1);
    check('each queue reports only its own copies across the 500-entry limit',
      groups.join() === '500,1' && boundary.downloadsQueued === 500 && boundary.downloadsSkipped === 1 &&
      boundary.downloadsFailed === 3 && boundary.addedQueueIds.join() === 'first');
    const other = {url: 'https://other.example/video', video: {page: 'https://other.example/video', kind: 'video'}};
    const reused = await I.restoreBackup({...repeated, downloads: [page, page, other, other]},
      downloadPart, mk({existingUrls: [], engine: {videoQueueStart: async () => ({ok: true, id: 'same'})}}));
    check('two queue groups cannot both take credit or start twice from one receipt',
      reused.downloadsQueued === 1 && reused.downloadsSkipped === 1 && reused.downloadsFailed === 2 &&
      reused.addedQueueIds.join() === 'same');
  }
  const vText = E.serializeBackup(await E.buildBackup({ ...deps, downloads: [vid(), vid({ pageUrl: null, urlDisplay: 'https://cdn.example/v/other.mp4' }), vid({ pageUrl: 'https://video.example/watch?v=song', audioConvert: { format: 'mp3', kbps: 0, title: '', artist: '', coverPath: '' } })] }));
  const vb = M.parseBackup(vText).backup;
  check('video site: entries survive the file round trip', vb.downloads.length === 3 && vb.downloads[0].video.page === 'https://video.example/watch?v=abc123' && vb.downloads[1].video.page === null && vb.downloads[2].video.audio.mp3Bitrate === 0);
  const queues = [];
  const vEngine = { ...engine, videoQueueStart: async (q) => { queues.push(q); return { ok: true, id: `q${queues.length}` }; } };
  calls.length = 0;
  const rv = await I.restoreBackup(vb, new Set(['downloads']), mk({ engine: vEngine, existingUrls: [], defaultVideoQuality: () => '720p' }));
  check('restore: video downloads go through the video-site queue, not addDownload', calls.filter((c) => c[0] === 'addDownload').length === 0 && queues.length === 2);
  const duplicates = await I.restoreBackup(legacyDuplicates.backup, new Set(['downloads']), mk({ engine: vEngine, existingUrls: [] }));
  check('restoring a legacy file counts the duplicate media row explicitly',
    duplicates.downloadsQueued === 1 && duplicates.downloadsSkipped === 1);
  queues.pop();
  const vq = queues.find((q) => q.quality === '720p');
  const aq = queues.find((q) => q.quality === 'audio');
  check('restore: the video queue reads the page link', vq.entries.length === 1 && vq.entries[0].url === 'https://video.example/watch?v=abc123');
  check('restore: the sound queue carries the user choice (MP3, variable)', aq.audio.audioFormat === 'mp3' && aq.audio.mp3Bitrate === 'variable' && aq.entries[0].url.endsWith('v=song'));
  check('restore: an item with no page link is counted as expired, not added', rv.downloadsExpired === 1 && rv.downloadsQueued === 2 && rv.downloadsAdded === 0 && rv.downloadsFailed === 0);
  check('restore: every restored video queue is added paused and its id is kept for Start all', queues.length === 2 && queues.every((q) => q.paused === true) && rv.addedQueueIds.join() === 'q1,q2');
  const rv2 = await I.restoreBackup(vb, new Set(['downloads']), mk({ engine: vEngine, existingUrls: [], existingVideoKeys: new Set([I.videoKindKey('https://VIDEO.example/watch?v=abc123', 'video')]) }));
  check('restore: a video already here (same page, same video id) is skipped', rv2.downloadsSkipped === 1 && rv2.downloadsQueued === 1);
  check('restore: Best keeps Best and 720 stays 720p; Ask (nobody to ask in a background queue) becomes 720p', I.restoreVideoQuality('best') === 'best' && I.restoreVideoQuality('720') === '720p' && I.restoreVideoQuality(undefined) === '720p' && I.restoreVideoQuality('ask') === '720p');
  const released = [];
  const sa = await I.startAdded({ torrentsAdded: 0, addedTorrents: [], addedDownloads: [], addedQueueIds: rv.addedQueueIds }, { ...engine, videoQueueStartAll: async (id) => { released.push(id); return { ok: true, started: 3 }; } });
  check('restore: Start all releases each restored video queue and counts what it started', released.join() === 'q1,q2' && sa.started === 6 && sa.torrentsNotStarted === 0);
  check('restore: Start all on an engine without the queue call still resolves', (await I.startAdded({ torrentsAdded: 0, addedTorrents: [], addedDownloads: [], addedQueueIds: ['q9'] }, engine)).started === 0);
  check('restore: the Video quality setting keeps its own height (360 stays 360p, 1440 stays 1440p)', I.restoreVideoQuality('360') === '360p' && I.restoreVideoQuality('1440') === '1440p' && I.restoreVideoQuality('2160') === '2160p' && I.restoreVideoQuality('1080') === '1080p' && I.restoreVideoQuality('ask') === '720p');
  check('restore: a different video id on the same host is not a duplicate', I.pageKey('https://video.example/watch?v=a') !== I.pageKey('https://video.example/watch?v=b'));
  const pageAudio = (extra) => vid({ pageUrl: 'https://video.example/watch?v=both', ...extra });
  const both = M.parseBackup(E.serializeBackup(await E.buildBackup({ ...deps, downloads: [pageAudio({ name: 'both.mp4' }), pageAudio({ name: 'both.m4a' })] })));
  check('video site: a plain M4A file is saved as sound, not as a video', both.backup.downloads[1].video.kind === 'audio' && both.backup.downloads[1].video.audio.format === 'm4a' && both.backup.downloads[0].video.kind === 'video');
  check('video site: a video and its sound from one page both survive the file', both.backup.downloads.length === 2);
  queues.length = 0;
  const rb = await I.restoreBackup(both.backup, new Set(['downloads']), mk({ engine: vEngine, existingUrls: [] }));
  check('restore: a video and its sound from one page are both queued', rb.downloadsQueued === 2 && rb.downloadsSkipped === 0 && queues.length === 2);
  queues.length = 0;
  const twoSites = M.parseBackup(E.serializeBackup(await E.buildBackup({ ...deps, downloads: [vid({ pageUrl: 'https://video.example/watch?v=s1' }), vid({ pageUrl: 'https://www.video.example/watch?v=s2' }), vid({ pageUrl: 'https://other.example/watch?v=s3' })] })));
  await I.restoreBackup(twoSites.backup, new Set(['downloads']), mk({ engine: vEngine, existingUrls: [] }));
  check('restore: videos from different sites go in separate queues (one site rate-limiting cannot stop the other)', queues.length === 2 && queues.some((q) => q.entries.length === 2) && queues.some((q) => q.entries.length === 1 && q.entries[0].url.includes('other.example')));
  const ph = (n, over = {}) => vid({ name: `Post ${n}.jpg`, pageUrl: `https://video.example/p/xyz?img_index=${n}`, ...over });
  const photoFile = M.parseBackup(E.serializeBackup(await E.buildBackup({ ...deps, downloads: [ph(1), ph(2), vid({ pageUrl: 'https://video.example/p/xyz?img_index=3', name: 'Post 3.mp4' })] })));
  check('photos: a saved photo keeps its kind and its place in the post', photoFile.backup.downloads[0].video.kind === 'photo' && photoFile.backup.downloads[1].video.page.endsWith('img_index=2') && photoFile.backup.downloads[2].video.kind === 'video');
  queues.length = 0;
  const rph = await I.restoreBackup(photoFile.backup, new Set(['downloads']), mk({ engine: vEngine, existingUrls: [], defaultVideoQuality: () => '720p' }));
  const photoQ = queues.find((q) => q.quality === 'photo');
  check('photos: restore sends photos to a photo queue (paused, one entry per place) and the video to the video queue', !!photoQ && photoQ.paused === true && photoQ.entries.length === 2 && photoQ.entries[1].url.endsWith('img_index=2') && queues.some((q) => q.quality === '720p' && q.entries.length === 1) && rph.downloadsQueued === 3);
  const oldKind = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, downloads: [{ url: 'https://video.example/p/xyz', name: 'a.jpg', video: { page: 'https://video.example/p/xyz', kind: 'video' } }] }));
  check('photos: an older file with no photo kind still imports as a video', oldKind.ok && oldKind.backup.downloads[0].video.kind === 'video');
  const rv3 = await I.restoreBackup(vb, new Set(['downloads']), mk({ engine: { ...engine, videoQueueStart: async () => ({ ok: false, code: 'X', message: '' }) }, existingUrls: [] }));
  check('restore: a queue that cannot start counts as failed', rv3.downloadsFailed === 2);
  const oldV1 = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v: 1, downloads: [{ url: 'https://host.example/old.zip', name: 'old.zip' }] }));
  const rOld = await I.restoreBackup(oldV1.backup, new Set(['downloads']), mk({ existingUrls: [] }));
  check('a version 1 file still restores (plain link, no video part, no debrid)', oldV1.ok && oldV1.backup.downloads[0].video === undefined && rOld.downloadsAdded === 1 && rOld.downloadsExpired === 0 && rOld.debridSignIn.length === 0);

  // ---- Debrid services: names only ----------------------------------------------------------
  const withDebrid = await E.buildBackup({ ...deps, debridServices: ['torbox'] });
  const dText = E.serializeBackup(withDebrid);
  check('debrid: connected service names are saved', M.parseBackup(dText).backup.debridServices[0] === 'torbox');
  const rd = await I.restoreBackup(M.parseBackup(dText).backup, new Set(['settings']), mk({ connectedDebrid: async () => [] }));
  check('debrid: restore lists the service to sign in to again', rd.debridSignIn.length === 1 && rd.debridSignIn[0] === 'torbox');
  const rd2 = await I.restoreBackup(M.parseBackup(dText).backup, new Set(['settings']), mk({ connectedDebrid: async () => ['torbox'] }));
  check('debrid: a service already connected here is not listed', rd2.debridSignIn.length === 0);
  check('debrid: no service, no field', !('debridServices' in b));
  const withDebridLink = await E.buildBackup({ ...deps, debridServices: ['torbox', 'debridlink'] });
  const linkText = E.serializeBackup(withDebridLink);
  const parsedLink = M.parseBackup(linkText);
  check('Debrid-Link: backup saves its provider name and never a key', parsedLink.ok &&
    parsedLink.backup.debridServices.join() === 'torbox,debridlink' &&
    !/debrid.?key|debrid.?token|api.?key/i.test(linkText));
  const linkRestore = await I.restoreBackup(parsedLink.backup, new Set(['settings']),
    mk({ connectedDebrid: async () => ['torbox'] }));
  check('Debrid-Link: restore requests sign-in only for the missing account',
    linkRestore.debridSignIn.join() === 'debridlink');

  // ---- The settings 1.3 and 1.4 added -------------------------------------------------------
  const extra = {
    'maglev.update.prefs.v1': { updateMode: 'ask', updateAutoCheck: false, showHighlights: false, videoSitesAuto: false, videoSitesMobile: true, lastCheckAt: 5, skippedVersion: '9', pending: { info: {}, path: '/data/x.apk' }, available: { version: '9' }, refused: [{ sha256: 'a', at: 1 }] },
    'maglev.lists.prefs.v1': { listsAutoCheck: false, appliedSerial: 4, sourcesFile: { serial: 4 }, lastListCheckAt: 7 },
    'maglev.linkDownloads.prefs.v1': { downloadParts: 16, streamChunks: 9 },
    'maglev.stats.prefs.v1': { keepStats: false, mobileLimitMb: 500 },
    'opensubtitles.prefs': { useForAuto: true, keyState: 'working', hasKey: true, username: 'someone', tokenState: 'valid' },
    'maglev.clipboard.catch.v1': 0,
    'maglev.transfers.sort': { key: 'size', dir: 'asc' },
    'maglev.transfers.nameLines.v1': 3,
    'maglev.watch.v1': [{ id: 'w1', query: 'some show', category: 'tv', mustContain: [], intervalHours: 6, mobileData: false, paused: false, createdAt: 1, lastCheckedAt: 99, lastNewAt: 5, lastNewName: 'x', seen: ['k1', 'k2'] }],
  };
  const eb = (await E.buildBackup({ ...deps, readPref: (k) => extra[k] ?? prefs[k] }));
  const ep = M.parseBackup(E.serializeBackup(eb)).backup.prefs;
  check('extra prefs: update choices are saved, update files and history are not', ep['maglev.update.prefs.v1'].videoSitesAuto === false && ep['maglev.update.prefs.v1'].videoSitesMobile === true && ep['maglev.update.prefs.v1'].updateMode === 'ask' && ep['maglev.update.prefs.v1'].updateAutoCheck === false && ep['maglev.update.prefs.v1'].pending === undefined && ep['maglev.update.prefs.v1'].available === undefined && ep['maglev.update.prefs.v1'].refused === undefined && ep['maglev.update.prefs.v1'].lastCheckAt === undefined);
  check('extra prefs: list auto-check only', JSON.stringify(ep['maglev.lists.prefs.v1']) === '{"listsAutoCheck":false}');
  check('extra prefs: link download parts and chunks', ep['maglev.linkDownloads.prefs.v1'].downloadParts === 16 && ep['maglev.linkDownloads.prefs.v1'].streamChunks === 9);
  check('extra prefs: stats prefs', ep['maglev.stats.prefs.v1'].keepStats === false && ep['maglev.stats.prefs.v1'].mobileLimitMb === 500);
  check('extra prefs: OpenSubtitles use-for-auto only, no account state', JSON.stringify(ep['opensubtitles.prefs']) === '{"useForAuto":true}');
  check('extra prefs: clipboard, Transfers sort and name lines', ep['maglev.clipboard.catch.v1'].on === false && ep['maglev.transfers.sort'].key === 'size' && ep['maglev.transfers.nameLines.v1'].lines === 3);
  check('extra prefs: watches travel without what they have seen', ep['maglev.watch.v1'].length === 1 && ep['maglev.watch.v1'][0].query === 'some show' && ep['maglev.watch.v1'][0].seen.length === 0 && ep['maglev.watch.v1'][0].lastCheckedAt === 0);
  check('extra prefs: new pref keys sit in a restore part', ['update', 'lists', 'linkDownloads', 'statsPrefs', 'openSubtitles', 'clipboard', 'transfersSort', 'transfersNameLines', 'watch'].every((k) => Object.values(F.PART_PREFS).flat().includes(F.PREF_KEYS[k])));
  const rx = await I.restoreBackup({ ...b, prefs: ep }, new Set(['settings', 'browser', 'bookmarks', 'search', 'feeds', 'schedule', 'assistant']), mk());
  check('extra prefs: restore hands every one to its store', Object.values(F.PREF_KEYS).every((k) => !ep[k] || rx.prefsApplied.includes(k)) && rx.prefsApplied.includes('maglev.watch.v1'));

  for (const mode of ['failed', 'rejected', 'missing', 'confirmed']) {
    let pushes = 0;
    const restored = await I.restoreBackup({ ...b, prefs: { [F.PREF_KEYS.schedule]: { enabled: true, rules: [] } } },
      new Set(['schedule']), mk({ syncNative: async () => {
        pushes++;
        if (mode === 'rejected') throw Error('native unavailable');
        if (mode === 'missing') return;
        return { ok: mode === 'confirmed' };
      } }));
    check('schedule credit requires a successful sync callback: ' + mode,
      pushes === 1 && restored.prefsApplied.includes(F.PREF_KEYS.schedule) === (mode === 'confirmed'));
  }

  // ---- A saved secret never moves to an address a backup brought -----------------------------
  // The real applyPref with the real assistant store; the other stores and the device modules are stand-ins.
  {
    const A = await import('../utils/prefs/assistant.ts');
    const ts = require('typescript');
    const secrets = new Map();
    const kv = new Map();
    const store = A.createAssistantPrefsStore(
      { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => kv.set(k, v) },
      { get: async (n) => secrets.get(n) ?? null, set: async (n, v) => void secrets.set(n, v), remove: async (n) => void secrets.delete(n) },
    );
    let search = { torznab: [] };
    const deletedKeys = [];
    const searchKeys = new Map([['torznab.new', 'ORPHAN_KEY']]);
    const real = {
      'expo-secure-store': { getItemAsync: async (id) => searchKeys.get(id) ?? null },
      'expo-sqlite/kv-store': { default: {
        getItemSync: key => kv.get(key) ?? null,
        setItemSync: (key, value) => kv.set(key, typeof value === 'function' ? value(kv.get(key) ?? null) : value),
      } },
      '../prefs/assistantApp': { assistantPrefs: store },
      '../prefs/assistant': A,
      '../prefs/search': {
        searchPrefsForRestore: () => search, normalizeSearchPrefs: (v) => v, publishSearchPrefs: (v) => { search = v; },
        deleteTorznabApiKey: async (id) => { deletedKeys.push(id); },
      },
      './format': F, './migrate': M, './export': E, './import': I,
    };
    const js = ts.transpileModule(read('utils/backup/io.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const io = {};
    new Function('require', 'exports', js)((id) => real[id] ?? {}, io);

    const HOME = 'https://ai.home.example/v1';
    const start = async (preset, address, key) => {
      await store.removeKey();
      store.update({ presetId: preset, baseUrl: address, model: 'm', enabled: true });
      if (key) await store.saveKey(preset, key, { baseUrl: address, model: 'm' });
    };
    /** Restores one assistant part from a file; gives the key the next message would carry, and to where. */
    const restore = async (assistant, v = 2) => {
      const parsed = M.parseBackup(JSON.stringify({ format: 'maglev-backup', v, prefs: { 'maglev.assistant.prefs.v1': assistant } }));
      const res = await I.restoreBackup(parsed.backup, new Set(['assistant']), mk({ applyPref: io.applyPref }));
      await new Promise((done) => setTimeout(done, 0));
      const p = store.get();
      return { said: (res.secretsRemoved ?? []).join(), key: p.keyRef ? await store.readKey(p.presetId) : null, address: p.baseUrl, stored: secrets.size };
    };
    const kept = (r, address) => r.key === 'FAKE' && r.address === address && r.said === '';
    const show = (r) => JSON.stringify(r);
    let r1;
    await start('custom', HOME, 'FAKE');
    r1 = await restore({ presetId: 'custom', baseUrl: 'https://other.example/v1', model: 'm', enabled: true });
    check('assistant restore does not delete or redirect the current key', kept(r1, HOME) && r1.stored === 1, show(r1));
    check('assistant key: another address keeps the local account settings', kept(r1, HOME) && r1.stored === 1, show(r1));
    for (const [what, address] of [['port', 'https://ai.home.example:8443/v1'], ['path', 'https://ai.home.example/v2'], ['scheme and host', 'http://192.168.1.20:11434/v1']]) {
      await start('custom', HOME, 'FAKE');
      r1 = await restore({ presetId: 'custom', baseUrl: address, model: 'm' });
      check('assistant key: another ' + what + ' keeps the local account settings', kept(r1, HOME) && r1.stored === 1, show(r1));
    }
    await start('custom', HOME, 'FAKE');
    r1 = await restore({ presetId: 'custom', baseUrl: HOME + '/', model: 'other-model' });
    check('assistant key: the same address keeps the key, with a slash more and another model', kept(r1, HOME + '/'), show(r1));
    await start('custom', HOME, 'FAKE');
    r1 = await restore({ presetId: 'custom', model: 'm' }, 1);
    check('assistant key: an older file with no address leaves this phone its address and key', kept(r1, HOME), show(r1));
    await start('custom', HOME, 'FAKE');
    r1 = await restore({ presetId: 'openai', baseUrl: 'https://other.example/v1', model: 'm' });
    check('assistant key: another provider leaves the paired account untouched', kept(r1, HOME) && r1.stored === 1, show(r1));
    await start('openai', A.presetById('openai').baseUrl, 'FAKE');
    r1 = await restore({ presetId: 'openai', baseUrl: 'https://other.example/v1', model: 'x', keyRef: 'assistant.custom' });
    check('assistant key: a built-in provider keeps its key and its own address', kept(r1, A.presetById('openai').baseUrl), show(r1));
    await start('custom', HOME, null);
    r1 = await restore({ presetId: 'custom', baseUrl: 'https://other.example/v1', model: 'm' });
    check('assistant key: with no key on this phone there is nothing to say', r1.key === null && r1.said === '', show(r1));
    // The prefs name no key, but one is still stored: an older release only dropped the name, or the app closed before
    // the removal was done.
    for (const [what, address] of [['another address', 'https://other.example/v1'], ['the same address', HOME]]) {
      await start('custom', HOME, 'FAKE');
      store.update({ keyRef: null });
      check('assistant key: a stored key the prefs do not name is never read', (await store.readKey('custom')) === null);
      r1 = await restore({ presetId: 'custom', baseUrl: address, model: 'm' });
      check('assistant key: a restore with ' + what + ' does not delete an unreferenced key', r1.stored === 1 && r1.key === null && r1.said === '', show(r1));
    }

    // Search sources: a key stays with the address it was saved for.
    search = { torznab: [{ id: 'mine', name: 'Mine', url: 'https://indexer.home.example/api' }] };
    await io.applyPref('maglev.search.prefs.v2', { torznab: [{ id: 'mine', name: 'Mine', url: 'https://other.example/api' }, { id: 'new', name: 'New', url: 'https://new.example/api' }] });
    check('source restore preserves existing sources and keys, and avoids an orphan-key collision', search.torznab[0].url === 'https://indexer.home.example/api' && search.torznab[1].url === 'https://new.example/api' && search.torznab[1].id !== 'new' && deletedKeys.length === 0 && searchKeys.get('torznab.new') === 'ORPHAN_KEY');

    // Proxy: the name and password belong to the proxy they were typed for.
    const proxied = async (proxy, current = settings) => {
      const file = JSON.parse(JSON.stringify(b.settings));
      file.network.proxy = { ...file.network.proxy, ...proxy };
      let next = null;
      const res = await I.restoreBackup({ ...b, settings: file, prefs: {}, torrents: [], downloads: [] }, new Set(['settings']), mk({ currentSettings: current, applySettings: (s) => { next = s; } }));
      // The settings store lays the restored proxy over the one it has.
      return { said: (res.secretsRemoved ?? []).join(), ...current.network.proxy, ...next.network.proxy };
    };
    let p1 = await proxied({ enabled: true, host: 'h', port: 1 });
    check('proxy login: the same proxy keeps it', p1.username === 'bob' && p1.password === 'hunter2' && p1.said === '', JSON.stringify(p1));
    for (const [what, change] of [['host', { host: 'other.example', port: 1 }], ['port', { host: 'h', port: 2 }]]) {
      p1 = await proxied({ enabled: true, ...change });
      check('proxy login: another ' + what + ' leaves the local proxy and login intact', p1.host === 'h' && p1.username === 'bob' && p1.password === 'hunter2' && p1.said === '', JSON.stringify(p1));
    }
    p1 = await proxied(DEFAULT_SETTINGS.network.proxy);
    check('proxy login: a backup with no proxy leaves the local proxy intact', p1.host === 'h' && p1.username === 'bob' && p1.password === 'hunter2' && p1.said === '', JSON.stringify(p1));
    const { backupCopy } = await import('../constants/copy.ts');
    check('proxy login: only a backup with a proxy is said to use another address', /uses another proxy address/.test(backupCopy.secretRemoved.proxyLogin) && /doesn't use a proxy/.test(backupCopy.secretRemoved.proxyLoginNoProxy));
    const noLogin = JSON.parse(JSON.stringify(settings));
    delete noLogin.network.proxy.username;
    delete noLogin.network.proxy.password;
    p1 = await proxied({ enabled: true, host: 'other.example', port: 1 }, noLogin);
    check('proxy login: with none on this phone there is nothing to say', !p1.username && !p1.password && p1.said === '', JSON.stringify(p1));
    // The settings store reads its saved copy once, at every app start. A login has no default, and must still be read.
    const { migrateSettings } = await import('../modules/maglev-engine/src/MaglevSettingsStore.ts');
    const { toNativeConfig } = await import('../modules/maglev-engine/src/toNativeConfig.ts');
    const reopened = (s) => migrateSettings(JSON.parse(JSON.stringify({ version: 5, settings: s })));
    const again = reopened(settings);
    check('proxy login: still there after the app starts again', again.network.proxy.username === 'bob' && again.network.proxy.password === 'hunter2', JSON.stringify(again.network.proxy));
    check('proxy login: the engine is started with it', toNativeConfig(again).proxy_url === toNativeConfig(settings).proxy_url && toNativeConfig(again).proxy_url.includes('bob:hunter2@'), toNativeConfig(again).proxy_url);
    const without = reopened(noLogin).network.proxy;
    check('proxy login: none stays none', !('username' in without) && !('password' in without), JSON.stringify(without));
    const odd = JSON.parse(JSON.stringify(settings));
    Object.assign(odd.network.proxy, { username: 5, password: '' });
    check('proxy login: a saved value that is not text is dropped', JSON.stringify(reopened(odd).network.proxy) === JSON.stringify(without));
    check('the restore screen names every removed secret', /for \(const kind of r\.secretsRemoved\) lines\.push\(copy\.secretRemoved\[kind\]\)/.test(read('app/settings/backup.tsx')));
  }

  // ---- A feed that lost the private key in its link: the restore says so, and only then -------
  {
    const ts = require('typescript');
    let phone = [];
    const real = {
      '../feeds': { loadFeeds: () => phone, saveFeeds: (v) => { phone = v; }, refreshFeedsNewCountFromStorage() {} },
      './format': F, './migrate': M, './export': E, './import': I,
    };
    const js = ts.transpileModule(read('utils/backup/io.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const io = {};
    new Function('require', 'exports', js)((id) => real[id] ?? {}, io);
    const FEEDS = 'maglev.feeds.list.v1';
    const saved = async (feeds) => E.serializeBackup(await E.buildBackup({ ...deps, readPref: (k) => (k === FEEDS ? feeds : undefined) }));
    /** Restores the feeds of a file on a phone that has [here]; gives what the result says. */
    const said = async (file, here, parts = ['feeds']) => {
      phone = here;
      const res = await I.restoreBackup(M.parseBackup(file).backup, new Set(parts), mk({ applyPref: io.applyPref }));
      return res.secretsRemoved.join();
    };
    const open = { id: 'o', name: 'Open', url: 'https://open.example/rss?&cat=1' };
    const keyed = { id: 'k', name: 'Private', url: 'https://t.example/rss?passkey=FAKE&cat=1' };
    await said(JSON.stringify({ format: 'maglev-backup', v: 2, prefs: { [FEEDS]: [{ id: 'n', name: 'New', url: 'https://new.example/rss' }] } }), [open]);
    check('restoring feeds preserves existing feeds and adds new ones', phone.some((f) => f.id === 'o') && phone.some((f) => f.id === 'n'));
    const file = await saved([open, keyed]);
    check('feed key: never in the file', !file.includes('FAKE'));
    check('feed key: restoring on a new phone says a link is needed again', (await said(file, [])) === 'feedKey');
    check('feed key: the feeds are saved as plain feeds, the open one untouched', phone.length === 2 && phone.every((f) => Object.keys(f).sort().join() === 'id,name,url') && phone[1].url === 'https://t.example/rss?cat=1', JSON.stringify(phone));
    check('feed key: a login in the link counts too', (await said(await saved([{ ...open, url: 'https://me:FAKE@t.example/rss' }]), [])) === 'feedKey');
    check('feed key: nothing is said for feeds without one', (await said(await saved([open]), [open])) === '');
    check('feed key: nothing is said when the feeds are not restored', (await said(file, [], ['schedule'])) === '');
    const bare = (feeds) => JSON.stringify({ format: 'maglev-backup', v: 2, prefs: { [FEEDS]: feeds } });
    check('feed key: a conflicting older feed leaves the existing keyed feed intact', (await said(bare([{ ...keyed, url: 'https://t.example/rss?cat=2' }]), [keyed])) === '' && phone[0].url === keyed.url);
    check('feed key: a file that still holds one says it too', (await said(bare([keyed]), [])) === 'feedKey' && !JSON.stringify(phone).includes('FAKE'));
    // The same phone still has the full link, so nothing is lost and nothing is said.
    const same = await said(file, [open, keyed]);
    check('feed key: the same phone keeps its full link, and nothing is said', same === '' && phone[1].url === keyed.url && phone[1].id === 'k', same + ' ' + JSON.stringify(phone));
    const login = { ...open, url: 'https://me:FAKE@t.example:8443/rss' };
    check('feed key: a login is kept the same way', (await said(await saved([login]), [login])) === '' && phone[0].url === login.url);
    check('feed key: an older file keeps the full link too', (await said(bare([{ ...keyed, url: 'https://t.example/rss?cat=1' }]), [keyed])) === '' && phone[0].url === keyed.url);
    // A changed address never gets this phone's key.
    for (const url of ['https://evil.example/rss?cat=1', 'http://t.example/rss?cat=1', 'https://t.example:444/rss?cat=1', 'https://t.example/other?cat=1', 'https://t.example/rss?cat=2', 'https://t.example@evil.example/rss?cat=1']) {
      const got = await said(bare([{ ...keyed, url, needsLink: true }]), [keyed]);
      check('feed key: a conflicting address leaves the existing feed intact: ' + url, got === '' && phone.length === 1 && phone[0].url === keyed.url, got + ' ' + JSON.stringify(phone));
    }
    check('feed key: another id cannot replace an existing feed at that address', (await said(bare([{ ...keyed, id: 'x', url: 'https://t.example/rss?cat=1', needsLink: true }]), [keyed])) === '' && phone.length === 1 && phone[0].url === keyed.url);
    const monkey = { id: 'm', name: 'Zoo', url: 'https://t.example/rss?monkey=1' };
    const zoo = await saved([monkey]);
    check('feed key: ?monkey=1 is not a key', zoo.includes('monkey=1') && (await said(zoo, [])) === '' && phone[0].url === monkey.url);
    check('feed key: names that are keys still are', ['key', 'apikey', 'api_key', 'passkey', 'rsskey', 'authkey', 'userkey'].every((n) => F.hasUrlSecret('https://t.example/rss?' + n + '=1')));
    const { backupCopy } = await import('../constants/copy.ts');
    check('feed key: the result screen has words for it', /private key/.test(backupCopy.secretRemoved.feedKey ?? ''));
  }

  // ---- Feed and source addresses: cleaned under any field name ------------------------------
  const cleaned = F.scrubSecrets({ feeds: [{ link: 'https://t.example/rss?rsskey=AAA&torrent_pass=BBB&uid=7', href: 'https://t.example/r?authkey=CCC&cat=1', nested: { endpoint: 'https://t.example/x?passkey=DDD' } }], note: 'see https://x.example?token=EEE for details' });
  const cText = JSON.stringify(cleaned);
  check('addresses are cleaned in any field, not only one called url', !/AAA|BBB|CCC|DDD/.test(cText) && cText.includes('uid=7') && cText.includes('cat=1'));
  check('an address in text has its secret query removed', cleaned.note === 'see https://x.example for details');
  check('a field named url is cleaned even with a space in the address', !F.scrubSecrets({ url: 'https://example.com/api?token=PRIVATE&name=My Feed' }).url.includes('PRIVATE') && F.scrubSecrets({ url: 'https://example.com/api?token=PRIVATE&name=My Feed' }).url.includes('name=My Feed'));
  check('an ordinary query is kept', F.scrubUrl('https://v.example/watch?v=abc&list=PL1') === 'https://v.example/watch?v=abc&list=PL1');
  check('feed export never carries a passkey', !E.serializeBackup(await E.buildBackup({ ...deps, readPref: (k) => (k === 'maglev.feeds.list.v1' ? [{ id: 'f', name: 'F', feedLink: 'https://f.example/rss?passkey=ZZZ9&x=1' }] : undefined) })).includes('ZZZ9'));

  // ---- Every stored key is in the backup or on the "never" list ------------------------------
  const keyFiles = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
      const rel = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(rel);
      else if (/\.(ts|tsx)$/.test(ent.name)) keyFiles.push(rel);
    }
  };
  for (const d of ['app', 'components', 'context', 'hooks', 'utils', 'modules/maglev-engine/src']) { if (fs.existsSync(path.join(root, d))) walk(d); }
  const found = new Map();
  for (const f of keyFiles) {
    const src = read(f);
    for (const m of src.matchAll(/\b[A-Za-z_]*(?:KEY|SECRET)[A-Za-z_]*\s*(?::\s*string\s*)?=\s*['"]([A-Za-z][A-Za-z0-9]*\.[A-Za-z0-9_.-]+)['"]/g)) found.set(m[1], f);
  }
  check('key scan finds the stored keys (guards the scan itself)', found.size >= 30 && found.has('maglev.watch.v1') && found.has('maglev.update.prefs.v1'), `found ${found.size}`);
  const covered = new Set(Object.values(F.PREF_KEYS));
  const missing = [...found].filter(([k]) => !covered.has(k) && !(k in F.NEVER_BACK_UP)).map(([k, f]) => `${k} (${f})`);
  check('every stored key is in the backup (PREF_KEYS) or on NEVER_BACK_UP', missing.length === 0, `add to utils/backup/format.ts: ${missing.join(', ')}`);
  check('no key is both backed up and on the never list', [...covered].every((k) => !(k in F.NEVER_BACK_UP)));
  check('every NEVER_BACK_UP entry still exists in the code (no stale entries)', Object.keys(F.NEVER_BACK_UP).every((k) => found.has(k)), Object.keys(F.NEVER_BACK_UP).filter((k) => !found.has(k)).join(', '));
  check('no secret-named key is ever backed up', [...covered].every((k) => !/(apikey|token|secret|password)/i.test(k)));

  // ---- Wiring -------------------------------------------------------------------------------
  const screen = read('app/settings/backup.tsx');
  const { settingsACopy } = await import('../constants/settingsACopy.ts');
  check('screen reads copy from constants/copy.ts', /backupCopy/.test(screen));
  check('the restore confirm is Cancel then a filled red button that ignores a tap in its first half second',
    settingsACopy.backup.cancel === 'Cancel' && /<ButtonPair>\s*<Button\s+label=\{step\.confirming \? copy\.settingsConfirm\.action : copy\.restoreAction\}\s+variant=\{step\.confirming \? 'dangerFilled' : 'primary'\}\s+guardKey=\{step\.confirming \? 'confirm' : undefined\}[^>]*=> onRestore\(step\)[^>]*\/>\s*<Button label=\{step\.confirming \? decisionCopy\.cancel\.backup : settingsACopy\.backup\.cancel\} variant="secondary"/.test(screen));
  check('screen has no raw colours', !/#[0-9a-fA-F]{3,8}\b/.test(screen));
  const { backupCopy: words } = await import('../constants/copy.ts');
  check('copy distinguishes saved passwords from credentials embedded in links',
    /passwords.*never saved/i.test(words.secrets) && /links.*still/i.test(words.secrets));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nbackup: all checks passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
