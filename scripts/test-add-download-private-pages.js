// Run the real Add a link callbacks with controlled browser and reader boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('app/add-download.tsx', 'utf8');
const from = source.indexOf('const showReadError = useCallback(');
const to = source.indexOf('  // Update now:', from);
assert(from >= 0 && to > from);
const closeFrom = source.indexOf('const close = useCallback(');
const closeTo = source.indexOf('  // Back to a blank slate', closeFrom);
assert(closeFrom >= 0 && closeTo > closeFrom);
const effectFrom = source.indexOf('  useEffect(() => {\n    leftRef.current = false;');
const effectTo = source.indexOf('  }, [cancelRead]);', effectFrom) + '  }, [cancelRead]);'.length;
assert(effectFrom >= 0 && effectTo > effectFrom);
const code = ts.transpileModule(source.slice(effectFrom, effectTo) + source.slice(closeFrom, closeTo) + source.slice(from, to) + '\n({ submit, close })', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

async function scenario({ watch = false, privateAtStart = true, slow = false, direct = false, photos = false, repeat = false, failure = false, stream = false, playlist = false, music = false, nextLink = false, delayedClose = false, lookup = null, ended = null } = {}) {
  const calls = [], pushes = [], stats = [], peeks = [], phases = [], uses = [], notes = [];
  const codes = [], streams = [];
  let checks = 0, probes = 0, releaseLookup, unmount;
  const noop = () => {};
  const setters = Object.fromEntries(['Phase','PageRead','Peek','StreamAllowLan','StreamItem','Probe','BaseName','Site','OptionId','SoundOverride','SignInUse','SiteCode','SiteDetails','NoVideo','NotAFile','ReaderOld','ErrorView','SignInLink','Message','DetectedPrivate'].map(x => ['set' + x, noop]));
  const ctx = {
    ...setters, setPhase: p => phases.push(p), setSiteCode: c => codes.push(c), setSignInUse: use => uses.push(use), privateAccountRef: { current: false }, noteAccountPress: link => notes.push(link),
    isNoVideoError: () => false, errorEndsHere: () => false, errorOffersBrowser: () => false, offersReaderUpdate: () => false, linkKind: () => 'page',
    videoReadErrorTitle: () => '', videoSiteErrorMessage: () => '', isPostLink: () => false, useCallback: fn => fn, useEffect: fn => { unmount = fn(); }, privateOpen: false, token: { current: 0 }, urlRef: { current: '' },
    readIdRef: { current: null }, linkHeadersRef: { current: {} }, privateLinkRef: { current: false }, allowLanRef: {},
    handed: { current: { url: 'https://example.test/page', page: '', file: ended !== null, ended, details: ended ? { site: 'example.test' } : null } }, leftRef: { current: false }, streamQualityRef: { current: 'best' },
    Promise, setTimeout: slow ? (fn, ms) => ms === 5000 ? setTimeout(fn, 0) : setTimeout(fn, ms) : setTimeout, clearTimeout,
    CHECK_ALONE_MS: 5000, PAGE_READ_MS: 20000, PAGE_READ_KEEPS: new Set(),
    cancelRead: noop, resetState: noop, leave: noop, normalizeIncoming: x => x, isTorrentSource: () => false,
    infoHashToMagnet: () => null, isDownloadLink: () => true, isCloudShareLink: () => false,
    isPlaylistUrl: () => playlist, isMusicLink: () => music, isVideoLink: () => direct || music,
    getLinkHeaders: async () => delayedClose ? await new Promise(resolve => { releaseLookup = resolve; }) : lookup ? await lookup() : ({ private: privateAtStart && checks++ === 0 }),
    privateReadMode: (mode, priv) => priv && mode !== 'on' ? 'off' : mode,
    streamKindOfLink: () => watch ? 'hls' : null, probeStream: () => assert.fail('watch path must use the content probe first'), selectStream: x => x, setStreamItem: x => streams.push(x),
    probeUrl: async () => stream ? { ok: false, code: 'IS_STREAM' } : ++probes && slow ? new Promise(resolve => setTimeout(() => resolve({ ok: true, name: 'file' }), 25)) : failure ? ({ ok: false, code: 'NOT_A_FILE' }) : ({ ok: true, name: 'file' }),
    probeErrorView: () => ({ expired: false }),
    mayBeReaderPage: () => !watch, afterCheck: () => stream || watch ? 'final' : 'page', isEngineStopped: () => false,
    loadPlaybackSupport: async () => null, buildVideoSiteInfo: () => ({ photos: photos ? [{}] : [], options: [{ id: 'v' }] }),
    defaultVideoOption: x => x[0], suggestedBaseName: () => 'name', splitName: () => ({ base: 'file' }),
    foundOnParam: () => ({}), isSignInCode: () => false,
    router: { push: x => pushes.push(x), replace: x => pushes.push(x) },
    maglevEngine: { noteNewsUse: x => stats.push(x), videoSitesPeek: async url => { peeks.push(url); return null; }, videoSitesCancel: noop,
      videoSitesResolve: async (url, id, fresh, mode) => { calls.push({ url, mode, id }); return { ok: true, json: '{"formats":[{}]}', signIn: { used: mode === 'on', site: 'example.test' } }; } },
  };
  const app = vm.runInNewContext(code, ctx);
  const pending = app.submit(watch ? 'https://example.test/watch/m3u8?asset=1' : 'https://example.test/page');
  if (delayedClose) { await Promise.resolve(); if (delayedClose === 'unmount') unmount(); else app.close(); releaseLookup({}); }
  await pending;
  if (repeat) await app.submit('https://example.test/page', false, true, repeat === 'plain' ? 'auto' : 'on');
  if (nextLink) await app.submit('https://example.test/other');
  return { streams, account: ctx.privateAccountRef.current, uses, notes, codes, probes, calls, pushes, stats, peeks, phases, headers: ctx.linkHeadersRef.current };
}
(async () => {
  const ordinary = await scenario({ watch: true });
  assert.equal(ordinary.streams.length, 0);
  assert.equal(ordinary.phases.at(-1), 'ready');
  const manifest = await scenario({ watch: true, stream: true });
  assert.equal(manifest.streams.length, 1);
  assert.equal(manifest.streams[0].stream, null);
  const opaque = await scenario({ stream: true });
  assert.equal(opaque.streams.length, 1);
  assert.equal(opaque.streams[0].private, true);
  assert.equal(opaque.streams[0].stream, null, 'IS_STREAM can mean a dynamic DASH manifest');
  assert.equal(opaque.streams[0].ext, null);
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
  assert.deepEqual(retry.calls.map(x => x.mode), ['off', 'on'], 'Try again with my account is honoured for a private link');
  assert(retry.calls.every(x => x.id.startsWith('add-private-')), 'the reader keeps nothing of a private read, also after private browsing closes');
  assert(retry.account && retry.uses.every(x => x === null) && !retry.stats.length && !retry.peeks.length, 'it asks nothing about next time and records no site');
  const plain = await scenario({ repeat: 'plain' });
  assert.deepEqual([plain.calls.map(x => x.mode), plain.account], [['off', 'off'], false], 'Try again leaves the account out');
  const other = await scenario({ repeat: true, nextLink: true });
  assert.deepEqual([other.calls.map(x => x.mode), other.account], [['off', 'on', undefined], false], 'the press never goes on to another link');
  const album = await scenario({ repeat: true, photos: true });
  assert.deepEqual([album.notes, album.pushes.map(x => x.params.account)], [['https://example.test/page'], ['off', 'off']], 'photo options get the press in memory, never in the route');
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
  // Download options read the page, and the server is asked here, once. When it names no file, that read's ending is shown.
  const named = await scenario({ ended: 'SITE_NEEDS_LOGIN' });
  assert.deepEqual([named.probes, named.calls.length, named.phases.at(-1)], [1, 0, 'ready'], 'a file the server names late is offered');
  const unnamed = await scenario({ ended: 'SITE_NEEDS_LOGIN', failure: true });
  assert.deepEqual([unnamed.probes, unnamed.calls.length, unnamed.codes.at(-1), unnamed.phases.at(-1)], [1, 0, 'SITE_NEEDS_LOGIN', 'error'], 'no file: the read says what it met');
  for (const [end, path] of [['PLAYLIST', '/choose-videos'], ['PHOTOS', '/download-options']]) {
    const x = await scenario({ ended: end, failure: true });
    assert.deepEqual([x.probes, x.calls.length, x.pushes[0]?.pathname, x.pushes[0]?.params.private, x.pushes[0]?.params.file], [1, 0, path, '1', undefined], end);
  }
  const again = await scenario({ ended: 'READ_TIMEOUT', failure: true, repeat: true });
  assert.equal(again.calls.length, 1, 'Try again reads the page again');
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
      itemMode: false, addingRef: { current: false }, needsLanguage: false, quietChoice: { current: null }, requestedPost: {}, activeMode: 'audio', itemTiles: [],
      refreshingRef: { current: false }, startAfterReadRef: {}, readAt: Date.now(), privateOpen, accountOn: false,
      postPickKey: () => 'audio', answerIsFresh: () => true, audioLanguageOption: () => ({}), partsOption: () => null, audioSave: { ext: 'm4a', audioFormat: 'm4a' }, audioFormat: 'm4a',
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
  assert.equal(privateAudio.saved.audioCoverUrl, undefined, 'private audio sends no thumbnail URL');
  const regularAudio = await saveAudio(false);
  assert.equal(regularAudio.coverCalls, 0, 'the screen never waits for a thumbnail');
  assert.equal(regularAudio.saved.audioCoverUrl, 'https://example.test/cover', 'regular audio passes the thumbnail to native staging');
  console.log('private page read checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
