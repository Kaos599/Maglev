#!/usr/bin/env node
// Engine context split: a telemetry tick must not re-render the whole app, and fonts are embedded at
// build time (expo-font config plugin) so first paint does not wait on useFonts.
// Source-level checks first, then real screens drawn under the real provider while the engine sends its list.

const fs = require('fs');
const path = require('path');
const { createApp } = require('./lib/render-screen');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

const ctx = read('context/EngineContext.tsx');
const layout = read('app/_layout.tsx');
const noticeHost = read('components/ui/NoticeHost.tsx');
const newsSync = read('components/NewsSync.tsx');

// ---- provider values are memoized, never inline
check('no inline value={{ in EngineContext.tsx', !/value=\{\{/.test(ctx));
const providers = [...ctx.matchAll(/<(\w+)\.Provider value=\{(\w+)\}/g)];
check('at least 5 narrow providers', providers.length >= 5, String(providers.length));
for (const [, , v] of providers) {
  check(`provider value "${v}" is built with useMemo`, new RegExp(`const ${v}\\s*=\\s*useMemo`).test(ctx));
}

// ---- dead filter state is gone
check('activeFilter removed', !/activeFilter/.test(ctx));
check('setActiveFilter removed', !/setActiveFilter/.test(ctx));
check('filteredTorrents removed', !/filteredTorrents/.test(ctx));

// ---- detail refresh goes through an external store
check('detail store uses useSyncExternalStore', /useSyncExternalStore\(/.test(ctx));
check('no setDetailVersion state in the provider', !/setDetailVersion/.test(ctx));
check('useDetailVersion hook exported', /export function useDetailVersion/.test(ctx));

// ---- narrow hooks and the composed one
for (const h of ['useMaglevEngine', 'useEngineActions', 'useEngineStatus', 'useEngineTelemetry', 'useEngineNotice', 'useEngineLastCompleted']) {
  check(`${h} exported`, new RegExp(`export function ${h}\\b`).test(ctx));
}

// ---- screens that need one fact about the rows do not redraw on every tick
const search = read('app/(tabs)/search.tsx');
const feeds = read('app/(tabs)/feeds.tsx');
for (const [name, src] of [['Search', search], ['Feeds', feeds]]) {
  check(`${name} does not read the live rows itself`, !/useMaglevEngine|useEngineTelemetry\b/.test(src));
  check(`${name} marks added rows from the torrent ids`, /const inList = useTorrentIds\(\)/.test(src));
}
check('Search asks the network rule as one yes or no', /useEngineFact\(\s*useCallback\([\s\S]{0,120}prefetchAllowed\(/.test(search));
// A hidden Feeds tab is unsubscribed (React Activity) and React does not compare again when it subscribes on return.
check('a returning subscriber is told to look at once', /listeners\.add\(fn\);\s*(?:\/\/[^\n]*\s*)*fn\(\);/.test(ctx));
check('inactive facts unsubscribe from the live telemetry store',
  /useSyncExternalStore\(active \? telemetryStore.subscribe : [a-zA-Z]+, get, get\)/.test(ctx));
check('the fact store follows the same value the context gives', /telemetryStore\.publish\(telemetryValue\), \[telemetryValue\]/.test(ctx));

// ---- a caller that is not showing the rows is not redrawn by them
const whileHook = /export function useEngineTelemetryWhile\(active: boolean\)[\s\S]*?\n\}/.exec(ctx)?.[0] ?? '';
check('rows are read from the context only while asked for', /if \(active \|\| !held\.current\) held\.current = use\(EngineTelemetryContext\)/.test(whileHook) && !/useContext|useRequired/.test(whileHook));
const transfers = read('app/(tabs)/index.tsx');
check('Transfers passes stable bulk action IDs regardless of translation',
  /onPause=\{\(\) => void bulk\('pause', pauseTorrent, pauseDownload/.test(transfers) &&
  /void bulk\('resume', resumeTorrent, resumeDownload/.test(transfers));
check('Transfers behind another tab or screen does not redraw on a tick', /useEngineTelemetryWhile\(focused\)/.test(transfers) && !/useEngineTelemetry\(\)|useMaglevEngine/.test(transfers));

// ---- actions context holds only stable functions: no state in its useMemo deps
const am = /const actions\s*=\s*useMemo(?:<[^>]*>)?\(\s*\(\)\s*=>\s*\(\{[\s\S]*?\}\),\s*\[([\s\S]*?)\]\s*\)/.exec(ctx);
check('actions value is a useMemo', !!am);
if (am) {
  const deps = am[1].split(',').map((s) => s.trim()).filter(Boolean);
  const stateNames = /^(telemetry|downloads|notice|engineStatus|defaultStoragePath|storageStatus|lastCompleted|networkOnline|onMeteredNetwork|clipboardMagnet|listsLive)$/;
  check('actions deps are only functions (no state values)', deps.every((d) => !stateNames.test(d)), deps.join(','));
}

// ---- root layout and hosts use the narrowest hook
check('_layout.tsx does not call useMaglevEngine', !/useMaglevEngine/.test(layout));
check('_layout.tsx reads useEngineStatus', /useEngineStatus\(\)/.test(layout));
check('Stack screenOptions is not inline', !/screenOptions=\{\{/.test(layout));
check('NoticeHost uses useEngineNotice', /useEngineNotice\(\)/.test(noticeHost) && !/useMaglevEngine/.test(noticeHost));
check('Reminder sync does not subscribe to telemetry or count completions', !/useEngine|useMaglevEngine/.test(newsSync) && /newsReady/.test(newsSync));

// ---- fonts embedded at build time
const app = JSON.parse(read('app.json')).expo;
const entry = (app.plugins || []).find((p) => Array.isArray(p) && p[0] === 'expo-font');
check('app.json registers the expo-font plugin with options', !!entry && typeof entry[1] === 'object');
const fonts = (entry && entry[1].android && entry[1].android.fonts) || [];
const names = (() => {
  const src = read('constants/fontStyles.ts');
  const m = /FONT_NAMES\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(src);
  return Object.fromEntries([...m[1].matchAll(/(\w+):\s*'([^']+)'/g)].map((x) => [x[1], x[2]]));
})();
// Seven faces for the font styles, plus Inter ExtraBold for the year share card's big number.
check('FONT_NAMES parsed', Object.keys(names).length === 8, String(Object.keys(names).length));
for (const [key, family] of Object.entries(names)) {
  const f = fonts.find((x) => x && x.fontFamily === family);
  check(`font family ${family} (${key}) is embedded`, !!f);
  const p = f && (f.path || (f.fontDefinitions[0] && f.fontDefinitions[0].path));
  check(`${family}: font file exists`, !!p && fs.existsSync(path.join(root, p)), String(p));
  check(`${family}: full file from @expo-google-fonts, not a subset`, !!p && /@expo-google-fonts\//.test(p));
}
check('_layout no longer gates first paint on useFonts', !/useFonts/.test(layout));

// ---- the add screens and Free up space, drawn for real: a tick that changes nothing they show must not draw them,
// and one that does must show at once
const GB = 1024 ** 3;
const PHONE = '/storage/emulated/0/Download/Maglev';
const hash = (c) => c.repeat(40);
const torrent = (id, more = {}) => ({
  id, name: `Torrent ${id[0]}`, state: 'DOWNLOADING', pausedBy: null, finished: false, totalSizeBytes: 5 * GB, includedBytes: 5 * GB,
  downloadedBytes: 0, progressBytes: 0, downloadSpeedBytes: 1000, uploadSpeedBytes: 0, outputFolder: PHONE, ...more,
});
const link = (id, more = {}) => ({
  id, transferInstance: `instance-${id}`, name: `${id}.zip`, state: 'downloading', pausedBy: null, url: `https://files.test/${id}.zip`, urlDisplay: `https://files.test/${id}.zip`, pageUrl: null,
  size: 5 * GB, downloaded: 0, speedBps: 1000, folder: PHONE, error: null, ...more,
});
const space = (more = {}) => async () => ({ ok: true, path: PHONE, freeBytes: 50 * GB, totalBytes: 100 * GB, ...more });
/** Five seconds of one torrent and one link download moving. Returns how many times `name` was drawn meanwhile. */
async function drawnWhileDownloading(app, name = 'Screen') {
  const before = app.draws[name] ?? 0;
  const start = { ...app.rows };
  for (let i = 1; i <= 5; i++) {
    await app.tick({
      torrents: start.torrents.map((t) => (t.finished ? t : { ...t, downloadedBytes: t.downloadedBytes + i * 1e6, progressBytes: i * 1e6, downloadSpeedBytes: 1000 + i })),
      downloads: start.downloads.map((d) => (d.state === 'downloading' ? { ...d, downloaded: d.downloaded + i * 1e6, speedBps: 1000 + i } : d)),
    });
  }
  return (app.draws[name] ?? 0) - before;
}
const filmJson = (url, bytes) => JSON.stringify({
  title: 'A film', id: '1', duration: 6000, webpage_url: url,
  formats: [{ format_id: 'm', url: 'https://v.test/ok.mp4', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'mp4a.40.2', height: 1080, filesize: bytes, protocol: 'https' }],
});
const checkbox = () => {
  const drawn = [];
  return { drawn, stub: { 'components/detail/Checkbox': { Checkbox: (p) => { drawn.push(p.accessibilityLabel); return null; } } } };
};
const SCREENS = {
  'ProgressBar': async () => {
    const app = createApp();
    const { ProgressBar } = app.use('components/ui/ProgressBar');
    const bar = (progress, resetKey) =>
      app.React.createElement(ProgressBar, { progress, resetKey, testID: 'test-progress' });
    const track = () => app.find('View', p => p.testID === 'test-progress');
    await app.mount(bar(0.25, 'one'));
    await app.run(() => track().onLayout({ nativeEvent: { layout: { width: 160 } } }));
    const before = app.draws.View;
    await app.show(bar(0.25, 'one'));
    check('an unchanged progress bar does not draw on a card update', app.draws.View === before);
    await app.show(bar(0.75, 'one'));
    check('actual progress changes still update the bar', track().accessibilityValue.now === 75);
    const updated = app.draws.View;
    await app.show(bar(0.75, 'two'));
    check('changing the transfer identity still redraws the bar', app.draws.View > updated);
    await app.unmount();
  },
  'app/settings/debrid': async () => {
    const app = createApp({
      engine: { debridJobAction: async () => ({ ok: true }) },
      sheets: ['DebridAccountSheet'],
    });
    const warning = service => app.find('Banner', p => p.title?.includes(`may still be on ${service}`));
    const cancelled = (id, service = 'torbox') => ({
      id, service, phase: 'cancelled', privateDiscovery: true, stillOnService: true, files: [],
    });
    await app.mount(app.React.createElement(app.use('app/settings/debrid').default));
    await app.tick({ downloads: [link('one')], debridJobs: [cancelled('one'), cancelled('two')] });
    check('Debrid settings warns about cancelled private copies on the service',
      !!warning('TorBox') && !warning('Real-Debrid'));
    const before = app.draws.Banner;
    await app.tick({ debridJobs: [cancelled('one'), cancelled('two'), { ...cancelled('public'), privateDiscovery: false }] });
    check('Debrid warnings stay stable when irrelevant jobs arrive', app.draws.Banner === before);
    check('Debrid warnings do not draw on ordinary transfer ticks', await drawnWhileDownloading(app, 'Banner') === 0);
    await app.tick({ debridJobs: [cancelled('new-2'), cancelled('rd', 'realdebrid'), cancelled('new-1')] });
    check('Debrid settings groups pending copies by service', !!warning('Real-Debrid'));
    await app.run(() => warning('TorBox').onDismiss());
    check('dismissing a warning forgets current copies on that service in order',
      JSON.stringify(app.calls.filter(([call]) => call === 'debridJobAction')) === '[["debridJobAction","new-2","forget"],["debridJobAction","new-1","forget"]]');
    await app.tick({ debridJobs: [] });
    check('the warning goes away when the copies are no longer listed', !warning('TorBox'));
    await app.unmount();
  },
  'app/download/[id]': async () => {
    const app = createApp({ params: { id: 'one' }, sheets: ['SubtitleSheet', 'DownloadLimitSheet', 'DeleteSheet'] });
    app.rows.downloads = [link('one')];
    await app.mount(app.React.createElement(app.use('app/download/[id]').default));
    const name = () => app.find('LongName', p => p.testID === 'detail-name')?.name;
    check('Download details open for the selected download', name() === 'one.zip');
    await app.setFront(false);
    check('the covered download detail does not draw on live telemetry', await drawnWhileDownloading(app) === 0);
    await app.tick({ downloads: [link('one', { name: 'Fresh.zip' })] });
    check('the covered download detail retains the last visible snapshot', name() === 'one.zip');
    await app.setFront(true);
    check('the download detail catches up when it returns to the front', name() === 'Fresh.zip');
    await app.unmount();
  },
  'app/torrent/[id] sheet handoffs': async () => {
    const id = hash('a');
    const snap = torrent(id, { eta: -1, progress: 0, savePath: PHONE, trackers: [] });
    const waiting = [];
    const app = createApp({
      params: { id },
      engine: { getDetail: async () => ({ ok: true, snapshot: snap, files: [], trackers: [], peers: [] }) },
      sheets: ['SpeedLimitSheet', 'DeleteSheet', 'MoveSheet', 'SubtitleSheet', 'MultiSubtitleSheet'],
      stubs: {
        'components/browser/FloatingSheet': { afterSheetCloses: open => waiting.push(open) },
        'components/detail/TorrentMoreSheet': {
          TorrentMoreSheet: props => app.React.createElement(app.primitive('TorrentMoreSheet'), props),
          FixProblemsSheet: () => null,
        },
      },
    });
    app.rows.torrents = [snap];
    await app.mount(app.React.createElement(app.use('app/torrent/[id]').default));
    const more = () => app.find('TorrentMoreSheet');
    const openLimit = () => app.run(() => more().onSpeedLimit());
    const speed = () => app.find('SpeedLimitSheet');
    await openLimit();
    check('a torrent follow-up waits for its opening sheet to close', waiting.length === 1 && !speed().visible);
    await app.setFront(false);
    await app.run(() => waiting.shift()());
    check('covering torrent detail cancels its pending follow-up', !speed().visible);
    await app.setFront(true);
    await openLimit();
    await app.run(() => waiting.shift()());
    check('the torrent follow-up opens after the delay while detail remains in front', speed().visible);
    await app.unmount();
  },
  'app/free-space': async () => {
    const app = createApp({ engine: { getFreeSpace: space() }, sheets: ['DeleteSheet'] });
    Object.assign(app.rows, { torrents: [torrent(hash('a')), torrent(hash('b'), { state: 'SEEDING', finished: true, downloadedBytes: 5 * GB })], downloads: [link('one')] });
    await app.mount(app.React.createElement(app.use('app/free-space').default));
    check('Free up space lists what is finished', /Torrent b/.test(app.text) && !/Torrent a|one\.zip/.test(app.text));
    const n = await drawnWhileDownloading(app);
    check('Free up space: 0 draws in 5 s of downloading', n === 0, String(n));
    const reads = () => app.calls.filter(([c]) => c === 'getFreeSpace').length;
    const read = reads();
    await app.tick({ downloads: [link('one', { state: 'finished', downloaded: 5 * GB })] });
    check('a download that finishes while it is open appears, and the space is read again', /one\.zip/.test(app.text) && reads() === read + 1);
    const row = app.find('SelectionRow', (p) => p.title === 'one.zip');
    await app.run(() => row.onChange(true));
    await app.tick({ torrents: [torrent(hash('a'))] });
    check('one removed meanwhile goes', !/Torrent b/.test(app.text));
    await app.run(() => app.find('IconButton', (p) => /one\.zip/.test(p.accessibilityLabel)).onPress());
    await app.run(() => app.all('Button').find((p) => p.variant === 'dangerFilled').onPress());
    await app.tick({ downloads: [link('one', { name: 'Replacement.zip', state: 'finished', transferInstance: 'replacement' })] });
    await app.run(() => app.find('DeleteSheet')?.onConfirm(true));
    check('a frozen Free up space dialog rejects a replacement with the same ID',
      app.calls.every(([call]) => !/^(remove|delete)/.test(call)) && /Replacement\.zip/.test(app.text));
    await app.tick({ downloads: [link('one', { state: 'finished', downloaded: 5 * GB })] });
    await app.run(() => app.find('IconButton', (p) => /one\.zip/.test(p.accessibilityLabel)).onPress());
    await app.run(() => app.find('DeleteSheet')?.onConfirm(true));
    check('removing one removes that download with its file', JSON.stringify(app.calls.filter(([c]) => /^(remove|delete)/.test(c))) === '[["removeDownload","one",true,"instance-one"]]');
  },
  'localized download and bulk action wording': async () => {
    const catalog = {
      'engineActions.download.pause': 'Pause unavailable.',
      'engineActions.download.resume': 'Resume unavailable.',
      'engineActions.download.retry': 'Retry unavailable.',
      'engineActions.download.setLimits': 'Speed limit unavailable.',
      'engineActions.torrent.pauseUnnamed': 'Could not pause the missing torrent.',
      'engineActions.torrent.resumeUnnamed': 'Could not resume the missing torrent.',
      'engineActions.bulk.pause.partial': 'Pause: {{failed}} failed, {{done}} done.',
      'engineActions.bulk.resume.none': 'Resume: {{failed}} failed.',
      'engineActions.bulk.delete.partial': 'Delete: {{failed}} failed, {{done}} done.',
      'engineActions.bulk.remove.none': 'Remove: {{failed}} failed.',
      'engineActions.bulk.remove.partial': 'Remove: {{failed}} failed, {{done}} done.',
      'messageBar.undo': 'Reverse action',
    };
    let result = { ok: false };
    const reply = async () => result;
    const app = createApp({
      stubs: { './catalogs.ts': { ...require('../utils/i18n/catalogs.ts'), catalogFor: () => catalog } },
      engine: { pauseDownload: reply, resumeDownload: reply, retryDownload: reply, setDownloadLimits: reply, pause: reply, resume: reply },
    });
    const ctx = app.use('context/EngineContext');
    const { bulkSummary } = app.use('utils/bulkSummary');
    const { removalSummary } = app.use('utils/transferRemoval');
    let actions;
    let notice;
    const readActions = () => {
      actions = ctx.useEngineActions();
      notice = ctx.useEngineNotice().notice;
      return null;
    };
    await app.mount(app.React.createElement(readActions));
    for (const [name, expected, extra] of [
      ['pauseDownload', 'Pause unavailable.'],
      ['resumeDownload', 'Resume unavailable.'],
      ['retryDownload', 'Retry unavailable.'],
      ['setDownloadLimits', 'Speed limit unavailable.', 2048],
      ['pauseTorrent', 'Could not pause the missing torrent.'],
      ['resumeTorrent', 'Could not resume the missing torrent.'],
    ]) {
      await app.run(() => actions[name]('one', extra));
      check(`${name} selects its complete localized fallback`, notice?.message === expected, notice?.message);
      await app.run(() => actions.dismissNotice(notice?.id));
    }
    check('speed limit forwards the same ID and limit', app.calls.some((c) =>
      c[0] === 'setDownloadLimits' && c[1] === 'one' && c[2]?.downLimitBps === 2048));
    result = { ok: false, debugMessage: 'Engine reason.' };
    await app.run(() => actions.pauseDownload('one'));
    check('download failures keep an engine reason when supplied', notice?.message === 'Engine reason.', notice?.message);
    await app.run(() => actions.dismissNotice(notice?.id));
    result = { ok: true, held: true };
    await app.run(() => actions.resumeDownload('one'));
    check('held resume keeps its storage notice', notice?.message === 'Not enough space to resume. Free up space.', notice?.message);
    await app.run(() => actions.retryDownload('one'));
    check('held retry keeps its distinct storage notice', notice?.message === 'Not enough space to retry. Free up space.', notice?.message);

    check('bulk actions select complete localized sentences',
      bulkSummary('pause', [true, true, false]) === 'Pause: 1 failed, 2 done.' &&
      bulkSummary('resume', [false, false]) === 'Resume: 2 failed.' &&
      bulkSummary('delete', [true, false, false]) === 'Delete: 2 failed, 1 done.');
    check('retirement failures also use complete localized removal sentences',
      removalSummary(['removed', 'failed']) === 'Remove: 1 failed, 1 done.' &&
      removalSummary(['failed']) === 'Remove: 1 failed.');
    await app.run(() => actions.dismissNotice(notice?.id));
    const current = { ...link('one'), kind: 'download' };
    const stale = { ...current, transferInstance: 'stale' };
    await app.tick({ downloads: [current] });
    await app.run(() => actions.removeTransfers([stale]));
    check('stale bulk removal uses the localized complete failure message', notice?.message === 'Remove: 1 failed.', notice?.message);
    await app.run(() => actions.dismissNotice(notice?.id));
    await app.run(() => actions.removeTransfers([current, stale]));
    check('partly removed transfers show the full localized summary and Undo label',
      notice?.message === 'Remove: 1 failed, 1 done.' && notice?.actionLabel === 'Reverse action', notice?.message);
    await app.run(() => notice?.onAction?.());
    await app.unmount();
  },
  'removal before a language reload': async () => {
    const app = createApp({ engine: { removeDownload: async () => ({ ok: true }) } });
    const ctx = app.use('context/EngineContext');
    let actions;
    const ReadActions = () => {
      actions = ctx.useEngineActions();
      return null;
    };
    const row = { ...link('leaving'), kind: 'download' };
    await app.mount(app.React.createElement(ReadActions));
    await app.tick({ downloads: [row] });
    await app.run(() => actions.removeTransfers([row]));
    const removals = () => app.calls.filter(([call]) => call === 'removeDownload').length;
    const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
    const save = (appLanguage) => settingsStore.updateSettings((prev) => ({ appearance: { ...prev.appearance, appLanguage } }));
    const waiting = removals();
    await app.run(() => app.use('utils/i18n/switchLanguage').chooseLanguage('es', save));
    check('a removal in its Undo window is done before the screens reload in another language', waiting === 0 && removals() === 1);
    await app.unmount();
  },
  'removal identity': async () => {
    let actions;
    let notice;
    let visible;
    let result = { ok: true };
    let duplicate = true;
    const app = createApp({ engine: {
      removeDownload: async () => result,
      addDownload: async () => duplicate ? { ok: false, code: 'DUPLICATE', id: 'same' } : { ok: true, id: 'same' },
    } });
    const ctx = app.use('context/EngineContext');
    const ReadActions = () => {
      actions = ctx.useEngineActions();
      notice = ctx.useEngineNotice().notice;
      visible = ctx.useEngineTelemetry().downloads;
      return null;
    };
    const original = { ...link('same'), kind: 'download' };
    const replacement = { ...original, transferInstance: 'replacement' };
    const removals = () => app.calls.filter(([call]) => call === 'removeDownload');
    await app.mount(app.React.createElement(ReadActions));
    await app.tick({ downloads: [original] });
    await app.run(() => actions.removeTransfers([original]));
    check('Keep hides the selected instance immediately before native retirement',
      visible.length === 0 && removals().length === 0 && notice?.actionLabel === 'Undo');
    const staleUndo = notice?.onAction;
    await app.run(() => actions.showNotice({ message: 'Unrelated removal failed', error: true }));
    check('a separate removal error waits behind the live Undo notice', notice?.onAction === staleUndo);
    await app.tick({ downloads: [replacement] });
    check('a replacement is visible during the old instance’s Undo window', visible[0]?.transferInstance === 'replacement');
    await app.run(() => actions.removeTransfers([replacement]));
    await app.run(() => staleUndo?.());
    check('the first notice cannot undo the second selection', visible.length === 0);
    await app.run(() => notice?.onAction?.());
    check('Undo restores the chosen replacement without calling delete',
      visible[0]?.transferInstance === 'replacement' && removals().length === 0);
    await app.run(() => actions.removeTransfers([replacement]));
    await app.tick({ downloads: [original] });
    await app.run(() => app.appState.listeners.forEach((listener) => listener('background')));
    check('flushing the Keep window rejects an instance replaced before retirement',
      removals().length === 0 && visible[0]?.transferInstance === original.transferInstance);
    result = { ok: false, code: 'STORAGE_UNAVAILABLE', details: { rowRemoved: true } };
    let outcome;
    await app.run(async () => { outcome = await actions.removeTransfer(original, true); });
    check('partial cleanup returns its own outcome and hides only the retired row',
      outcome === 'partial' && visible.length === 0 && removals().at(-1)?.[3] === original.transferInstance);
    await app.tick({ downloads: [replacement] });
    check('a partial retirement does not hide a replacement', visible[0]?.transferInstance === 'replacement');
    await app.tick({ downloads: [replacement] });
    await app.run(() => actions.removeTransfers([replacement]));
    await app.tick({ downloads: [original] });
    let added;
    await app.run(async () => { added = await actions.startDownload(original.url); });
    check('adding a reused ID cannot flush the pending removal of a different instance',
      !added.ok && app.calls.filter(([call]) => call === 'addDownload').length === 1 && removals().length === 1);
    await app.run(() => actions.undoRemove());

    const current = { ...original, transferInstance: 'fresh' };
    await app.tick({ downloads: [current] });
    result = { ok: false, code: 'STALE_TRANSFER' };
    await app.run(() => actions.removeTransfers([current]));
    await app.run(async () => { added = await actions.startDownload(current.url); });
    check('adding retries only after native confirms the original instance retired',
      !added.ok && app.calls.filter(([call]) => call === 'addDownload').length === 2 && removals().at(-1)?.[3] === 'fresh');
    result = { ok: true };
    await app.run(() => actions.removeTransfers([current]));
    // Simulate an add becoming possible after native retires the selected instance.
    const successfulApp = actions.startDownload(current.url);
    duplicate = false;
    await app.run(async () => { added = await successfulApp; });
    check('adding retries once after same-instance removal succeeds',
      added.ok && app.calls.filter(([call]) => call === 'addDownload').length === 4 && removals().at(-1)?.[3] === 'fresh');
    const timedOut = { ...original, transferInstance: 'timeout' };
    await app.tick({ downloads: [timedOut] });
    result = { ok: false, code: 'TIMEOUT' };
    await app.run(async () => { outcome = await actions.removeTransfer(timedOut, true); });
    check('an admitted timeout reports uncertainty and allows telemetry to settle the visible row',
      outcome === 'unconfirmed' && visible[0]?.transferInstance === 'timeout');
    await app.unmount();
  },
  'app/add-links': async () => {
    const params = { batch: '' };
    const app = createApp({ params, stubs: { 'components/add/SaveToCard': { SaveToCard: () => null, SaveBlockedBanner: () => null } } });
    const { extractLinks } = app.use('utils/linkBatch');
    params.batch = app.use('utils/linkBatchHandoff').putLinkBatch(extractLinks(`magnet:?xt=urn:btih:${hash('c')}&dn=Film\nhttps://files.test/one.zip\nhttps://files.test/two.zip`));
    Object.assign(app.rows, { torrents: [torrent(hash('a'))], downloads: [link('one')] });
    await app.mount(app.React.createElement(app.use('app/add-links').default));
    check('Add links lists what was pasted', /Film/.test(app.text) && /two\.zip/.test(app.text) && !/in Transfers/i.test(app.text));
    const [n, rows] = [await drawnWhileDownloading(app), await drawnWhileDownloading(app, 'SelectionRow')];
    check('Add links: 0 draws of the screen and of its rows while something downloads', n === 0 && rows === 0, `${n}, ${rows}`);
    await app.tick({ torrents: [torrent(hash('a')), torrent(hash('c'))] });
    check('a torrent added meanwhile is marked and unticked', /in Transfers/i.test(app.text) && app.find('SelectionRow', (p) => /Film/.test(p.title)).checked === false);
    await app.tick({ downloads: [link('one', { state: 'finished', downloaded: 5 * GB })] });
    check('and a link that finishes', app.find('SelectionRow', (p) => /one\.zip/.test(p.title)).checked === false);
    await app.tick({ torrents: [torrent(hash('a'))] });
    check('one removed meanwhile can be added again', app.find('SelectionRow', (p) => /Film/.test(p.title)).checked === true);
  },
  'app/add-download': async () => {
    const app = createApp({
      params: { url: 'https://files.test/big.zip', from: 'add-torrent' },
      engine: {
        getFreeSpace: space({ freeBytes: 20 * GB }), addDownload: () => new Promise(() => {}),
        probeUrl: async () => ({ ok: true, name: 'big.zip', size: 10 * GB, resumable: true, urlDisplay: 'https://files.test/big.zip', contentType: 'application/zip' }),
      },
    });
    Object.assign(app.rows, { torrents: [torrent(hash('a'))], downloads: [] });
    await app.mount(app.React.createElement(app.use('app/add-download').default));
    await app.run(() => {});
    const start = () => app.find('MorphButton');
    check('Add a link reads the link and it fits', /big/.test(JSON.stringify(app.all('TextField').map((p) => p.value))) && start().disabled === false && !/Not enough space/.test(app.text));
    const n = await drawnWhileDownloading(app);
    check('Add a link: 0 draws in 5 s of downloading', n === 0, String(n));
    await app.tick({ downloads: [link('one', { size: 9 * GB })] });
    check('another download that takes the room turns Start off and is named', start().disabled === true && /Not enough space/.test(app.text) && /one\.zip/.test(app.text));
    await app.tick({ downloads: [] });
    await app.run(() => { void start().onPress(); });
    await app.tick({ downloads: [link('big', { size: 10 * GB })] });
    check('the download just started is not counted against itself while the button settles', app.calls.some(([c]) => c === 'addDownload') && !/Not enough space/.test(app.text));
    await app.unmount();
    // A video page: the note about an earlier copy, which can finish while the choices are open.
    const url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
    const video = createApp({
      params: { url, from: 'add-torrent' },
      engine: { getFreeSpace: space(), videoSitesPeek: async () => null, videoSitesResolve: async () => ({ ok: true, json: filmJson(url, GB) }) },
    });
    Object.assign(video.rows, { torrents: [torrent(hash('a'))], downloads: [link('film', { pageUrl: url })] });
    await video.mount(video.React.createElement(video.use('app/add-download').default));
    await video.run(() => {});
    check('Add a link lists a video and no earlier copy', /1080p/.test(video.text) && !/film\.zip/.test(video.text));
    const v = await drawnWhileDownloading(video);
    check('Add a link with a video: 0 draws in 5 s of downloading', v === 0, String(v));
    await video.tick({ downloads: [link('film', { pageUrl: url, state: 'finished' })] });
    check('the copy that finishes meanwhile is told', /film\.zip/.test(video.text));
    await video.tick({ downloads: [] });
    check('and no longer once it is removed', !/film\.zip/.test(video.text));
    await video.unmount();
  },
  'app/download-options': async () => {
    const url = 'https://video.test/watch/1';
    const app = createApp({
      params: { url, from: 'add-link' },
      engine: {
        getFreeSpace: space({ freeBytes: 20 * GB }),
        videoSitesOptions: async () => ({ ok: true, readAt: Date.now(), json: filmJson(url, 10 * GB) }),
      },
    });
    Object.assign(app.rows, { torrents: [torrent(hash('a'))], downloads: [] });
    await app.mount(app.React.createElement(app.use('app/download-options').default));
    await app.run(() => {});
    const start = () => app.find('MorphButton');
    check('Download options shows its choices', /1080p/.test(app.text) && start().disabled === false);
    const n = await drawnWhileDownloading(app);
    check('Download options: 0 draws in 5 s of downloading', n === 0, String(n));
    await app.tick({ downloads: [link('one', { size: 9 * GB })] });
    check('another download that takes the room turns Download off', start().disabled === true && /Not enough space/.test(app.text));
  },
  'app/add-torrent': async () => {
    const boxes = checkbox();
    let answer;
    const app = createApp({
      params: { magnet: `magnet:?xt=urn:btih:${hash('c')}&dn=Pack` },
      stubs: boxes.stub,
      engine: { getFreeSpace: space({ freeBytes: 20 * GB }), resolveMetadata: () => new Promise((resolve) => { answer = resolve; }) },
    });
    const meta = { ok: true, infoHash: hash('c'), name: 'Pack', totalBytes: 10 * GB, files: [
      { index: 0, path: 'Pack/Season 1/one.mkv', length: 5 * GB }, { index: 1, path: 'Pack/Season 1/two.mkv', length: 4 * GB }, { index: 2, path: 'Pack/notes.txt', length: GB / 2 }, { index: 3, path: 'Pack/cover.jpg', length: GB / 2 },
    ] };
    Object.assign(app.rows, { torrents: [torrent(hash('a'))], downloads: [link('one', { size: GB })] });
    await app.mount(app.React.createElement(app.use('app/add-torrent').default));
    await app.run(() => {});
    await app.run(() => answer(meta));
    const start = () => app.find('MorphButton');
    check('Add torrent shows the files and they fit', /notes\.txt/.test(app.text) && /Season 1/.test(app.text) && start().disabled === false);
    boxes.drawn.length = 0;
    const n = await drawnWhileDownloading(app);
    check('Add torrent: 0 draws in 5 s of downloading, and none of its file rows', n === 0 && boxes.drawn.length === 0, `${n}, ${boxes.drawn.length}`);
    boxes.drawn.length = 0;
    await app.run(() => app.find('PressableScale', (p) => /^notes\.txt/.test(p.accessibilityLabel)).onPress());
    const drawnRows = boxes.drawn.filter((name) => /^Include/.test(name));
    check('ticking one file draws that row only', drawnRows.length === 1 && /notes/.test(drawnRows[0]), drawnRows.join(', '));
    // A row scrolled into view later is drawn by the list alone, with nothing else drawing the screen.
    const now = Date.now;
    const { data, renderItem } = app.find('FlatList');
    const slides = () => renderItem({ item: data[0], index: 0 }).props.arrivalIndex;
    const early = slides();
    Date.now = () => now() + 2000;
    const later = slides();
    Date.now = now;
    check('rows slide in as the files arrive, one scrolled to later does not', early === 0 && later === undefined);
    await app.tick({ downloads: [link('one', { size: 9 * GB })] });
    check('another download that takes the room turns Start off', start().disabled === true && /Biggest first/i.test(app.text));
    await app.tick({ downloads: [] });
    check('and on again once it is gone and the space is read', await (async () => { await app.run(() => app.find('Button', (p) => p.label === 'Check again')?.onPress()); return start().disabled === false; })());
    await app.unmount();
    // The same magnet lands in Transfers (a share, a feed) while this screen still reads it.
    const late = createApp({ params: { magnet: `magnet:?xt=urn:btih:${hash('c')}` }, engine: { resolveMetadata: () => new Promise((resolve) => { answer = resolve; }) } });
    await late.mount(late.React.createElement(late.use('app/add-torrent').default));
    await late.run(() => {});
    await late.tick({ torrents: [torrent(hash('c'))] });
    await late.run(() => answer(meta));
    check('a torrent added while its files were read is told as already there', late.find('EmptyBlock')?.primary?.label === 'Open it');
    await late.unmount();
    for (const [suffix, dht, hint, code = 'METADATA_TIMEOUT', lsd = true] of [
      ['&dn=Pack', false, true], ['', true, false], ['&tr=https%3A%2F%2Ft.example%2Fa', false, false],
      ['&xs=https%3A%2F%2Fexample.org%2Ffile.torrent', false, false],
      ['&x.maglev.private=unknown', false, false], ['&x.maglev.private=1', false, false],
      ['', false, true, 'NETWORK', false], ['', false, false, 'NETWORK', true],
      ['&x.maglev.private=unknown', false, false, 'NETWORK', false],
      ['&tr=https%3A%2F%2Ft.example%2Fa', false, false, 'NETWORK', false],
      ['', false, false, 'INTERNAL', false],
    ]) {
      const source = `magnet:?xt=urn:btih:${hash('d')}${suffix}`;
      const stalled = createApp({ params: { source }, engine: {
        resolveMetadata: () => new Promise(resolve => { answer = resolve; }),
        getResolveActivity: async () => ({ ok: true, dht, peersFound: 0 }),
      } });
      const settings = stalled.use('modules/maglev-engine/src/MaglevSettingsStore').settingsStore.getSettings();
      settings.network.dhtEnabled = dht;
      settings.network.lsdEnabled = lsd;
      await stalled.mount(stalled.React.createElement(stalled.use('app/add-torrent').default));
      await stalled.run(() => {});
      if (hint) check('a hash without a tracker offers recovery while waiting', stalled.text.includes('DHT') && !stalled.text.includes('Asking trackers'));
      await stalled.run(() => answer({ ok: false, code, debugMessage: 'Original failure.' }));
      const block = stalled.find('EmptyBlock');
      const timeout = code === 'METADATA_TIMEOUT';
      check(`${code} discovery advice for DHT ${dht}, local discovery ${lsd} ${suffix}`,
        block?.primary?.label === 'Retry' && block.secondary.label === (timeout ? 'Add anyway' : 'Back') &&
        (hint || timeout || block.body === 'Original failure.') &&
        (block.body.includes('DHT') && block.body.includes('.torrent')) === hint && settings.network.dhtEnabled === dht);
      await stalled.unmount();
    }
  },
  'useSeasonBulk': async () => {
    const app = createApp();
    let draws = 0;
    const { useSeasonBulk } = app.use('components/subtitles/bulkSave');
    app.rows.torrents = [torrent(hash('a'))];
    await app.mount(app.React.createElement(() => { draws++; useSeasonBulk(); return null; }));
    const before = draws;
    await drawnWhileDownloading(app);
    check('the subtitle row and its sheet: 0 draws in 5 s of downloading', draws === before, String(draws - before));
    await app.unmount();
  },
};

(async () => {
  const log = console.log;
  for (const [name, run] of Object.entries(SCREENS)) {
    // The app's own start-up lines are not part of the answer.
    console.log = (line, ...rest) => (/^  ok/.test(String(line)) ? log(line, ...rest) : undefined);
    try {
      await run();
    } catch (e) {
      check(`${name} draws`, false, String(e && e.stack).split('\n').slice(0, 4).join(' '));
    }
    console.log = log;
  }
  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nengine-context: all checks passed');
  process.exit(0);
})();
