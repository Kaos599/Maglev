// Exercise the actual Options callbacks, row selection and audio ladder. Stop at the engine boundary.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync(require.resolve('../app/download-options.tsx'), 'utf8');

function between(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from, start);
  return source.slice(from, to);
}

const callbacks = [
  between('const startRead = useCallback(', '// Update now:'),
  between('const download = async (queued = false)', '// The check a tap waited'),
  'function render() {',
  between('const info = useMemo(', 'const spotlight ='),
  between('const selectedTier = ', '// Two tiles a row'),
  between('const audioRow = displayed.find', "// A photo's size"),
  'Object.assign(globalThis, { info, activeMode, itemMode, picked, qualityPick, selectedTier, track, audioSave, audioFormat, durationSec });',
  between('// The check a tap waited', '// ---------- Waiting for a tap'),
  '} ({ startRead, download, render })',
].join('\n');
const code = ts.transpileModule(callbacks, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

const sound = (id, language, rank, stream = false) => ({
  format_id: id, language, language_preference: rank, abr: 128, vcodec: 'none', acodec: 'mp4a.40.2', ext: 'm4a',
  protocol: stream ? 'm3u8_native' : 'https', url: `https://media.test/${id}.${stream ? 'm3u8' : 'm4a'}`,
});
const picture = { ...sound('picture', null, null), height: 720, vcodec: 'avc1.4d401f', acodec: 'none', ext: 'mp4', url: 'https://media.test/v.mp4' };

async function run(modules, { before, after, tier = null, chosen = null, queued = false, running = false, beforeTap = false, mode = 'audio', review = true, expected, notice }) {
  const noop = () => {}, ref = current => ({ current });
  const saves = [], probes = [];
  let finish, message, reads = 0;
  const ctx = {
    ...modules, C: modules.OPTIONS_COPY, ...Object.fromEntries([...code.matchAll(/\bset[A-Z]\w+/g)].map(([name]) => [name, noop])),
    raw: { formats: before }, mode, modeTouched: true, support: null, tier, trackKey: chosen, pickKey: null,
    mp3Pick: null, formatPick: null, rungPick: null, videoPrefs: { audioFormat: 'best', audioQuality: 'best', soundLanguage: 'original' },
    quietChoice: ref(null), requestedPost: ref(''), requestedTrack: ref(null), previousTiles: ref([]), itemTiles: [], needsLanguage: false, subsOn: false,
    useCallback: f => f, useEffect: f => f(), useMemo: f => f(), setTimeout: noop, cancelRead: noop, dropLimit: noop,
    readAt: 1, startTick: 0, answerIsFresh: time => time === 2,
    setReadAt: time => { ctx.readAt = time; }, setRaw: raw => { ctx.raw = raw; },
    setTier: value => { ctx.tier = value; },
    setTrackKey: change => { ctx.trackKey = typeof change === 'function' ? change(ctx.trackKey) : change; },
    setStartTick: update => { ctx.startTick = update(ctx.startTick); }, setAddError: text => { message = text; },
    url: 'https://media.test/page', since: null, file: false, privateOpen: false, router: {}, loadPlaybackSupport: async () => null,
    token: ref(0), readIdRef: ref(null), limitTimer: ref(null), refreshingRef: ref(false), addingRef: ref(false),
    startAfterReadRef: ref(false), queuedAfterReadRef: ref(false), accountModeRef: ref(null), modeRef: ref({ mode }), leftRef: ref(true),
    maglevEngine: { videoSitesOptions: () => new Promise(resolve => { reads++; finish = resolve; }) },
    partsSegments: noop, fetchCover: async () => null, coverPath: noop, dropCover: noop, statsOption: noop, spotlight: null,
    audioFormatOf: noop, videoFormat: noop, baseName: 'Song', sanitizeFileName: x => x, saveOptions: noop,
    save: { remember: noop }, noteAdded: noop, haptic: noop, settleMorph: noop, showNotice: noop, queuedNotice: noop,
    probeStream: async link => {
      probes.push(link);
      return { ok: true, kind: 'hls', audioTracks: [], variants: [{ id: 'a', codecs: 'mp4a.40.2', bandwidth: 128000 }] };
    },
    startDownload: async (link, opts) => {
      saves.push([opts.parts?.audio.url ?? link, !!opts.queued, !!opts.paused, opts.stream?.variantId]);
      return { ok: true, id: 'x' };
    },
  };
  const screen = vm.runInNewContext(code, ctx);
  screen.render();
  assert.equal(ctx.activeMode, mode);
  assert.equal((ctx.picked.audio ?? ctx.picked.video).url, before[0].url);
  ctx.modeRef.current.visible = mode === 'video' ? modules.optionSoundIdentity(ctx.picked, ctx.qualityPick) : null;
  if (running || beforeTap) void screen.startRead(true, null, true);
  if (!beforeTap) await screen.download(queued);
  assert.equal(reads, 1);
  assert.equal(ctx.startAfterReadRef.current, !beforeTap);
  assert.deepEqual(saves, []);
  finish({ ok: true, readAt: 2, json: JSON.stringify({ formats: after }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctx.startTick, beforeTap ? 0 : 1);
  screen.render();
  if (beforeTap) await screen.download(queued);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctx.startAfterReadRef.current, false);
  if (review) {
    assert.deepEqual(saves, [], 'a changed or unverified sound must wait for a fresh tap');
    assert.deepEqual(probes, [], 'do not open a replacement playlist before confirmation');
    if (!notice) assert.match(message, /sound track/i);
    if (notice) assert.match(message, notice);
    screen.render();
    assert.deepEqual(saves, []);
    await screen.download(queued);
  }
  const target = expected ?? after[0];
  const stream = target.protocol === 'm3u8_native';
  assert.equal(reads, 1);
  assert.deepEqual(probes, stream ? [target.url] : []);
  assert.deepEqual(saves, [[target.url, queued, queued, stream ? 'a' : undefined]]);
}

async function checkSoundRefresh() {
  const modules = Object.assign({}, ...await Promise.all([
    import('../constants/copy.ts'), import('../utils/videoSites.ts'), import('../utils/downloadOptions.ts'), import('../utils/audioLadder.ts'), import('../utils/videoSiteStream.ts'),
  ]));
  const english = sound('original', 'en', 10, true);
  const german = sound('dub', 'de', -1);
  const cases = [];
  for (const queued of [false, true]) for (const running of [false, true]) for (const stream of [false, true]) {
    const dub = sound('dub', 'de', -1, stream);
    const name = [queued ? 'queue' : 'download', running ? 'during refresh' : 'expired', stream ? 'playlist' : 'file'].join(' ');
    cases.push([name, { before: [english, dub], after: [dub], queued, running, notice: /German/ }]);
    cases.push([name + ' keeps the same sound', {
      before: [english], after: [sound('renewed', 'EN', 10, stream)], queued, running, review: false,
    }]);
  }
  const plain = sound('english', 'en', 10);
  const low = { ...plain, abr: 48, url: plain.url + '?48' };
  const mid = { ...plain, abr: 96, url: plain.url + '?96' };
  const fresh = { ...mid, abr: 95.9, url: mid.url + '-fresh' };
  const smallPicture = { ...picture, height: 144 };
  for (const queued of [false, true]) {
    cases.push([`quiet refresh lost the chosen rate before ${queued ? 'queue' : 'download'}`, {
      before: [mid, low, plain, picture], after: [plain, low, picture], mode: 'video', tier: 'kbps-96',
      beforeTap: true, queued, notice: /quality you picked has changed/,
    }]);
  }
  const renewed = { ...german, url: german.url + '?renewed' };
  const germanPlaylist = sound('german-list', 'de', -1, true);
  const unknown = sound('unknown', null, null);
  const unnamed = { ...picture, acodec: 'mp4a.40.2', language: null };
  const combined = { ...picture, acodec: 'mp4a.40.2', language: 'de', language_preference: -1 };
  cases.push(
    ...[true, false].flatMap(beforeTap => [true, false].map(queued => [
      'named video changes from 240p after refresh', {
        before: [{ ...combined, height: 240, filesize: 11000000 }], after: [{ ...combined, filesize: 117000000 }],
        mode: 'video', beforeTap, queued, notice: /quality you picked has changed/,
      },
    ])),
    ['same row grows after refresh', { before: [{ ...combined, filesize: 11000000 }], after: [{ ...combined, filesize: 117000000 }], mode: 'video', notice: /quality you picked has changed/ }],
    ['explicit German survives reordering and a new URL', { before: [german, plain], after: [plain, renewed], expected: renewed, chosen: 'de', review: false }],
    ['explicit German stays selected when only its playlist remains', {
      before: [german, plain], after: [plain, germanPlaylist], expected: germanPlaylist, chosen: 'de', review: false, queued: true,
    }],
    ['explicit track locked', { before: [german, plain], after: [plain, { ...german, has_drm: true }], chosen: 'de' }],
    ['same language, different description', { before: [english], after: [{ ...english, format_note: 'audio description' }], notice: /English.*audio description/i }],
    ['same language, new rank', { before: [plain], after: [{ ...plain, language_preference: -1 }], chosen: 'en' }],
    ['unlabelled on both reads', { before: [unknown], after: [{ ...unknown, url: unknown.url + '?new' }], review: false }],
    ['undetermined language on both reads', { before: [{ ...unknown, language: 'und' }], after: [{ ...unknown, language: 'und' }], review: false, queued: true }],
    ['a language that went away', { before: [plain], after: [{ ...plain, language: null }], notice: /confirm the sound track/i }],
    ['a language that appeared', { before: [unknown], after: [{ ...unknown, language: 'en' }], notice: /now English/ }],
    ['an unnamed video keeps its height', { before: [unnamed], after: [{ ...unnamed, url: unnamed.url + '?new' }], mode: 'video', review: false }],
    ['an unnamed video changes its height', { before: [unnamed], after: [{ ...unnamed, height: 360 }], mode: 'video', notice: /quality you picked has changed/ }],
    ['unnamed sound at another bitrate', { before: [unknown], after: [{ ...unknown, abr: 48 }], notice: /quality you picked has changed/ }],
    ['same language switches from video to audio', { before: [german, picture], after: [renewed], mode: 'video', chosen: 'de' }],
    ['same language different region', { before: [{ ...plain, language: 'pt-BR' }], after: [{ ...plain, language: 'pt-PT' }], notice: /Portuguese \(Portugal\)/ }],
    ['joined video keeps the picked intermediate bitrate after refresh', {
      before: [{ ...plain, abr: 96, url: plain.url + '?old' }, { ...plain, abr: 48 }, plain, picture], after: [plain, { ...plain, abr: 48 }, picture, { ...plain, abr: 96, url: plain.url + '?fresh' }],
      expected: { ...plain, url: plain.url + '?fresh' }, mode: 'video', tier: 'kbps-96', review: false,
    }],
    ['picked 96 becomes the lowest rate on refresh', {
      before: [mid, low, plain, picture], after: [plain, fresh, picture], expected: fresh, mode: 'video', tier: 'kbps-96', review: false,
    }],
    ['picked 96 becomes the highest rate while a low-resolution queue tap waits', {
      before: [mid, low, plain, smallPicture], after: [low, fresh, smallPicture], expected: fresh, mode: 'video', tier: 'kbps-96', review: false, running: true, queued: true,
    }],
    ['picked lowest rate becomes an intermediate rate', {
      before: [mid, plain, picture], after: [plain, fresh, low, picture], expected: fresh, mode: 'video', tier: 'kbps-96', review: false,
    }],
    ['picked highest rate becomes an intermediate rate', {
      before: [mid, low, smallPicture], after: [plain, fresh, low, smallPicture], expected: fresh, mode: 'video', tier: 'kbps-96', review: false,
    }],
    ['lost explicit video rate waits for confirmation even for the same named language', {
      before: [mid, low, plain, picture], after: [plain, low, picture], mode: 'video', tier: 'kbps-96', notice: /quality you picked has changed/,
    }],
    ['an automatic video rate follows the refreshed low-resolution default', {
      before: [low, mid, plain, smallPicture], after: [fresh, plain, smallPicture], mode: 'video', review: false,
    }],
    ['joined video preserves explicit sound', { before: [german, plain, picture], after: [plain, picture, renewed], expected: renewed, mode: 'video', chosen: 'de', review: false }],
    ['combined video changes language', { before: [combined], after: [{ ...combined, language: 'en' }], mode: 'video' }],
  );
  // One address with several languages, and a row that doesn't say which: nothing confirms it, also when neither read did.
  const shared = { audioOnly: true, audio: null, video: { url: 'https://media.test/master.m3u8', headers: {}, size: null, sharedStreamSoundConflict: true } };
  assert.equal(modules.optionSoundIdentity(shared, 'best'), null);
  assert.equal(modules.optionSoundIdentity({ ...shared, video: { ...shared.video, sharedStreamSoundConflict: undefined } }, 'best').label, null);
  const errors = [];
  for (const [name, scenario] of cases) {
    try { await run(modules, scenario); }
    catch (e) { errors.push(name + ': ' + e.stack); }
  }
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log('  ok   Download options sound refresh (' + cases.length + ' scenarios)');
}

module.exports = checkSoundRefresh;
if (require.main === module) checkSoundRefresh().catch(e => { console.error(e); process.exitCode = 1; });
