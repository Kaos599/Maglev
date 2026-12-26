// Exercise the actual Options and Transfers callbacks, then check the native call sites of the Kotlin policy tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const read = path => fs.readFileSync(path, 'utf8');
const options = read('app/download-options.tsx');
const rows = read('components/transfers/WorkRows.tsx');
const native = name => read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/' + name + '.kt');
const sites = native('VideoSites'), jobs = native('VideoJobs'), lyrics = native('LyricsStaging');
const url = 'https://example.test/song';
function callback(source, start, end, name, context) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from);
  const code = ts.transpileModule(source.slice(from, to), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const setters = Object.fromEntries([...code.matchAll(/\bset[A-Z]\w+/g)].map(([key]) => [key, () => {}]));
  return vm.runInNewContext(code + '\n;' + name, { ...setters, ...context });
}

async function open(privateOpen, used, mode, marked = false, explicit, holder = 'options-held', reload = false) {
  const state = { lookups: 0 }, ref = current => ({ current });
  const account = ref(privateOpen ? 'off' : null);
  const start = callback(options, 'const startRead =', '// Update now:', 'startRead', {
    READ_WITH_ACCOUNT: 'maglev_read_with_account', privateOpen, url, file: false, since: null, accountModeRef: account,
    useCallback: fn => fn, cancelRead() {}, dropLimit() {}, msLeftOfReadLimit: () => 1000, setTimeout: () => 0,
    readIdRef: ref(null), limitTimer: ref(null), refreshingRef: ref(false), token: ref(0), startAfterReadRef: ref(false),
    previousTiles: ref(null), modeRef: ref({ mode: 'video' }), videoPrefs: {}, router: {},
    privateReadMode: m => m, loadPlaybackSupport: async () => null, buildVideoSiteInfo: () => ({ photos: [], videoItems: [], options: [{}] }),
    defaultVideoOption: () => ({}), postItemTiles: () => [], postChangedSince: () => false, modeChoices: () => [], activeModeOf: () => 'video',
    isPostLink: () => false, isMusicLink: () => false, linkKind: () => 'page', videoSiteErrorMessage: () => 'failed',
    setPhase: p => { state.phase = p; }, setRaw: () => { state.accepted = true; },
    maglevEngine: {
      noteNewsUse() {},
      signInStatus: async () => { state.lookups++; return { ok: false }; },
      videoSitesOptions: async (...args) => {
        state.sent = args[5];
        return { ok: true, signIn: { used, explicit, site: 'example.test' }, json: JSON.stringify({ formats: [{}], maglev_read_with_account: marked }) };
      },
    },
  });
  await start(false, holder, false, false, mode);
  if (reload) await start(true, null, false, false, reload === 'revoke' ? 'off' : undefined);
  return { ...state, mode: account.current };
}

function recover(hidden) {
  let route;
  const fix = callback(rows, 'function jobFix(', 'function jobRow(', 'jobFix', {
    C: { openJob: 'Open' }, quickShareCopy: { video: { openInBrowser: 'Browser' } },
    openBrowser: () => { route = 'browser'; },
  });
  fix({ private: hidden, action: 'open_browser', code: 'SITE_NO_VIDEO', url }, { push: to => { route = to; } }).onPress();
  return JSON.parse(JSON.stringify(route));
}

// Joined videos have a second cover path. Their tags are handed to VideoEmbed after the add.
async function save(privateOpen, activeMode, accountOn = false) {
  let saved;
  const noop = () => {};
  const download = callback(options, 'const download = async (queued = false)', '// The check a tap waited', 'download', {
    privateOpen, activeMode, url, info: { thumbnail: url + '/cover', title: 'Track', artist: 'Artist', lyricsCaptions: 'en' },
    picked: { video: { url }, ext: 'mp4' }, itemMode: false, addingRef: {}, needsLanguage: false, requestedPost: {},
    refreshingRef: {}, startAfterReadRef: {}, readAt: 1, postPickKey: noop, answerIsFresh: () => true,
    partsOption: () => activeMode === 'video' ? {} : null, audioSave: { ext: 'm4a', audioFormat: 'm4a' },
    audioFormat: 'm4a', fetchCover: async () => 'cover', coverPath: x => x, dropCover: noop, itemTiles: [],
    engineHeaders: noop, spotlight: null, statsOption: stats => ({ stats }), audioFormatOf: noop, videoFormat: noop,
    durationSec: null, baseName: 'Track', sanitizeFileName: x => x, saveOptions: noop, save: { remember: noop },
    videoPrefs: { embedInVideo: true }, videoTagsOf: ({ title, thumbnail }) => ({ title, thumbnail }),
    partsSegments: noop, postVideoOrigin: noop, subsOn: false, accountOn,
    startDownload: async (_, args) => { saved = args; return { ok: true, id: '1' }; },
    noteAdded: noop, haptic: noop, settleMorph: noop, leftRef: { current: true },
  });
  await download();
  return saved;
}

async function ticket(privateOpen, leave) {
  let taken = 0, opened = 0;
  const cleanups = [];
  const effect = fn => { const end = fn(); if (end) cleanups.push(end); };
  callback(options, 'const ticket =', 'const holder =', 'ticket', {
    params: { private: privateOpen ? '1' : undefined, signInTicket: 'one-use' }, url,
    useRef: current => ({ current }), useEffect: effect, useLayoutEffect: effect,
    router: { setParams() {} }, openSignInTab() { opened++; },
    maglevEngine: { signInTakeTicket: async () => { taken++; return { ok: true, site: 'example.test' }; } },
  });
  if (leave) cleanups.forEach(fn => fn());
  await Promise.resolve();
  return [taken, opened];
}

const checks = {
  async 'a late sign-in ticket cannot open a tab over a replacement private screen'() {
    assert.deepEqual(await ticket(false, false), [1, 1]);
    assert.deepEqual(await ticket(true, false), [0, 0]);
    assert.deepEqual(await ticket(false, true), [1, 0]);
  },
  async 'converted audio preserves captions without a private account or external lyrics lookup'() {
    const hidden = await save(true, 'audio'), normal = await save(false, 'audio');
    assert.equal(hidden.lyricsCaptions, 'en');
    assert.equal(hidden.lyricsPrivate, true);
    assert(hidden.stats.noSite && !hidden.stats.account && !hidden.audioCoverPath);
    assert(!normal.lyricsPrivate && !normal.stats.noSite && normal.audioCoverPath);
  },
  async 'joined video keeps its title without staging a private cover URL'() {
    const hidden = await save(true, 'video'), normal = await save(false, 'video');
    assert.equal(hidden.videoTags.title, 'Track');
    assert(!hidden.videoTags.thumbnail);
    assert.equal(normal.videoTags.thumbnail, url + '/cover');
    assert(jobs.includes('info.copy(thumbnail = null)'));
  },
  async 'normal account handoff and browser recovery still work'() {
    const result = await open(false, true, 'on');
    assert.equal(result.phase, 'open');
    assert.equal(result.lookups, 1);
    assert.equal(result.sent, 'on');
    assert.equal(recover(false), 'browser');
  },
  async 'only a marked card handoff keeps its account for the same private video'() {
    // The UI trusts only native provenance. The JSON bit is never a substitute for it.
    const asked = await open(true, true, undefined, false, true);
    assert.equal(asked.sent, 'off');
    assert.equal(asked.phase, 'open');
    assert.equal(asked.mode, 'on');
    assert.equal(asked.lookups, 0);
    const refresh = await open(true, true, undefined, true, true, 'options-held', true);
    assert.equal(refresh.sent, 'on');
    assert.equal(refresh.phase, 'open');
    const revoked = await open(true, true, undefined, true, true, 'options-held', 'revoke');
    assert.equal(revoked.sent, 'off');
    assert.equal(revoked.mode, 'off');
    assert.equal(revoked.phase, 'error');
    for (const [signal, holder] of [[false, 'options-held'], ['true', 'options-held'], [true, null]]) {
      const rejected = await open(true, true, undefined, true, signal, holder);
      assert(!rejected.accepted && rejected.mode === 'off');
    }
    assert.equal((await open(true, false, undefined, false, true)).mode, 'off');
    const authorized = await save(true, 'audio', true);
    assert(authorized.stats.noSite && authorized.stats.account && authorized.lyricsPrivate);
  },
  async 'private options reject a completed account retry before using its answer'() {
    for (const used of [true, false]) {
      const result = await open(true, used, undefined, !used);
      assert.equal(result.phase, 'error');
      assert(!result.accepted && !result.lookups && result.mode === 'off');
    }
  },
  async 'private options ignore an inherited account choice and skip site status'() {
    const result = await open(true, false, 'on');
    assert.equal(result.sent, 'off');
    assert.equal(result.phase, 'open');
    assert.equal(result.lookups, 0);
  },
  'private handoff detaches incompatible live and preassigned reads'() {
    assert(sites.includes('checkPrivateHolder(takeOver, clean)') && sites.includes('checkPrivateHolder(holder, clean)'));
    assert(sites.includes('read.explicitHolders.remove(from)') && sites.includes('read.explicitHolders.add(to)'));
    assert(sites.includes('read.url == url') && sites.includes('read.mode == SIGN_IN_ON && read.fresh'));
    assert(sites.includes('answer.signIn.copy(explicit = true)') && sites.includes('"explicit" to true'));
  },
  'fresh and restored jobs reject signed answers and cannot grant private retries'() {
    assert(jobs.includes('canUseAnswer(noSession, account, answer)') && jobs.includes('discardAccountAnswer(j)'));
    assert(jobs.includes('if (noSession && usable && account)') && jobs.includes('answer.signIn.explicit'));
    assert(jobs.includes('val account = hidden && explicitAccount(j)'));
    assert(!jobs.includes('hidden && j.optBoolean("account")') && jobs.includes('privatePostSpec(post, account = explicitAccount(j))'));
  },
  'private takeover discards a prepared disk write before the last release'() {
    assert(sites.includes('read.cache.makePrivate()'));
    assert(sites.includes('read.cache.stage { storeAccount('));
    assert(sites.includes('read.cache.release(last = read.holders.isEmpty())'));
  },
  'shared sign-in type and handbook describe the native consent bit'() {
    assert(/interface SignInUse \{[^}]*explicit\?: boolean/.test(read('modules/maglev-engine/src/MaglevEngine.types.ts')));
    assert(read('handbook/engine-boundary.md').includes('signIn.explicit'));
  },
  'off reads leave no URL on disk or host in timing logs'() {
    assert.equal((sites.match(/\bstore\(context, /g) ?? []).length, 1);
    assert(/private fun cacheAnswer\([^]+?read.mode == SIGN_IN_OFF[^]+?read\.cache\.stage \{ if \(!keepsCookies\) store\(context, read.url, text\)/.test(sites));
    assert(!sites.includes('val host = VideoHosts.hostOf(read.url)'));
    assert(sites.includes('!read.memoryOnly && !answer.keepsCookies') && sites.includes('!read.memoryOnly && !read.fresh'));
    assert(sites.includes('if (!memoryOnly) logReadTime(clean, began, "cache")'));
    assert(sites.includes('if (!memoryOnly && !read.memoryOnly) logReadTime'));
    assert(sites.includes('privateReadAt.get()?.let { privateReadAt.remove(); return it }'));
  },
  'older private Transfers actions reopen private options'() {
    assert.deepEqual(recover(true), { pathname: '/download-options', params: { url, private: '1' } });
  },
  'notification and failure share a private recovery decision'() {
    assert.equal((jobs.match(/actionOf\(code, j.optBoolean\("noSession"\)\)/g) ?? []).length, 2);
  },
  'options keep errors, tickets and same-link navigation private'() {
    assert(options.includes("params.private !== '1' && typeof params.signInTicket"));
    assert(options.split('\n').some(line => line.includes('key={') && line.includes('holder') && line.includes('params.private')));
    assert(/offersOtherApps\(.*\) && !privateOpen/.test(options) && /const toBrowser = .* && !privateOpen;/.test(options));
    assert(options.includes("if (!privateOpen && phase === 'error' && errorCode && isSignInCode"));
  },
  'private audio omits cover and public lyrics queries, captions use the captured mode'() {
    assert(options.includes('privateOpen || info.lyricsPrivate') && jobs.includes('!hidden && audio?.wantsCover'));
    assert(lyrics.includes('val hidden = privateDownload(opts)') && lyrics.includes('if (hidden || opts["lyrics_private"] == true) emptyList()'));
    assert(lyrics.includes('if (hidden) VideoSites.SIGN_IN_OFF else VideoSites.SIGN_IN_AUTO'));
    assert(lyrics.includes('captions, queries, signIn)') && lyrics.includes('captions, id, signIn)'));
    assert(/VideoSites.fetchSubtitles\([^\n]+signIn = signIn/.test(lyrics));
  },
};
(async () => {
  for (const [name, test] of Object.entries(checks)) {
    try { await test(); console.log('PASS', name); }
    catch (e) { process.exitCode = 1; console.error('FAIL', name, e.message); }
  }
})();
