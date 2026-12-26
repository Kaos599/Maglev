// Run the real Add a link callbacks with controlled browser and reader boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('app/add-download.tsx', 'utf8');
const from = source.indexOf('const readSite = useCallback(');
const to = source.indexOf('  // Update now:', from);
assert(from >= 0 && to > from);
const closeFrom = source.indexOf('const close = useCallback(');
const closeTo = source.indexOf('  // Back to a blank slate', closeFrom);
assert(closeFrom >= 0 && closeTo > closeFrom);
const effectFrom = source.indexOf('  useEffect(() => {\n    leftRef.current = false;');
const effectTo = source.indexOf('  }, [cancelRead]);', effectFrom) + '  }, [cancelRead]);'.length;
assert(effectFrom >= 0 && effectTo > effectFrom);
const code = ts.transpileModule(source.slice(effectFrom, effectTo) + source.slice(closeFrom, closeTo) + source.slice(from, to) + '\n({ submit, close })', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

async function scenario({ privateAtStart = true, slow = false, direct = false, photos = false, repeat = false, failure = false, playlist = false, music = false, nextLink = false, delayedClose = false, lookup = null } = {}) {
  const calls = [], pushes = [], stats = [], peeks = [], phases = [];
  let checks = 0, releaseLookup, unmount;
  const noop = () => {};
  const setters = Object.fromEntries(['Phase','PageRead','Peek','StreamAllowLan','StreamItem','Probe','BaseName','Site','OptionId','SoundOverride','SignInUse','SiteCode','SiteDetails','NoVideo','NotAFile','ReaderOld','ErrorView','SignInLink','Message','DetectedPrivate'].map(x => ['set' + x, noop]));
  const ctx = {
    ...setters, setPhase: p => phases.push(p), useCallback: fn => fn, useEffect: fn => { unmount = fn(); }, privateOpen: false, token: { current: 0 }, urlRef: { current: '' },
    readIdRef: { current: null }, linkHeadersRef: { current: {} }, privateLinkRef: { current: false }, allowLanRef: {},
    handed: { current: { url: '', page: '', file: false } }, leftRef: { current: false }, streamQualityRef: { current: 'best' },
    Promise, setTimeout: slow ? (fn, ms) => ms === 5000 ? setTimeout(fn, 0) : setTimeout(fn, ms) : setTimeout, clearTimeout,
    CHECK_ALONE_MS: 5000, PAGE_READ_MS: 20000, PAGE_READ_KEEPS: new Set(),
    cancelRead: noop, resetState: noop, leave: noop, normalizeIncoming: x => x, isTorrentSource: () => false,
    infoHashToMagnet: () => null, isDownloadLink: () => true, isCloudShareLink: () => false,
    isPlaylistUrl: () => playlist, isMusicLink: () => music, isVideoLink: () => direct || music,
    getLinkHeaders: async () => delayedClose ? await new Promise(resolve => { releaseLookup = resolve; }) : lookup ? await lookup() : ({ private: privateAtStart && checks++ === 0 }),
    privateReadMode: (mode, priv) => priv && mode !== 'on' ? 'off' : mode,
    streamKindOfLink: () => null, probeStream: noop,
    probeUrl: async () => slow ? new Promise(resolve => setTimeout(() => resolve({ ok: true, name: 'file' }), 25)) : failure ? ({ ok: false, code: 'NOT_A_FILE' }) : ({ ok: true, name: 'file' }),
    probeErrorView: () => ({ expired: false }),
    mayBeReaderPage: () => true, afterCheck: () => 'page', isEngineStopped: () => false,
    loadPlaybackSupport: async () => null, buildVideoSiteInfo: () => ({ photos: photos ? [{}] : [], options: [{ id: 'v' }] }),
    defaultVideoOption: x => x[0], suggestedBaseName: () => 'name', splitName: () => ({ base: 'file' }),
    foundOnParam: () => ({}), isSignInCode: () => false,
    router: { push: x => pushes.push(x), replace: x => pushes.push(x) },
    maglevEngine: { noteNewsUse: x => stats.push(x), videoSitesPeek: async url => { peeks.push(url); return null; }, videoSitesCancel: noop,
      videoSitesResolve: async (url, id, fresh, mode) => { calls.push({ url, mode }); return { ok: true, json: '{"formats":[{}]}' }; } },
  };
  const app = vm.runInNewContext(code, ctx);
  const pending = app.submit('https://example.test/page');
  if (delayedClose) { await Promise.resolve(); if (delayedClose === 'unmount') unmount(); else app.close(); releaseLookup({}); }
  await pending;
  if (repeat) await app.submit('https://example.test/page', false, true, 'on');
  if (nextLink) await app.submit('https://example.test/other');
  return { calls, pushes, stats, peeks, phases, headers: ctx.linkHeadersRef.current };
}
(async () => {
  for (const slow of [false, true]) {
    const x = await scenario({ slow });
    assert.equal(x.calls[0]?.mode, 'off', `${slow ? 'slow' : 'fast'} probe must read privately`);
    assert.equal(x.stats.length, 0, 'private reads do not record site usage');
    assert.equal(x.peeks.length, 0, 'private reads do not fetch previews');
    assert.equal(x.headers.privateTab, true, 'file request stays private');
  }
  const afterClose = await scenario({ delayedClose: true, direct: true });
  assert.equal(afterClose.calls.length, 0, 'leaving while lookup waits must not start a page read');
  assert.equal(afterClose.stats.length, 0, 'leaving while lookup waits must not record usage');
  const afterUnmount = await scenario({ delayedClose: 'unmount', direct: true });
  assert.equal(afterUnmount.calls.length, 0, 'unmount while lookup waits must not start a page read');
  const guessed = await scenario({ failure: true });
  assert.equal(guessed.calls[0]?.mode, 'off', 'failed probe page guess must read privately');
  const post = await scenario({ photos: true });
  assert.equal(post.pushes[0]?.params.private, '1', 'photo options retain privacy');
  const retry = await scenario({ repeat: true });
  assert.deepEqual(retry.calls.map(x => x.mode), ['off', 'off'], 'retry must not use the normal account after private browsing closes');
  const direct = await scenario({ direct: true });
  assert.equal(direct.calls[0]?.mode, 'off', 'direct reads capture private browsing too');
  const list = await scenario({ playlist: true });
  assert.equal(list.pushes[0]?.params.private, '1', 'playlist retains privacy');
  const song = await scenario({ music: true });
  assert.equal(song.pushes[0]?.params.private, '1', 'music options retain privacy');
  assert.equal(song.pushes[0]?.params.account, 'off', 'music options do not use the normal account');
  assert.equal(song.phases.at(-1), 'input', 'Back from music options returns to the input screen');
  const next = await scenario({ nextLink: true });
  assert.deepEqual(next.calls.map(x => x.mode), ['off', undefined], 'a different link can return to the regular profile');
  const regular = await scenario({ privateAtStart: false });
  assert.notEqual(regular.calls[0]?.mode, 'off', 'regular reading keeps its existing account mode');
  const cookieSource = fs.readFileSync('modules/maglev-engine/src/MaglevCookies.ts', 'utf8');
  function bridge(native) {
    const mod = { exports: {} };
    vm.runInNewContext(ts.transpileModule(cookieSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
      { module: mod, exports: mod.exports, require: () => ({ Platform: { OS: 'android' }, requireOptionalNativeModule: () => native }) });
    return mod.exports;
  }
  for (const native of [null, {}, { getLinkHeaders: async () => null }, { getLinkHeaders: async () => { throw Error('unavailable'); } }]) {
    const result = await bridge(native).getLinkHeaders('https://example.test/');
    assert.equal(result.private, true, 'unavailable privacy lookup must hold back the normal session');
  }
  assert.equal((await bridge({ getLinkHeaders: async () => ({}) }).getLinkHeaders('https://example.test/')).private, undefined, 'confirmed regular remains regular');
  const unavailable = await scenario({ direct: true, lookup: () => bridge(null).getLinkHeaders('https://example.test/') });
  assert.equal(unavailable.calls[0]?.mode, 'off', 'failed lookup stays off for actual page read');
  assert.equal(unavailable.stats.length, 0, 'failed lookup does not record site use');
  const options = fs.readFileSync('app/download-options.tsx', 'utf8');
  const downloadStart = options.indexOf('const download = async (queued = false) => {');
  const downloadEnd = options.indexOf('  // The check a tap waited', downloadStart);
  assert(downloadStart >= 0 && downloadEnd > downloadStart, 'Download options save callback exists');
  const downloadCode = ts.transpileModule(options.slice(downloadStart, downloadEnd) + '\ndownload', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  async function saveAudio(privateOpen) {
    let coverCalls = 0, saved;
    const noop = () => {};
    const state = {
      info: { thumbnail: 'https://example.test/cover', id: 'a', title: 'Audio' },
      picked: { video: { url: 'https://example.test/audio' }, ext: 'm4a' },
      itemMode: false, addingRef: { current: false }, needsLanguage: false, requestedPost: {}, activeMode: 'audio', itemTiles: [],
      refreshingRef: { current: false }, startAfterReadRef: {}, readAt: Date.now(), privateOpen, accountOn: false,
      postPickKey: () => 'audio', answerIsFresh: () => true, partsOption: () => null, audioSave: { ext: 'm4a', audioFormat: 'm4a' }, audioFormat: 'm4a',
      fetchCover: async () => { coverCalls++; return '/tmp/cover'; }, coverPath: x => x, dropCover: noop,
      engineHeaders: () => ({}), spotlight: null, url: 'https://example.test/song', statsOption: () => ({}), audioFormatOf: () => 'm4a',
      durationSec: null, baseName: 'Audio', sanitizeFileName: x => x, saveOptions: () => ({}), save: { target: null, remember: noop },
      videoPrefs: {}, partsSegments: () => ({}), startDownload: async (url, args) => { saved = args; return { ok: true, id: 'x' }; },
      noteAdded: noop, haptic: noop, settleMorph: async () => {}, leftRef: { current: true },
      setQueuedAdd: noop, setStartAfterRead: noop, setRefresh: noop, setAdding: noop, setAddError: noop, setAddStopped: noop,
    };
    await vm.runInNewContext(downloadCode, state)();
    return { coverCalls, saved };
  }
  const privateAudio = await saveAudio(true);
  assert.equal(privateAudio.coverCalls, 0, 'saving private audio must not fetch its cover');
  assert.equal(privateAudio.saved.audioCoverPath, undefined, 'private audio has no cached cover');
  const regularAudio = await saveAudio(false);
  assert.equal(regularAudio.coverCalls, 1, 'regular audio can still fetch its cover');
  assert.equal(regularAudio.saved.audioCoverPath, '/tmp/cover', 'regular audio keeps its cover');
  console.log('private page read checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
