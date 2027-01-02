#!/usr/bin/env node
// Tracker address rules. Mirrors the Rust tests in native/maglev-core/src/trackers.rs.
// Needs Node 22.18+ (runs the TypeScript sources directly via type stripping).
process.removeAllListeners('warning');

let passed = 0;
let failed = 0;
function check(name, cond) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}`);
  }
}

async function main() {
  const add = require('node:fs').readFileSync(require.resolve('../native/maglev-core/src/engine/add.rs'), 'utf8');
  check('manual and restored metadata reads apply private discovery to the DHT counter',
    add.includes('self.begin_resolve(&m.info_hash, m.discovery == Discovery::Private)') &&
    add.includes('self.begin_resolve(&id, m.discovery == Discovery::Private)') &&
    /let dht_on = !private_discovery && self\.session\.get_dht\(\)\.is_some\(\)/.test(add));
  check('tracker-only reads keep the native restriction, and metadata without the private flag cannot lift it',
    /self\.resolve_add\(add, limit, discovery\)/.test(add) &&
    /list_only: true,\s*private_discovery: discovery == Discovery::Private,/.test(add) &&
    /private: discovery == Discovery::Private \|\| r\.info\.info\(\)\.private,/.test(add) &&
    /private_discovery: r\.private,/.test(add));
  const control = require('node:fs').readFileSync(require.resolve('../native/maglev-core/src/engine/control.rs'), 'utf8');
  check('a recheck or a move adds the torrent back with its restriction',
    /fn readd_options\([^)]*\bprivate_discovery: bool,?\s*\) -> AddTorrentOptions \{\s*AddTorrentOptions \{\s*private_discovery,/.test(control) &&
    /let private = self\.meta\.lock\(\)\.get\(id\)\.is_some_and\(\|m\| m\.private_discovery\);\s*let opts = AddTorrentOptions \{\s*read_only_files,\s*\.\.Self::readd_options\([^;]*, private\)/.test(control) &&
    /let private = self\.meta\.lock\(\)\.get\(id\)\.is_some_and\(\|m\| m\.private_discovery\);\s*let opts = AddTorrentOptions \{\s*preferred_id: [^}]*read_only_files,\s*\.\.Self::readd_options\([^;]*, private\)/.test(control));
  check('a Restore adds the torrent back with its restriction and keeps it on the record',
    control.includes('m.private_discovery = m.private_discovery || private;'));
  const magnetDuplicate = /if self\.is_known\(&id, hash\) \{\s*if ([^\n{]+) \{\s*return Err\(EngineError::duplicate\(id\)\);\s*\}\s*let merged = self\.merge_duplicate_trackers\(&id, &m\.trackers\);\s*return Err\(EngineError::duplicate_merged\(id, merged\)\);/.exec(add);
  const refusedMagnetDuplicates = magnetDuplicate?.[1].split('||').map((part) => part.trim());
  check('an existing public transfer never inherits an unclassified or private tracker',
    refusedMagnetDuplicates?.includes('m.discovery != Discovery::Normal'));
  check('a backup duplicate leaves the existing tracker list alone',
    refusedMagnetDuplicates?.includes('opts.restore_from_backup'));
  check('ordinary public duplicates still merge their trackers and return the merge count',
    refusedMagnetDuplicates?.length === 2 &&
    refusedMagnetDuplicates.includes('m.discovery != Discovery::Normal') &&
    refusedMagnetDuplicates.includes('opts.restore_from_backup'));

  const vendor = require('node:path').join(__dirname, '../native/maglev-core/vendor/librqbit/src');
  const source = (name) => require('node:fs').readFileSync(require('node:path').join(vendor, name), 'utf8');
  check('the metadata reader does not advertise peer exchange before privacy is known',
    source('peer_info_reader/mod.rs').includes('handshake.m.ut_pex = Some(0)'));
  check('managed private transfers do not advertise peer exchange',
    /if self.state.shared.is_private\(&self.state.metadata\) \{\s*handshake.m.ut_pex = Some\(0\)/.test(source('torrent_state/live/mod.rs')));
  const detail = require('node:fs').readFileSync(require.resolve('../app/torrent/[id].tsx'), 'utf8');
  const sheet = require('node:fs').readFileSync(require.resolve('../components/detail/TorrentMoreSheet.tsx'), 'utf8');
  const { transfersCopy } = await import('../constants/transfersCopy.ts');
  check('restricted tracker hostnames are read-only',
    detail.includes('onRemove={moving || snap.privateDiscovery ? undefined') &&
    transfersCopy.torrentPage.addTracker === 'Add tracker' &&
    /!snap\.privateDiscovery && \(\s*<Button\s+label=\{transfersCopy\.torrentPage\.addTracker\}/.test(detail));
  check('a restricted transfer cannot share, copy or retry through an earlier public source',
    ['handleCopyMagnet', 'handleShareMagnet', 'handleSaveTorrent', 'handleTryTorrent'].every(name =>
      detail.split('const ' + name + ' =')[1]?.split('}, [')[0].includes('snap.privateDiscovery')) &&
    detail.includes('const stuckFrom = !snap.privateDiscovery') &&
    detail.includes('privateDiscovery={snap.privateDiscovery}') &&
    transfersCopy.torrentMenu.shareMagnet === 'Share magnet' && transfersCopy.torrentMenu.copyMagnet === 'Copy magnet' &&
    /privateDiscovery \? \[\] : \[\s*\{ key: 'share', icon: 'share', label: transfersCopy\.torrentMenu\.shareMagnet, onPress: onShareMagnet \},\s*\{ key: 'copy', icon: 'magnet', label: transfersCopy\.torrentMenu\.copyMagnet, onPress: onCopyMagnet \}/.test(sheet));
  const exportTorrent = require('node:fs').readFileSync(require.resolve('../native/maglev-core/src/engine/trackers.rs'), 'utf8').split('pub fn export_torrent')[1];
  check('native export checks private metadata and saved restrictions before writing tracker URLs',
    exportTorrent.indexOf('Self::reject_if_private(&h)?') >= 0 &&
    exportTorrent.indexOf('private_discovery') >= 0 && exportTorrent.indexOf('private_discovery') < exportTorrent.indexOf('h.trackers()'));
  const t = await import('../modules/maglev-engine/src/trackerUrl.ts');
  const url = (s) => {
    const r = t.validateTrackerUrl(s);
    return r.ok ? r.url : null;
  };

  check('udp with port', url('udp://tracker.opentrackr.org:1337/announce') === 'udp://tracker.opentrackr.org:1337/announce');
  check('lower-cases scheme and host', url('  HTTPS://Tracker.Example.com/announce?x=1 ') === 'https://tracker.example.com/announce?x=1');
  check('empty path becomes /', url('http://t.example.com') === 'http://t.example.com/');
  check('default http port dropped', url('http://t.example.com:80/a') === 'http://t.example.com/a');
  check('default https port dropped', url('https://t.example.com:443/a') === 'https://t.example.com/a');
  check('udp keeps port 80', url('udp://t.example.com:80/a') === 'udp://t.example.com:80/a');
  check('fragment dropped', url('http://t.example.com/a#frag') === 'http://t.example.com/a');
  check('ipv6 host', url('udp://[2001:db8::1]:80/announce') === 'udp://[2001:db8::1]:80/announce');
  check('IPv4 and IPv6 tracker hosts are valid', t.checkTrackerText('https://192.0.2.1/a https://[::ffff:192.0.2.1]/a').ok);
  const badHosts = ['https://[abcd]/announce', 'https://999.999.999.999/announce', 'https://[a::b::c]/announce'];
  check('malformed address literals cannot be saved manually or imported',
    badHosts.every(host => !t.checkTrackerText(host).ok && !t.parseTrackerImport(host)));

  for (const bad of [
    '', '   ', 'tracker.example.com/announce', 'magnet:?xt=urn:btih:abc', 'ftp://t.example.com/a', 'ws://t.example.com/a',
    'http://', 'http:///announce', 'udp://t.example.com/announce', 'udp://t.example.com:0/announce',
    'http://t.example.com:99999/a', 'http://t.example.com:abc/a', 'http://us er@t.example.com/a',
    'http://user:pw@t.example.com/a', 'http://t.exa$mple.com/a', 'http://::1/a', 'udp://[2001:db8::1/announce',
    `http://t.example.com/${'a'.repeat(2100)}`,
  ]) {
    check(`rejects ${JSON.stringify(bad.slice(0, 40))}`, url(bad) === null);
  }

  const list = t.checkTrackerLines(['udp://a.example.com:1337/announce', '', '  ', 'UDP://A.example.com:1337/announce', 'http://b.example.com']);
  check('list skips blanks and repeats', list.ok && list.urls.length === 2 && list.urls[1] === 'http://b.example.com/');
  const badList = t.checkTrackerLines(['udp://a.example.com:1337/announce', 'nonsense']);
  check('one bad line fails the list and names it', !badList.ok && badList.message.includes('nonsense'));
  check('empty list is refused', !t.checkTrackerLines(['', ' ']).ok);
  const many = Array.from({ length: t.MAX_TRACKERS_PER_CALL + 1 }, (_, i) => `http://t${i}.example.com/announce`);
  check('more than the limit is refused', !t.checkTrackerLines(many).ok);
  const { readCapped } = await import('../utils/guardedFetch.ts');
  let stopped = false;
  const body = new ReadableStream({ start(c) {
    c.enqueue(new Uint8Array(524288));
    c.enqueue(new Uint8Array(1));
  } });
  check('an unknown length list stops at the byte limit',
    await readCapped(new Response(body), 524288, () => { stopped = true; }) === null && stopped);
  const fetched = t.parseTrackerImport('# daily\r\nhttps://EXAMPLE.com:443/a\r\n\nhttps://example.com/a#copy');
  check('imports ignore comments and collapse canonical duplicates', fetched?.length === 1 && fetched[0] === 'https://example.com/a');
  check('an empty list cannot replace a working one', !t.parseTrackerImport('  # empty\n'));
  check('one invalid address rejects the entire import', !t.parseTrackerImport('udp://ok.example:1234/a\n<html>failed'));
  check('oversized imports are refused', !t.parseTrackerImport('#'.repeat(524289) + '\nhttps://example.com/a'));
  const magnets = await import('../utils/search/magnet.ts');
  const nativeDir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  const files = require('node:fs');
  const cold = files.existsSync(nativeDir + 'TrackerDefaults.kt') ? files.readFileSync(nativeDir + 'TrackerDefaults.kt', 'utf8') : '';
  check('Quick Share uses the same startup defaults as the settings screen before the first save',
    JSON.stringify([...cold.matchAll(/"(udp:\/\/[^"]+)"/g)].map(match => match[1])) === JSON.stringify(magnets.DEFAULT_TRACKERS)
    && files.readFileSync(nativeDir + 'EngineHost.kt', 'utf8').includes('TrackerDefaults.forAdd('));
  const screen = files.readFileSync('app/settings/default-trackers.tsx', 'utf8');
  check('tracker errors offer an actionable alert and tracker inputs use the address font',
    /<Banner tone="danger"/.test(screen) && screen.includes('onAction=') && (screen.match(/<InputSheet inputKind=/g) || []).length === 2);
  check('a supplied tracker stays on the magnet',
    magnets.buildMagnet('a'.repeat(40), 'File', ['https://example.com/a']).split('&tr=').length === 2);
  const pasted = t.checkTrackerText('udp://a.example.com:1337/announce\r\n\r\nhttp://b.example.com/announce\n');
  check('pasted text splits on lines', pasted.ok && pasted.urls.length === 2);
  check('key ignores case and default port', t.trackerKey('http://T.example.com:80/a') === t.trackerKey('http://t.example.com/a'));

  {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const assert = require('node:assert/strict');
    const ts = require('typescript');
    const trackers = {};
    let stored, response, schedulingFails = false;
    const mocks = {
      './guardedFetch': { readCapped: require('../utils/guardedFetch.ts').readCapped, guardedFetch: async () => new Response(await response) },
      'expo-modules-core': { requireOptionalNativeModule: () => ({
        trackerDefaults: () => stored,
        saveTrackerDefaults(s) { stored = s; return true; },
      }) },
      'expo-background-task': {
        BackgroundTaskStatus: { Available: 2 },
        async getStatusAsync() { return schedulingFails ? 1 : 2; },
        async registerTaskAsync() {},
      },
      'expo-task-manager': { defineTask() {}, getTaskOptionsAsync: async () => null, isTaskRegisteredAsync: async () => !!stored && !!JSON.parse(stored).source },
      './lists/network': { catalogAllowed: async () => true },
      './lists/store': require('../utils/lists/store.ts'),
      './search/magnet': magnets,
      '../modules/maglev-engine/src/trackerUrl': t,
    };
    mocks['./backgroundJobs'] = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync('utils/backgroundJobs.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: mocks['./backgroundJobs'], require: k => mocks[k] });
    vm.runInNewContext(ts.transpileModule(fs.readFileSync('utils/trackers.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: trackers, require: k => mocks[k], setTimeout, clearTimeout, AbortController, TextDecoder });
    const url = 'https://example.invalid/list';
    const csv = await import('../utils/search/providers/torrentscsv.ts');
    const search = await import('../utils/search/aggregate.ts');
    const [row] = csv.parse(JSON.stringify({ torrents: [{ infohash: 'a'.repeat(40), name: 'File' }] }), { limit: 1 });
    check('built-in trackers are enabled by default', trackers.trackerUrls(trackers.trackerSettings()).length > 0);
    await trackers.changeTrackers({ builtIn: false });
    const resolved = await search.resolveResult(row, new AbortController().signal);
    const selected = search.selectResolvedResult(resolved, row, row, null);
    check('opting out after Search leaves no default trackers on Add',
      selected.magnet.startsWith('magnet:') && !selected.magnet.includes('&tr=') && !JSON.parse(stored).effective.length);

    const { createApp } = require('./lib/render-screen');
    const app = createApp({ stubs: { 'utils/trackers': trackers } });
    try {
      await app.mount(app.React.createElement(app.use('app/settings/default-trackers').default));
      response = 'not a tracker';
      await app.run(() => assert.rejects(trackers.refreshTrackers(url)));
      check('a first failure explains how to retry without claiming a previous list',
        app.text.includes('0 trackers') && app.text.includes('Check the address') && !app.text.includes('previous list'));
      response = 'https://one.example/';
      await app.run(() => trackers.refreshTrackers(url));
      check('the first import shows one tracker', /1 tracker\s+·\s+Updated/.test(app.text));
      response = 'https://one.example/\nhttps://two.example/';
      await app.run(() => trackers.refreshTrackers(url, false));
      check('an automatic update refreshes the mounted count', /2 trackers\s+·\s+Updated/.test(app.text));
      response = 'bad';
      const replacement = 'https://example.invalid/replacement';
      const savedList = trackers.trackerSettings();
      await app.run(() => assert.rejects(trackers.refreshTrackers(replacement)));
      await app.show(app.React.createElement(app.use('app/settings/default-trackers').default, { key: 'reopened' }));
      check('a failed replacement leaves the saved list intact without a misleading Retry on reopen',
        app.text.includes('2 trackers') && !app.text.includes('Retry') && !app.text.includes('previous list'));
      assert.deepEqual(trackers.trackerSettings(), savedList);
      await app.run(() => assert.rejects(trackers.refreshTrackers(url)));
      check('a failed refresh shows the retained count and warning', app.text.includes('2 trackers') && app.text.includes('previous list') && app.text.includes('Retry'));
      await app.run(() => assert.rejects(trackers.refreshTrackers(replacement)));
      check('a failed replacement preserves an earlier refresh warning', trackers.trackerSettings().failed);
    } finally {
      await app.unmount();
    }
    response = 'https://EXAMPLE.org:443/announce\nhttps://example.org/announce';
    const good = await trackers.refreshTrackers(url);
    assert.equal(good.imported.length, 1);
    for (response of [...badHosts, 'https://other.example\nbad', 'x'.repeat(524289)]) {
      await assert.rejects(trackers.refreshTrackers(url));
      assert.deepEqual(trackers.trackerSettings().imported, good.imported);
      assert.equal(trackers.trackerSettings().updated, good.updated);
    }
    schedulingFails = true;
    response = 'https://second.example/announce';
    const saved = await trackers.refreshTrackers(url);
    check('scheduler failure keeps a successful import', saved.scheduleFailed && !saved.failed && saved.imported[0] === response);
    schedulingFails = false;
    mocks['expo-task-manager'].isTaskRegisteredAsync = async () => false;
    await trackers.changeTrackers({});
    check('a restricted scheduler that silently skips registration keeps the warning', trackers.trackerSettings().scheduleFailed);
    mocks['expo-task-manager'].isTaskRegisteredAsync = async () => true;
    await trackers.changeTrackers({});
    check('scheduler warning clears on retry', !trackers.trackerSettings().scheduleFailed);
    let registered = true, release, started;
    const blocked = new Promise(resolve => { release = resolve; });
    const unregistering = new Promise(resolve => { started = resolve; });
    mocks['expo-task-manager'].isTaskRegisteredAsync = async () => registered;
    mocks['expo-background-task'].registerTaskAsync = async () => { registered = true; };
    mocks['expo-background-task'].unregisterTaskAsync = async () => {
      started();
      await blocked;
      registered = false;
    };
    const off = trackers.changeTrackers({ auto: false });
    await unregistering;
    const on = trackers.changeTrackers({ auto: true });
    release();
    await Promise.all([off, on]);
    check('switching on while unregister is pending restores daily refresh',
      registered && trackers.trackerSettings().auto && !trackers.trackerSettings().scheduleFailed);
    const delayed = (address, manual) => {
      let finish;
      response = new Promise(resolve => { finish = resolve; });
      const request = trackers.refreshTrackers(address, manual);
      return async body => { finish(body); await request; };
    };
    const next = 'https://next.invalid/list';
    await trackers.changeTrackers({ updated: 1 });
    const old = delayed(url, false);
    const choice = delayed(next, true);
    await old('https://older.example/');
    await choice('https://chosen.example/');
    check('an older automatic result arriving first cannot cancel a manual import',
      trackers.trackerSettings().source === next && trackers.trackerSettings().imported[0] === 'https://chosen.example/');
    const earlier = delayed(url, true);
    const later = delayed(next, true);
    await earlier('https://before.example/');
    await later('https://after.example/');
    check('a newer manual request supersedes an older manual import', trackers.trackerSettings().imported[0] === 'https://after.example/');
    const stale = delayed(next, false);
    response = 'https://current.example/';
    await trackers.refreshTrackers(next);
    await stale('bad');
    check('a late background failure cannot leave a warning on a newer success', !trackers.trackerSettings().failed);
    const disabled = delayed(next, false);
    await trackers.changeTrackers({ auto: false });
    await disabled('https://stale.example/');
    check('switching off automatic refresh cancels its pending update', trackers.trackerSettings().imported[0] === 'https://current.example/');
    const clear = { source: '', imported: [], updated: 0, failed: false };
    await trackers.changeTrackers(clear);
    const pending = delayed(url, true);
    await trackers.changeTrackers(clear);
    await pending('https://stale.example/');
    check('clearing a pending first import cannot bring the list back', !trackers.trackerSettings().source);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();
