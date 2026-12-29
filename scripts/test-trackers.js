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
    /let private = self\.meta\.lock\(\)\.get\(id\)\.is_some_and\(\|m\| m\.private_discovery\);\s*let opts = Self::readd_options\([^;]*, private\);/.test(control) &&
    /let private = self\.meta\.lock\(\)\.get\(id\)\.is_some_and\(\|m\| m\.private_discovery\);\s*let opts = AddTorrentOptions \{[^}]*\.\.Self::readd_options\([^;]*, private\)/.test(control));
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
  check('restricted tracker hostnames are read-only',
    detail.includes('onRemove={moving || snap.privateDiscovery ? undefined') &&
    detail.includes('!snap.privateDiscovery && (\n            <Button\n              label="Add tracker"'));
  check('a restricted transfer cannot share, copy or retry through an earlier public source',
    ['handleCopyMagnet', 'handleShareMagnet', 'handleSaveTorrent', 'handleTryTorrent'].every(name =>
      detail.split('const ' + name + ' =')[1]?.split('}, [')[0].includes('snap.privateDiscovery')) &&
    detail.includes('const stuckFrom = !snap.privateDiscovery') &&
    detail.includes('privateDiscovery={snap.privateDiscovery}') &&
    /privateDiscovery \? \[\] : \[[\s\S]{0,180}Share magnet/.test(sheet));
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
  magnets.setBuiltInTrackers(false);
  check('turning off defaults preserves supplied trackers only',
    magnets.buildMagnet('a'.repeat(40), 'File', ['https://example.com/a']).split('&tr=').length === 2);
  magnets.setBuiltInTrackers(true);
  check('the built-in list is available again', magnets.defaultTrackers().length > 0);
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
      './guardedFetch': { readCapped: require('../utils/guardedFetch.ts').readCapped, guardedFetch: async () => new Response(response) },
      'expo-modules-core': { requireOptionalNativeModule: () => ({
        trackerDefaults: () => stored,
        saveTrackerDefaults(s) { stored = s; return true; },
      }) },
      'expo-background-task': { async registerTaskAsync() { if (schedulingFails) throw Error('scheduler unavailable'); } },
      'expo-task-manager': { defineTask() {}, isTaskRegisteredAsync: async () => false },
      './lists/network': { catalogAllowed: async () => true },
      './lists/store': require('../utils/lists/store.ts'),
      './search/magnet': magnets,
      '../modules/maglev-engine/src/trackerUrl': t,
    };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync('utils/trackers.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: trackers, require: k => mocks[k], setTimeout, clearTimeout, AbortController, TextDecoder });
    const url = 'https://example.invalid/list';
    response = 'https://EXAMPLE.org:443/announce\nhttps://example.org/announce';
    const good = await trackers.refreshTrackers(url);
    assert.equal(good.imported.length, 1);
    for (response of ['https://other.example\nbad', 'x'.repeat(524289)]) {
      await assert.rejects(trackers.refreshTrackers(url));
      assert.deepEqual(trackers.trackerSettings().imported, good.imported);
      assert.equal(trackers.trackerSettings().updated, good.updated);
    }
    schedulingFails = true;
    response = 'https://second.example/announce';
    const saved = await trackers.refreshTrackers(url);
    check('scheduler failure keeps a successful import', saved.scheduleFailed && !saved.failed && saved.imported[0] === response);
    schedulingFails = false;
    await trackers.changeTrackers({});
    check('scheduler warning clears on retry', !trackers.trackerSettings().scheduleFailed);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();