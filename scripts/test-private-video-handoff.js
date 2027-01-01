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
const { BROWSER_ACTION_ACCESSIBILITY_LABEL } = require('../utils/signIn.ts');
function callback(source, start, end, name, context) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from);
  const code = ts.transpileModule(source.slice(from, to), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const setters = Object.fromEntries([...code.matchAll(/\bset[A-Z]\w+/g)].map(([key]) => [key, () => {}]));
  return vm.runInNewContext(code + '\n;' + name, { ...setters, ...context });
}

async function open(privateOpen, used, mode, marked = false, explicit, holder = 'options-held', reload = false, timeout = false, again = null) {
  const state = { lookups: 0, cancels: 0 }, ref = current => ({ current });
  const account = ref(privateOpen ? 'off' : null);
  let timer;
  const start = callback(options, 'const startRead =', '// Update now:', 'startRead', {
    READ_WITH_ACCOUNT: 'maglev_read_with_account', privateOpen, url, file: false, since: null, accountModeRef: account,
    useCallback: fn => fn, cancelRead() {}, dropLimit() {}, msLeftOfReadLimit: () => 1000, setTimeout: (fn) => { timer = fn; return 0; },
    readIdRef: ref(null), limitTimer: ref(null), refreshingRef: ref(false), token: ref(0), startAfterReadRef: state.startAfter = ref(false), accountAnswerRef: ref(false), addingRef: ref(false),
    previousTiles: ref(null), modeRef: ref({ mode: 'video' }), videoPrefs: {}, router: {},
    privateReadMode: m => m, loadPlaybackSupport: async () => null, buildVideoSiteInfo: () => ({ photos: [], videoItems: [], audioSources: [], options: [{}] }),
    defaultVideoOption: () => ({}), postItemTiles: () => [], postChangedSince: () => false, modeChoices: () => [], activeModeOf: () => 'video', optionKey: () => 'row',
    isPostLink: () => false, isMusicLink: () => false, linkKind: () => 'page', videoSiteErrorMessage: () => 'failed',
    setPostGeneration: v => { state.postGeneration = v; }, setAccountOn: v => { state.accountOn = v; }, setPhase: p => { state.phase = p; }, setRaw: () => { state.accepted = true; state.swaps = (state.swaps || 0) + 1; },
    setAccountExpired: v => { state.expired = v; }, setStartTick: () => { state.starts = (state.starts || 0) + 1; },
    maglevEngine: {
      noteNewsUse() {},
      videoSitesCancel() { state.cancels++; },
      signInStatus: async () => { state.lookups++; return { ok: false }; },
      videoSitesOptions: async (...args) => {
        state.sent = args[5];
        state.reads = (state.reads || 0) + 1;
        if (state.reads > 1 && again) return { ok: true, signIn: { used: again.used, site: 'example.test', postGeneration: 'second-read' }, json: JSON.stringify({ formats: [{}] }) };
        if (timeout) timer();
        return { ok: true, signIn: { used, explicit, site: 'example.test', postGeneration: 'first-read' }, json: JSON.stringify({ formats: [{}], maglev_read_with_account: marked }) };
      },
    },
  });
  await start(false, holder, false, false, mode);
  if (reload) await start(true, null, false, false, reload === 'revoke' ? 'off' : undefined);
  if (again) {
    // The answer went stale: the screen's timer reads again, or a tap on Download does (it asks to start afterwards).
    if (again.mode === 'on') account.current = 'on';
    state.startAfter.current = !!again.tap;
    await start(true, null, true, !!again.tap || !!again.mode, again.mode);
  }
  return { ...state, mode: account.current };
}

function recover(hidden) {
  let route;
  const fix = callback(rows, 'function jobFix(', 'function jobRow(', 'jobFix', {
    BROWSER_ACTION_ACCESSIBILITY_LABEL,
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
    privateOpen, activeMode, tier: null, url, info: { thumbnail: url + '/cover', title: 'Track', artist: 'Artist', lyricsCaptions: 'en' },
    picked: { video: { url }, ext: 'mp4' }, itemMode: false, addingRef: {}, needsLanguage: false, quietChoice: { current: null }, requestedPost: {},
    refreshingRef: {}, startAfterReadRef: {}, readAt: 1, postPickKey: noop, answerIsFresh: () => true,
    audioLanguageOption: () => ({}), partsOption: () => activeMode === 'video' ? {} : null, audioSave: { ext: 'm4a', audioFormat: 'm4a' },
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
    assert(hidden.stats.noSite && !hidden.stats.account && !hidden.audioCoverPath && !hidden.audioCoverUrl);
    assert(!normal.lyricsPrivate && !normal.stats.noSite && normal.audioCoverUrl);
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
    assert.equal(asked.mode, 'off');
    assert.equal(asked.accountOn, true);
    assert.equal(asked.postGeneration, 'first-read');
    assert(options.includes('privateOpen && postGeneration ? { postGeneration }'));
    assert.equal(asked.lookups, 0);
    const refresh = await open(true, true, undefined, true, true, 'options-held', true);
    assert.equal(refresh.sent, 'off');
    assert.equal(refresh.phase, 'error');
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
  async 'an expired account choice keeps the form and starts nothing until it is given again'() {
    const stale = again => open(true, true, undefined, false, true, 'options-held', false, false, again);
    for (const tap of [false, true]) {
      const left = await stale({ tap, used: false });
      assert.deepEqual([left.reads, left.swaps, left.expired, left.phase, left.starts, left.startAfter.current], [1, 1, true, 'open', undefined, false]);
      assert.equal(left.accountOn, true);
    }
    // The button on the notice reads with the account once more. It does not start the download by itself.
    const used = await stale({ mode: 'on', used: true });
    assert.deepEqual([used.sent, used.reads, used.swaps, used.expired, used.starts], ['on', 2, 2, false, undefined]);
    assert.equal(used.postGeneration, 'second-read');
    // A site that answered without the account after all doesn't replace the form either.
    const refused = await stale({ mode: 'on', used: false });
    assert.deepEqual([refused.reads, refused.swaps, refused.expired, refused.phase, refused.starts], [2, 1, true, 'open', undefined]);
    // Going on without the account is a choice too.
    const without = await stale({ mode: 'off', used: false });
    assert.deepEqual([without.sent, without.swaps, without.expired, without.accountOn], ['off', 2, false, false]);
  },
  async 'a timed out handoff cannot authorize an account after cancellation'() {
    const result = await open(true, true, undefined, true, true, 'options-held', false, true);
    assert.equal(result.cancels, 1);
    assert.equal(result.phase, 'error');
    assert.equal(result.mode, 'off');
    assert(!result.accepted);
  },
  'only the native card can issue a completed or startup private Options holder'() {
    const card = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
    assert.match(card, /taken = VideoSites\.handoffToOptions\(h, options, link, held\)/);
    assert.match(card, /!list && fresh && mode == SIGN_ON\) VideoSites\.reserveAccountRetry\(h, link\)/);
    assert.match(sites, /from in reserved && request\?\.currentFor\(clean\) == true -> completedPrivateAnswers\.issueStartup\(clean, now, request\.generation, request\.postGeneration\)/);
    assert.match(sites, /if \(held && readsByHolder\[from\] == null\).*handoffUnclaimedAccount/);
    assert.match(sites, /retainForOptions && fresh && read.mode == SIGN_IN_ON[\s\S]{0,150}stageCardRetry/);
    assert.match(card, /if \(held && !list && fresh && mode == SIGN_ON\) VideoSites\.bindPrivateCardRetry\(h\)/);
    assert.match(card, /retainForOptions = explicit && held/);
    assert.match(sites, /fun currentFor\(link: String\?\): Boolean = privateRead && url == link/);
    assert.match(sites, /val completedPrivate = takeOver\?\.startsWith\(COMPLETED_PRIVATE_PREFIX\) == true/);
    assert.match(sites, /val mode = if \(completedPrivate\) SIGN_IN_OFF else modeOf\(signIn\)/);
    assert.match(sites, /privateReadAt\.set\(grant\.readAt\)/, 'handoff keeps the age of the original answer');
    assert.match(sites, /entry\.generation == currentGeneration\(\)/);
    assert.match(sites, /read\.inheritedAccount \?: Need\.Explicit/);
    assert.match(native('signin/SignInGrants'), /SignInFiles\.invalidateReadGeneration\(\)/);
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
  'the checked named fallback cannot skip its local destination or claim a duplicate'() {
    const share = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareAdd.kt');
    assert.match(share, /fun addNamedChecked\([\s\S]*?val checked = .*lookup\(/);
    assert.match(share, /"duplicateAction" to "check"[\s\S]{0,160}"duplicatePlan" to plan/);
    assert.match(jobs, /file\.optString\("mime"\)/);
    const named = jobs.slice(jobs.indexOf('private fun addNamedFile('), jobs.indexOf('internal fun privateJobPost('));
    assert.match(named, /newDownloadId\(res\)\?\.let \{ remember\(id, it, res\["transferInstance"\] as\? String\) \}\s*VideoWork\.delete\(c, id\)/);
    assert.doesNotMatch(jobs, /recovering = !strict/);
  },
  'a revoked private job read releases its preassigned holder before returning'() {
    assert.match(sites, /synchronized\(readsLock\)\s*\{\s*claimLocked\(holder\)\s*if \(accountGeneration != null && accountGeneration != SignInGrants\.postGeneration\(\)\)\s*\{\s*cancel\(holder\)\s*throw VideoSitesException\(CANCELLED,/);
  },
  'private handoff detaches incompatible live and preassigned reads'() {
    assert(sites.includes('checkPrivateHolder(takeOver, clean)') && sites.includes('checkPrivateHolder(holder, clean)'));
    assert(sites.includes('read.explicitHolders.remove(from)') && sites.includes('read.explicitHolders[to] = explicit'));
    assert(sites.includes('read.url == url') && sites.includes('read.mode == SIGN_IN_ON && read.fresh'));
    assert(sites.includes('answer.signIn.copy(explicit = explicitGeneration != null, postGeneration = read.postGeneration)') && sites.includes('"explicit" to true'));
  },
  'jobs keep only a proved private retry and reject incompatible signed answers'() {
    assert(jobs.includes('canUseAnswer(noSession, account, answer)') && jobs.includes('discardAccountAnswer(j)'));
    assert.match(jobs, /if \(noSession && \(\(usable && account\) \|\| \(cardHolder != null && VideoSites\.hasExplicitCardChoice\(cardHolder, url\)\)\)\) \{\s*j\.put\("explicitAccount", true\)/);
    assert(jobs.includes('answer.signIn.explicit'));
    assert(jobs.includes('val account = hidden && explicitAccount(j)'));
    assert(!jobs.includes('hidden && j.optBoolean("account")') && jobs.includes('privateJobPost(j, post)'));
  },
  'a private post queue never looks in the ordinary cache or grants an unrelated account'() {
    const queue = native('PlaylistQueue');
    const card = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
    assert(queue.includes('privateRead = q.optBoolean("noSite")'));
    assert(sites.includes('Need.Grant(read.queueId, grantOnly = read.memoryOnly)'));
    assert(/if \(memoryOnly && mode != SIGN_IN_OFF\) \{\s*listTicket\?\.let \{ listAnswers\.find\([\s\S]{0,200}\} else cachedAnswer\(diskHit, clean, mode, route\)/.test(sites));
    assert(card.includes('SignInGrants.postGeneration()') && card.includes('postGeneration = generation'));
    assert(jobs.includes('privateJobPost(j, post)') && jobs.includes('postReadSite = answer.signIn.site'));
    const submit = card.slice(card.indexOf('private fun downloadItems('), card.indexOf('fun moreOptions('));
    assert(submit.includes('v.privateRead || runCatching { LinkSignIn.heldBack(app) }.getOrDefault(true)'));
    assert(submit.includes('v.accountSite, generation') && !submit.includes('askSite'));
    assert(submit.includes('if (id != readId || host.gone()) return@post'));
    assert(card.includes('accountSite = if (asked && answer.signIn.used) answer.signIn.site else null'));
    assert(queue.includes('postGeneration = spec["postGeneration"] as? String ?: if (parentJob != null || spec["noSite"] == true)'));
    assert(queue.includes('if (hidden) info.copy(thumbnail = null) else info'));
    assert(queue.includes('if (!hidden && audio?.wantsCover == true)'));
  },
  'an explicitly used private playlist site is independent of the next-time question'() {
    const picker = read('app/choose-videos.tsx');
    assert(picker.includes("setPrivateSite((privateOpen || privateUrl.current === url) && mode === 'on' && used ? res.signIn : null)"));
    assert(picker.includes('postGeneration: privateSite.postGeneration'));
    assert(sites.includes('val postGeneration: String = SignInGrants.postGeneration()') && sites.includes('use.copy(postGeneration = read.postGeneration)'));
    assert(picker.includes('setPrivateSite(null)'));
    assert(picker.includes('const queueSite = privateQueue ? privateSite?.site : accountSite'));
    assert(picker.includes('...(queueSite ? { usedSite: queueSite, useAccount } : {})'));
  },
  'private takeover discards a prepared disk write before the last release'() {
    assert(sites.includes('read.cache.makePrivate()'));
    assert(sites.includes('read.cache.stage { storeAccount('));
    assert(sites.includes('read.cache.release(last = read.holders.isEmpty())'));
    assert(/read\.cache\.stage \{[^}]*recentCaptions\.keep\(/.test(sites));
    assert.equal((sites.match(/recentCaptions\.keep\(/g) ?? []).length, 1);
  },
  'shared sign-in type and handbook describe the native consent bit'() {
    assert(/interface SignInUse \{[^}]*explicit\?: boolean/.test(read('modules/maglev-engine/src/MaglevEngine.types.ts')));
    assert(read('handbook/engine-boundary.md').includes('signIn.explicit'));
  },
  'off reads leave no URL on disk or host in timing logs'() {
    assert.equal((sites.match(/\bstore\(context, /g) ?? []).length, 1);
    assert(/private fun cacheAnswer\([^]+?read.mode == SIGN_IN_OFF[^]+?read\.cache\.stage \{\s+if \(!keepsCookies\) store\(context, read.url, text, read\.route\)/.test(sites));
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
    assert.equal((jobs.match(/actionOf\(code, j.optBoolean\("noSession"\)\)/g) ?? []).length, 1);
    assert.equal((jobs.match(/stepOf\(j, code\)/g) ?? []).length, 2);
  },
  'options keep errors, tickets and same-link navigation private'() {
    assert(options.includes("params.private !== '1' && typeof params.signInTicket"));
    assert(options.split('\n').some(line => line.includes('key={') && line.includes('holder') && line.includes('params.private')));
    assert(/offersOtherApps\(.*\) && !privateOpen/.test(options), 'a private link is not offered to other apps');
  },
  'a private error offers your account by a press only, and its page only in a private tab'() {
    const buttons = (code, privateBrowsing) => {
      const calls = [], account = { current: 'off' };
      const from = options.indexOf('  const readWithAccount ='), to = options.indexOf('  const switchKinds =', from);
      assert(from >= 0 && to > from);
      const code_ = ts.transpileModule('function render() {' + options.slice(from, to) + '}\nrender()', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
      const screen = vm.runInNewContext(code_, {
        ...require('../utils/videoSites.ts'), ...require('../utils/signIn.ts'), BROWSER_ACTION_ACCESSIBILITY_LABEL, videoReadErrorTitle: () => 'title',
        phase: 'error', errorCode: code, errorDetails: { site: 'example.test' }, errorText: 'failed', url, privateOpen: true, info: null, picked: null, itemMode: false,
        videoPrefs: { privateBrowsing }, accountModeRef: account, startRead: (...args) => calls.push([account.current, args[4]]), openBrowser: (_router, page) => calls.push(page.url),
        React: { createElement: (type, props, ...children) => ({ type, props, children }) }, Screen: 'Screen', SignInErrorBlock: 'SignInErrorBlock', EmptyBlock: 'EmptyBlock',
        C: { tryAgain: 'Try again', close: 'Close' }, signInCopy: { openInBrowser: 'Browser' }, videoSitesCopy: { add: {} }, router: {}, close() {},
      });
      return { ...screen.children[0], calls };
    };
    const login = buttons('SITE_NEEDS_LOGIN', true);
    assert.equal(login.type, 'SignInErrorBlock');
    assert.equal(login.props.privateLink, true);
    login.props.onRetry();
    assert.deepEqual(login.calls, [['off', 'auto']]);
    login.props.onTryWithAccount();
    assert.deepEqual(login.calls[1], ['on', 'on']);
    const failed = buttons('SITE_FAILED', true);
    assert.deepEqual([failed.props.primary.label, failed.props.secondary.label], ['Try again', 'Browser']);
    failed.props.secondary.onPress();
    assert.deepEqual(failed.calls, [url]);
    assert.equal(buttons('SITE_UNAVAILABLE', true).props.primary.label, 'Browser');
    // With private browsing off again its page would open in a normal tab, which keeps history.
    assert.equal(buttons('SITE_FAILED', false).props.secondary, undefined);
    assert.equal(buttons('SITE_UNAVAILABLE', false).props.primary.label, 'Close');
  },
  'the account press on Add a link reaches Download options once, for its own link'() {
    const { noteAccountPress, takeAccountPress } = require('../utils/signIn.ts');
    noteAccountPress(url);
    assert.deepEqual([takeAccountPress(url), takeAccountPress(url)], [true, false]);
    noteAccountPress(url);
    assert.deepEqual([takeAccountPress('https://example.test/other'), takeAccountPress(url)], [false, false]);
    assert(options.includes('const pressed = privateOpen && takeAccountPress(url);'));
    assert(/holder\.startsWith\("options-private-"\) \|\| holder\.startsWith\("add-private-"\)/.test(sites), 'neither screen leaves a private read on disk');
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
