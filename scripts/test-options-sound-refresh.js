// Run the tap, reader callback and pending-download effect with the real sound selector.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const source = fs.readFileSync('app/download-options.tsx', 'utf8');
function between(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from, start);
  return source.slice(from, to);
}
const read = between('const startRead = useCallback(', '// Update now:');
const tap = between('const download = async (queued = false)', '// The check a tap waited');
const effect = between('// The check a tap waited', '// ---------- Waiting for a tap');
const code = ts.transpileModule(read + tap + '\nfunction render() {\n' + effect + '\n}\n;({ startRead, download, render })',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

// The answer went stale behind the form: the suggested file name follows what you picked, not the default quality.
async function nameAfterReadAgain(video, options, { pickKey, mode = 'video', typed = null }) {
  const ref = current => ({ current }), noop = () => {};
  const format = height => ({ format_id: String(height), url: `https://cdn.example.test/${height}.mp4`, ext: 'mp4', protocol: 'https', vcodec: 'avc1.4d401f', acodec: 'mp4a.40.2', height, width: height * 2 });
  let name = typed ?? 'before';
  const ctx = {
    ...video, ...options, ...Object.fromEntries([...code.matchAll(/\bset[A-Z]\w+/g)].map(([key]) => [key, noop])),
    setBaseName: change => { name = change(name); }, nameTouchedRef: ref(typed !== null), modeRef: ref({ mode, touched: true, pickKey }),
    useCallback: fn => fn, setTimeout: noop, cancelRead: noop, dropLimit: noop, msLeftOfReadLimit: () => 100,
    url: 'https://example.test/v', since: null, file: false, privateOpen: false, router: {}, videoPrefs: { streamQuality: '1080p' },
    loadPlaybackSupport: async () => null, token: ref(0), readIdRef: ref(null), limitTimer: ref(null), refreshingRef: ref(false), addingRef: ref(false),
    startAfterReadRef: ref(false), accountModeRef: ref(null), accountAnswerRef: ref(false), previousTiles: ref([]), subtitleSettingsRef: ref({}),
    maglevEngine: { videoSitesOptions: async () => ({ ok: true, readAt: 2, json: JSON.stringify({ id: '1', title: 'Clip', formats: [format(1080), format(288)] }) }) },
  };
  await vm.runInNewContext(code, ctx).startRead(true, null, true);
  return name;
}

async function scenario(video, options, queued, alreadyReading, blocked) {
  const { read: original, track } = JSON.parse(fs.readFileSync('scripts/fixtures/video-sites/format-safety.json', 'utf8')).selectedLanguageDoesNotUseUnknownPicture;
  const fresh = structuredClone(original);
  const german = fresh.formats.find(f => f.language === track);
  german.url += '?renewed';
  if (blocked === 'locked') german.has_drm = true;
  if (blocked === 'removed') fresh.formats = fresh.formats.filter(f => f.format_id === 'picture');
  let selected = track, tick = 0, message, finish;
  const saves = [];
  const ref = current => ({ current }), noop = () => {};
  const ctx = {
    ...video, ...Object.fromEntries([...code.matchAll(/\bset[A-Z]\w+/g)].map(([key]) => [key, noop])), optionKey: () => 'row',
    info: video.buildVideoSiteInfo(original, { track }), activeMode: 'audio', itemMode: false,
    downloadOptionsNotice: (await import('../constants/copy.ts')).downloadOptionsNotice,
    qualityPick: 'best', C: options.OPTIONS_COPY, itemTiles: [], quietChoice: ref(null), requestedPost: ref(''), requestedTrack: ref(null), needsLanguage: false, startTick: 0,
    postPickKey: () => 'audio', postItemTiles: () => [], postChangedSince: () => false, readAt: 1, answerIsFresh: n => n === 2,
    setReadAt: n => { ctx.readAt = n; }, setTrackKey: change => { selected = typeof change === 'function' ? change(selected) : change; },
    setStartTick: change => { tick = change(tick); }, setAddError: text => { message = text; },
    useCallback: fn => fn, useEffect: fn => fn(), setTimeout: noop, cancelRead: noop, dropLimit: noop, msLeftOfReadLimit: () => 100,
    url: 'https://example.test/song', since: null, file: false, privateOpen: false, router: {},
    loadPlaybackSupport: async () => null, modeChoices: () => [], activeModeOf: () => 'audio', videoPrefs: {},
    token: ref(0), readIdRef: ref(null), limitTimer: ref(null), refreshingRef: ref(false), addingRef: ref(false),
    startAfterReadRef: ref(false), queuedAfterReadRef: ref(false), accountModeRef: ref(null), previousTiles: ref([]),
    modeRef: ref({ mode: 'audio' }), leftRef: ref(true), maglevEngine: { videoSitesOptions: () => new Promise(resolve => { finish = resolve; }) },
    audioSave: null, audioFormat: 'original', audioLanguageOption: () => ({}), partsOption: () => null, partsSegments: noop, fetchCover: async () => null, coverPath: noop, dropCover: noop,
    engineHeaders: noop, statsOption: noop, spotlight: null, audioFormatOf: noop, durationSec: null, baseName: 'Song',
    sanitizeFileName: x => x, saveOptions: noop, save: { remember: noop }, noteAdded: noop, haptic: noop,
    settleMorph: noop, showNotice: noop, queuedNotice: noop,
    startDownload: async (link, opts) => { saves.push([link, !!opts.queued]); return { ok: true, id: 'x' }; },
  };
  ctx.picked = ctx.info.options.find(o => o.audioOnly);
  assert.equal(ctx.info.trackKey, track);
  const screen = vm.runInNewContext(code, ctx);
  if (alreadyReading) void screen.startRead(true, null, true);
  await screen.download(queued);
  assert.equal(ctx.startAfterReadRef.current, true);
  finish({ ok: true, readAt: 2, json: JSON.stringify(fresh) });
  await new Promise(resolve => setImmediate(resolve));
  ctx.startTick = tick;
  ctx.info = video.buildVideoSiteInfo(fresh, { track: selected });
  ctx.picked = ctx.info.options.find(o => o.audioOnly);
  ctx.track = ctx.info.audioTracks.find(t => t.key === ctx.info.trackKey);
  screen.render();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctx.startAfterReadRef.current, false);
  if (blocked) {
    assert.notEqual(ctx.info.trackKey, track);
    if (blocked === 'removed') assert.equal(ctx.info.trackKey, null);
    assert.deepEqual(saves, [], 'a blocked selection needs confirmation before the fallback starts');
    assert.match(message, /sound track/i);
    await screen.download(queued);
  }
  assert.deepEqual(saves, [[blocked ? ctx.picked.video.url : german.url, queued]]);
}

(async () => {
  const video = await import('../utils/videoSites.ts'), options = await import('../utils/downloadOptions.ts');
  assert.equal(await nameAfterReadAgain(video, options, { pickKey: '288' }), 'Clip 288p');
  assert.equal(await nameAfterReadAgain(video, options, { pickKey: null }), 'Clip 1080p');
  assert.equal(await nameAfterReadAgain(video, options, { pickKey: '720' }), 'Clip 1080p', 'a quality that is gone falls back to the default row');
  assert.equal(await nameAfterReadAgain(video, options, { pickKey: '288', typed: 'Mine' }), 'Mine');
  console.log('PASS the file name follows the picked quality after the page is read again');
  for (const blocked of [false, 'locked', 'removed']) for (const queued of [false, true]) for (const running of [false, true]) {
    await scenario(video, options, queued, running, blocked);
    console.log('PASS', blocked || 'retained', queued ? 'queue' : 'download', running ? 'already refreshing' : 'expired at tap');
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
