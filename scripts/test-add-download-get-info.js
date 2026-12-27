'use strict';

// Run the screen's real callbacks with only their UI and bridge edges faked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const source = fs.readFileSync('app/add-download.tsx', 'utf8');
const take = (from, to) => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert(start >= 0 && end > start, `missing callback: ${from}`);
  return source.slice(start, end);
};
const cleanup = take('  useEffect(() => {\n    leftRef.current = false;', '\n\n  const { leave, inFront }');
const close = take('  const close = useCallback(', '\n\n  // Back to a blank slate');
const submit = take('  const submit = useCallback(', '\n\n  // Update now:');
const change = take('  const onChangeText = (next: string) => {', '\n\n  const backToInput');
const js = stripTypeScriptTypes(`${cleanup}\n${close}\n${submit}\n${change}\n;({ close, submit, onChangeText })`, { mode: 'strip' });

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
function screen({ header, probe, privateOpen = false, cloud = false, stream = false } = {}) {
  const token = { current: 0 }, calls = [], states = [], shown = {};
  const probeStarted = deferred();
  let unmount;
  const noop = () => {};
  const env = {
    useEffect: (fn) => { unmount = fn(); }, useCallback: (fn) => fn,
    leftRef: { current: false }, token, urlRef: {}, linkHeadersRef: {}, allowLanRef: {},
    cancelRead: () => calls.push('cancel'), leave: () => {}, router: {}, privateOpen,
    resetState: () => { token.current++; }, normalizeIncoming: (s) => s,
    isTorrentSource: () => false, infoHashToMagnet: () => null, isDownloadLink: () => true,
    isCloudShareLink: () => cloud, isPlaylistUrl: () => false, isMusicLink: () => false, isVideoLink: () => false,
    getLinkHeaders: (url) => typeof header === 'function' ? header(url) : header ? header.promise : Promise.resolve({}),
    streamKindOfLink: () => stream ? 'hls' : null,
    probeStream: async () => { calls.push('stream'); return { ok: true }; },
    probeUrl: () => { calls.push('probe'); probeStarted.resolve(); return probe ? probe.promise : Promise.resolve({ ok: true, name: 'file.bin' }); },
    readSite: async () => { calls.push('legacy-read'); return true; },
    maglevEngine: { videoSitesMatch: () => { calls.push('match'); throw Error('new matcher must stay disabled'); } },
    setPhase: (p) => states.push(p), setMessage: noop, setStreamAllowLan: noop, setStoppedProbe: noop,
    setProbe: (v) => { shown.probe = v; }, setBaseName: (v) => { shown.name = v; },
    setStreamItem: (v) => { shown.stream = v; }, setNotAFile: noop, setErrorView: noop,
    setSignInLink: noop, setText: noop, setSite: noop, setSoundOverride: noop,
    isEngineStopped: () => false, splitName: (n) => ({ base: n }),
    probeErrorView: () => ({}), Promise,
  };
  const callbacks = vm.runInNewContext(js, env);
  return { ...callbacks, unmount: () => unmount(), calls, states, shown, probeStarted: probeStarted.promise };
}

(async () => {
  for (const leave of ['close', 'unmount']) {
    const header = deferred();
    const page = screen({ header });
    const waiting = page.submit('https://example.test/page');
    page[leave]();
    header.resolve({});
    await waiting;
    assert(!page.calls.includes('probe'), `${leave}: a late privacy lookup started a probe`);
    assert(!page.calls.includes('match') && !page.calls.includes('legacy-read'), `${leave}: a late lookup started a reader`);
  }
  {
    const header = deferred();
    const page = screen({ header });
    const waiting = page.submit('https://example.test/old');
    page.onChangeText('https://example.test/new');
    header.resolve({});
    await waiting;
    assert(!page.calls.includes('probe') && !page.calls.includes('match'), 'replacing the link must retire the old lookup');
  }
  {
    const old = deferred();
    const page = screen({ header: (url) => url.endsWith('/old') ? old.promise : Promise.resolve({}) });
    const first = page.submit('https://example.test/old');
    const second = page.submit('https://example.test/new');
    await second;
    old.resolve({});
    await first;
    assert.equal(page.calls.filter((c) => c === 'probe').length, 1, 'only the replacement may reach the probe');
    assert(!page.calls.includes('match') && !page.calls.includes('legacy-read'));
  }
  for (const leave of ['close', 'unmount']) {
    const probe = deferred();
    const page = screen({ probe });
    const waiting = page.submit('https://example.test/page');
    await page.probeStarted;
    assert(page.calls.includes('probe'), 'probe must be pending before leaving');
    page[leave]();
    probe.resolve({ ok: false, code: 'NOT_A_FILE' });
    await waiting;
    assert(!page.calls.includes('match') && !page.calls.includes('legacy-read'), `${leave}: a late probe started a reader`);
  }
  const file = screen();
  await file.submit('https://example.test/file');
  assert(file.calls.includes('probe') && !file.calls.includes('match') && !file.calls.includes('legacy-read'));
  assert.equal(file.shown.probe.name, 'file.bin');
  assert.equal(file.shown.name, 'file.bin');
  assert.equal(file.states.at(-1), 'ready');
  const playlist = screen({ stream: true, privateOpen: true });
  await playlist.submit('https://example.test/playlist');
  assert.equal(playlist.shown.stream.stream, 'hls');
  assert.equal(playlist.shown.stream.private, true);
  assert(!playlist.calls.includes('probe') && !playlist.calls.includes('match'));
  const cloudProbe = deferred();
  const cloud = screen({ cloud: true, probe: cloudProbe });
  const cloudRead = cloud.submit('https://example.test/share');
  await cloud.probeStarted;
  cloudProbe.resolve({ ok: false, code: 'NOT_A_FILE' });
  await cloudRead;
  assert(!cloud.calls.includes('match') && !cloud.calls.includes('legacy-read'));
  const ambiguous = deferred();
  const page = screen({ probe: ambiguous });
  const waiting = page.submit('https://example.test/page');
  await page.probeStarted;
  ambiguous.resolve({ ok: false, code: 'NOT_A_FILE' });
  await waiting;
  assert(!page.calls.includes('match'), 'NOT_A_FILE must not authorize the new matcher');
  assert(page.calls.includes('legacy-read'), 'the existing fallback remains unchanged');
  for (const code of ['LINK_REFUSED', 'SITE_CHECK', 'AUTH_REQUIRED', 'HTTP_STATUS', 'BLOCKED', 'IS_STREAM']) {
    const result = deferred();
    const other = screen({ probe: result, privateOpen: true });
    const run = other.submit('https://example.test/link');
    await other.probeStarted;
    result.resolve({ ok: false, code });
    await run;
    assert(!other.calls.includes('match'), `${code}: no matcher for private, refused or ambiguous results`);
  }
  console.log('Add a link pending lookup and probe: passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
