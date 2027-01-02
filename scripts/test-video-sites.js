#!/usr/bin/env node
// Video sites (prototype): host detection, the quality list built from saved
// yt-dlp output (YouTube pair, X single file, Instagram single file), error copy, the `parts` options shape, and
// source checks of the Kotlin, Rust and screen wiring. Pure; no network. Needs Node 22.18+ (type stripping).
//   node scripts/test-video-sites.js
process.removeAllListeners('warning');
const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const { readAndroidStrings, readAndroidPlurals } = require('./lib/android-strings');
const path = require('path');
const { spawnSync } = require('node:child_process');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  }
}
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
/** Every .kt file under a folder of the engine module, joined. */
const ktUnder = (rel) => {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${d}/${e.name}`);
      else if (e.name.endsWith('.kt')) out.push(read(`${d}/${e.name}`));
    }
  };
  walk(rel);
  return out.join('\n');
};
const fixture = (n) => JSON.parse(read(`scripts/fixtures/video-sites/${n}.json`));

(async () => {
  const [android, plurals] = await Promise.all([readAndroidStrings(), readAndroidPlurals()]);
  const formatAndroid = (template, ...args) => template?.replace(/%(\d+)\$[ds]/g, (_, index) => String(args[Number(index) - 1]));
  const playlistSites = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSites.kt');
  const playlistCard = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
  const playlistPicker = read('app/choose-videos.tsx');
  check('public YouTube reads opt into the wrapper cache without account or private data',
    /if \(youtube && acct == null && !read\.memoryOnly &&[\s\S]*?LinkSignIn\.heldBack\(context\)[\s\S]*?request\.addOption\("--cache-dir"/.test(playlistSites) && /playerCache\.clear\(playerCacheDir\(context\)\)/.test(playlistSites));
  check('only an anonymous first playlist page can transfer from Quick Share to its picker',
    /playlist === current\) current\?\.handoff\?\.let \{ VideoSites\.holdPlaylistPage\(link, it, current\.readAt\)/.test(playlistCard) &&
    /answer\.takeIf \{ !held && how == SIGN_AUTO && !it\.signIn\.used && !it\.keepsCookies \}/.test(playlistCard) &&
    /if \(answer\.signIn\.used \|\| answer\.keepsCookies\) return null/.test(playlistSites) &&
    /if \(ticket && cached\?\.holder == holder\)[\s\S]*?sharedPlaylist = null[\s\S]*?if \(share && cached\.url == clean[\s\S]*?cached\.at in 0 until PLAYLIST_HANDOFF_MS/.test(playlistSites) &&
    /playlistHandoffRemaining\(result\.readAt\)/.test(playlistCard) &&
    /const readId = handoff \?\? newReadId\(privateList\)/.test(playlistPicker));
  check('a private playlist stays private when the picker opens after private browsing ends',
    playlistCard.includes('playlistResult(answer.json, handoff, readAt, held)') &&
    playlistCard.includes('val privatePage = held || o.optBoolean("private_read")') &&
    playlistCard.includes('handoff.takeUnless { privatePage }, readAt, privatePage') &&
    playlistCard.includes('launchLink("choose-videos", link, keepPrivate = current?.privateRead != false)') &&
    playlistCard.includes('launchLink("choose-videos", link, keepPrivate = video?.privateRead != false)') &&
    playlistCard.includes('if (!held && playlist === current)'));
  check('a transferred playlist expires or is cleared by its holder without disturbing later tickets',
    /limitTimer\.schedule\(\{\s*synchronized\(readsLock\) \{\s*if \(sharedPlaylist\?\.holder == holder\) sharedPlaylist = null\s*\}\s*\}, remaining/.test(playlistSites) &&
    /fun cancel\(holder: String\)[\s\S]*?if \(sharedPlaylist\?\.holder == holder\) \{\s*sharedPlaylist = null/.test(playlistSites));
  check('private playlist pages preserve privacy and explicit sign-in choices',
    /val held = queueId == null && runCatching \{ LinkSignIn\.heldBack\(context\) \}[\s\S]*?val mode = if \(privateRead && requestedMode == SIGN_IN_AUTO\) SIGN_IN_OFF else requestedMode/.test(playlistSites) &&
    /if \(privateRead\) out\.put\("private_read", true\)/.test(playlistSites) &&
    /raw\?\.private_read === true\) rememberPrivatePage\(\)/.test(playlistPicker) &&
    /if \(privateRead\) read\.cache\.makePrivate\(\)/.test(playlistSites) &&
    /if \(modeRef\.current !== 'on'\) modeRef\.current = 'off'/.test(playlistPicker) &&
    /const privateQueue = privateOpen \|\| privateUrl\.current === url/.test(playlistPicker));
  check('the picker remounts for a different URL and carries native privacy into failures',
    /<PickerView key=\{url\}/.test(playlistPicker) &&
    (playlistPicker.match(/res\.details\?\.private_read === true\) rememberPrivatePage\(\)/g) ?? []).length === 2 &&
    /privateLink=\{privatePage\}/.test(playlistPicker) &&
    /if \(!privatePage \|\| getBrowserPrefs\(\)\.privateBrowsing\) openBrowser/.test(playlistPicker));
  {
    const ts = require('typescript');
    const vm = require('node:vm');
    const start = playlistPicker.indexOf('    const button = (step: VideoSiteErrorStep)');
    const end = playlistPicker.indexOf('    const hideBrowser', start);
    const js = ts.transpileModule(playlistPicker.slice(start, end), {}).outputText;
    const actions = [];
    const prefs = { privateBrowsing: true };
    const browserAction = vm.runInNewContext(js + "\nbutton('browser')", {
      prefs, privatePage: true, getBrowserPrefs: () => prefs, url: 'https://example.test/private',
      signInCopy: { openInBrowser: 'Browser' }, BROWSER_ACTION_ACCESSIBILITY_LABEL: 'Open in browser',
      C: { back: 'Back' }, onClose: () => actions.push('close'), router: {},
      openBrowser: (_, { url }) => actions.push(url),
    });
    browserAction.onPress();
    prefs.privateBrowsing = false;
    browserAction.onPress();
    check('a private playlist cannot open in a browser that left private mode',
      actions.length === 1 && actions[0] === 'https://example.test/private');
  }
  check('returning a signed-in cached answer rechecks the current grant',
    /cachedAccount\(context, read\.url, source, site, read\.route\)\?\.let \{ cached ->[\s\S]*?if \(SignInGrants\.allows\(context, site, need\)\) return cached[\s\S]*?throw VideoSitesException\(SignInCodes\.NEEDS_LOGIN/.test(playlistSites));

  const playlistQueue = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
  check('initial and stopped entries can prefer only an approved same-site queue grant',
    playlistQueue.includes('if (useAccount) QueueRetryRules.accountHint(url, usedSite)') &&
    playlistQueue.includes('r == "listStopped" && ownSite != null && ownSite in again') &&
    /knownSite == SignInSites\.siteOf\(x\.optString\("url"\)\)/.test(playlistQueue) &&
    /accountRetrySite = e\.optString\("accountRetrySite"\)/.test(playlistQueue) &&
    /retrySite == linkSite[\s\S]*?Need\.Grant\(read\.queueId, grantOnly = true\)/.test(playlistSites) &&
    /e\.code != SignInCodes\.NEEDS_LOGIN \|\| SignInGrants\.allows\(context, retrySite, need\)/.test(playlistSites));

  const readerDirectory = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  const streamAdmission = read(readerDirectory + 'videosites/VideoStreams.kt');
  const videoJobs = read(readerDirectory + 'videosites/VideoJobs.kt');
  const startupGuard = read(readerDirectory + 'videosites/ReaderWait.kt');
  check('startup wakes cancelled and transferred callers without periodic checks',
    startupGuard.includes('monitor.wait()') && startupGuard.includes('monitor.notifyAll()') &&
    !startupGuard.includes('TimeUnit.MILLISECONDS') && playlistSites.includes('ReaderStartup(readsLock)') &&
    playlistSites.includes('retireReservation(from, reserved, cancelledEarly)\n        readsLock.notifyAll()'));
  check('lookahead, stream validation and active account checks avoid copying queue entries',
    playlistQueue.includes('matchesEntry(c, qid, eid, run, "waiting")') &&
    playlistQueue.includes('matchesEntry(c, qid, eid, q.optString("cleanupRun"), "adding")') &&
    read(readerDirectory + 'videosites/signin/SignInGrants.kt').includes('VideoWork.accountRun(c, queueId, states)'));
  check('sign-in status uses one metadata snapshot and still collects fresh page cookies per read',
    read(readerDirectory + 'videosites/signin/SignInSources.kt').includes('val flags = SignInStore.siteFlags(c, site)') &&
    playlistSites.includes('SignInCookies.collect(context, site, source, read.url)'));
  check('playlist audio transfers the durable cover only after the actual add returns',
    playlistQueue.includes('CoverFetch.pending(c, info.thumbnail, publicQueue, read.routeId)') &&
    playlistQueue.includes('folder, cover?.path, tag') && playlistQueue.includes('cover?.added(c, res)') &&
    playlistQueue.includes('cover?.close()'));
  check('saved sign-in is checked before anonymous playlist reads and public fallback needs proof',
    playlistSites.includes('PlaylistSignIn.eligible(') && playlistSites.includes('SignInGrants.allows(context, linkSite, savedNeed)') &&
    playlistSites.includes('PlaylistSignIn.confirmPublic(') && playlistSites.includes('PlaylistSignIn.canFallback(') &&
    playlistSites.includes('read.fallbackError == null') && playlistSites.includes('playlistStart = first'));
  check('legacy listings do not opt into playlist sign-in and the writer checks the separate permission',
    playlistSites.includes('val savedNeed = Need.PlaylistFirst') &&
    read(readerDirectory + 'videosites/signin/SignInStore.kt').includes('optBoolean("playlistFirst", false)') &&
    read(readerDirectory + 'videosites/signin/SignInGrants.kt').includes('Need.PlaylistFirst -> SignInStore.playlistFirstLocked') &&
    read('components/settings/SignInSiteSheet.tsx').includes('maglevEngine.signInPlaylistFirst(') &&
    read('utils/settingsIndex.ts').includes('sign in first for playlists'));
  check('the Add a site sheet includes consent with the save and resets for the next site',
    read('components/settings/AddSiteSheet.tsx').includes('signInAddSite(entry, playlistFirst)') &&
    read('components/settings/AddSiteSheet.tsx').includes('setPlaylistFirst(false)') &&
    read(readerDirectory + 'MaglevEngineModule.kt').includes('restamp = true, playlistFirst = true'));
  const subtitleStage = read(readerDirectory + 'videosites/SubtitleStaging.kt');
  check('subtitle joins wake when a fetch ends and skip idle directory scans',
    subtitleStage.includes('if (downloadId in fetching) return') && subtitleStage.includes('VideoEmbed.awaitWhile') && !subtitleStage.includes('Thread.sleep(') &&
    ['VideoEmbed', 'SubtitleStaging', 'LyricsStaging'].every(name => {
      const stage = read(readerDirectory + 'videosites/' + name + '.kt');
      return stage.includes('folders.changed()') && stage.includes('folders.ids(');
    }));
  check('running checks inspect state without serialising playlist entries',
    playlistQueue.includes('VideoWork.isRunning(c, qid)') && !playlistQueue.includes('VideoWork.load(c, qid)?.optString("state")'));
  check('only subsequent public anonymous pages use a bounded lookahead and flat reads skip the player probe',
    playlistSites.includes('first > 1 && !privateRead && queueId == null && mode == SIGN_IN_AUTO') &&
    playlistSites.includes('youtube && !flatPlaylist && JsEngine.used') &&
    playlistSites.includes('acct == null && !read.memoryOnly') && playlistSites.includes('playlistWindow = null'));
  check('a retried entry can keep a hint only for resumed consent and its own exact site',
    playlistQueue.includes('!withAccount || QueueRetryRules.accountHint(x.optString("url"), x.optString("accountRetrySite")) == null'));
  const queueGrants = read(readerDirectory + 'videosites/signin/SignInGrants.kt');
  check('only the revocation UI may reuse the projection and writes drop it before touching disk',
    queueGrants.includes('presentation = null') && queueGrants.includes('VideoWork.liveAccountRuns(c, queueIds)') &&
    queueGrants.includes('forQueue(c, queueId, read(c), READING)'));
  check('stopped or removed jobs and queue entries cannot start network probes after a slow cover',
    /VideoStreams.probe[\s\S]*?synchronized\(VideoWork.lock\)[\s\S]*?EngineHost.videoAddHeld\(c, id\)[\s\S]*?synchronized\(VideoWork.lock\)/.test(videoJobs) &&
    /VideoStreams.probe[\s\S]*?synchronized\(addLock\)[\s\S]*?EngineHost.videoAddHeld\(c, qid\)[\s\S]*?full = commit/.test(playlistQueue) &&
    streamAdmission.includes('beforeRequest()'));
  check('job-only polls skip Android notification lookups',
    read(readerDirectory + 'videosites/VideoWork.kt').includes('val showing by lazy { VideoNotices.showingIds(c) }'));
  const covers = read(readerDirectory + 'videosites/CoverFetch.kt');
  check('only anonymous playlist covers can be reused and a consumer always owns its own file',
    playlistQueue.includes('!read.signIn.used && !read.keepsCookies && site == null') &&
    covers.includes('coverKey') && covers.includes('file.writeBytes(cached.bytes)') &&
    covers.includes('getHeaderField("Set-Cookie") == null'));
  check('stream probes run outside admission and only the checked result reaches the engine',
    /val probe = VideoStreams.probe[\s\S]*?synchronized\(VideoWork.lock\)[\s\S]*?VideoSites.routeMatches[\s\S]*?probe = probe/.test(videoJobs) &&
    /val probe = VideoStreams.probe[\s\S]*?full = commit[\s\S]*?VideoSites.routeMatches[\s\S]*?probe = probe/.test(playlistQueue) &&
    streamAdmission.includes('EngineHost.probeStream') && !streamAdmission.slice(streamAdmission.indexOf('fun addStream(')).includes('EngineHost.probeStream'));
  check('a prefetched playlist result also starts the next lookahead without clearing its successor',
    playlistQueue.includes('if (pending != null) readAhead(') && playlistQueue.includes('ahead === pending'));
  check('slot waits use release notifications and rate limit configuration reads',
    playlistQueue.includes('readSlots.awaitAvailable(holder, budget)') && !playlistQueue.includes('Thread.sleep(250)'));
  check('public cache disk reads precede the atomic claim and private lookups stay in memory',
    /val diskHit = if \(!memoryOnly && !fresh && mode == SIGN_IN_AUTO && !preferAccount && accountRetrySite == null\) cachedEntry[\s\S]*?synchronized\(readsLock\) \{\s*claimLocked\(holder\)/.test(playlistSites) &&
    playlistSites.includes('cachedAnswer(diskHit, clean, mode, route)'));
  check('warmup is idle-only, local and shares initialization with reads',
    read(readerDirectory + 'MaglevEngineModule.kt').includes('VideoSites.warmWhenIdle') &&
    /fun warmWhenIdle[\s\S]*?isLowRamDevice[\s\S]*?addIdleHandler[\s\S]*?ensureInit\(app\)/.test(playlistSites));
  check('playlist lookahead shares the active read budget and consumes its own entry in order',
    playlistQueue.includes('VideoJobs.readSlots.acquire(token, budget)') &&
    playlistQueue.includes('VideoJobs.readSlots.release(token)') &&
    playlistQueue.includes('it.entry == eid') && playlistQueue.includes('it.url == url && !failedCopy') &&
    playlistQueue.includes('pending?.answer?.get()?.getOrThrow()') &&
    playlistQueue.includes('SignInGrants.allows(c, answer.signIn.site') &&
    playlistQueue.includes('if (cancelRead) cancelReads(id)'));
  check('only public reads retain direct caption options, with extractor fallback',
    playlistSites.includes('acct == null && !read.memoryOnly && !keepsCookies && !read.killing') &&
    playlistSites.includes('read.publishCaptions = captionLinks.stage(read.url, raw)') &&
    /read\.cache\.release\(last = read\.holders\.isEmpty\(\)\)[\s\S]*?if \(write != null\) \{\s*read\.publishCaptions/.test(playlistSites) &&
    /if \(requestedMode == SIGN_IN_AUTO && pageProxy\(\) == null\) \{\s*if \(VideoHosts\.youTubeId\(clean\) != null\) \{\s*fetchRecentCaptions[\s\S]*?\} else \{\s*val files = captionLinks\.save/.test(playlistSites) &&
    /captionLinks\.save\(clean, languages, dir\)[\s\S]*?if \(files != null\) return files[\s\S]*?ensureReadReady/.test(playlistSites));

  const V = await import('../utils/videoSites.ts');
  const { defaultVideoOption } = V;

  // ---- host detection
  for (const u of [
    'https://www.youtube.com/watch?v=abc', 'https://youtu.be/abc', 'https://m.youtube.com/watch?v=abc', 'https://x.com/a/status/1',
    'https://twitter.com/a/status/1', 'https://www.instagram.com/reel/abc/', 'https://old.reddit.com/r/a/comments/1', 'https://vimeo.com/1',
    'https://www.tiktok.com/@a/video/1', 'HTTPS://YouTube.com/watch?v=1',
  ]) check(`video site: ${u}`, V.isVideoSiteUrl(u));
  for (const u of [
    'https://www.instagram.com/reel/abc/', 'https://www.instagram.com/stories/nasa/',
    'https://www.instagram.com/stories/nasa/123456/', 'https://www.instagram.com/stories/highlights/1789/',
    'https://www.instagram.com/share/reel/abc/', 'https://www.instagram.com/share/abc/',
  ]) check(`instagram post link: ${u}`, V.isVideoLink(u));
  for (const u of [
    'https://www.instagram.com/', 'https://www.instagram.com/nasa/', 'https://www.instagram.com/stories/highlights/',
    'https://www.instagram.com/share/reel/', 'https://www.instagram.com/share/p/',
  ]) {
    check(`instagram non-post stays off video-link fast path: ${u}`, V.isVideoSiteUrl(u) && !V.isVideoLink(u));
  }
  for (const u of [
    'https://example.com/file.zip', 'https://notyoutube.com/x', 'https://youtube.com.evil.test/x', 'https://evil.test/?u=https://youtube.com/x',
    'https://user@evil.test/youtube.com', 'ftp://youtube.com/x', 'not a link', '',
  ]) check(`not a video site: ${u}`, !V.isVideoSiteUrl(u));

  // ---- YouTube: video-only avc1 MP4 + the best m4a, one option per height
  const yt = V.buildVideoSiteInfo(fixture('youtube'));
  check('youtube: title and duration', yt.title.startsWith('Big Buck Bunny') && yt.durationSec === 635 && yt.site === 'Youtube');
  const ytVideo = yt.options.filter((o) => o.audio);
  check('youtube: eight heights, tallest first, with 1440p and 2160p', ytVideo.map((o) => o.height).join() === '2160,1440,1080,720,480,360,240,144', ytVideo.map((o) => o.height));
  check('youtube: 1440p and 2160p are VP9 (webm 308, 315): no H.264 reaches them', yt.options[0].id === '315+140' && yt.options[1].id === '308+140', yt.options.slice(0, 2).map((o) => o.id));
  const top = ytVideo.find((o) => o.height === 1080);
  check('youtube: 1080p is the avc1 file 299 with audio 140', top.id === '299+140', top.id);
  check('youtube: both parts are plain https files', top.video.url.startsWith('https://') && top.audio.url.startsWith('https://') && top.video.url !== top.audio.url);
  check('youtube: exact sizes are kept for the engine', top.video.size === 257619653 && top.audio.size === 10271496, [top.video.size, top.audio.size]);
  check('youtube: estimate is video + audio', top.estBytes === 257619653 + 10271496);
  check('youtube: an exact size reads plainly, with no "~"', top.label === '1080p · 255 MB' && top.sizeExact === true, top.label);
  check('youtube: video-only formats come with an mp4 name', top.ext === 'mp4');
  check('youtube: never picks the dynamic-range-compressed audio', !yt.options.some((o) => (o.audio?.url ?? '').includes('140-drc')));
  const aud = yt.options[yt.options.length - 1];
  check('youtube: last option is Audio only (m4a)', aud.id === 'audio-140' && aud.ext === 'm4a' && aud.audio === null && aud.height === null);
  check('youtube: Audio only (the m4a itself, an exact length) reads plainly', aud.label === 'Audio only · 9.8 MB' && aud.sizeExact === true, aud.label);
  check('youtube: playlists and storyboards are never offered', yt.options.every((o) => /^https:\/\//.test(o.video.url) && !/sb\d|233|234|m3u8/.test(o.id)));
  check('youtube: at most eight qualities plus audio', yt.options.length === 9);

  // ---- YouTube with 5.1 surround audio (258) + muxed 360p (18): prefers stereo (140) so sizes stay monotonic (#217)
  const ytSurround = V.buildVideoSiteInfo({
    title: 'Big Buck Bunny', id: 'bbb', duration: 635, extractor_key: 'Youtube',
    formats: [
      { format_id: '140', url: 'https://a.test/140.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', audio_channels: 2, abr: 129, tbr: 129, filesize: 10271496, protocol: 'https' },
      { format_id: '258', url: 'https://a.test/258.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', audio_channels: 6, abr: 388, tbr: 388, filesize: 30767611, protocol: 'https' },
      { format_id: '160', url: 'https://a.test/160.mp4', ext: 'mp4', vcodec: 'avc1.4D400C', acodec: 'none', height: 144, width: 256, tbr: 55, filesize: 4323893, protocol: 'https' },
      { format_id: '133', url: 'https://a.test/133.mp4', ext: 'mp4', vcodec: 'avc1.4D4015', acodec: 'none', height: 240, width: 426, tbr: 118, filesize: 9323483, protocol: 'https' },
      { format_id: '18', url: 'https://a.test/18.mp4', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', height: 360, width: 640, tbr: 360, filesize: null, filesize_approx: 28526904, protocol: 'https' },
      { format_id: '135', url: 'https://a.test/135.mp4', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'none', height: 480, width: 854, tbr: 356, filesize: 28207144, protocol: 'https' },
    ],
  });
  check('youtube surround: picks stereo 140 over 6ch 258', ytSurround.options.filter((o) => o.audio).every((o) => o.id.endsWith('+140')), ytSurround.options.map((o) => o.id));
  const surroundSizes = ytSurround.options.map((o) => o.estBytes);
  check('youtube surround: sizes decrease monotonically', surroundSizes.every((s, i) => s !== null && (i === 0 || surroundSizes[i - 1] >= s)), surroundSizes);

  // ---- X: plain MP4 files that already have sound, plus Audio only (extracted from the smallest video)
  const x = V.buildVideoSiteInfo(fixture('x'));
  check('x: two single files, tallest first, then extracted Audio only', x.options.map((o) => `${o.height}:${o.id}`).join() === '360:http-832,180:http-256,null:audio-extract-http-256', x.options.map((o) => o.id));
  check('x: no second file', x.options.every((o) => o.audio === null));
  check('x: size is an estimate only (no exact size to range on), from the playlist average bitrate', x.options[0].video.size === null && x.options[0].estBytes === 4843570);
  check('x: HLS formats are skipped', !x.options.some((o) => o.id.startsWith('hls')));
  const xAud = x.options[x.options.length - 1];
  check('x: Audio only extracts from the smallest video into .m4a and clarifies download size', xAud.audioOnly && xAud.extractAudio === true && xAud.ext === 'm4a' && xAud.video.url === x.options[1].video.url && xAud.estBytes === x.options[1].estBytes && xAud.label === 'Audio only · downloads ~1.7 MB' && xAud.sizeExact === false, xAud.label);
  check('x: label', x.options[0].label === '360p · ~4.6 MB' && x.options[0].sizeExact === false, x.options[0].label);

  // ---- WebM / non-M4A single sources are never picked for .m4a extraction
  const webmMix = V.buildVideoSiteInfo({
    title: 'WebM Mix',
    formats: [
      { format_id: 'w', url: 'https://v.test/w.webm', ext: 'webm', vcodec: 'vp9', acodec: 'opus', height: 240, filesize: 500_000, protocol: 'https' },
      { format_id: 'm_opus', url: 'https://v.test/m.mp4', ext: 'mp4', vcodec: 'avc1.4D4015', acodec: 'opus', height: 240, filesize: 600_000, protocol: 'https' },
      { format_id: 'm_aac', url: 'https://v.test/ok.mp4', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'mp4a.40.2', height: 360, filesize: 1_200_000, protocol: 'https' },
    ],
  });
  const mixAud = webmMix.options.find((o) => o.audioOnly);
  check('extractAudio skips WebM and Opus-in-MP4 and picks MP4 AAC only', mixAud?.id === 'audio-extract-m_aac' && mixAud?.video.url === 'https://v.test/ok.mp4', mixAud);
  const webmOnly = V.buildVideoSiteInfo({
    title: 'WebM Only',
    formats: [{ format_id: 'w', url: 'https://v.test/w.webm', ext: 'webm', vcodec: 'vp9', acodec: 'opus', height: 360, filesize: 900_000, protocol: 'https' }],
  });
  check('WebM-only site offers no incompatible .m4a extraction option', !webmOnly.options.some((o) => o.extractAudio));
  // Higher-bitrate Opus-in-MP4 wins the height row, but Audio only still finds the AAC single at the same height.
  const sameHeightOpusVsAac = V.buildVideoSiteInfo({
    title: 'Opus vs AAC same height',
    formats: [
      { format_id: '360_aac', url: 'https://v.test/360_aac.mp4', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'mp4a.40.2', height: 360, tbr: 500, filesize: 1_000_000, protocol: 'https' },
      { format_id: '360_opus', url: 'https://v.test/360_opus.mp4', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'opus', height: 360, tbr: 700, filesize: 1_400_000, protocol: 'https' },
    ],
  });
  check('extractAudio still finds AAC single hidden behind a higher-bitrate Opus-in-MP4 at the same height',
    sameHeightOpusVsAac.options.find((o) => o.audioOnly)?.id === 'audio-extract-360_aac');
  // Heights below MAX_QUALITIES are trimmed from the video picker, but Audio only still picks the smallest overall.
  const manyHeights = V.buildVideoSiteInfo({
    title: 'Many Heights',
    formats: [2160, 1440, 1080, 720, 480, 360, 240, 144].map((h) => ({
      format_id: `h${h}`, url: `https://v.test/${h}.mp4`, ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'mp4a.40.2', height: h, filesize: h * 1000, protocol: 'https',
    })),
  });
  check('extractAudio picks the smallest AAC single even when that height is cut past MAX_QUALITIES',
    manyHeights.options.filter((o) => !o.audioOnly).length === V.MAX_QUALITIES
      && manyHeights.options.find((o) => o.audioOnly)?.id === 'audio-extract-h144');

  // ---- Instagram: formats 0/1/2 are plain files; the dash-*v video-only ones have no audio partner and are skipped
  const ig = V.buildVideoSiteInfo(fixture('instagram'));
  check('instagram: single-file option plus extracted Audio only', ig.options.length === 2 && ig.options[0].audio === null && ig.options[0].height === null && ig.options[1].audioOnly && ig.options[1].extractAudio === true && ig.options[1].ext === 'm4a', ig.options.map((o) => o.id));
  check('instagram: the best (last) plain file wins', ig.options[0].id === '2', ig.options[0].id);
  check('instagram: dash video-only files are never offered', !ig.options.some((o) => o.id.startsWith('dash')));
  check('instagram: label shows a dash when the size is unknown', ig.options[0].label === 'Video · —', ig.options[0].label);

  // ---- sound quality picker (#289)
  const ytSmallAud = yt.audioOptions.find((a) => a.tier === 'small');
  const ytNormAud = yt.audioOptions.find((a) => a.tier === 'normal');
  check('youtube: exposes both Small and Normal audio options', !!ytSmallAud && !!ytNormAud && ytSmallAud.part.url !== ytNormAud.part.url && (ytSmallAud.estBytes ?? 0) < (ytNormAud.estBytes ?? 0), yt.audioOptions);
  const yt240 = yt.options.find((o) => o.height === 240);
  check('defaultSoundQuality follows height threshold', V.defaultSoundQuality(top, yt.audioOptions) === 'normal' && V.defaultSoundQuality(yt240, yt.audioOptions) === 'small' && V.defaultSoundQuality(aud, yt.audioOptions) === 'normal');
  const withSmallSound = V.applySoundQuality(yt, 'small');
  const small1080 = withSmallSound.find((o) => o.height === 1080);
  const smallAudioOnly = withSmallSound.find((o) => o.audioOnly);
  check(
    'applySoundQuality updates 1080p and Audio only sizes/tracks live while keeping option ids stable',
    small1080?.id === top.id
      && small1080?.audio?.url === ytSmallAud?.part.url
      && small1080?.estBytes === top.video.size + ytSmallAud.estBytes
      && small1080?.label !== top.label
      && small1080?.sizeExact === true && !small1080?.label.includes('~')
      && smallAudioOnly?.sizeExact === true && !smallAudioOnly?.label.includes('~')
      && smallAudioOnly?.id === aud.id
      && smallAudioOnly?.video.url === ytSmallAud?.part.url
      && smallAudioOnly?.estBytes === ytSmallAud?.estBytes
      && smallAudioOnly?.label !== aud.label,
  );
  const withNormSound = V.applySoundQuality(yt, 'normal');
  const norm240 = withNormSound.find((o) => o.height === 240);
  check('applySoundQuality normal upgrades 240p audio and updates its size', norm240?.audio?.url === ytNormAud?.part.url && norm240?.estBytes > yt240?.estBytes);
  // ---- an exact single file that is taken out as audio: the download is that size, the m4a is smaller, so never plain
  const exactSingle = V.buildVideoSiteInfo({
    title: 'Clip', id: 'c', duration: 60, extractor_key: 'Youtube',
    formats: [{ format_id: 's1', url: 'https://a.test/s1.mp4', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'mp4a.40.2', height: 360, width: 640, tbr: 500, filesize: 5000000, protocol: 'https' }],
  });
  check('exact single: the picture row is plain and exact', exactSingle.options[0].label === '360p · 4.8 MB' && exactSingle.options[0].sizeExact === true, exactSingle.options[0].label);
  check('exact single: Audio only taken out of it says "downloads ~" and is never exact', exactSingle.options[1].extractAudio === true && exactSingle.options[1].sizeExact === false && exactSingle.options[1].label === 'Audio only · downloads ~4.8 MB', exactSingle.options[1].label);
  const unknownExtract = V.buildVideoSiteInfo({
    title: 'Clip', id: 'c', extractor_key: 'Youtube',
    formats: [{ format_id: 's1', url: 'https://a.test/s1.mp4', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'mp4a.40.2', height: 360, width: 640, protocol: 'https' }],
  });
  check('exact single: Audio only with no size is a dash', unknownExtract.options[1].label === 'Audio only · —', unknownExtract.options[1].label);

  // ---- a size from a page off the list (the generic reader) is a guess: every label gets "~", nothing is ranged on it
  const generic = V.buildVideoSiteInfo({ ...fixture('youtube'), extractor_key: 'Generic', webpage_url: 'https://blog.example.net/post' });
  check('generic page: no size is exact, so every row reads "~" or a dash', generic.options.every((o) => o.sizeExact === false && !/· \d/.test(o.label)) && generic.audioOptions.every((o) => o.sizeExact === false && !/\(\d/.test(o.label)), generic.options.map((o) => o.label));
  check('generic page: the guess is not handed to the engine as a size', generic.options.every((o) => o.video.size === null && (o.audio?.size ?? null) === null));
  const offList = V.buildVideoSiteInfo({ ...fixture('youtube'), webpage_url: 'https://blog.example.net/post' });
  check('a page address off the list is never exact either', offList.options.every((o) => o.sizeExact === false));
  const onList = V.buildVideoSiteInfo({ ...fixture('youtube'), webpage_url: 'https://www.youtube.com/watch?v=x' });
  check('a listed page address keeps exact sizes', onList.options.find((o) => o.audioOnly).sizeExact === true);

  // ---- You'll get and the mobile-data line follow the same rule, and MP3 is always an estimate
  const DO = await import('../utils/downloadOptions.ts');
  const CP = await import('../constants/copy.ts');
  const pickOf = (o) => ({ height: o.height, estBytes: o.estBytes, sizeExact: o.sizeExact, audio: o.audio, extractAudio: o.extractAudio });
  check('youllGet: exact single video is plain', DO.youllGet({ mode: 'video', picked: pickOf(exactSingle.options[0]), soundLanguage: null, soundQuality: null, subtitleCount: 0 }) === '360p video · 4.8 MB');
  check('youllGet: a joined video labels the sum of both exact parts', DO.youllGet({ mode: 'video', picked: pickOf(top), soundLanguage: null, soundQuality: null, subtitleCount: 0 }) === top.height + 'p · 255 MB total');
  check('youllGet: M4A taken out of a video says downloads ~', DO.youllGet({ mode: 'audio', picked: pickOf(exactSingle.options[1]), soundLanguage: null, soundQuality: null, subtitleCount: 0 }) === 'M4A audio · downloads ~4.8 MB');
  check('youllGet: the m4a stream itself is plain', DO.youllGet({ mode: 'audio', picked: pickOf(aud), soundLanguage: null, soundQuality: 'normal', subtitleCount: 0 }) === 'M4A audio, Normal quality · 9.8 MB');
  const mp3Est = DO.mp3EstBytes('small', 600);
  check('youllGet: MP3 is an estimate with "~", and a dash row when the length is unknown', DO.youllGet({ mode: 'audio', picked: { height: null, estBytes: mp3Est, sizeExact: false }, soundLanguage: null, soundQuality: null, subtitleCount: 0, mp3: 'small' }) === 'MP3 audio, Small quality · ~9.3 MB' && DO.mp3RowLabel(mp3Est) === 'Audio only · ~9.3 MB' && DO.mp3RowLabel(null) === 'Audio only · —');
  check('mobileDataLine: an estimate has "~", an exact size does not', CP.mobileDataLine(true, false, 5000000, false) === "You're on mobile data. This is ~4.8 MB." && CP.mobileDataLine(true, false, 5000000) === "You're on mobile data. This is 4.8 MB.");
  check('download options: MP3 mode shows the MP3 estimate on the card, and Audio has no Small/Normal sound chips', /mp3Mode \? mp3RowLabel\(mp3Est\)/.test(read('app/download-options.tsx')) && /const showSoundQuality = !audioMode && /.test(read('app/download-options.tsx')));
  check('combined-site audioOptions is empty', x.audioOptions.length === 0 && ig.audioOptions.length === 0);

  // ---- dubbed video: every language kept, original first, sound quality follows the language
  const dub = (id, lang, pref, abr, note) => ({ format_id: id, url: `https://a.test/${id}.m4a`, ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', audio_channels: 2, abr, tbr: abr, filesize: abr * 1000, language: lang, language_preference: pref, format_note: note ?? '', protocol: 'https' });
  const dubbed = {
    title: 'Dubbed', id: 'd', duration: 60, extractor_key: 'Youtube',
    formats: [
      dub('139-es', 'es', -1, 48), dub('140-es', 'es', -1, 129), dub('139-en', 'en', 10, 48), dub('140-en', 'en', 10, 129),
      dub('140-hi', 'hi', -1, 129), dub('140-ad', 'en', -10, 129, 'English - audio description'),
      { format_id: '137', url: 'https://a.test/137.mp4', ext: 'mp4', vcodec: 'avc1.640028', acodec: 'none', height: 1080, width: 1920, tbr: 4000, filesize: 4_000_000, protocol: 'https' },
      { format_id: '160', url: 'https://a.test/160.mp4', ext: 'mp4', vcodec: 'avc1.4d400c', acodec: 'none', height: 144, width: 256, tbr: 80, filesize: 80_000, protocol: 'https' },
    ],
  };
  const d0 = V.buildVideoSiteInfo(dubbed);
  check('dubbed: every language is kept', d0.audioTracks.length === 4, d0.audioTracks.map((t) => t.key));
  check('dubbed: the original comes first and is the default', d0.audioTracks[0].isOriginal && d0.trackKey === 'en' && d0.options[0].audio.url.endsWith('140-en.m4a'));
  check('dubbed: audio description comes last', d0.audioTracks[3].isDescription && V.soundLanguageTag(d0.audioTracks[3]) === 'Audio description');
  check('dubbed: Original only at rank 10, other ranked tracks are Dubbed', V.soundLanguageLabel(d0.audioTracks[0]) === 'English (original)' && d0.audioTracks.filter((t) => V.soundLanguageTag(t) === 'Dubbed').length === 2);
  const dEs = V.buildVideoSiteInfo(dubbed, { track: 'es' });
  check('dubbed: picking Spanish uses its tracks for every row', dEs.options.filter((o) => !o.audioOnly).every((o) => o.audio.url.includes('-es')) && dEs.options.find((o) => o.audioOnly).video.url.endsWith('140-es.m4a'));
  const hi = d0.audioTracks.find((t) => t.key === 'hi');
  check('dubbed: a language with one quality keeps the nearest level', V.soundAfterLanguageChange(hi, 'small') === 'normal' && V.soundAfterLanguageChange(d0.audioTracks[0], 'small') === 'small');
  const multi = { ...dubbed, formats: [...dubbed.formats,
    dub('mid', 'en', 10, 96), dub('mid-copy', 'en', 10, 96),
    dub('near', 'en', 10, 120), dub('mid-es', 'es', -1, 96),
    { ...dub('locked', 'en', 10, 192), has_drm: true },
    { ...dub('opus', 'en', 10, 160), acodec: 'opus', ext: 'webm' },
  ] };
  const rates = V.buildVideoSiteInfo(multi);
  check('video sound: each distinct playable AAC rate, including nearby rates, with its size',
    rates.audioOptions.map(a => a.abrKbps).join() === '48,96,120,129' &&
    rates.audioOptions.every(a => a.label.startsWith(`AAC · ${a.abrKbps} kbps (`)), rates.audioOptions);
  const middle = rates.audioOptions.find(a => a.abrKbps === 96);
  const at96 = V.applySoundQuality(rates, middle.tier);
  check('video sound: a middle rate switches the actual file and total at every height',
    at96.filter(o => o.audio).length === 2 && at96.filter(o => o.audio).every(o =>
      o.audio.url === middle.part.url && o.estBytes === o.videoEstBytes + 96000 && o.sound === middle.tier));
  check('video sound: the same explicit rate follows a language change when offered',
    V.soundAfterLanguageChange(rates.audioTracks.find(t => t.key === 'es'), middle.tier) === middle.tier &&
    V.buildVideoSiteInfo(multi, { track: 'es', quality: middle.tier }).options[0].audio.url.endsWith('mid-es.m4a'));
  check('video sound: an unknown rate stays unknown', V.buildVideoSiteInfo({ formats: [
    { ...dub('unknown', 'en', 10, 0), filesize: undefined },
  ] }).audioOptions[0].label === 'AAC');
  check('video summary names the actual AAC rate', DO.youllGet({ mode: 'video', picked: at96[0], videoAudioKbps: 96, subtitleCount: 0 }).includes('AAC 96 kbps'));
  const dSmall = V.buildVideoSiteInfo(dubbed, { quality: 'small' });
  check('dubbed: a picked quality applies to every row', dSmall.options.filter((o) => o.audio).every((o) => o.audio.url.endsWith('139-en.m4a')));
  const tall = (h) => V.buildVideoSiteInfo({ formats: [{ format_id: 'u', url: 'https://a.test/u.mp4', ext: 'mp4', height: h, protocol: 'https' }] }).options.map((o) => o.height).filter((x) => x !== null);
  check('a plain file is offered up to 2160p and never above', tall(1440).join() === '1440' && tall(2160).join() === '2160' && tall(4320).length === 0, [tall(1440), tall(2160), tall(4320)]);
  check('the default quality stays 1080p: a taller row is only taken when picked', defaultVideoOption(V.buildVideoSiteInfo({ formats: [{ format_id: 'a', url: 'https://a.test/a.mp4', ext: 'mp4', height: 2160, protocol: 'https' }, { format_id: 'b', url: 'https://a.test/b.mp4', ext: 'mp4', height: 1080, protocol: 'https' }] }).options, '1080').height === 1080);
  // ---- the joiner's codec rule: one table in TS (canJoinCodecs) and Kotlin (StreamMuxer.canJoinCodecs)
  const join = [
    ['avc1.640028', 'mp4a.40.2', true], ['hvc1.1.6.L93', 'mp4a.40.2', true], ['vp09.00.40.08', 'mp4a.40.2', true], ['vp9', 'mp4a.40.2', true],
    ['av01.0.08M.08', 'mp4a.40.5', true], ['vp09.01.40.08', 'mp4a.40.2', false], ['vp09.02.40.10', 'mp4a.40.2', false], ['vp09.03.40.08', 'mp4a.40.2', false],
    ['vp9.2', 'mp4a.40.2', false], ['vp8', 'mp4a.40.2', false], ['dvh1.05.06', 'mp4a.40.2', false], ['avc1.640028', 'opus', false],
    ['avc1.640028', 'vorbis', false], ['avc1.640028', 'ac-3', false], ['avc1.640028', 'none', false], ['none', 'mp4a.40.2', false], [null, 'mp4a.40.2', false],
    ['mp4a.40.2', 'mp4a.40.2', false],
  ];
  for (const [v, a, want] of join) check(`join rule: ${v} + ${a} is ${want ? 'joined' : 'refused'}`, V.canJoinCodecs(v, a) === want);
  const kJoin = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/StreamMuxer.kt');
  check('join rule: Kotlin has the same four pictures, AAC only, and the VP9 profile 0 rule', /JOINABLE_VIDEO = setOf\(MIME_H264, MIME_H265, MIME_VP9, MIME_AV1\)/.test(kJoin) && /OPUS_IN_MP4 = false/.test(kJoin) && /return profile == 0/.test(kJoin));
  const kInfo = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSiteInfo.kt');
  check('join rule: the Kotlin list uses StreamMuxer.canJoinCodecs and the same HDR guard', /StreamMuxer\.canJoinCodecs\(vcodec, JOIN_SOUND\)/.test(kInfo) && /parts\[3\] == "08"/.test(kInfo) && /dynamic_range/.test(kInfo));
  const ytf = (id, v, h, tbr, extra) => ({ format_id: id, url: `https://a.test/${id}`, ext: 'mp4', vcodec: v, acodec: 'none', height: h, width: Math.round(h * 16 / 9), tbr, filesize: tbr * 1000, protocol: 'https', ...extra });
  const m4a = { format_id: '140', url: 'https://a.test/140.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129, tbr: 129, filesize: 129000, protocol: 'https' };
  const opusOnly = { format_id: '251', url: 'https://a.test/251.webm', ext: 'webm', vcodec: 'none', acodec: 'opus', abr: 130, tbr: 130, filesize: 130000, protocol: 'https' };
  const both = V.buildVideoSiteInfo({ formats: [m4a, opusOnly, ytf('a', 'avc1.640028', 1080, 3000), ytf('v', 'vp09.00.41.08', 1080, 2000), ytf('c', 'av01.0.09M.08', 1080, 1500)] });
  check('H.264 wins a height that also has VP9 and AV1, even at a lower bitrate', both.options[0].id === 'a+140', both.options[0].id);
  const onlyVp9 = V.buildVideoSiteInfo({ formats: [m4a, ytf('a', 'avc1.640028', 1080, 3000), ytf('v', 'vp09.00.50.08', 1440, 6000), ytf('c', 'av01.0.12M.08', 1440, 4000)] });
  check('a height only VP9 or AV1 reach takes the best of them', onlyVp9.options[0].id === 'v+140' && onlyVp9.options[0].height === 1440, onlyVp9.options.map((o) => o.id));
  // What this phone decodes (getPlaybackSupport): each height takes the picture it plays best, and says when none plays.
  const phone = (o) => ({ avc: 'hardware', hevc: 'hardware', hevc10: 'none', av1: 'none', av1_10: 'none', vp9: 'hardware', vp9_10: 'none', dolbyVision: 'none', hdr10: false, hdr10plus: false, hlg: false, ...o });
  const ids = (info) => info.options.filter((o) => !o.audioOnly).map((o) => `${o.height}:${o.id}${o.wontPlay ? '!' : ''}`).join();
  check('playable: decodeLevelOf reads each codec and its 10-bit profile from the probe', [['avc1.640028', 'avc'], ['vp9', 'vp9'], ['vp09.00.41.08', 'vp9'], ['vp9.2', 'vp9_10'], ['vp09.02.51.10', 'vp9_10'], ['av01.0.09M.08', 'av1'], ['av01.0.13M.10', 'av1_10'], ['hvc1.1.6.L120', 'hevc'], ['hvc1.2.4.L153', 'hevc10']].every(([c, k]) => V.decodeLevelOf(c, phone({ [k]: 'software' })) === 'software') && V.decodeLevelOf('vp8', phone({})) === 'unknown' && V.decodeLevelOf('avc1.640028', null) === 'unknown');
  const streamsOnly = fixture('stream-playback');
  const compatibleStream = V.buildVideoSiteInfo(streamsOnly, {}, phone({}));
  check('playable: stream rows keep manual heights and prefer a playable codec at each height',
    ids(compatibleStream) === '1080:high!,720:compatible' && defaultVideoOption(compatibleStream.options, '1080').height === 720, ids(compatibleStream));
  check('playable: without a probe stream rows keep their bitrate order', ids(V.buildVideoSiteInfo(streamsOnly)) === '1080:high,720:fast');
  const ytOld = V.buildVideoSiteInfo(fixture('youtube'), {}, phone({ vp9: 'none' }));
  const partlyLocked = fixture('youtube');
  for (const f of partlyLocked.formats) if (['299', '140'].includes(f.format_id)) f.has_drm = true;
  const unlocked = V.buildVideoSiteInfo(partlyLocked);
  check('youtube: skip locked pictures and audio before pairing tracks',
    unlocked.options.some((o) => o.height === 1080 && o.id.endsWith('+139')) &&
    unlocked.options.every((o) => !/299|140/.test(o.id)), ids(unlocked));
  const playlist = (id, height, vcodec, tbr) => ({
    format_id: id, height, vcodec, tbr, acodec: 'mp4a.40.2', protocol: 'm3u8_native', url: 'https://s.test/' + id + '.m3u8',
  });
  const languageStreams = { formats: [
    { ...playlist('en-audio', null, 'none', 64), language: 'en', language_preference: 10 },
    { ...playlist('en-fast', 720, 'av01.0.05M.08', 3000), language: 'en' },
    { ...playlist('en-compatible', 720, 'avc1.64001f', 1000), language: 'en' },
    playlist('unknown', 720, 'avc1.64001f', 5000),
    { ...playlist('de', 720, 'avc1.64001f', 6000), language: 'de' },
  ] };
  check('stream playback preference stays within the known sound language', ids(V.buildVideoSiteInfo(languageStreams, {}, phone({}))) === '720:en-compatible');
  check('without a probe the known language still wins by bitrate', ids(V.buildVideoSiteInfo(languageStreams)) === '720:en-fast');
  check('playable: no probe lists exactly as before', ids(V.buildVideoSiteInfo(fixture('youtube'), {}, null)) === ids(V.buildVideoSiteInfo(fixture('youtube'))) && !ids(V.buildVideoSiteInfo(fixture('youtube'))).includes('!'));
  check('playable: heights only VP9 and AV1 reach are marked when the phone decodes neither; H.264 heights still play', ids(ytOld).startsWith('2160:315+140!,1440:308+140!,1080:299+140,'), ids(ytOld));
  check('playable: no setting starts on a height that will not play while another plays', defaultVideoOption(ytOld.options, '2160').height === 1080 && defaultVideoOption(ytOld.options, 'ask').height === 1080);
  check('playable: hardware AV1 beats software VP9; H.264 still wins where it plays as well', ids(V.buildVideoSiteInfo(fixture('youtube'), {}, phone({ vp9: 'software', av1: 'hardware' }))).startsWith('2160:401+140,1440:400+140,1080:299+140,'));
  check('playable: software beats no decoder, and a better-played VP9 beats software H.264', ids(V.buildVideoSiteInfo(fixture('youtube'), {}, phone({ vp9: 'none', av1: 'software' }))).startsWith('2160:401+140,') && ids(V.buildVideoSiteInfo(fixture('youtube'), {}, phone({ avc: 'software' }))).includes('1080:303+140,'));
  const hdrPhone = V.buildVideoSiteInfo({ formats: [m4a, ytf('s', 'vp09.00.51.08', 2160, 9000), ytf('h', 'vp09.02.51.10', 2160, 12000, { dynamic_range: 'HDR10' }), ytf('t', 'av01.0.13M.10', 2160, 9500, { dynamic_range: 'HDR10' })] }, {}, phone({ av1_10: 'hardware' }));
  check('playable: an HDR picture the phone cannot decode is left out, and one it can takes its place', ids(hdrPhone) === '2160:s+140,2160:t+140', ids(hdrPhone));
  const singleOff = V.buildVideoSiteInfo({ formats: [m4a, ytf('j', 'avc1.640028', 720, 1500), { ...ytf('one', 'av01.0.05M.08', 720, 2000), acodec: 'mp4a.40.2' }] }, {}, phone({}));
  check('playable: a single file the phone cannot decode loses its height to a joined picture that plays', ids(singleOff) === '720:j+140', ids(singleOff));
  const kPick = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSiteInfo.kt');
  check('playable: Kotlin ranks by the probe the same way, and its pick and the callers use it', /fun decodeLevel\(vcodec: String\?, support: Map<String, Any\?>\?\)/.test(kPick) && /PLAY_ORDER = mapOf\("hardware" to 0, "unknown" to 1, "software" to 2, "none" to 3\)/.test(kPick) && /filter \{ !it\.wontPlay \}\.ifEmpty \{ pictures \}/.test(kPick) && (ktUnder('modules/maglev-engine/android/src/main/java/com/maglev/engine').match(/VideoSiteInfo\.build\([^\n]*CodecProbe\.get\(/g) ?? []).length === 4);
  check('playable: the bridge answers vp9_10 too, unknown when the probe fails', /vp9_10: 'unknown'/.test(read('modules/maglev-engine/src/MaglevNativeBridge.ts')) && /"vp9_10" to level\(decoders\(VP9, VP9_10\)\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/CodecProbe.kt')));
  const hdrInfo = V.buildVideoSiteInfo({ title: 'Sky', formats: [m4a, ytf('s', 'vp09.00.51.08', 2160, 9000), ytf('h', 'vp09.02.51.10', 2160, 12000, { dynamic_range: 'HDR10' }), ytf('t', 'av01.0.13M.10', 2160, 9500), ytf('d', 'avc1.640028', 1080, 3000, { dynamic_range: 'HDR10' }), ytf('p', 'avc1.640028', 720, 1500), ytf('u', 'vp9.2', 1080, 6000, { dynamic_range: 'HDR10', ext: 'webm' }), ytf('lo', 'vp9.2', 720, 3000, { dynamic_range: 'HDR10', ext: 'webm' })] });
  const hdrRows = hdrInfo.options.filter((o) => !o.audioOnly);
  check('HDR: an HDR10 VP9 picture is its own row under the SDR row of its height; 10-bit AV1 the site does not call HDR, HDR H.264 and HDR below 1080p are not offered', hdrRows.map((o) => o.id).join() === 's+140,h+140,u+140,p+140', hdrRows.map((o) => o.id));
  check('HDR: rows say "2160p HDR" and carry the flag; SDR rows do not', hdrRows.map((o) => `${o.label.split(' · ')[0]}:${o.hdr === true}`).join() === '2160p:false,2160p HDR:true,1080p HDR:true,720p:false', hdrRows.map((o) => o.label));
  check('HDR: an HDR row is a joined mp4 with the SDR sound', hdrRows[1].ext === 'mp4' && hdrRows[1].audio !== null && hdrRows[1].height === 2160);
  check('HDR: the Video quality setting never starts on an HDR row', ['2160', '1080', '720', 'ask'].every((q) => !defaultVideoOption(hdrInfo.options, q).hdr));
  check('HDR: the HDR row has its own key, name and "You\'ll get" line', DO.optionKey(hdrRows[0]) !== DO.optionKey(hdrRows[1]) && V.suggestedBaseName(hdrInfo, hdrRows[1]) === 'Sky 2160p HDR' && V.suggestedBaseName(hdrInfo, hdrRows[0]) === 'Sky 2160p' && DO.youllGet({ mode: 'video', picked: hdrRows[1], soundLanguage: null, soundQuality: null, subtitleCount: 0 }).startsWith('2160p HDR'));
  check('HDR: a sound quality change keeps the HDR label', V.applySoundQuality(hdrInfo, 'normal').filter((o) => o.hdr).every((o) => o.label.startsWith(`${o.height}p HDR`)));
  const hdrHlg = V.buildVideoSiteInfo({ formats: [m4a, ytf('s', 'avc1.640028', 1080, 3000), ytf('g', 'vp09.02.40.10.01.09.18.09.00', 1080, 4000, { dynamic_range: 'HLG' }), ytf('x', 'vp09.02.40.10', 1080, 5000, { dynamic_range: 'HDR10+' }), ytf('v', 'dvh1.08.06', 1080, 6000, { dynamic_range: 'DV' }), ytf('e', 'hvc1.2.4.L120', 1080, 7000, { dynamic_range: 'HDR10' })] });
  check('HDR: HLG is offered; HDR10+, Dolby Vision and HEVC HDR are not', hdrHlg.options.filter((o) => !o.audioOnly).map((o) => o.id).join() === 's+140,g+140', hdrHlg.options.map((o) => o.id));
  const hdrAv1 = V.buildVideoSiteInfo({ formats: [m4a, ytf('s', 'avc1.640028', 1080, 3000), ytf('a', 'av01.0.09M.10.0.110.09.16.09.0', 1080, 4000, { dynamic_range: 'HDR10' })] });
  check('HDR: 10-bit AV1 is offered when the video has no HDR VP9 at that height, and VP9 wins when it has', hdrAv1.options.some((o) => o.id === 'a+140' && o.hdr) && hdrInfo.options.every((o) => o.id !== 't+140'));
  const hdrNoSound = V.buildVideoSiteInfo({ formats: [ytf('h', 'vp09.02.51.10', 2160, 12000, { dynamic_range: 'HDR10' })] });
  check('HDR: a picture with no sound to join lists nothing', hdrNoSound.options.length === 0);
  check('HDR: the same rule is in Kotlin: only profile 0 8-bit and profile 2 10-bit VP9 are joined', /fun vp9Joinable\(profile: Int, bitDepth: Int\): Boolean =\s+\(profile == 0 && bitDepth == 8\) \|\| \(profile == 2 && bitDepth == 10\)/.test(kJoin) && /COLOR_TRANSFER_ST2084/.test(kJoin));
  check('HDR: the Kotlin Quick-card list stays SDR-only (it never offers an HDR row)', /Option\(\s*"\$\{str\(video\.f, "format_id"\)/.test(kInfo) && /if \(range\.isNotEmpty\(\) && range != "SDR"\) return false/.test(kInfo));
  check('Add a link starts on the Video quality setting, not on the tallest row', /defaultVideoOption\(info\.options, streamQualityRef\.current\)/.test(fs.readFileSync(path.join(__dirname, '..', 'app', 'add-download.tsx'), 'utf8')));
  check('the quality setting still caps the pick when 2160p is listed', defaultVideoOption(yt.options, '1080').height === 1080 && defaultVideoOption(yt.options, '2160').height === 2160);
  check('a picture only joins with AAC: a video with only Opus sound lists no joined rows', V.buildVideoSiteInfo({ formats: [opusOnly, ytf('a', 'avc1.640028', 1080, 3000)] }).options.every((o) => !o.audio));
  const subs = V.buildVideoSiteInfo({ ...dubbed, subtitles: { en: ['vtt'], fr: ['vtt'] }, automatic_captions: { es: ['vtt'] } });
  // The folder of a removed download is gone, which is not a failed fetch: no notice comes back for a deleted video.
  check('subtitles: a download removed while its files are placed says nothing',
    /synchronized\(lock\) \{\s*val waiting = dir\(context, id\)[\s\S]{0,400}if \(!waiting\.isDirectory\) return\s*waiting\.deleteRecursively\(\)\s*if \(!wrote\) trouble\(d, TROUBLE_NOTE\) else if \(partial\) trouble\(d, PARTIAL_NOTE\)\s*\}/
      .test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/SubtitleStaging.kt')));
  check('subtitles: own tracks first, automatic ones never picked by default', subs.subtitles.map((s) => `${s.language}:${s.auto}`).join() === 'en:false,fr:false,es:true' && V.defaultSubtitlePicks(subs, ['es', 'fr']).join() === 'en,fr');
  check('a post with several videos says how many', V.buildVideoSiteInfo({ playlist_count: 3, formats: [] }).postVideos === 3);

  // ---- odd input
  const empty = V.buildVideoSiteInfo({});
  check('empty page gives no options and no throw', empty.options.length === 0 && empty.title === '');
  check('junk input gives no options', V.buildVideoSiteInfo(null).options.length === 0 && V.buildVideoSiteInfo('x').options.length === 0);
  const noAudio = V.buildVideoSiteInfo({ formats: fixture('youtube').formats.filter((f) => f.vcodec !== 'none') });
  check('video-only formats with no audio partner give nothing', noAudio.options.length === 0);
  const http = V.buildVideoSiteInfo({ formats: [{ format_id: 'a', url: 'http://a.test/a.mp4', ext: 'mp4', protocol: 'https', height: 360 }] });
  check('a plain http address is not offered', http.options.length === 0);

  // ---- names, headers, `parts` options
  check('base name has the height', V.suggestedBaseName(yt, top) === `${yt.title} 1080p`);
  check('base name without a height is the title', V.suggestedBaseName(yt, aud) === yt.title);
  check('base name falls back to the site and id, then Video', V.suggestedBaseName({ ...ig, title: '', id: 'abc' }, ig.options[0]) === 'Instagram abc' && V.suggestedBaseName({ ...ig, title: '', id: '', site: '' }, ig.options[0]) === 'Video');
  {
    const { videoSiteUi } = await import('../constants/addCopy.ts');
    const { photoCopy } = await import('../constants/copy.ts');
    const videoLabel = videoSiteUi.video;
    const photoLabel = photoCopy.label;
    try {
      const untitled = { ...ig, title: '', id: '', site: '' };
      videoSiteUi.video = 'Vídeo';
      photoCopy.label = 'Foto';
      check('a file with no title of its own has the same name in every language',
        V.suggestedBaseName(untitled, { height: 720, audioOnly: false }) === 'Video 720p' && V.photoBaseName(untitled) === 'Photo');
    } finally {
      videoSiteUi.video = videoLabel;
      photoCopy.label = photoLabel;
    }
  }
  const hdr = V.engineHeaders({ url: 'https://a.test', size: null, headers: { 'user-agent': 'UA', Referer: 'https://r.test', Accept: 'x', 'Sec-Fetch-Mode': 'navigate' } });
  check('only the headers the engine understands are sent', JSON.stringify(hdr) === JSON.stringify({ 'User-Agent': 'UA', Referer: 'https://r.test' }), hdr);
  const tagged = fixture('youtube');
  for (const f of tagged.formats) f.language = f.vcodec === 'none' ? 'gu' : 'en';
  const joined = V.buildVideoSiteInfo(tagged).options.find((o) => o.audio);
  const solo = { stream: 'hls', video: { soundIdentity: { language: 'es' } } };
  check('a shared playlist cannot identify its own sound', !V.audioLanguageOption({ ...solo, video: { ...solo.video, sharedStreamSoundConflict: true } }).audioLanguage);
  check("single site playlist keeps the selected language", V.audioLanguageOption(solo).audioLanguage === "es");
  check('joined video takes Gujarati from the selected audio', joined && V.audioLanguageOption(joined).audioLanguage === 'gu');
  const parts = V.partsOption(top);
  check('parts: video and audio links with exact sizes', parts && parts.video.url === top.video.url && parts.audio.url === top.audio.url && parts.video.size === 257619653 && parts.audio.size === 10271496);
  check('parts: a single file has none', V.partsOption(x.options[0]) === null && V.partsOption(aud) === null);
  const noSize = V.partsOption({ ...top, video: { ...top.video, size: null }, audio: { ...top.audio, size: null } });
  check('parts: no size key when the size is unknown', noSize && !('size' in noSize.video) && !('size' in noSize.audio));

  // ---- error copy
  const M = V.VIDEO_SITE_MESSAGES;
  check('login error says who shows it and answers on Download options (Open), not the browser', /signed in/.test(M.SITE_NEEDS_LOGIN) && !V.errorOffersBrowser('SITE_NEEDS_LOGIN') && V.videoSiteErrorAction('SITE_NEEDS_LOGIN').primary === 'open');
  check('unsupported site offers the browser', V.errorOffersBrowser('SITE_NOT_SUPPORTED') && /Open it in Maglev's browser/.test(M.SITE_NOT_SUPPORTED));
  check('a failed read offers Try again, not the browser', !V.errorOffersBrowser('SITE_FAILED') && M.SITE_FAILED === "Couldn't read this video. Try again.");
  check('the words come from the code, never from a message; an unknown code falls back', V.videoSiteErrorMessage('SITE_FAILED', { message: 'Custom' }) === M.SITE_FAILED && V.videoSiteErrorMessage('SITE_NEEDS_LOGIN', {}) === M.SITE_NEEDS_LOGIN && V.videoSiteErrorMessage('???') === M.SITE_FAILED && V.videoSiteErrorMessage(undefined) === M.SITE_FAILED && V.videoSiteErrorMessage('SIGN_IN_MISSING', { site: 'x.com', source: 'file' }) === 'The cookies file you imported has nothing for x.com.');
  check('the site is named where the code needs one', V.videoSiteErrorMessage('SITE_NEEDS_LOGIN', { site: 'youtube.com' }) === 'youtube.com only shows this video to people who are signed in.' && V.videoSiteErrorMessage('SITE_SIGN_IN_REFUSED', { site: 'vimeo.com' }) === "Your vimeo.com account can't watch this video. It may be for members only or private.");
  check('every sign-in code has copy and a Close or Open step', V.SIGN_IN_ERROR_CODES.every((c) => typeof M[c] === 'string' && ['open', 'close'].includes(V.videoSiteErrorAction(c).primary)));
  // A site that keeps programs out with a check page (Bandcamp's "Client Challenge") answers a second read the same way:
  // the card ends on Close with the browser second, never a Try again that can only fail again, and it's never blamed on an old reader.
  check('a site blocking the reader ends on Close with the browser second, never Try again', V.videoSiteErrorAction('SITE_BLOCKS_READER').primary === 'close' && V.videoSiteErrorAction('SITE_BLOCKS_READER').secondary === 'browser' && /isn't letting Maglev read this page/.test(M.SITE_BLOCKS_READER) && !/video|try again/i.test(M.SITE_BLOCKS_READER));
  {
    // Open in another app (#741): only beside Try again on a read that failed, never where Maglev knows why.
    check('Open in another app shows only where a failed read also offers Try again and the browser',
      ['SITE_FAILED', 'READ_TIMEOUT', undefined, '???'].every((c) => V.offersOtherApps(c)) &&
        ['SITE_PROTECTED', 'SITE_NEEDS_LOGIN', 'SITE_UNAVAILABLE', 'SITE_BLOCKS_READER', 'STREAM_LIVE', 'NETWORK', 'LAN_ADDRESS'].every((c) => !V.offersOtherApps(c)));
    const failed = read('components/videoSites/VideoReadFailed.tsx');
    const order = ['{C.openElsewhere}', '{signInCopy.openInBrowser}', '{C.tryAgain}'].map((label) => failed.indexOf(`label=${label}`));
    check('Open in another app sits above the browser, Try again stays the main button at the bottom',
      order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])) && (failed.match(/variant="secondary"/g) || []).length === 2, order.join());
    check('Download options and Add a link both show it for a failed read',
      ['app/download-options.tsx', 'app/add-download.tsx'].every((p) => /offersOtherApps\([\s\S]{0,400}<VideoReadFailed/.test(read(p))));
    const apps = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkToApps.kt');
    check('the share sheet gets the link and nothing else',
      (apps.match(/putExtra\(/g) || []).length === 2 && /putExtra\(Intent\.EXTRA_TEXT, link\)/.test(apps) && !/cookie|referer|user-?agent/i.test(apps.replace(/\/\*[\s\S]*?\*\//g, '')));
    check('Maglev is left out of the choices, and no other app gives an answer instead of an empty sheet',
      /putExtra\(Intent\.EXTRA_EXCLUDE_COMPONENTS, own/.test(apps) && /it\.packageName == context\.packageName/.test(apps) && /if \(others\.isEmpty\(\)\) return NO_APP/.test(apps));
    check('Android lets Maglev see which apps take a shared link',
      /<queries>[\s\S]*android\.intent\.action\.SEND"[\s\S]*?text\/plain[\s\S]*<\/queries>/.test(read('modules/maglev-engine/android/src/main/AndroidManifest.xml')));
  }
  check('no jargon in any message', Object.values(M).every((m) => !/yt-dlp|python|codec|format|extractor|ffmpeg/i.test(m)));

  // ---- wiring (source checks)
  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSites.kt');
  const launch = kt.slice(kt.indexOf('private fun <T> runRequest'), kt.indexOf('YoutubeDL.execute(request, read.processId'));
  check('a stop during the swap lock wait prevents launch', launch.lastIndexOf('if (read.killing)') > launch.indexOf('YtDlpInstall.reading(context) {') &&
    launch.indexOf('YtDlpInstall.reading(context) {') >= 0 && launch.indexOf('onRunning?.invoke()') >= 0 && launch.lastIndexOf('if (read.killing)') > launch.indexOf('onRunning?.invoke()'));

  const ktAll = ktUnder('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites');
  const quickText = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareText.kt');
  const quickResource = (property, key, label) =>
    quickText.includes(`val ${property} get() = text(R.string.${key})`) && android[key] === label;
  const errorTitle = quickText.slice(quickText.indexOf('    fun errorTitle('), quickText.indexOf('    fun errorBody('));
  const errorBody = quickText.slice(quickText.indexOf('    fun errorBody('), quickText.indexOf('    private fun needsLoginBody('));
  function whenBranch(source, code) {
    const label = code === 'else' ? 'else' : `"${code}"`;
    return source.split(`\n        ${label} ->`)[1]?.split(/\n        (?:"[A-Z_]+"|else) ->/)[0] ?? '';
  }
  function usedStrings(source) {
    return [...source.matchAll(/R\.string\.(maglev_\w+)/g)].map((match) => android[match[1]]);
  }
  // SITE_NO_FORMAT comes from TS; READ_TIMEOUT from the card and its job, which kill a read at the hard limit.
  // The sign-in codes live in videosites/signin/ (SignInCodes) and VideoSites.classify, so the whole folder is searched.
  for (const code of Object.keys(M).filter((c) => c !== 'SITE_NO_FORMAT' && c !== 'READ_TIMEOUT')) check(`kotlin has ${code}`, ktAll.includes(`"${code}"`) || ktAll.includes(`= "${code}"`));
  {
    // yt-dlp's words when a check page keeps it out: posing as a browser it can't do, Bandcamp's challenge page, Cloudflare's.
    const cls = kt.slice(kt.indexOf('fun classify('), kt.indexOf('private val ACCOUNT_HINTS'));
    const hints = (kt.match(/BLOCKS_READER_HINTS = listOf\(([^)]*)\)/) || [])[1] || '';
    const at = cls.indexOf('BLOCKS_READER_HINTS.any');
    // Whole phrases only: a bare "impersonat" would catch a page called "the-impersonators" in the same ERROR line.
    check('kotlin reads a check page that keeps the reader out as SITE_BLOCKS_READER: whole phrases, after the unavailable words, before the login words',
      ['"attempting impersonation"', '"impersonate target"', '"client challenge webpage"', '"anti-bot challenge"'].every((h) => hints.includes(h)) && !/"impersonat"/.test(hints) &&
      at > 0 && at > cls.indexOf('UNAVAILABLE_HINTS.any') && at < cls.indexOf('LOGIN_HINTS.any'), hints);
    // A blocked read on a page no host entry knows (a Cloudflare check on the generic reader) keeps its own words on both screens.
    const flow = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
    const keepsKt = (flow.match(/PAGE_KEEPS = setOf\(([\s\S]*?)\n\s*\)/) || [])[1] || '';
    const addSrc = read('app/add-download.tsx');
    check('a site blocking the reader keeps its own message on an unlisted page, on the card and on Add a link', keepsKt.includes('VideoSites.BLOCKS_READER') && /PAGE_READ_KEEPS[^;]*'SITE_BLOCKS_READER'/.test(addSrc));
    check('Quick Share maps both probe failures to the quiet read and shows reader recovery from its reply',
      /QuickShareAdd\.Answer\.Page, QuickShareAdd\.Answer\.Forbidden -> \{[\s\S]{0,900}startVideo\(url, viaPage = true, fromPage = false\)/
        .test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareActivity.kt')) &&
      keepsKt.includes('VideoSites.READER_FAILED') && keepsKt.includes('VideoSites.RESTORE_PENDING') &&
      /errCode = codeShown\(r\.code, viaPage = via == "page"\)/.test(flow) &&
      /val code = errCode[\s\S]{0,500}VideoErrorSteps\.of\(code\)/.test(flow));
    check('Add a link titles a blocked read "This site is blocking Maglev", not a bad link', /code === 'SITE_BLOCKS_READER' \|\| \(page && code === 'SITE_FAILED'\) \? videoReadErrorTitle\(code, false, false, page\)/.test(addSrc) && /phase === 'error' && noVideo\)[\s\S]{0,300}title=\{errorView\?\.title \?\? empty\.addDownload\.badLink\.title\}/.test(addSrc));
    // An album link from Add a link reads on Choose videos: its error takes the code's title and steps (Browser, no Try again).
    const choose = read('app/choose-videos.tsx');
    const errBlock = choose.slice(choose.indexOf("if (phase === 'error') {"), choose.indexOf('const header = ('));
    check("Choose videos' read error takes its buttons from videoSiteErrorAction and its title from videoReadErrorTitle",
      /videoSiteErrorAction\(errorCode/.test(errBlock) && /openBrowser\(router/.test(errBlock) && /videoReadErrorTitle\(errorCode, isPostLink\(url\), isMusicLink\(url\)\)/.test(errBlock) && /primary=\{button\(steps\.primary\)\}/.test(errBlock) && !/primary=\{\{ label: C\.tryAgain/.test(errBlock));
    const PLb = await import('../utils/videoPlaylist.ts');
    const oldPost = { quality: 'photo', pageUrl: 'https://x.com/a/status/123456', noSite: true, signIn: 'off',
      entries: [{ id: 'photo-3', result: 'failed' }] };
    const reopen = PLb.reselectPost?.(oldPost);
    check('an old post opens a fresh private chooser instead of retrying a position',
      reopen?.url === oldPost.pageUrl && reopen.private === '1' && reopen.fresh === '1' && reopen.account === 'off' &&
      choose.includes('reselectPost(queue)') && choose.includes("pathname: '/download-options'"));
    for (const result of ['stopped', 'no_space', 'timeout', 'listStopped']) {
      check('legacy mixed video needs reselection after ' + result, !!PLb.reselectPost?.({
        ...oldPost, quality: '720p', entries: [{ id: 'video-2', kind: 'video', result }],
      }));
    }
    check('ordinary retries, backups, batches and completed entries stay separate', typeof PLb.reselectPost === 'function' &&
      [{ batch: true }, { quality: '720p' }, ...['restore-1', 'photo-3@abc'].map(id => ({ entries: [{ id, result: 'failed' }] })),
        ...['added', 'duplicate'].map(result => ({ entries: [{ id: 'photo-3', result }] }))].every(change => !PLb.reselectPost({ ...oldPost, ...change })));
    const blockedQueue = [{ result: 'failed', code: 'SITE_BLOCKS_READER' }, { result: 'failed', code: 'SITE_FAILED' }, { result: 'timeout' }];
    check('a song or video the site blocked is never offered Try again in a list, one by one or all failed', PLb.retryableEntries(blockedQueue, 'done').length === 2 && PLb.retryableEntries(blockedQueue, 'stopped').length === 2 && /!blocksRetry\(item\.code\)/.test(choose));
    check('a list whose songs the site blocked still says they couldn\'t be downloaded', PLb.notAddedCount(blockedQueue) === 3 && /const requested = q\.total \+ \(q\.omittedVideos \?\? 0\);[\s\S]*?C\.summary\.done\(added, requested, notAddedCount\(q\.entries\)(, already)?\)/.test(read('components/transfers/WorkRows.tsx')) && /const requested = queue\.total \+ \(queue\.omittedVideos \?\? 0\);[\s\S]*?C\.summary\.done\(added, requested, notAddedCount\(queue\.entries\)(, already)?\)/.test(choose));
    // The bulk "Try again N failed" goes through Kotlin's retry, and the Transfers row counts what it offers: both skip a blocked read.
    const pqSrc = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
    const rowsSrc = read('components/transfers/WorkRows.tsx');
    check('the bulk retry in Kotlin and the Transfers row count skip songs the site blocked',
      /val again = list\.filter \{ x ->[\s\S]{0,400}val blocked = x\.optString\("code"\) == VideoSites\.BLOCKS_READER[\s\S]{0,180}if \(blocked \|\| legacyPost\(q, x\)\) return@filter false/.test(pqSrc) && /failures = failedCount\(q\.entries, q\.stoppedWhy\)/.test(rowsSrc) && PLb.failedCount(blockedQueue) === 2);
  }
  for (const code of ['SITE_NOT_SUPPORTED', 'SITE_NO_VIDEO', 'SITE_FAILED', 'VIDEO_SITES_UNAVAILABLE', 'SITE_STREAM_ONLY', 'SITE_PROTECTED', 'SITE_UNAVAILABLE', 'SITE_UPCOMING', 'STREAM_LIVE', 'PLAYLIST_EMPTY', 'SITE_SNAPCHAT_DOWN', 'SITE_SNAPCHAT_STORY', 'SITE_BLOCKS_READER', 'SITE_READER_FAILED', 'SITE_JS_ENGINE_FAILED']) {
    check(`kotlin message for ${code} matches the app copy`, kt.includes(JSON.stringify(M[code]).slice(1, -1)));
  }
  // Compare the copy used by each error branch. The card shows the unsupported site's first sentence as its title.
  for (const code of Object.keys(M).filter((c) => c !== 'SITE_NO_FORMAT' && c !== 'SITE_FAILED')) {
    const branch = whenBranch(errorBody, code);
    const copy = code === 'SITE_NOT_SUPPORTED' ? M[code].slice(M[code].indexOf('. ') + 2) : M[code];
    const choices = usedStrings(branch);
    if (branch.includes('needsLoginBody(site, post)')) {
      const needsLogin = quickText.slice(quickText.indexOf('    private fun needsLoginBody('), quickText.indexOf('enum class ErrorStep'));
      choices.push(...usedStrings(needsLogin));
    }
    check(`QuickShareText has the body of ${code}`, choices.includes(copy), copy);
  }
  // A post link says "post" on the card and in the notification too: Kotlin's post hosts are exactly the post sites' hosts in the shared list.
  {
    const hostsKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoHosts.kt');
    const hosts = JSON.parse(read('constants/videoHosts.json')).hosts.flatMap((x) => [x.host, ...(x.also ?? [])]);
    const postHosts = hosts.filter((h) => V.isPostLink(`https://${h}/x`));
    check('Kotlin names every post site host', postHosts.length > 0 && postHosts.every((h) => hostsKt.includes(`"${h}"`)), postHosts.join(' '));
    // Pinterest's country sites are listed one by one: its certificate names them, and an open pattern would take a look-alike.
    const country = hosts.filter((h) => /^pinterest\.(?!com$)/.test(h));
    check('Pinterest country sites are Pinterest', country.length >= 40 && ['pinterest.fr', 'pinterest.de', 'pinterest.co.uk', 'pinterest.com.mx', 'pinterest.com.au'].every((h) => country.includes(h))
      && country.every((h) => V.videoSiteName(`https://www.${h}/pin/123/`) === 'Pinterest' && V.isVideoLink(`https://${h}/pin/123/`)), country.length);
    check('a look-alike of a Pinterest site is not Pinterest', ['pinterest.evil.com', 'pinterest.com.evil.com', 'evilpinterest.fr', 'pinterest.fr.evil.com', 'pinterest.example', 'pinterest.con']
      .every((h) => V.videoSiteName(`https://${h}/pin/123/`) === null && !V.isPostLink(`https://${h}/pin/123/`)));
    check('a pin link with words in it is a pin', ['https://www.pinterest.com/pin/blue-lagoon-nails--2885187256207927/', 'https://pinterest.fr/pin/2885187256207927', 'https://de.pinterest.com/pin/ein-bild-2024--12/?x=1'].every((u) => V.isVideoLink(u))
      && !V.isVideoLink('https://www.pinterest.com/pin/create/button/') && !V.isVideoLink('https://www.pinterest.com/pin/only-words/'));
    check('what a link is before the read: a video site, a music site, a post or a page',
      [['https://youtu.be/dQw4w9WgXcQ', 'video'], ['https://www.facebook.com/reel/123', 'video'], ['https://www.jiosaavn.com/song/a/b', 'song'], ['https://music.youtube.com/watch?v=a', 'song'],
        ['https://pin.it/abc', 'post'], ['https://www.pinterest.co.uk/pin/1/', 'post'], ['https://x.com/a/status/1', 'post'], ['https://www.instagram.com/p/a/', 'post'], ['https://example.com/a', 'page'], ['nothing', 'page']]
        .every(([u, kind]) => V.linkKind(u) === kind));
    const workRows = read('components/transfers/WorkRows.tsx');
    check('a Transfers row says post, song or video as the notification does',
      workRows.includes("videoReadErrorTitle(j.code, isPostLink(j.url))") && workRows.includes('videoSiteErrorMessage(j.code ?? undefined, j, isPostLink(j.url), isMusicLink(j.url), linkKind(j.url) === \'page\')'));
    const failedList = read('app/choose-videos.tsx');
    check('a failed board or list says post or song, not video',
      (failedList.match(/videoSiteErrorMessage\(res\.code, res\.details, isPostLink\(url\), isMusicLink\(url\)\)/g) || []).length === 2
        && failedList.includes('videoReadErrorTitle(errorCode, isPostLink(url), isMusicLink(url))') && failedList.includes("videoSiteErrorMessage('SITE_FAILED', null, isPostLink(url), isMusicLink(url))"));
    check('on Facebook, TikTok and VK only a video\'s own page is called a video: a photo, a post, a wall or a short link is media',
      [['https://www.facebook.com/photo/?fbid=1', 'page'], ['https://www.facebook.com/a/posts/12', 'page'], ['https://www.facebook.com/share/p/abc/', 'page'], ['https://m.facebook.com/groups/1/posts/2/', 'page'],
        ['https://www.tiktok.com/@a/photo/1', 'page'], ['https://vm.tiktok.com/ZMabc/', 'page'], ['https://vk.com/wall-1_2', 'page'], ['https://vk.com/photo-1_2', 'page'],
        ['https://www.tiktok.com/@a/video/1', 'video'], ['https://www.facebook.com/share/v/abc/', 'video'], ['https://www.facebook.com/a/videos/12/', 'video'], ['https://fb.watch/abc/', 'video'],
        ['https://vk.com/feed?z=video-1_2', 'video'], ['https://vk.ru/clip-1_2', 'video'], ['https://vimeo.com/channels/a', 'video']]
        .every(([u, kind]) => V.linkKind(u) === kind)
        && /MIXED_HOSTS = setOf\("facebook\.com", "tiktok\.com", "vk\.com", "vk\.ru"\)/.test(hostsKt));
    check('QuickShareText distinguishes failed songs, posts and videos',
      quickText.includes('fun errorTitle(code: String?, source: String? = null, post: Boolean = false, song: Boolean = false, page: Boolean = false)')
        && /if \(post\) text\(R\.string\.maglev_quick_error_body_failed_post\)/.test(whenBranch(errorBody, 'else'))
        && android.maglev_quick_error_body_failed_post === "Couldn't read this post. Try again."
        && /song -> text\(R\.string\.maglev_quick_error_title_failed_song\)\s+post -> text\(R\.string\.maglev_quick_error_title_failed_post\)\s+else -> text\(R\.string\.maglev_quick_error_title_failed_video\)/.test(whenBranch(errorTitle, 'else'))
        && android.maglev_quick_error_title_failed_song === "Couldn't read this song"
        && android.maglev_quick_error_title_failed_post === "Couldn't read this post"
        && android.maglev_quick_error_title_failed_video === "Couldn't read this video");
  }
  const Q = await import('../constants/copy.ts');
  const { addCopy } = await import('../constants/addCopy.ts');
  const { transfersCopy } = await import('../constants/transfersCopy.ts');
  const { settingsBCopy } = await import('../constants/settingsBCopy.ts');
  check('the media action says Browser on the share card, Transfers, and account screens',
    Q.signInCopy.openInBrowser === 'Browser' && Q.quickShareCopy.video.openInBrowser === 'Browser' &&
    quickResource('OPEN_IN_BROWSER', 'maglev_quick_open_in_browser', Q.signInCopy.openInBrowser));
  check('media error screens share the Browser label and still open the link',
    ['add-download', 'choose-videos', 'download-options'].every(name =>
      /label: signInCopy\.openInBrowser,\s*accessibilityLabel: BROWSER_ACTION_ACCESSIBILITY_LABEL,\s*onPress:[\s\S]{0,170}openBrowser\(router,/.test(read('app/' + name + '.tsx'))));
  // "Media" until Maglev knows what a link is: only a video site's link is called a video, and only a music site's a song.
  {
    const PIN = 'https://pin.it/abc', PAGE = 'https://example.com/a', CLIP = 'https://youtu.be/dQw4w9WgXcQ', SONG = 'https://www.jiosaavn.com/song/a/b';
    check('the line while a link is read', V.readingLine(CLIP) === 'Reading the video…' && V.readingLine(SONG) === 'Reading the song…' && V.readingLine(PIN) === 'Reading the media…'
      && V.readingLine(PAGE) === 'Reading the media…' && V.readingLine(PAGE, true) === 'Looking for media on this page…' && V.readingLine(CLIP, true) === 'Looking for a video on this page…'
      && V.readingLine(PIN, false, true) === 'Checking the media again…' && V.readingLine(CLIP, false, true) === 'Checking the video again…' && V.readingLine(SONG, false, true) === 'Checking the song again…');
    const O = (await import('../utils/downloadOptions.ts')).OPTIONS_COPY;
    check('Download options waits for a tap with a link icon until it knows',
      JSON.stringify([O.readPrompt(PIN, 'pin.it'), O.readPrompt(CLIP, 'youtu.be').label, O.readPrompt(CLIP, 'youtu.be').icon, O.readPrompt(SONG, 'jiosaavn.com').label])
        === JSON.stringify([{ label: 'Look for media', title: 'Look for media on pin.it', icon: 'link' }, 'Read this video', 'file-video', 'Read this song']));
    const C = Q.quickShareCopy.video;
    check('the card before the read says media', C.readingMedia === 'Reading the media…' && C.lookingForMedia === 'Looking for media on this page…' && C.lookForMedia === 'Look for media'
      && C.pageMediaTitle === 'A page that may have media' && C.videosAndPhotos('720p') === 'Videos up to 720p, photos full size' && C.media === 'Media'
      && quickResource('READING_MEDIA', 'maglev_quick_reading_media', C.readingMedia)
      && quickResource('LOOKING_FOR_MEDIA', 'maglev_quick_looking_for_media', C.lookingForMedia)
      && quickResource('LOOK_FOR_MEDIA', 'maglev_quick_look_for_media', C.lookForMedia)
      && quickResource('PAGE_MEDIA_TITLE', 'maglev_quick_page_media_title', C.pageMediaTitle)
      && quickText.includes('fun videosAndPhotos(quality: String) = text(R.string.maglev_quick_videos_and_photos, quality)')
      && formatAndroid(android.maglev_quick_videos_and_photos, '720p') === C.videosAndPhotos('720p')
      && quickResource('MEDIA', 'maglev_quick_media', C.media));
    const title = Q.videoReadErrorTitle;
    check('a failed read names the link by what it is',
      title('SITE_FAILED', false, false, true) === "Couldn't read this link" && title('SITE_FAILED') === "Couldn't read this video"
        && V.videoSiteErrorMessage('SITE_FAILED', null, false, false, true) === "Couldn't read this link. Try again."
        && whenBranch(errorTitle, 'else').includes('page -> text(R.string.maglev_quick_error_title_failed_page)')
        && android.maglev_quick_error_title_failed_page === title('SITE_FAILED', false, false, true)
        && title('SITE_NO_VIDEO') === 'No media here' && title('SITE_UNAVAILABLE', true) === "This post isn't available" && title('SITE_UNAVAILABLE') === "This video isn't available"
        && title('SITE_SIGN_IN_REFUSED', true) === "Your account can't see this" && title('SITE_SIGN_IN_REFUSED') === "Your account can't watch this"
        && title('SITE_RATE_LIMITED') === 'Too many downloads for now' && title('SITE_MAY_NEED_LOGIN', true) === 'May need your account' && title('SITE_PHOTOS_REFUSED', true) === "Couldn't read this post");
    check('nothing to save is said as media',
      M.SITE_NOT_SUPPORTED === "No media Maglev can save here. Open it in Maglev's browser to look there." && M.SITE_NO_VIDEO === "There's no media Maglev can save here. Open it in Maglev's browser to see it."
        && M.LAN_ADDRESS === "Maglev doesn't read media from addresses on your own network.");
    check('a post a site does not show without an account is answered like one that needs it, with the browser beside it',
      V.SIGN_IN_ERROR_CODES.includes('SITE_MAY_NEED_LOGIN') && V.videoSiteErrorAction('SITE_MAY_NEED_LOGIN').primary === 'open'
        && V.videoSiteErrorMessage('SITE_MAY_NEED_LOGIN', { site: 'reddit.com' }, true) === "reddit.com didn't show this post. It may need an account, or it was removed.");
    check('photos a site refuses to everyone end on the browser', V.videoSiteErrorAction('SITE_PHOTOS_REFUSED').primary === 'browser' && /If it has photos, X doesn't let Maglev read them/.test(M.SITE_PHOTOS_REFUSED));
    const S = await import('../utils/signIn.ts');
    const block = S.signInBlock({ code: 'SITE_MAY_NEED_LOGIN', details: { site: 'reddit.com' }, post: true, status: { known: false, browser: { available: true }, file: {} } });
    check('its block offers signing in and Maglev\'s browser', block.title === 'May need your account' && block.buttons.map((b) => b.id).join() === 'signIn,tryWithAccount,openBrowser', block.buttons.map((b) => b.id).join());
    const refused = S.signInBlock({ code: 'SITE_SIGN_IN_REFUSED', details: { site: 'x.com' }, post: true, status: null });
    check('a post is seen, not watched', refused.title === "Your account can't see this");
    const R = (await import('../utils/linkRecognised.ts')).recognisedLink;
    check('the field calls a post a post on every post site', R('https://www.pinterest.com/pin/1/') === 'Pinterest post' && R('https://bsky.app/profile/a.bsky.social/post/b') === 'Bluesky post' && R(CLIP) === 'YouTube video');
    check('the list of links, the queue and the empty screen never claim a video',
      Q.linkBatchCopy.lines.post('pin.it') === 'Post · pin.it' && Q.linkBatchCopy.line.videos(2) === '2 pages are read one at a time.' && Q.linkBatchCopy.notAFile === 'Not a file, and no media on the page.'
        && Q.quickShareCopy.findVideos === 'Find media on this page' && Q.quickShareCopy.bar.already === 'Already adding this link' && C.noSpaceTitle === 'Not enough space for this download'
        && read('components/transfers/TeachingEmptyState.tsx').includes('subtitle={transfersCopy.empty.browserSubtitle}')
        && transfersCopy.empty.browserSubtitle === 'Find media on a page'
        && read('app/add-download.tsx').includes('{addCopy.failureLead}') && addCopy.failureLead.startsWith('Some links can fail.'));
  }
  const titles = Q.quickShareCopy.video.errorTitles;
  for (const [code, title] of Object.entries(titles)) {
    const branchName = code === 'SITE_FAILED' ? 'else' : code === 'SIGN_IN_MISSING_FILE' ? 'SIGN_IN_MISSING' : code;
    const branch = whenBranch(errorTitle, branchName);
    const alias = code === 'SIGN_IN_PRIVATE' ? ['PRIVATE_SIGN_IN_TITLE', 'maglev_quick_private_sign_in_title'] :
      ['SITE_NEEDS_LOGIN', 'SIGN_IN_MISSING'].includes(code) ? ['NEEDS_TITLE_SHORT', 'maglev_quick_needs_title_short'] : null;
    const matches = alias ? branch.includes(alias[0]) && quickResource(...alias, title) : usedStrings(branch).includes(title);
    check(`QuickShareText has the card title of ${code}`, matches, title);
  }
  check('every sign-in code has a card title', V.SIGN_IN_ERROR_CODES.every((c) => typeof titles[c] === 'string'));
  check('the card title of a missing cookies file is its own', titles.SIGN_IN_MISSING_FILE === Q.signInCopy.notInCookiesFile && titles.SITE_NEEDS_LOGIN === Q.signInCopy.needsTitleShort);
  // Kotlin's main step for each code is the app's (a code that no branch names is a failed read: Try again).
  const stepsKt = quickText.slice(quickText.indexOf('object VideoErrorSteps')).replace(/\/\/[^\n]*/g, '');
  const ktStep = {};
  for (const m of stepsKt.matchAll(/((?:"[A-Z_]+",?\s*)+)->\s*ErrorStep\.(\w+)/g)) for (const c of m[1].matchAll(/"([A-Z_]+)"/g)) ktStep[c[1]] = m[2];
  const appStep = { browser: 'BROWSER', retry: 'RETRY', close: 'CLOSE', update: 'UPDATE', open: 'OPEN' };
  for (const code of Object.keys(M).filter((c) => c !== 'SITE_FAILED')) {
    check(`the app's main step for ${code} is Kotlin's`, (ktStep[code] ?? 'RETRY') === appStep[V.videoSiteErrorAction(code).primary], ktStep[code]);
  }
  // A background job's one step per code: Kotlin's table (its own branches, else the card's main or second step) is the app's.
  {
    const jobKt = stepsKt.slice(stepsKt.indexOf('fun jobAction'));
    const own = {};
    for (const m of jobKt.slice(0, jobKt.indexOf('else ->')).matchAll(/((?:"[A-Z_]+",?\s*)+)->\s*"(\w+)"/g)) for (const c of m[1].matchAll(/"([A-Z_]+)"/g)) own[c[1]] = m[2];
    const ktJob = (code) => {
      if (own[code]) return own[code];
      const s = V.videoSiteErrorAction(code);
      const step = s.primary !== 'close' ? s.primary : s.secondary ?? 'close';
      return { browser: 'open_browser', retry: 'try_again', update: 'update', open: 'open', close: 'show' }[step];
    };
    const codes = [...Object.keys(M), 'PERMISSION', 'DISK_FULL', 'FILE_TOO_LARGE', 'SOMETHING_NEW'];
    for (const code of codes) check(`a job's step for ${code} is Kotlin's`, V.videoJobAction(code) === ktJob(code), `${V.videoJobAction(code)} vs ${ktJob(code)}`);
    check('every job error has a step, never Close', codes.every((c) => ['open_browser', 'try_again', 'update', 'open', 'show', 'storage'].includes(V.videoJobAction(c))));
    check('a job that may be out by now offers Try again; a lost folder opens Storage settings',
      V.videoJobAction('SITE_UPCOMING') === 'try_again' && V.videoJobAction('SITE_NO_VIDEO') === 'open_browser' && V.videoJobAction('DISK_FULL') === 'storage' && V.videoJobAction('SITE_RATE_LIMITED') === 'show');
    const jobs = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoJobs.kt');
    check('a FAT32 refusal uses the file limit instead of formatting a zero-byte shortfall',
      /if \(low\.tooBigForCard\) fail\(c, id, FILE_TOO_LARGE\)\s+else fail\(c, id, NO_SPACE, VideoSiteInfo.bytes\(low.shortfallBytes\)\)/.test(jobs) &&
      jobs.includes('const val FILE_TOO_LARGE = "FILE_TOO_LARGE"') &&
      jobs.includes('FILE_TOO_LARGE -> QuickShareText.TOO_BIG_FOR_CARD') &&
      jobs.includes('FILE_TOO_LARGE -> QuickShareText.STORAGE_TITLE') &&
      ktJob('FILE_TOO_LARGE') === 'storage');
    const rows = read('components/transfers/WorkRows.tsx');
    const handlers = rows.slice(rows.indexOf('function jobFix('), rows.indexOf('export function WorkRows('));
    const { CARD_TOO_BIG_TEXT } = await import('../utils/downloadCopy.ts');
    const jobRow = new Function('quickShareCopy', 'workRowCopy', 'C', 'isSignInCode', 'videoSiteErrorMessage',
      'isPostLink', 'CARD_TOO_BIG_TEXT', 'allFilesAccessCopy', 'inLanguageOf', require('node:module').stripTypeScriptTypes(handlers) + '\nreturn jobRow;')(
      Q.quickShareCopy, Q.workRowCopy, Q.PLAYLIST_COPY, () => false, V.videoSiteErrorMessage, V.isPostLink, CARD_TOO_BIG_TEXT, Q.allFilesAccessCopy, (_question, words) => words);
    for (const [code, action, line, destination] of [
      ['FILE_TOO_LARGE', ktJob('FILE_TOO_LARGE'), CARD_TOO_BIG_TEXT, '/settings/storage'],
      ['FILE_TOO_LARGE', 'try_again', CARD_TOO_BIG_TEXT, '/settings/storage'],
      ['DISK_FULL', 'storage', Q.quickShareCopy.video.storageBody, '/settings/storage'],
      ['NO_SPACE', 'free_space', Q.quickShareCopy.video.noSpaceTitle, '/free-space'],
    ]) {
      let route;
      const row = jobRow({ id: 'video', url: 'https://example.org/video', state: 'failed', code, action },
        { push: path => { route = path; } }, {});
      row.buttons[0].onPress();
      check('Transfers explains and routes ' + code + ' with saved action ' + action,
        row.line === line && route === destination, { line: row.line, route });
    }
    const lost = jobRow({ id: 'video', url: 'https://example.org/video', state: 'failed', code: 'ALL_FILES_ACCESS_OFF', action: ktJob('ALL_FILES_ACCESS_OFF') }, { push() {} }, {});
    check('a job stopped by the access says so, not to pick the folder again', lost.line === 'Maglev needs access to all files.' && lost.buttons[0].label !== Q.quickShareCopy.video.openStorage, lost.line);
    check('its notice says so too', !/STORAGE_CODES = setOf\([^)]*ACCESS_OFF/.test(jobs) &&
      /ACCESS_OFF -> QuickShareText\.ACCESS_TITLE/.test(jobs) && /ACCESS_OFF -> QuickShareText\.ACCESS_BODY/.test(jobs));
    check('and its button belongs to the same protected texts', /if \(code == ACCESS_OFF\) QuickShareText\.ACCESS_TRY_AGAIN else QuickShareText\.TRY_AGAIN/.test(jobs));
    const queue = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
    check('file probes and video reads both check the card limit before claiming an add',
      /if \(!checkEntrySpace\(c, qid, eid, size, size, folderOf\(q\)\)\) return\s+if \(!claimLink/.test(queue) &&
      /if \(!checkEntrySpace\(c, qid, eid, need, output, folderOf\(q\)\)\) return[\s\S]*?val marked = claim/.test(queue));
    check('jobs and repeated playlist reads separate input space from the exact output file limit',
      [queue, jobs].every(s => s.includes('val output = audio?.outputBytes ?: option?.outputBytes')) &&
      queue.includes('QuickShareAdd.lowSpace(bytes ?: return true, output, folder)'));
    check('oversized entries settle individually while a real shortfall still stops the queue',
      /if \(low.tooBigForCard\) \{\s*update\(c, qid, eid, settled = true\) \{ _, entry ->\s*markEntryFailed\(entry, "FILE_TOO_LARGE", null, null\)\s*\}\s*\} else \{\s*storageFull\(c, qid\)/.test(queue));
    const { entryResultLabel } = await import('../utils/videoPlaylist.ts');
    for (const kind of ['file', 'video']) {
      const entry = { result: 'failed', code: 'FILE_TOO_LARGE', kind };
      check(kind + ' limit keeps its own explanation in playlists and batches',
        entryResultLabel(entry, Q.PLAYLIST_COPY.results) === CARD_TOO_BIG_TEXT &&
        entryResultLabel(entry, Q.linkBatchCopy.results, Q.linkBatchCopy.failedByKind) === CARD_TOO_BIG_TEXT);
    }
    check('a job on a sound-only read saves sound whatever Save as says', /fun kindFor\(/.test(jobs) && /!pictures -> true/.test(jobs) && /kindFor\(info, quality/.test(jobs));
    check('a job refused by the download folder opens Storage settings, and the card may carry that route',
      /"storage" -> QuickShareText\.OPEN_STORAGE to "settings\/storage"/.test(jobs) &&
        read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/ShareHandoff.kt').includes('settings/(updates|storage)'));
  }
  // A share with no card, Undo and Cancel: each one step under the job lock, as the Quick card model has them.
  {
    const jobs = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoJobs.kt');
    const direct = jobs.slice(jobs.indexOf('fun createDirect('), jobs.indexOf('const val RECENT_ADD_MS'));
    check('a direct share checks for a live job of the link and writes its own in one lock step',
      /synchronized\(VideoWork\.lock\) \{[\s\S]*?pageLinkMatches[\s\S]*?if \(!live\) VideoWork\.save\(c, j\)[\s\S]*?\}/.test(direct) && !/"fresh"/.test(direct));
    const cancel = jobs.slice(jobs.indexOf('fun cancel('), jobs.indexOf('/** Runs every job on disk'));
    const lockEnd = cancel.indexOf('addedQueue?.let { return PlaylistQueue.takeBack');
    check('cancel deletes the file or takes the recent add under the lock, then kills and removes outside it',
      lockEnd > 0 && /VideoWork\.delete\(c, id\)/.test(cancel.slice(0, lockEnd)) && /recentAdds\[id\]/.test(cancel.slice(0, lockEnd)) &&
        /VideoSites\.cancel\(holderOf\(id\)\)/.test(cancel.slice(lockEnd)) && /return added\.cancel\(tapped\) \{ download, instance ->\s*EngineHost\.removeDownload\(download, deleteFiles = true, transferInstance = instance\)/.test(cancel.slice(lockEnd)));
    check('both checks and every save use the same verified page while the job keeps the original URL',
      jobs.includes('val transfer = TransferPage(url, result, info, postVideoAdmission(j, info), postVideoId(j) != null)')
      && jobs.split('if (inTransfers(transfer, audio != null))').length === 3
      && jobs.includes('AudioAdd.add(info, audio, transfer.page,')
      && jobs.includes('VideoStreams.add(info, row, transfer.page,')
      && jobs.includes('VideoSiteInfo.addOptions(info, row, transfer.page,')
      && jobs.includes('clearFailedFor(c, fresh, audio != null, transfer.ordinaryVideo)'));
    check('video jobs: completion, recovery and duplicates only clear failed jobs of the same intent',
      jobs.includes('clearFailedFor(c, j, audio, transfer.ordinaryVideo)') && jobs.includes('clearFailedFor(c, j, audio, ordinaryVideo)') &&
      jobs.includes('clearFailedFor(c, fresh, audio != null, transfer.ordinaryVideo)') &&
      jobs.includes('settledFailedJobs(VideoWork.all(c), completed, audio, ordinaryVideo)') &&
      /it\.optBoolean\("videoOnly"\) == completed\.optBoolean\("videoOnly"\)/.test(jobs));
    check('direct Video Undo records only a newly created download when add also supports refreshing an existing id',
      /return linkedMapOf\("ok" to true, "id" to id, "refreshed" to true\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt')) &&
      /val instance = res\["transferInstance"\] as\? String\s*newDownloadId\(res\)\?\.let \{ remember\(id, it, instance\) \}/.test(jobs) && /val result = if \(instance == null\) undoUnconfirmed\(\) else try/.test(jobs) &&
      /fun newDownloadId\(.*\): String\?[\s\S]*?result\["ok"\] == true && result\["refreshed"\] != true/.test(jobs));
    check('mixed-post Video requires a proven item mark before checking space, reusing a transfer or starting an add',
      /if \(mixed\) postVideo\?\.let \{ mapOf\("origin" to it\.entryId\) \} else emptyMap\(\)/.test(jobs) &&
      /val videoReceipt = if \(audio != null\) emptyMap\(\) else transfer\.videoReceipt\(\)\s*if \(videoReceipt == null\) \{ fail\(c, id, VideoSites\.VIDEO_UNAVAILABLE\); return false \}[\s\S]*?val extra = hold \+ videoReceipt/.test(jobs));
    check('an add remembers its download for Undo, and a video already in Transfers by page link is not added again',
      /remember\(id, it, instance\)/.test(jobs) && /if \(inTransfers\(transfer, audio != null\)\) \{ alreadyIn\(c, id, audio != null, transfer\.ordinaryVideo\)/.test(jobs) && /private fun alreadyIn[\s\S]{0,400}VideoWork\.delete\(c, id\)/.test(jobs));
    check('the duplicate check runs again inside the lock right before the add, and Undo measures its window from the tap, not from getting the lock',
      /state"\) != "adding"\) return false[\s\S]{0,600}inTransfers\(transfer, audio != null\)[\s\S]{0,100}if \(!VideoSites\.routeMatches\(j\.optString\("answerRoute"\)\)\) return reread\(\)[\s\S]{0,100}AudioAdd\.add/.test(jobs) && /val tapped = System\.currentTimeMillis\(\)\s*val added = synchronized\(VideoWork\.lock\)/.test(jobs) && /if \(!admitted && tapped - at >= RECENT_ADD_MS\)/.test(jobs));
    check('a remembered add is kept past the Undo window, so another job\'s add cannot drop it while Undo waits for the lock', /recentAdds\.entries\.removeIf \{ now - it\.value\.at > RECENT_ADD_MS \* 4 \}/.test(jobs));
    check('a waiting job starts its read only while fewer reads than Active downloads run',
      /awaitReadSlot\(c, id\) \|\| !startRead\(c, id\)/.test(jobs) && /max_active_downloads/.test(jobs));
    const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
    check('videoWorkCancel reaches VideoJobs.cancel through the module, the bridge and the mock',
      /AsyncFunction\("videoWorkCancel"\)[\s\S]{0,120}VideoJobs\.cancel\(it, id\)/.test(mod) &&
        read('modules/maglev-engine/src/MaglevNativeBridge.ts').includes("callNative('videoWorkCancel', id)") &&
        read('modules/maglev-engine/src/MaglevMockEngine.ts').includes('videoWorkCancel(') &&
        read('handbook/engine-boundary.md').includes('`videoWorkCancel(id)`'));
    const postUndo = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
    check('Undo of a shared post durably stops the owned queue under its job id before starting removes',
      /else if \(PlaylistQueue\.isJobReceipt\(j, id\)\) \{[\s\S]{0,270}return undoUnconfirmed\(\)\s*addedQueue = id/.test(jobs) &&
      /addedQueue\?\.let \{ return PlaylistQueue\.takeBack\(c, it\) \}/.test(jobs) &&
      /fun takeBack\(c: Context, id: String\)[\s\S]{0,100}beginUndo\(c, id, post = true\)/.test(postUndo) &&
      /private fun beginUndo\([\s\S]*?synchronized\(addLock\)[\s\S]*?isJobReceipt\(q, id\)[\s\S]*?q\.put\("state", "undoing"\)\s*VideoWork\.save\(c, q, sync = true\)[\s\S]*?kick\(c, resumeId = id\)/.test(postUndo));
    check('post Undo adopts only exact marks, skips preexisting downloads and retains the receipt until removal and cleanup complete',
      /adoptAdding\(q, includeStopped = true\)/.test(postUndo) &&
      /BatchRules\.undoRemoves\(entry\.optString\("result"\), entry\.optBoolean\("preexisting"\)\)/.test(postUndo) &&
      /row\["transferInstance"\] != instance \|\|\s*\(postReceipt && row\["origin"\] != BatchRules\.mark\(qid, eid\)\)\) \{\s*unconfirmed\.add\(eid\)/.test(postUndo) &&
      /if \(status == UndoStatus\.COMPLETE && isJobReceipt\(fresh, qid\) && !fresh\.optBoolean\("cleanupDue"\)\) \{\s*VideoWork\.delete\(c, qid\)/.test(postUndo) && /UndoStatus\.INCOMPLETE -> fresh\.put\("state", "undoIncomplete"\)/.test(postUndo) &&
      /if \(fresh\.optString\("state"\) == "undone" && isJobReceipt\(fresh, qid\)\) \{\s*VideoWork\.delete\(c, qid\)/.test(postUndo));

    check('a live job row offers Cancel', /label: C\.cancelJob[\s\S]{0,80}work\.cancel\(j\.id\)/.test(read('components/transfers/WorkRows.tsx')));
  }
  check('kotlin runs yt-dlp with --dump-single-json and --no-playlist', kt.includes('--dump-single-json') && kt.includes('--no-playlist'));
  check('kotlin validates URL before running yt-dlp', /Regex\("\^https\?:\/\/"/.test(kt) && kt.includes('isWhitespace()') && kt.includes('host.isNullOrBlank()') && !kt.includes('addOption("--")'));
  check('kotlin picks first carousel entry with formats', /for \(i in 0 until entries\.length\(\)\)[\s\S]{0,200}if \(hasFormats\(entry\)\) \{\s*found = entry/.test(kt));
  const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  check('module exposes videoSitesResolve and videoSitesVersion', mod.includes('AsyncFunction("videoSitesResolve")') && mod.includes('AsyncFunction("videoSitesVersion")'));
  check('module resolves off the main thread', /private fun videoSitesLookup[\s\S]*?EngineHost\.ioScope\.launch/.test(mod) && /AsyncFunction\("videoSitesResolve"\)[\s\S]{0,300}videoSitesLookup/.test(mod));
  check('module can kill a read and list a playlist', mod.includes('AsyncFunction("videoSitesCancel")') && mod.includes('AsyncFunction("videoSitesResolvePlaylist")'));
  {
    const cv = read('app/choose-videos.tsx');
    check('Choose videos gives every playlist read an id and later pages keep the first page account mode',
      cv.includes('videoSitesResolvePlaylist(url, 1, readId, mode)') && cv.includes('videoSitesResolvePlaylist(url, nextStart.current, readId, modeRef.current)'));
    check('Choose videos cancels its read when it is left or starts another', cv.includes('videoSitesCancel(id)') && /return \(\) => \{\s*token\.current\+\+;\s*stopRead\(\);/.test(cv));
  }
  check('kotlin kills a read by its process id until execute returns', /YoutubeDL\.execute\(request, read\.processId, null\)/.test(kt) && /while \(read\.done\.count > 0\)[\s\S]{0,200}destroyProcessById\(read\.processId\)/.test(kt));
  {
    // One table for the "is it a file" check, read by this script and by ReaderSitesTest.kt: which links may be a page of a
    // site the reader knows, and what each answer of the check leads to.
    const RS = await import('../utils/readerSites.ts');
    const { READER_SITES } = await import('../constants/readerSites.generated.ts');
    check('the reader site list is generated from constants/readerSites.json', read('constants/readerSites.generated.ts') === require('./gen-video-hosts.js').renderSites());
    check('the reader site list holds plain host names, once each', READER_SITES.length > 800 && new Set(READER_SITES).size === READER_SITES.length && READER_SITES.every((x) => /^(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z0-9-]+$/.test(x) && !/^(?:\*\.)?www\./.test(x)));
    {
      // A host is left out when it, or a domain above it, is in the file of hashes.
      const out = new Set(JSON.parse(read('scripts/fixtures/video-sites/left-out-sites.json')).sha256);
      const sha = (x) => require('crypto').createHash('sha256').update(x).digest('hex');
      const isOut = (h) => h.toLowerCase().replace(/^\*\./, '').split('.').some((_, i, all) => out.has(sha(all.slice(i).join('.'))));
      check('the hashes of left out sites catch a host and any host under it', out.size > 40 && isOut('mail.google.com') && isOut('*.any.Mail.Google.com') && !isOut('google.com'));
      const listed = [...READER_SITES, ...JSON.parse(read('constants/videoHosts.json')).hosts.flatMap((x) => [x.host, ...(x.also ?? [])])];
      const shipped = listed.filter(isOut);
      check('no site that is left out is in the reader site list or the video host list', listed.length > READER_SITES.length && shipped.length === 0, shipped.join(' '));
    }
    for (const row of JSON.parse(read('scripts/fixtures/video-sites/file-check.json'))) {
      const { ok, code, http_status: httpStatus, content_type: contentType } = row.answer;
      const may = RS.mayBeReaderPage(row.url), then = RS.afterCheck({ ok, code, httpStatus, contentType }, may);
      check(`file check: ${row.url} answering ${JSON.stringify(row.answer)} leads to ${row.then}`, may === row.mayBePage && then === row.then, `${may} ${then}`);
    }
    const batch = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
    check('a batch keeps what the check said when the page holds nothing', /if \(readFirst\) runVideo\([^\n]*instead = fail\) else fail\(\)/.test(batch) && /instead = \{ addProbed\(/.test(batch));
    check('a site that limits a batch is read no more, and a file it named is still added',
      /if \(batch && x\.code == VideoSites\.RATE_LIMITED\) stopSite\([^\n]*, failed = false\)\s*nothing = true/.test(batch) && /if \(failed\) markEntryFailed\(me, code, site, source\)/.test(batch));
    check('a batch never reads past a final answer, whatever page came with it', /"NOT_A_FILE", "LINK_REFUSED", "SITE_CHECK" -> if \(then != ReaderSites\.Then\.PAGE\) fail\(\) else if/.test(batch));
    const act = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareActivity.kt');
    const card = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
    const jobs = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoJobs.kt');
    check('a batch adds a file the check named unless a video or sound was found', /runVideo\([^\n]*instead = \{ addProbed\([^\n]*, file = true\)/.test(batch) &&
      /instead != null && \(file \|\| timedOut\.get\(\) \|\| !BatchRules\.provesVideo\(x\.code\)\) -> \{[^}]*nothing = true\s*\}/.test(batch) && /if \(instead != null && \(file \|\| noVideo\)\)/.test(batch));
    check('the share card goes on listening to the check while it reads the page', /if \(id != askId \|\| !asking \|\| isDestroyed\) return/.test(act) && /if \(may\) KNOWN_ASK_MS else ASK_MS/.test(act));
    check('the share card asks what comes first before it shows how a read without a video ended',
      (card.match(/via == "page" && [^\n]*host\.readOver\(/g) ?? []).length === 4 && /host\.readOver\(says = false\)/.test(card) && /QuickShareAdd\.shownOf\(said, /.test(act));
    check('Download during the read hands the file the card knows to the job, which adds it when no video is found',
      /file = if \(reading\) host\.knownFile\(\) else null/.test(card) && (jobs.match(/addKnownFile\(c, id[,)]/g) ?? []).length === 4);
    check('JSON, a script, XML or text is not saved as the media when the page could not be read, and the job keeps it for Try again',
      /addKnownFile\(c, id, notRead = timedOut\.get\(\) \|\| ReaderSites\.notRead\(e\.code\)\) -> Unit/.test(jobs) && /if \(file == null \|\| \(notRead && isPageData\(c, j\)\)\) return false/.test(jobs) &&
      /val unread = file && \(timedOut\.get\(\) \|\| ReaderSites\.notRead\(x\.code\)\)/.test(batch) && /then == ReaderSites\.Then\.PAGE && failIfSiteStopped\(c, qid, eid, url\)\) Unit/.test(batch));
    check('More options during a slow check hands on that the server may still name a file', /val file = \([^\n]*\) && \(host\.knownFile\(\) != null \|\| host\.asking\(\)\)/.test(card));
    check('a playlist never replaces a file, on the card and in its job', /is Result\.Playlist -> \{[^}]*if \(via == "page" && host\.readOver\(says = true\)\) return/.test(card) &&
      /if \(trimmed\.optString\("_type"\) == "playlist"\) \{\s*if \(addKnownFile\(c, id\)\) return false/.test(jobs));
    check('Download before the server answered: the job asks it once when the read found no video',
      /askFile = reading && host\.asking\(\)/.test(card) && /if \(askFile\) j\.put\("askFile", true\)/.test(jobs) &&
      /private fun addKnownFile\(c: Context, id: String, notRead: Boolean = false\): Boolean \{\s*askForFile\(c, id\)/.test(jobs) && /QuickShareAdd\.askServer\(url, ASK_MS, mayBePage = false\) as\? QuickShareAdd\.Answer\.File/.test(jobs));
    const named = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareAdd.kt').match(/internal fun addNamed\([\s\S]*?return opts\n/)?.[0] ?? '';
    check('every job keeps from the tap on whether private browsing was open, and its file never gets the normal session then',
      /worker\.execute \{[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*val noSession = keepPrivate \|\| runCatching \{ LinkSignIn\.heldBack\(app\) \}\.getOrDefault\(true\)\s*val id = VideoJobs\.create\(/.test(card) && /askFile = askFile, noSession = noSession,/.test(card) &&
      /rememberTap\(j, file, askFile, noSession\)/.test(jobs) && /rememberTap\(j, null, askFile = false, noSession = LinkSignIn\.heldBack\(c\)\)/.test(jobs) && /noSession = noSessionOf\(j\) \{ LinkSignIn\.heldBack\(c\) \}/.test(jobs) && !/remove\("noSession"\)/.test(jobs) &&
      /if \(noSession\) emptyMap<String, Any\?>\(\) else signIn\(\)/.test(named) && /if \(noSession\) opts\["privateTab"\] = true/.test(named) && !/heldBack|heldMark|signInOptions/.test(named));
    check('a batch keeps the same from its start on, also for a file added after its page was read',
      /LinkSignIn\.headersFor\(c, url, q\.optBoolean\("noSession", false\)\)/.test(batch) && /instead = \{ addProbed\(c, q, e, probe, signIn, iterSnap\) \}/.test(batch) &&
      /private fun addProbed\([\s\S]*?batchExtra\(q, qid, eid\)\)\s*opts\.putAll\(signIn\)/.test(batch));
    check('the card never looks at private browsing on the main thread, because a phone without profiles keeps it in a file',
      card.split('LinkSignIn.heldBack(app)').slice(0, -1).every((before) => before.lastIndexOf('worker.execute {') > Math.max(before.lastIndexOf('\n    fun '), before.lastIndexOf('\n    private fun '))));
    check('the card reads without your account while private browsing is open, and so does a read it hands on then',
      /val held = runCatching \{ LinkSignIn\.heldBack\(app\) \}\.getOrDefault\(true\)[\s\S]*?val how = modeFor\(mode, held\)/.test(card) && !/VideoSites\.read(?:Playlist)?\([^\n]*, mode\)/.test(card) &&
      /VideoSites\.readPlaylist\(app, link, 1, h, how\)/.test(card) && /VideoSites\.read\(app, link, h, fresh, null, how, privateRead = held, retainForOptions = explicit && held\)/.test(card) &&
      /VideoWork\.save\(c, j\)\s*if \(cardHolder != null\) VideoSites\.handoffToJob\(cardHolder, holderOf\(id\), url, noSession\)/.test(jobs) &&
      /VideoSites\.handoffToOptions\(h, options, link, held\)/.test(card) &&
      /if \(read\.mode != SIGN_IN_AUTO \|\| read\.accountOut\) throw e/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSites.kt')));
    check('every screen the card opens on the link is told that private browsing was open',
      !/host\.launch\("maglev:\/\/(?:download-options|choose-videos)/.test(card) && (card.match(/launchLink\("(?:download-options|choose-videos)"/g) ?? []).length === 5 &&
      /val keepPrivate = \(cardHolder != null && privateRead != false\) \|\| video\?\.privateRead == true/.test(card) &&
      /val held = keepPrivate \|\| runCatching \{ LinkSignIn\.heldBack\(app\) \}\.getOrDefault\(true\)\s*ui\.post \{ if \(!host\.gone\(\)\) host\.launch\("maglev:\/\/\$screen\?url=" \+ Uri\.encode\(link\) \+ more\(held\) \+ VideoJobs\.privateParam\(held\), link\) \}/.test(card));
    check('a video, a sound and a post saved by a private job keep their site out of Stats, and remember a read made with your account',
      (jobs.match(/noSite = hidden, account = account/g) ?? []).length === 3 && /val hidden = j\.optBoolean\("noSession"\)/.test(jobs) &&
      /if \(j\.optBoolean\("noSession"\)\) privateJobPost\(/.test(jobs) && /VideoJobs\.postQueueSpec\(items, link, noSession, v\.accountSite, generation\)/.test(card));
    check('a private job that failed opens its link as private again, from its notification and from Transfers',
      /val hidden = privateParam\(j\.optBoolean\("noSession"\)\)/.test(jobs) && /"choose-videos\?url=" \+ Uri\.encode\(url\) \+ hidden/.test(jobs) && /"download-options\?url=" \+ Uri\.encode\(url\) \+ hidden/.test(jobs) &&
      (read('components/transfers/WorkRows.tsx').match(/params: \{ url: j\.url, \.\.\.\(j\.private \? \{ private: '1' \} : \{\}\) \}/g) ?? []).length === 3);
    check('an engine that gives no answer is no answer of the server', (act.match(/QuickShareAdd\.noAnswer\(may\)/g) ?? []).length === 1 && !/else \{\s*QuickShareAdd\.Answer\.Failed\s*\}/.test(act));
  }
  check('the host list is generated from constants/videoHosts.json', read('constants/videoHosts.generated.ts') === require('./gen-video-hosts.js').render());
  {
    // Instagram photos: the trimmed read keeps each photo's sizes; both builders pick the largest, by place in the post.
    const ig = (u, w, h) => ({ url: `https://scontent.cdninstagram.com/v/${u}?stp=x&oe=1`, width: w, height: h });
    const carousel = {
      title: 'Post by someone', id: 'C1', extractor_key: 'Instagram', playlist_count: 1,
      formats: [{ format_id: '1', url: 'https://scontent.cdninstagram.com/v/a.mp4', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a.40.2', width: 720, height: 1280, protocol: 'https' }],
      images: [
        { position: 2, candidates: [ig('s150.jpg', 150, 150), ig('p640.webp', 640, 800), ig('p1080.webp', 1080, 1350), ig('p1080.jpg', 1080, 1350)] },
        { position: 3, candidates: [ig('n1.jpg'), ig('n2.heic')] },
      ],
      video_items: [{ position: 1, media_id: 'clip', thumbnail: 'https://scontent.cdninstagram.com/v/v1.jpg', duration: 9 }],
    };
    const info = V.buildVideoSiteInfo(carousel);
    check('photos: one per place, in order', info.photos.map((p) => p.position).join() === '2,3', info.photos);
    check('photos: the largest size wins, and a jpg wins a tie', info.photos[0].url.includes('p1080.jpg') && info.photos[0].width === 1080 && info.photos[0].height === 1350 && info.photos[0].ext === 'jpg', info.photos[0]);
    check('photos: with no sizes, the last link (yt-dlp ranks it best), its own file type', info.photos[1].url.includes('n2.heic') && info.photos[1].ext === 'heic' && info.photos[1].width === null);
    check('photos: a row preview is the smallest size at least 150 wide', info.photos[0].preview.includes('s150.jpg'));
    check('photos: a video with no images has none', V.buildVideoSiteInfo(fixture('youtube')).photos.length === 0);
    const DO = await import('../utils/downloadOptions.ts');
    for (const formats of [[], [{url:'https://example.test/one.m4a', ext:'m4a', protocol:'https', vcodec:'none', acodec:'aac'}]]) {
      const first = V.buildVideoSiteInfo({...carousel, formats, images:[carousel.images[0]],
        video_items:[{position:1, media_id:'one'}, {position:3, media_id:'three'}]});
      const modes = DO.modeChoices(first.options, first.photos.length, first.videoItems.length);
      const all = DO.activeModeOf('video', modes, false) === 'all';
      const tiles = DO.postItemTiles(first.photos, all ? first.videoItems : []);
      check('mixed post: All keeps later video when first has ' + (formats.length ? 'only audio' : 'no playable formats'),
        !modes.hasVideo && all && DO.modeOptions(modes).includes('all') &&
        DO.postEntries(tiles, 'https://www.instagram.com/p/example/', 'Trip', all).map(e => e.kind).join() === 'video,photo,video');
    }
    const unavailable = V.videoItemsOf({video_items:[
      {position:1, media_id:'one', duration:9, unavailable:true}, {position:3, media_id:'three'}]});
    const availableTiles = DO.postItemTiles([info.photos[0]], unavailable);
    check('mixed post: unavailable video with id stays disabled and the original positions survive Select all',
      !availableTiles[0].selectable && !availableTiles[0].checked &&
      DO.postEntries(availableTiles.map(t => ({...t, checked:true})), 'https://example.test/p/', 'Trip', true)
        .map(e => e.title).join() === 'Trip 2,Trip 3');
    const mixed = DO.modeChoices(info.options, info.photos.length, info.videoItems.length);
    check('photo switch: a carousel of photos and a video offers All, Video, Audio and Photo', DO.modeOptions(mixed).join() === 'all,video,audio,photo', DO.modeOptions(mixed));
    check('photo switch: it opens on All whatever Save as says, and keeps what you then tap', DO.activeModeOf('video', mixed, false) === 'all' && DO.activeModeOf('audio', mixed, false) === 'all' && DO.activeModeOf('video', mixed, true) === 'video' && DO.activeModeOf('audio', mixed, true) === 'audio' && DO.activeModeOf('photo', mixed, true) === 'photo' && DO.activeModeOf('all', mixed, true) === 'all');
    check('photo switch: the videos of a mixed post are read by place', info.videoItems.length === 1 && info.videoItems[0].position === 1 && info.videoItems[0].durationSec === 9 && V.videoItemsOf({ video_items: [{ position: 0 }, { position: 2, thumbnail: 'http://a.test/x.jpg' }, { position: 2 }] }).map((v) => `${v.position}:${v.thumbnail}`).join() === '2:null');
    // A video (a reel, a video tweet): Video and Audio, never Photo or All, even with a cover picture.
    const reel = V.buildVideoSiteInfo({ ...carousel, images: undefined, video_items: undefined, thumbnail: 'https://scontent.cdninstagram.com/v/cover.jpg' });
    const reelC = DO.modeChoices(reel.options, reel.photos.length, reel.videoItems.length);
    check('photo switch: a video only is Video and Audio, never Photo (its cover is not a photo)', reel.photos.length === 0 && DO.modeOptions(reelC).join() === 'video,audio' && DO.activeModeOf('photo', reelC) === 'video' && DO.activeModeOf('all', reelC) === 'video', DO.modeOptions(reelC));
    const tweet = V.buildVideoSiteInfo(fixture('x'));
    check('photo switch: a video tweet has no Photo', tweet.photos.length === 0 && !DO.modeOptions(DO.modeChoices(tweet.options, tweet.photos.length, tweet.videoItems.length)).includes('photo'));
    // A post with photos and a video but no places for its videos (an older read): no All, the video and the photos apart.
    const oldMixed = DO.modeChoices(info.options, info.photos.length, 0);
    check('photo switch: no places for the videos, no All', DO.modeOptions(oldMixed).join() === 'video,audio,photo' && DO.activeModeOf('video', oldMixed, false) === 'video');
    // A sound only (SoundCloud, JioSaavn): Audio alone, no switch, whatever Save as says.
    const sc = V.buildVideoSiteInfo(fixture('soundcloud'));
    const scC = DO.modeChoices(sc.options, sc.photos.length, sc.videoItems.length);
    check('photo switch: a sound only is Audio alone', DO.modeOptions(scC).join() === 'audio' && DO.activeModeOf('video', scC, false) === 'audio' && DO.activeModeOf('photo', scC) === 'audio', DO.modeOptions(scC));
    check('all: the videos use the Video quality setting the queue knows, else best', DO.allQueueQuality('1080') === '1080p' && DO.allQueueQuality('720') === '720p' && DO.allQueueQuality('2160') === 'best' && DO.allQueueQuality('ask') === 'best');
    // The preview grid: every item in its place, named among its kind, with its detail and its tick in the label.
    const grid = DO.postItemTiles(info.photos, info.videoItems);
    check('grid: one tile per item, in the post order (the video at 1, the photos at 2 and 3)', grid.map((t) => `${t.kind}${t.position}`).join() === 'video1,photo2,photo3', grid.map((t) => `${t.kind}${t.position}`));
    check('grid: a tile names its place among its kind and says its size or length', grid.map((t) => t.name).join() === 'Video 1 of 1,Photo 1 of 2,Photo 2 of 2' && grid.map((t) => t.detail).join() === 'Video · 0:09,1080 × 1350,Full size', grid.map((t) => `${t.name}:${t.detail}`));
    check('grid: every tile starts ticked, and its label says so', grid.every((t) => t.checked) && grid.map((t) => t.label).join() === 'Video 1 of 1, ticked,Photo 1 of 2, ticked,Photo 2 of 2, ticked', grid.map((t) => t.label));
    check('grid: a tile shows a photo preview or a video thumbnail', grid[0].preview === info.videoItems[0].thumbnail && grid[1].preview === info.photos[0].preview);
    check('grid: no original for a missing thumbnail or a fragment-only change', grid[2].preview === null &&
      DO.postItemTiles([{ ...info.photos[0], preview: info.photos[0].url + '#preview' }])[0].preview === null);
    check('grid: a broken thumbnail cannot open an empty preview', read('app/download-options.tsx').includes('tile.preview === failed'));
    check('grid: separate preview button and checkbox, Select all', CP.photoCopy.pickAll === 'Select all' && read('app/download-options.tsx').includes('onPress={() => onPreview(original ? { ...tile, preview: original, full: true } : tile)}') && read('app/download-options.tsx').includes('onPress={() => onToggle(tile.position, !tile.checked)}'));
    const six = V.buildVideoSiteInfo({ title: 'Garden', formats: [], images: Array.from({ length: 6 }, (_, i) => ({
      position: i + 1, candidates: [ig(`small${i}.jpg`, 160, 160), ig(`full${i}.jpg`, 1600, 1600)],
    })) });
    const two = DO.postItemTiles(six.photos, [], [1, 3, 4, 6]);
    check('grid: six previews, six full-size originals', two.length === 6 && two.every((t, i) => t.preview.includes(`small${i}.jpg`) && six.photos[i].url.includes(`full${i}.jpg`)));
    const entries = DO.postEntries(two, 'https://www.instagram.com/p/example/', 'Garden', false);
    check('grid: saving two of six keeps their original positions and post name', entries.every(e => /^photo-[25]@[a-f0-9]{64}$/.test(e.id)) && entries.map(e => [e.id.split('@')[0], e.title, V.photoPosition(e.url)].join('/')).join() === 'photo-2/Garden 2/2,photo-5/Garden 5/5');
    check('grid: bulk selection leaves hidden videos alone', DO.bulkOff([1, 3], grid.slice(1), false).join() === '1' && DO.bulkOff([1, 3], grid.slice(1), true).join() === '1,2,3');
    const unticked = DO.postItemTiles(info.photos, info.videoItems, [2]);
    check('grid: an unticked place is off, its label says not ticked, and the rest stay on', unticked.map((t) => `${t.checked}:${t.label}`).join() === 'true:Video 1 of 1, ticked,false:Photo 1 of 2, not ticked,true:Photo 2 of 2, ticked' && unticked.filter((t) => t.checked).length === 2, unticked.map((t) => t.label));
    check('grid: photos alone, a silent video, a video with no thumbnail', DO.postItemTiles(info.photos).map((t) => t.name).join() === 'Photo 1 of 2,Photo 2 of 2' && DO.postItemTiles([], [{ position: 1, mediaId: 'clip', thumbnail: null, durationSec: null }])[0].detail === 'Video' && DO.postItemTiles([], [{ position: 1, mediaId: 'clip', thumbnail: null, durationSec: null }])[0].preview === null);
    check('grid: a length reads as a clock, and the picked count is the tiles\' own', DO.clockText(9) === '0:09' && DO.clockText(125) === '2:05' && DO.clockText(3725) === '1:02:05' && CP.photoCopy.picked(3, 6) === '3 of 6 picked' && CP.photoCopy.tileName('photo', 3, 6) === 'Photo 3 of 6' && CP.photoCopy.tileName('video', 2, 4) === 'Video 2 of 4');
    for (const mediaId of [undefined, '', '  ']) {
      const videos = [{ ...info.videoItems[0], mediaId }, { position: 4, mediaId: 'valid', thumbnail: null }];
      const mixed = DO.postItemTiles(info.photos, videos);
      const cleared = DO.bulkOff([], mixed, true);
      const again = DO.postItemTiles(info.photos, videos, DO.bulkOff(cleared, mixed, false));
      check('grid: missing video identity stays visible and unavailable after Select all',
        !mixed[0].checked && !mixed[0].selectable && mixed[0].preview === videos[0].thumbnail &&
        mixed[0].detail === CP.photoCopy.unknownVideo && mixed[0].label.includes(CP.photoCopy.unknownVideo) &&
        !DO.postItemTiles(info.photos, videos, cleared).some(t => t.checked) &&
        again.filter(t => t.checked).map(t => t.position).join() === '2,3,4');
      check('grid: even stale ticks cannot queue an unidentified video',
        DO.postEntries(mixed.map(t => ({ ...t, checked: true })), 'https://www.instagram.com/p/example/', 'Garden', true)
          .map(e => e.id.split('@')[0]).join() === 'photo-2,photo-3,video-4');
    }
    const gridSrc = read('app/download-options.tsx');
    check('grid: Download options draws it as a lazy FlatList, two columns or one with large text, with a live count',
      /postItemTiles\(photos, activeMode === 'all' \? videoItems : \[\], itemOff\)/.test(gridSrc) &&
      /<FlatList[\s\S]{0,400}numColumns=\{columns\}/.test(gridSrc) && /const columns = narrow \? 1 : 2/.test(gridSrc) && /windowSize=/.test(gridSrc) &&
      /accessibilityLiveRegion="polite">\{photoCopy\.picked\(itemCount, available\)\}/.test(gridSrc) &&
      /accessibilityRole="checkbox"[\s\S]{0,200}accessibilityLabel=\{tile\.label\}/.test(gridSrc));
    const only = V.buildVideoSiteInfo({ title: 'Post', extractor_key: 'Instagram', formats: [], images: [{ position: 1, candidates: [ig('x.jpg', 1080, 1080)] }] });
    const onlyC = DO.modeChoices(only.options, only.photos.length);
    check('photo switch: a post of photos only is Photo with no switch, whatever the setting', DO.activeModeOf('video', onlyC) === 'photo' && DO.activeModeOf('audio', onlyC) === 'photo' && DO.activeModeOf('all', onlyC, false) === 'photo' && DO.modeOptions(onlyC).join() === 'photo');
    check('photo switch: no photos, no Photo (a saved Photo pick falls back to Video)', DO.modeOptions(DO.modeChoices(yt.options, 0)).join() === 'video,audio' && DO.activeModeOf('photo', DO.modeChoices(yt.options, 0)) === 'video');
    check('photo names: the post title, else the site', V.photoBaseName(only) === 'Post' && V.photoBaseName({ title: '', site: 'Instagram' }) === 'Instagram');
    // A photo's page link carries its place in the post, so the queue and a later fresh link find it by place.
    const post = 'https://www.instagram.com/p/C1abc/';
    check('photo links: img_index is the place; the post link drops it; one photo alone keeps the plain post', V.photoPosition(`${post}?img_index=3`) === 3 && V.photoPosition(post) === null && V.postLink(`${post}?img_index=3`) === post && V.postLink(`${post}?a=1&img_index=3&b=2`) === `${post}?a=1&b=2` && V.photoLink(post, 4) === `${post}?img_index=4` && V.photoLink(`${post}?img_index=2`, 5) === `${post}?img_index=5` && V.photoPage(post, 1, 1) === post && V.photoPage(post, 1, 3) === `${post}?img_index=1`);
    // Other photo sites: X keeps an item's place in its path (where yt-dlp reads it), the rest in img_index.
    const xp = 'https://x.com/a/status/123';
    check('photo links on X: the place is /photo/N (or /video/N), the post link drops it', V.photoPosition(`${xp}/photo/3`) === 3 && V.photoPosition(`${xp}/video/2?s=20`) === 2 && V.postLink(`${xp}/video/2?s=20`) === `${xp}?s=20` && V.photoLink(`${xp}/photo/1?s=20`, 4) === `${xp}/photo/4?s=20` && V.photoPage(xp, 1, 2) === `${xp}/photo/1` && V.photoPosition(xp) === null);
    check('photo type from a Bluesky original\'s fragment', V.photoExtOf('https://pds.example/xrpc/com.atproto.sync.getBlob?did=d&cid=c#format=png') === 'png' && V.photoExtOf('https://pds.example/xrpc/com.atproto.sync.getBlob?did=d&cid=c') === 'jpg');
    {
      const KTR = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/';
      const pr = read(`${KTR}PhotoReader.kt`);
      const vs2 = read(`${KTR}VideoSites.kt`);
      const fallback = vs2.match(/val PHOTO_FALLBACK = setOf\(([^)]+)\)/)?.[1].split(',').map(s => s.trim()) ?? [];
      check('a failed interpreter cannot disable independent photo reads',
        fallback.includes('READER_FAILED') && fallback.includes('JS_ENGINE_FAILED') &&
        !fallback.includes('CANCELLED') && !fallback.includes('NEEDS_LOGIN') &&
        vs2.includes('if (photos == null) throw if (read.photoStop.refused) refusedPhotos(site, e, signedIn) else e'));
      const bare = (name) => new RegExp(vs2.match(new RegExp(name + ' = Regex\\("([^"]+)"\\)'))[1].replace(/\\\\/g, '\\'));
      check('too many requests is never an account matter: no refusal pattern holds 429, and it is read before every sign-in word',
        ['REFUSED', 'PIN_HIDDEN'].every((n) => !bare(n).test('http error 429: too many requests') && bare(n).test('http error 403: forbidden'))
          && /TOO_MANY in m && errorSite != null && \(mediaSite \|\| readerNames\(errors, errorSite\)\)/.test(vs2) && vs2.indexOf('TOO_MANY in m') < vs2.indexOf('m.contains("--cookies") -> signIn'));
      check('a photo lookup told "too many requests" says that, not that the photos are closed to Maglev',
        /if \(code == 429\) stop\?\.limited = true/.test(pr) && (vs2.match(/read\.photoStop\.limited\) throw tooMany\(/g) || []).length === 2);
      check('a refusal from a page a post links to is not blamed on the post site: only its own reader, or the plain reader opening the shared link itself',
        /val errorSite = extractorSite\(errors\) \?: linkSite\?\.takeIf \{ it !in POSTS_THAT_LINK_OUT \|\| answeredItself\(errors, it, link\) \}/.test(vs2)
          && /if \(tag != "generic"\) return SignInSites\.readsSite\(tag, site\)[\s\S]{0,200}it\.startsWith\("ERROR: \[generic\] \$id: "\)/.test(vs2)
          && vs2.includes('classify(t.message, acct?.use, SignInSites.siteOf(read.url), read.url, VideoHosts.siteOf(VideoHosts.all(context), read.url) != null)'));
      check('a removed pin read with your account is unavailable, not an account matter',
        /errorSite == "pinterest\.com" && PIN_GONE\.containsMatchIn\(m\) -> failed\(VIDEO_UNAVAILABLE/.test(vs2));
      check('the extra look for a pin\'s other pictures gives a finished read up to a few seconds, not the whole photo limit',
        /stop\.begin\(PIN_PICTURES_MS\)/.test(pr) && /PIN_PICTURES_MS = 6_000L/.test(pr) && /connectTimeout = stop\?\.wait\(\) \?: TIMEOUT_MS\s*conn\.readTimeout = stop\?\.wait\(\) \?: TIMEOUT_MS/.test(pr));
      check('photo sites: pin.it is Pinterest, a Tumblr video page gives no photos, a Bluesky original is offered only when it answers', /h == "pin\.it"/.test(read(`${KTR}VideoHosts.kt`)) && /if \(isVideoPage\(html\)\) return null/.test(pr) && /usable = original\?\.takeIf \{ reachable\(/.test(pr) && /Size\(usable \?: img\.optString\("fullsize"\), w, h\)/.test(pr) && /try \{ pdsOf\(did\) \} catch/.test(pr));
      check('photo sites: a Bluesky server on the local network, by name or by where its name points, or whose name does not answer, is refused, and a redirect from it counts as not reachable', /!OwnNetwork\.isOwn\(host, resolve = true, unresolvedIsOwn = true\)\) return end/.test(pr) && /catch \(_: Exception\) \{\s*unresolvedIsOwn\s*\}/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/util/OwnNetwork.kt')) && /instanceFollowRedirects = false/.test(pr));
      check('photo sites: every redirect of a photo lookup is followed by hand and judged like the first (https, not the local network or this phone)', /for \(hop in 0\.\.MAX_HOPS\) \{[\s\S]{0,300}?val u = publicHttps\(next\) \?: return null/.test(pr) && /fun publicHttps[\s\S]{0,200}OwnNetwork\.isOwn\(OwnNetwork\.hostOf\(u\), resolve = true\)/.test(pr) && !/getAllByName/.test(pr));
      check('photo sites: the photo fallback wraps the read with your account too', /viaAccount\(context, read, site, need\) \{ acct -> photosOr\(context, read, signedIn = true\) \{ videoOnce\(context, read, acct\) \} \}/.test(read(`${KTR}VideoSites.kt`)));
      check('photo sites: the lookup is checked for a Stop after it returns, found or not', (vs2.match(/PhotoReader\.read\(VideoHosts\.postLink\(read\.url\), read\.photoStop\)\n\s*(?:\/\/[^\n]*\n\s*)?if \(read\.killing\)/g) || []).length === 2 && /read\.photoStop\.stop\(\)/.test(vs2) && /holdsForPhotos\(read\.url\)/.test(vs2));
    }
    check('photo type from X\'s query', V.photoExtOf('https://pbs.twimg.com/media/A?format=png&name=orig') === 'png' && V.photoExtOf('https://cdn.bsky.app/img/feed_fullsize/plain/did/cid@jpeg') === 'jpg');
    check('photo sites are on the host list', V.videoSiteName('https://www.pinterest.com/pin/123/') === 'Pinterest' && V.videoSiteName('https://bsky.app/profile/a.bsky.social/post/3abc') === 'Bluesky' && V.videoSiteName('https://www.flickr.com/photos/me/123/') === 'Flickr' && V.isVideoLink('https://pin.it/abc12') && !V.isVideoLink('https://www.pinterest.com/me/boards/'));
    {
      const KT2 = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
      const vs2 = read(`${KT2}videosites/VideoSites.kt`);
      const pr = read(`${KT2}videosites/PhotoReader.kt`);
      const pattern = pr.match(/X_VARIANT = Regex\("""([^"]+)"""\)/)?.[1];
      const variant = pattern ? new RegExp(pattern) : null;
      const cdn = 'https://video.twimg.com/';
      check('X variant paths supply a media id only from the video CDN', !!variant &&
        ['ext_tw', 'amplify'].every(kind => variant.exec(cdn + kind + '_video/123456/vid/a.mp4?x=2')?.[1] === '123456') &&
        ['https://example.org/ext_tw_video/123456/a', cdn + 'x?path=ext_tw_video/123456/a', cdn + 'ext_tw_video/123456a/a',
          cdn + 'ext_tw_video_thumb/123456/a'].every(url => !variant.test(url)) &&
        pr.includes('xMediaId(m)') && pr.includes('ids.singleOrNull()'));
      check('kotlin: a photo site is read by yt-dlp first; its photo reader only after "no video", so a video\'s cover is never a photo', /plain = \{ photosOr\(context, read, signedIn = false\) \{ videoOnce\(context, read, null\) \} \}/.test(vs2) && /val answer = try \{\s*ytdlp\(\)\s*\} catch \(e: VideoSitesException\) \{\s*if \(e\.code !in PHOTO_FALLBACK/.test(vs2));
      check('kotlin: only a tweet mixes its photos into a video read, and not when one item is picked', /if \(!PhotoReader\.mixes\(read\.url\) \|\| VideoHosts\.photoPosition\(read\.url\) != null\) return answer/.test(vs2) && /fun mixes\(url: String\): Boolean = siteOf\(url\) == "X"/.test(pr));
      check('kotlin: Pinterest gives its photo pins\' sizes through yt-dlp', /startsWith\("Pinterest", ignoreCase = true\)/.test(vs2) && /VideoHosts\.isInstagram\(url\) \|\| VideoHosts\.isPinterest\(url\)/.test(vs2));
      check('kotlin photo reader: no keys, no cookies kept, public addresses only', !/api_key|client_id|Authorization/.test(pr) && /cdn\.syndication\.twimg\.com\/tweet-result/.test(pr) && /public\.api\.bsky\.app\/xrpc/.test(pr) && /com\.atproto\.sync\.getBlob/.test(pr));
    }
    const RF = await import('../utils/videoSiteRefresh.ts');
    check('grid: the two entries resolve to their original files, never the small pictures',
      entries.map(e => RF.pickSamePhoto(six, e.url)?.url).join() === [six.photos[1].url, six.photos[4].url].join());
    {
      const page = 'https://www.reddit.com/gallery/abc123';
      const gallery = () => V.buildVideoSiteInfo({ title: 'Garden', formats: [], extractor_key: 'Reddit',
        images: Array.from({ length: 6 }, (_, i) => ({
          position: i + 1, media_id: `Reddit:p${6 - i}`, candidates: [
            { url: `https://preview.redd.it/${6 - i}-small.jpg`, width: 128, height: 128 },
            { url: `https://preview.redd.it/${6 - i}.jpg?x=a&y=b`, width: 1600, height: 1600 },
          ],
        })) });
      const choices = DO.postEntries(DO.postItemTiles(gallery().photos, [], [1, 3, 4, 6]), page, 'Garden', false);
      check('Reddit: positions two and five resolve by media identity to originals five and two',
        choices.map(e => RF.pickSamePhoto(gallery(), e.url, e.id)?.url).join() ===
          'https://preview.redd.it/5.jpg?x=a&y=b,https://preview.redd.it/2.jpg?x=a&y=b' &&
        choices.map(e => e.title).join() === 'Garden 2,Garden 5');
    }
    check('grid: image requests wait until a tile is in view', gridSrc.includes('onViewableItemsChanged=') && gridSrc.includes('visibleItems.has(item.position)'));
    const KT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
    check('card: actions and mode choices allow tall text', read(`${KT}share/QuickShareCard.kt`).includes('stackActions') && read(`${KT}share/QuickShareCard.kt`).includes('stackModes'));
    const board = 'https://www.pinterest.com/alice/garden/';
    check('board: the last queue slot round trips', V.photoPosition(V.photoLink(board, 500)) === 500 && V.photoPosition(V.photoLink(board,501)) === null);
    const clip = (id) => DO.postItemTiles([], V.videoItemsOf({ video_items: [{ position: 3, media_id: id }] }));
    check('mixed posts: the same video identity reaches both queues', DO.postEntries(clip('clip'), board, 'Garden', true)[0].id === 'video-3@67905ad3cc2dd52b1f5f6a6d2814de0396618b29b4238b9af5207aeb69936e6d' &&
      DO.postPickKey('all', clip('clip')) !== DO.postPickKey('all', clip('other')));
    const igFull = ig('same.jpg', 1080, 1350);
    const publicPost = { extractor_key: 'Instagram', maglev_public_album: true, images: [1, 2, 3].map(position => ({
      position, candidates: [ig(position + '.jpg', 1080, 1350)],
    })) };
    const publicPhotos = V.photosOf(publicPost);
    const fullLinks = (changes = {}, access = {}, photos = publicPhotos) => DO.fullPhotoLinks({ ...publicPost, ...changes }, photos,
      { privateOpen: false, account: false, proxy: false, vpnOnly: false, wifiOnly: false, unmetered: false, active: true, ...access });
    check('Instagram full photos: one eligible fallback per position, separate from thumbnails',
      DO.postItemTiles(publicPhotos).every((tile, i) => !tile.preview && fullLinks().get(tile.position) === publicPhotos[i].url));
    check('Instagram full photos: no private, account, nonpublic, proxy, VPN-only or other provider reads',
      [{ privateOpen: true }, { account: true }, { proxy: true }, { vpnOnly: true }].every(access => !fullLinks({}, access).size) &&
      [{ maglev_public_album: undefined }, { maglev_public_album: false }, { extractor_key: 'Pinterest' }, { availability: 'private' }, { maglev_read_with_account: true }].every(raw => !fullLinks(raw).size));
    const onHost = host => fullLinks({}, {}, [{ ...publicPhotos[0], url: 'https://' + host + '/1.jpg' }]).size;
    check('Instagram full photos: only HTTPS CDN subdomains without credentials, ports or host confusion',
      onHost('scontent.xx.fbcdn.net') === 1 &&
      ['cdninstagram.com', 's.cdninstagram.com.example.org', 'a@x.fbcdn.net', 'localhost', 'x.fbcdn.net:8080',
        'a.fbcdn.net@localhost', '127.0.0.1', 'a.fbcdn.net\\@example.org'].every(host => !onHost(host)) &&
      !fullLinks({}, {}, [{ ...publicPhotos[0], url: 'http://s.cdninstagram.com/1.jpg' }]).size);
    check('Instagram full photos: an inactive route blocks even a confirmed unmetered original',
      !fullLinks({}, { active: false, unmetered: true }).size &&
      !fullLinks({}, { active: false, unmetered: true, wifiOnly: true }).size);
    check('Instagram grid: remount visibility state on column changes and recheck Wi-Fi when active again',
      /<PostGrid\s+key=\{columns\}/.test(gridSrc) && gridSrc.includes('const focused = useIsFocused()') &&
      gridSrc.includes("AppState.addEventListener('change'") && gridSrc.includes('focused && foreground && networkOnline') &&
      gridSrc.includes('if (!fullUrl) setFailedOriginal(null)') && gridSrc.includes('maglevEngine.getNetworkState()'));
    check('Instagram full photos: Wi-Fi only requires a confirmed unmetered connection',
      !fullLinks({}, { wifiOnly: true }).size && fullLinks({}, { wifiOnly: true, unmetered: true }).size === 3);
    check('Instagram grid: visible tiles prefer a thumbnail, fall back automatically and stop after failure',
      DO.tilePicture(true, 'thumb', 'full', null) === 'thumb' &&
      DO.tilePicture(true, null, 'full', null) === 'full' &&
      DO.tilePicture(true, null, 'full', 'full') === null &&
      DO.tilePicture(true, null, 'renewed', 'full') === 'renewed' &&
      DO.tilePicture(true, null, undefined, null) === null &&
      DO.tilePicture(false, null, 'full', null) === null && DO.tilePicture(false, 'thumb', 'full', null) === null);
    check('Instagram grid: wire the automatic source to the resized image and enlarge independently of selection',
      gridSrc.includes('tilePicture(visible, uri, original, failedOriginal)') && gridSrc.includes('source={{ uri: picture }}') &&
      gridSrc.includes('settings.network.wifiOnly') && gridSrc.includes('settings.network.vpnOnly') &&
      gridSrc.includes('fullLinks.get(item.position)') && gridSrc.includes('settings.network.proxy.enabled') &&
      gridSrc.includes('setFailedOriginal(picture)') && !gridSrc.includes('photoCopy.loadFull') &&
      gridSrc.includes('full: true') && gridSrc.includes('photoCopy.loadFailed') && gridSrc.includes('resizeMethod="resize"'));
    const igSmall = { ...igFull, url: igFull.url.replace('stp=x', 'stp=small'), width: 240, height: 300 };
    const igPreview = (...sizes) => V.photosOf({ extractor_key: 'Instagram',
      images: [{position: 1, candidates: [...sizes, igFull]}] })[0];
    const photoOf = (...candidates) => V.photosOf({ extractor_key: 'Instagram', images: [{ position: 1, candidates }] })[0];
    for (const dimension of ['width', 'height']) {
      const large = { url: igFull.url, [dimension]: 1600 };
      check('Instagram: larger ' + dimension + ' survives a missing dimension in either order',
        [[large, igSmall], [igSmall, large]].every(pair => photoOf(...pair).url === large.url));
      check('Instagram: ' + dimension + '-only originals keep the smaller preview in either order',
        [[large, igSmall], [igSmall, large]].every(pair => photoOf(...pair).preview === igSmall.url));
    }
    const widthOnly = { url: igFull.url, width: 1600 };
    const heightOnly = { url: igSmall.url, height: 300 };
    check('Instagram: incomparable partial dimensions consistently follow width before height',
      photoOf(widthOnly, heightOnly).url === igFull.url && photoOf(heightOnly, widthOnly).url === igFull.url);
    check('Instagram: a URL without dimensions has no priority over measured sizes',
      [[{ url: igSmall.url }, igFull], [igFull, { url: igSmall.url }]].every(pair =>
        photoOf(...pair).url === igFull.url && photoOf(...pair).preview === null));
    check('unreadable photo posts explain the read failure and keep browser recovery',
      ['https://www.reddit.com/gallery/abc123', 'https://www.instagram.com/p/example/'].every(url =>
        V.isPostLink(url) && CP.videoReadErrorTitle('SITE_NO_VIDEO', true) === "Couldn't read this post" &&
        V.videoSiteErrorMessage('SITE_NO_VIDEO', null, true) === "Maglev couldn't find any photos or videos to save. Open the post in Maglev's browser." &&
        V.videoJobAction('SITE_NO_VIDEO') === 'open_browser') &&
      CP.videoReadErrorTitle('SITE_NO_VIDEO') === 'No media here');
    check('Instagram: a smaller query rendition survives identity normalization',
      DO.postItemTiles([igPreview(igSmall)])[0].preview === igSmall.url && igPreview(igSmall).url === igFull.url);
    check('Instagram: equal width with less height, or explicit height alone, can identify a smaller picture',
      [1080, undefined].every(width => igPreview({ ...igSmall, width }).preview === igSmall.url));
    check('Instagram: skip fragment aliases and keep looking for a distinct preview',
      igPreview({ ...igSmall, width: 160, url: igFull.url + '#small' }, igSmall).preview === igSmall.url);
    const resized = igFull.url.replace('stp=x', 'stp=dst-jpg_s320x320_e35');
    check('Instagram: a signed thumbnail with an explicit resize survives missing dimensions in either order',
      [[{ url: resized }, igFull], [igFull, { url: resized }]].every(pair =>
        photoOf(...pair).url === igFull.url && photoOf(...pair).preview === resized));
    const markedOriginal = { ...igFull, url: resized.replace('320x320', '1080x1080') };
    const mediumResize = { url: resized.replace('320x320', '640x640') };
    check('Instagram: rank explicit resizes by size when both addresses carry a resize',
      [[{ url: resized }, mediumResize], [mediumResize, { url: resized }]].every(pair =>
        photoOf(...pair, markedOriginal).preview === resized && photoOf(...pair, markedOriginal).url === markedOriginal.url));
    check('Instagram: explicit resizes identify a preview without filling in the chosen download dimensions',
      [undefined, 1080].every(width => {
        const chosen = photoOf({ url: resized }, { url: markedOriginal.url, width });
        return chosen.url === markedOriginal.url && chosen.preview === resized &&
          chosen.width === (width ?? null) && chosen.height === null;
      }) && photoOf({ url: markedOriginal.url }, { url: resized }).preview === null);
    check('Instagram: parsed sizes compete with measured previews and respect the original resize',
      photoOf({ url: resized }, ig('larger.jpg', 640, 640), igFull).preview === resized &&
      photoOf(mediumResize, { ...igFull, url: resized }).preview === null);
    check('Instagram: ignore unrelated, oversized, fragment-only and signature-only resize hints',
      [resized.replace('same.jpg', 'other.jpg'), resized.replace('320x320', '1440x1440'),
        igFull.url + '#&stp=dst-jpg_s150x150', resized.replace('stp=', 'other='),
        resized.replace('?stp=', '?ref=x?stp='),
        resized.replace('cdninstagram.com', 'cdninstagram.com.example.org')].every(url => igPreview({ url }).preview === null) &&
        photoOf({ url: resized.replace('oe=1', 'oe=2') }, { ...igFull, url: resized }).preview === null);
    check('Instagram: no guess for a changed signature, missing size or non-provider host',
      [{...igFull, url: igSmall.url}, {url: igSmall.url}, {...igSmall, url:'https://127.0.0.1/image.jpg'}]
        .every(c => igPreview(c).preview === null));
    const sky = 'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/photo1@jpeg';
    const blob = 'https://pds.example/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aabc&cid=photo1#format=png';
    const skyRead = (preview, count = 1) => V.photosOf({ extractor_key: 'Bluesky',
      images: Array.from({ length: count }, (_, i) => ({ position: i + 1, preview: preview.replace('photo1', 'photo' + (i + 1)),
        candidates: [{ url: i ? sky.replace('thumbnail', 'fullsize').replace('photo1', 'photo' + (i + 1)) : blob }] })) });
    const skyItem = (url, cid) => V.photosOf({ extractor_key: 'Bluesky', images: [
      { position: 1, media_id: 'Bluesky:did:plc:abc/' + cid, candidates: [{ url }] },
    ] })[0];
    const rendition = sky.replace('thumbnail', 'fullsize');
    check('Bluesky: the reader supplies one DID and CID identity for both renditions',
      read(`${KT}videosites/PhotoReader.kt`).includes('Bluesky:$did/') &&
      V.photoIdentity(skyItem(blob, 'photo1')) === V.photoIdentity(skyItem(rendition, 'photo1')) &&
      V.photoIdentity(skyItem(blob, 'photo1')) !== V.photoIdentity(skyItem(rendition.replace('photo1', 'photo2'), 'photo2')));
    check('Bluesky: swapped or missing author and CID cannot supply a preview',
      [sky.replace('photo1', 'photo2'), sky.replace('abc', 'other'), sky.replace('/photo1', '/')].every(hint =>
        skyRead(hint)[0].preview == null) &&
      [blob.replace('&cid=photo1', ''), rendition.replace('photo1', 'photo2')].every(url =>
        V.photosOf({extractor_key:'Bluesky', images:[{position:1, preview:sky, candidates:[{url}]}]})[0].preview == null));
    check('Bluesky: wrong selection marks and unrelated small candidates cannot bypass preview matching',
      V.photosOf({extractor_key:'Bluesky', images:[{position:1, media_id:'Bluesky:did:plc:abc/other', preview:sky,
        candidates:[{url:rendition, width:900, height:900}, {url:sky.replace('photo1','other'), width:200, height:200}]}]})[0].preview == null);
    const skyPhotos = skyRead(sky, 4);
    const plainSky = sky.replace('@jpeg', '');
    const plainPhotos = skyRead(plainSky, 4);
    check('Bluesky: suffixless CDN thumbnails reach all four tiles without changing the originals',
      plainPhotos.length === 4 && DO.postItemTiles(plainPhotos).every((tile, i) =>
        tile.preview === plainSky.replace('photo1', 'photo' + (i + 1)) && V.photoIdentity(plainPhotos[i]) === V.photoIdentity(skyPhotos[i])));
    check('Bluesky: suffixless thumbnails still reject queries, unknown formats and full-size paths',
      [plainSky + '?size=full', plainSky + '@other', plainSky.replace('thumbnail', 'fullsize')]
        .every(url => skyRead(url)[0].preview == null));
    const skyPicks = DO.postEntries(DO.postItemTiles(skyPhotos, [], [3, 4]), 'https://bsky.app/profile/example/post/1', 'Sky', false);
    check('Bluesky: four distinct thumbnails, two original picks', skyPhotos.length === 4 && skyPicks.length === 2 &&
      DO.postItemTiles(skyPhotos).every((tile, i) => tile.preview === sky.replace('photo1', 'photo' + (i + 1))) &&
      skyPhotos[0].url === blob && skyPhotos[1].url.includes('feed_fullsize') &&
      skyPicks.every((e, i) => e.id.endsWith(V.photoIdentity(skyPhotos[i])) && !e.url.includes('thumbnail')));
    check('Bluesky: single photo has a separate preview and unchanged identity',
      skyRead(sky)[0].preview === sky && V.photoIdentity(skyRead(sky)[0]) === V.photoIdentity(skyRead('')[0]));
    check('Bluesky: never use originals, lookalikes, local addresses or unexpected queries as previews',
      ['', blob, sky.replace('thumbnail', 'fullsize'), sky.replace('https:', 'http:'), sky.replace('app/', 'app.example/'),
       sky.replace('app/', 'app@127.0.0.1/'), sky + '?next=full', sky.replace('photo1', '..') + '/full']
        .every(url => skyRead(url)[0].preview == null));
    check('Bluesky: a thumb without any original cannot become a download', !V.photosOf({
      extractor_key: 'Bluesky', images: [{position:1, preview:sky, candidates:[]}] }).length);
    check('photo reader passes a separate preview and never falls back to the first original',
      read(KT + 'videosites/PhotoReader.kt').includes('img.optString("thumb"') &&
      !read(KT + 'videosites/PhotoReader.kt').includes('first.getJSONObject(0).getString("url")'));
    const bar = CP.messageBarCopy;
    const { queueNoun } = await import('../utils/videoPlaylist.ts');
    for (const [what, q] of [
      ['photo', {quality:'photo'}], ['photo', {entries:[{kind:'photo'},{kind:'photo'}]}],
      ['item', {entries:[{kind:'photo'},{kind:'video'}]}], ['video', {entries:[{kind:'video'}]}],
      ['song', {pageUrl:'https://music.youtube.com/playlist?list=x'}], ['link', {batch:true}],
    ]) {
      const noun = queueNoun({ pageUrl: '', entries: [], ...q });
      check('queue toast, progress and announcement: ' + what, noun === what &&
        bar.notices.added(2, noun) === 'Added all 2 ' + what + 's.' && bar.notices.added(1, noun) === 'Added 1 ' + what + '.' &&
        bar.arrived(2, noun) === 'All 2 ' + what + 's added' && bar.adding(1,2,noun) === 'Adding 1 of 2 ' + what + 's' &&
        bar.addingAnnounce(2,noun) === 'Adding 2 ' + what + 's' && bar.addingAnnounce(1,noun) === 'Adding 1 ' + what);
    }
    const xOriginal = 'https://pbs.twimg.com/media/Original?format=png&name=orig';
    const xPair = V.photosOf({ images: [1, 2].map(position => ({ position, candidates: [{
      url: xOriginal.replace('Original', 'Photo' + position), width: 1600, height: 900,
    }] })) });
    check('X grid: both previews enlarge without downloading either original', xPair.length === 2 &&
      DO.postItemTiles(xPair).every((tile, i) => tile.preview === 'https://pbs.twimg.com/media/Photo' + (i + 1) + '?format=png&name=small' &&
        xPair[i].url === xOriginal.replace('Original', 'Photo' + (i + 1))));
    const foreign = V.photosOf({ images: [{ position: 1, candidates: [{ url: xOriginal.replace('pbs.twimg.com', 'example.test') }] }] });
    check('X grid: no rendition guessing for other hosts', DO.postItemTiles(foreign)[0].preview === null);
    const smallOnly = V.photosOf({ images: [{ position: 1, candidates: [ig('tiny.jpg',128,128), ig('original.jpg',1600,1600)] }] });
    check('grid: prefer a smaller preview over the original even below 150px', smallOnly[0].preview.includes('tiny.jpg'));
    const indexed = 'https://www.instagram.com/p/example/?img_index=1&img_index=3&x=a%2Bb&img_index=4&%69mg_index=3#old';
    check('grid: replace every adjacent or separated index', DO.postEntries(two, indexed, 'Garden', false).every((e,i) =>
      e.url === 'https://www.instagram.com/p/example/?x=a%2Bb&img_index=' + [2,5][i]));
    check('gallery and board links, excluding discovery pages', V.isVideoLink('https://reddit.com/gallery/abc123') &&
      V.isVideoLink('https://www.pinterest.com/alice/garden/') && !V.isVideoLink('https://www.pinterest.com/search/pins/'));
    const nested = 'https://www.instagram.com/p/example/?next=a?img_index=3';
    check('grid: a query value cannot override the chosen index', V.photoPosition(V.photoLink(nested, 5)) === 5);
    const shifted = six.photos.map((p,i) => ({ ...six.photos[(i+1)%6], position:p.position }));
    const renewed = six.photos.map(p => ({ ...p, url:p.url.replace('oe=1','oe=2&oh=new') }));
    const refreshPicks = photos => DO.reconcilePostOff(two, DO.postItemTiles(photos), [1,3,4,6]);
    check('quiet refresh before tap moves exclusions with the originals', refreshPicks(shifted).join() === '2,3,5,6' &&
      gridSrc.includes('reconcilePostOff(previous, next, off)'));
    check('quiet refresh drops ambiguous picks and excludes a lone replacement',
      refreshPicks([shifted[0], {...shifted[0],position:2}]).join() === '1,2' && refreshPicks([six.photos[2]]).join() === '3');
    check('renewed full-size signatures preserve picks', renewed[0].url !== six.photos[0].url &&
      DO.postPickKey('photo', DO.postItemTiles(renewed,[],[1,3,4,6])) === DO.postPickKey('photo', two));
    const marked = (photos,e) => RF.pickSamePhoto({photos},e.url,'queue-x:'+e.id);
    check('transfer refresh follows two and five through reorder', entries.every((e,i) => marked(shifted,e)?.url === six.photos[[1,4][i]].url));
    check('transfer refuses missing and ambiguous originals', !marked(shifted.slice(1),entries[0]) && !marked([...shifted,shifted[0]],entries[0]));
    check('transfer follows renewed full-size URLs', entries.every((e,i) => marked(renewed,e)?.url === renewed[[1,4][i]].url));
    const provider = V.photosOf({images:[{position:1,media_id:'Pinterest:42',candidates:[ig('one.jpg',300,300)]}]})[0];
    check('provider id survives path changes but different ids never match', provider.mediaId === 'Pinterest:42' &&
      V.photoIdentity(provider) === V.photoIdentity({...provider,url:'https://i.pinimg.com/two.jpg'}) &&
      V.photoIdentity(provider) !== V.photoIdentity({...provider,mediaId:'Pinterest:43'}));
    const queueCode = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
    check('direct and queued photos carry their identity', gridSrc.includes('origin: postId(itemTiles[0])') &&
      /addDownload\(photo.url,.*"origin" to BatchRules.mark\(qid, eid\)/.test(queueCode));
    check('interrupted post adds require their own exact mark', queueCode.includes('BatchRules.recoveredAdd(list, qid, eid, batch || protectsExistingDownload(q))') &&
      queueCode.includes('protectsExistingDownload(q: JSONObject): Boolean = backupRestore(q) || queuedPost(q)'));
    const request = DO.postPickKey('photo', two);
    const replacement = {...six.photos[0], mediaId:'new-original'};
    for (const photos of [[replacement, ...six.photos.slice(1)], [...six.photos, {...replacement, position:7}]]) {
      const refreshed = DO.postItemTiles(photos, [], refreshPicks(photos));
      check('refresh: unchanged picks still need confirmation when the post changes ' + photos.length,
        DO.postEntries(refreshed,indexed,'Garden',false).map(e => e.id).join() === entries.map(e => e.id).join() &&
        request !== DO.postPickKey('photo', refreshed));
    }
    check('refresh: the warning cancels pending submission even for a change outside Photo mode',
      /if \(postChanged\) \{\s*startAfterReadRef.current = false;\s*setStartAfterRead\(false\);[\s\S]{0,180}setAddError\(photoCopy.changed\)/.test(gridSrc) &&
      gridSrc.includes('if (startNow && !postChanged)'));
    // One video of the post has no id: it stays disabled, and reading the same post again is not a change.
    const partly = (clips, off = []) => DO.postItemTiles(six.photos.slice(0, 2), V.videoItemsOf({ video_items: clips }), off);
    const lost = { position: 7, media_id: 'lost', unavailable: true };
    const kept = { position: 8, media_id: 'kept' };
    const before = partly([lost, kept]);
    check('refresh: an unavailable video that stays unavailable does not cancel the tap',
      DO.postChangedSince(before, partly([lost, kept])) === false &&
      DO.postPickKey('all', partly([lost, kept], DO.reconcilePostOff(before, partly([lost, kept]), []))) === DO.postPickKey('all', before));
    check('refresh: a video that becomes unavailable, comes back or is replaced still asks again',
      [[lost, { ...kept, unavailable: true }], [{ ...lost, unavailable: false }, kept], [lost, { ...kept, media_id: 'new' }], [kept]]
        .every(clips => DO.postChangedSince(before, partly(clips))));
    check('refresh: the screen compares both reads', gridSrc.includes('const postChanged = previous !== null && postChangedSince(previous, next);'));
    for (const shift of [1, 0]) {
      const changed = DO.postItemTiles(six.photos.map((p,i) => ({ ...six.photos[shift ? (i+1)%6 : 1], position:p.position })), [], [1,3,4,6]);
      check('grid: reordered or duplicated originals invalidate picks ' + shift, request !== DO.postPickKey('photo', changed) &&
        entries[1].id !== DO.postEntries(changed, indexed, 'Garden', false)[1].id);
    }
    check('refresh: a new position, changed kind or mode requires review, a renewed URL does not',
      request !== DO.postPickKey('photo', [...two, { ...two[1], position: 7 }]) &&
      request !== DO.postPickKey('photo', two.map(t => t.position === 2 ? { ...t, kind: 'video' } : t)) &&
      request !== DO.postPickKey('video', two) &&
      request === DO.postPickKey('photo', two.map(t => ({ ...t, preview: null }))) &&
      gridSrc.includes('requestedPost.current !== postPickKey(activeMode, itemTiles)'));
    check('photo refresh: matched by place, never by size (places 2 and 3 share nothing but are told apart)', RF.pickSamePhoto(info, `${post}?img_index=3`)?.position === 3 && RF.pickSamePhoto(info, `${post}?img_index=2`)?.position === 2 && RF.pickSamePhoto(info, `${post}?img_index=9`) === null && RF.pickSamePhoto(only, post)?.position === 1);
    check('photo refresh: a photo name is told from a video or a sound', RF.isPhotoName('Post 2.jpg') && RF.isPhotoName('a.HEIC') && !RF.isPhotoName('a 1080p.mp4') && !RF.isPhotoName('a.m4a'));
    const hook = read('components/transfers/useVideoSiteRefresh.ts');
    check('photo refresh: a photo is read from its post link, so a mixed post with videos does not refuse its place', /hasPhotoOrigin\(d\.origin\) \|\| isPhotoName\(d\.name\)\) && !d\.stream;[\s\S]{0,60}photoDownload \? postLink\(pageUrl\) : pageUrl[\s\S]{0,120}videoSitesResolve\(readUrl/.test(hook));
    // A video saved alone from Download options must be the same item to a later save of the whole post.
    const mixedRead = { id: 'clip', photos: six.photos.slice(0, 1), videoItems: V.videoItemsOf({ video_items: [{ position: 3, media_id: 'clip' }, { position: 4, media_id: 'other' }] }) };
    const allClip = DO.postEntries(clip('clip'), indexed, 'Garden', true)[0].id;
    check('download options: a mixed post video carries the mark the whole-post queue looks for',
      DO.postVideoOrigin(mixedRead, 'https://www.instagram.com/p/example/') === allClip &&
      DO.postVideoOrigin(mixedRead, 'https://www.instagram.com/p/example/?img_index=3') === allClip, DO.postVideoOrigin(mixedRead, indexed));
    check('download options: no mark for another place, an unproven or repeated id, or an ordinary video',
      DO.postVideoOrigin(mixedRead, 'https://www.instagram.com/p/example/?img_index=4') === undefined &&
      [{ id: '' }, { id: 'gone' }, { photos: [] }, { videoItems: [] },
        { videoItems: V.videoItemsOf({ video_items: [{ position: 3, media_id: 'clip', unavailable: true }] }) },
        { videoItems: [3, 4].map(position => ({ ...mixedRead.videoItems[0], position })) }]
        .every(over => DO.postVideoOrigin({ ...mixedRead, ...over }, 'https://www.instagram.com/p/example/') === undefined));
    check('download options: the mark goes with every kind of video add, never with sound',
      /const base = \{[\s\S]{0,500}\.\.\.\(activeMode === 'video' \? \{ origin: postVideoOrigin\(info, url\) \} : \{\}\)[\s\S]*?startVideoSiteStream\([^\n]*\.\.\.base[\s\S]*?startDownload\(picked\.video\.url, \{\s*\.\.\.base/.test(gridSrc));
    const videoMark = 'queue:' + DO.postId(clip('clip')[0]);
    check('marked video: reject a different or unidentified video even at the same quality with zero bytes',
      RF.matchesMarkedVideo(videoMark, 'clip') && !RF.matchesMarkedVideo(videoMark, 'other') &&
      !RF.matchesMarkedVideo(videoMark, '') && !RF.matchesMarkedVideo('q:video-3@bad', 'clip') &&
      RF.matchesMarkedVideo('legacy', 'other') && RF.matchesMarkedVideo(undefined, 'other'));
    check('marked video: check before any refresh offer', /if \(!matchesMarkedVideo\(d.origin, info.id\)\) return READ_FAILED;[\s\S]*?if \(photoDownload\)/.test(hook));
    check('photo refresh: the hook passes the stored origin', /if \(photoDownload\) \{\s+const photo = pickSamePhoto\(info, pageUrl, d\.origin\)/.test(hook));
    // Exercise the real transfer entry point with a local read and a recording engine.
    const ts = require('typescript');
    const work = {};
    const playlist = await import('../utils/videoPlaylist.ts');
    const workJs = ts.transpileModule(read('components/transfers/useVideoWork.ts'),
      {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    require('node:vm').runInNewContext(workJs, {exports:work, require:id => id === '../../utils/videoPlaylist' ? playlist : {}});
    const complete = {id:'post', state:'done', total:2, entries:[{result:'added'}, {result:'duplicate'}]};
    const partial = {...complete, omittedVideos:1};
    // Exercise both completion surfaces through the Transfers callback, including the batch Undo path.
    const transferScreen = read('app/(tabs)/index.tsx');
    const completionJs = ts.transpileModule(transferScreen.slice(transferScreen.indexOf('  const onAllAdded ='),
      transferScreen.indexOf('  const dismissArrival =')) + '\nonAllAdded(q, true, true, false);',
      {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    function finishQueue(q) {
      let toast, arrival;
      if (work.queueAllAdded(q)) require('node:vm').runInNewContext(completionJs, {
        q, ...playlist, messageBarCopy:bar, useCallback:fn => fn, addingVisibleRef:{current:true},
        showNotice:n => { toast = n; }, setArrival:a => { arrival = a.label; },
        batchCanUndo:() => !!q.batch, batchUndoWindowMs:() => 10000, UNDO_TOAST_MIN_MS:1000, ADDED_TOAST_MS:1000,
      });
      return {toast, arrival};
    }
    for (const [results, message, label] of [
      [['added','added'], 'Added all 2 photos.', 'All 2 photos added'],
      [['added','duplicate'], 'Added 1 of 2. 1 already in Maglev.', '1 added, 1 already in Maglev'],
      [['duplicate','duplicate'], 'Added 0 of 2. 2 already in Maglev.', '2 already in Maglev'],
      [['duplicate'], 'Added 0 of 1. 1 already in Maglev.', '1 already in Maglev'],
    ]) {
      const {toast, arrival} = finishQueue({...complete, quality:'photo', total:results.length,
        entries:results.map(result => ({result}))});
      check('photo completion toast and arrival: ' + results.join(', '), toast?.message === message && arrival === label);
    }
    const batchResult = finishQueue({...complete, batch:true, createdAt:Date.now(), counts:{added:1, duplicate:1}});
    check('link batches keep their handled count and Undo', batchResult.toast?.message === 'Added all 2 links.' &&
      batchResult.toast.actionLabel === bar.undo && batchResult.arrival === 'All 2 links added');
    check('background post: a successful subset retains a warning row, an ordinary success clears',
      work.queueAllAdded(complete) && !work.queueAllAdded(partial) && work.endedWithProblems(partial));
    check('background post: a restart without a notification cannot dismiss the omission',
      work.staleQueueIds([partial], new Set(['post']), 10).length === 0);
    const incomplete = { ...complete, id: 'incomplete', batch: true, state: 'undoIncomplete', createdAt: Date.now() };
    check('incomplete Undo keeps a visible receipt with no further Undo after restart',
      work.endedWithProblems(incomplete) && !work.batchCanUndo(incomplete, Date.now()) &&
      work.staleQueueIds([incomplete], new Set([incomplete.id]), Date.now()).length === 0);
    check('only an explicit retry can resume incomplete Undo on the same queue',
      /const retryingIncomplete = explicitRetry && q\?\.state === 'undoIncomplete' && q\.undoRetryable === true/.test(read('components/transfers/useVideoWork.ts')) &&
      /retryingIncomplete && !q\?\.batch \? maglevEngine\.videoWorkCancel\(id\) : maglevEngine\.linkQueueUndo\(id\)/.test(read('components/transfers/useVideoWork.ts')) &&
      /q\.undoRetryable[^\n]*work\.undo\(q\.id, true\)/.test(read('components/transfers/WorkRows.tsx')));
    check('background post: the job records omissions with its queue and sends them to both surfaces',
      read(`${KT}videosites/VideoJobs.kt`).includes('backgroundPostSpec(') &&
      read(`${KT}videosites/PlaylistQueue.kt`).includes('q.put("omittedVideos"') &&
      read(`${KT}videosites/PlaylistQueue.kt`).includes('out["omittedVideos"]') &&
      read('components/transfers/WorkRows.tsx').includes('C.omittedVideos(q.omittedVideos)') &&
      read('app/choose-videos.tsx').includes('C.omittedVideos(queue.omittedVideos)'));
    const transfer = {};
    let pictures = shifted;
    let videoReply;
    const reads = [];
    const offers = [];
    const deps = {
      '../../utils/videoSites': V, '../../utils/videoSiteRefresh': RF,
      '../../utils/playbackSupport': {loadPlaybackSupport: async () => undefined},
      '../../utils/signIn': await import('../utils/signIn.ts'),
      'maglev-engine': {maglevEngine: {videoSitesResolve: async link => {
        reads.push(link);
        if (videoReply) return {ok:true,json:JSON.stringify(videoReply)};
        const images = pictures.map(p => ({position:p.position, candidates:[p]}));
        return {ok:true,json:JSON.stringify({title:'Garden',images,formats:[]})};
      }}},
    };
    const js = ts.transpileModule(hook, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    require('node:vm').runInNewContext(js, {exports:transfer, require: id => deps[id] ?? {}});
    const tryRefresh = e => transfer.refreshVideoSiteDownload(
      {id:e.id,origin:'q:'+e.id,pageUrl:e.url,name:'Renamed'},
      async (id,link,opts) => { offers.push([link,V.photoPosition(opts.pageUrl)]); return {ok:true}; });
    for (const e of entries) await tryRefresh(e);
    check('transfer engine gets originals 2 and 5 at their new places, even after rename',
      JSON.stringify(offers) === JSON.stringify([[six.photos[1].url,1],[six.photos[4].url,4]]) &&
      reads.every(link => link === V.postLink(entries[0].url)));
    pictures = [];
    check('no offer after all photos disappear', (await tryRefresh(entries[0])).code === 'READ_FAILED' && offers.length === 2);
    for (const [item, original, moved] of [
      [entries[0], six.photos[1], shifted],
      [DO.postEntries(DO.postItemTiles(xPair, []).slice(1), xp, 'Post', false)[0], xPair[1], [{...xPair[1], position:1}]],
    ]) {
      pictures = moved;
      const result = await transfer.refreshVideoSiteDownload(
        {id:item.id,origin:'q:'+item.id,pageUrl:item.url,downloaded:128,name:'Renamed'},
        async (_,url,opts) => ({ok:url === original.url && opts.pageUrl === item.url, code:'FILE_CHANGED'}));
      check('partial photo keeps the engine page key through reorder ' + item.url, result.ok);
    }
    for (const downloaded of [0,128]) {
      for (const [site,page,allowed,saved = xp+'/video/3'] of [
        ['Twitter',undefined,true], ['Pinterest',board,false], ['Pinterest',undefined,false], ['',undefined,false],
        ['Twitter',board,false], ['Pinterest',undefined,true,board], ['PinterestCollection',undefined,true,board],
        ['Instagram',undefined,true,post], ['InstagramStory',undefined,true,'https://www.instagram.com/stories/alice/123/'],
      ]) {
        videoReply = {extractor_key:site,id:'clip',title:'Post',formats:[{format_id:'v',url:'https://cdn.example/video.mp4',
          ext:'mp4',height:720,vcodec:'avc1',acodec:'mp4a',protocol:'https'}]};
        let count = 0;
        const result = await transfer.refreshVideoSiteDownload(
          {id:'v',origin:videoMark,pageUrl:saved,downloaded,name:'Post 720p.mp4'},
          async () => { count++; return {ok:true}; }, false, page);
        check('video provider and id must agree ' + [downloaded,site,page], result.ok === allowed && count === Number(allowed));
      }
    }
    check('direct photo and malformed marks', RF.pickSamePhoto({photos:shifted},entries[0].url,entries[0].id)?.position === 1 &&
      RF.pickSamePhoto(six,entries[0].url,'q:photo-2@bad') === null);
    check('an old positional origin cannot silently refresh from a new occupant',
      RF.pickSamePhoto(six, entries[0].url, 'q:photo-2') === null && !RF.matchesMarkedVideo('q:video-3', 'different'));
    check('all queue recovery paths check selection marks', queueCode.includes('BatchRules.recoveredAdd(downloads,'));
    // Kotlin: the read, the trim, the queue and the card.
    const vs = read(`${KT}videosites/VideoSites.kt`);
    check('kotlin: an Instagram read ignores "no video" so a photo post answers, and a post with neither ends on no video', /keepsPhotos\(read\.url\)\) it\.addOption\("--ignore-no-formats-error"\)/.test(vs) && /!trimmed\.has\("images"\) && keepsPhotos\(read\.url\)[\s\S]{0,200}NO_VIDEO/.test(vs));
    check('kotlin: trim keeps the photos of Instagram posts only, and counts a carousel\'s videos without its photos', /fun imagesOf[\s\S]{0,300}startsWith\("Instagram"/.test(vs) && /out\.put\("playlist_count", videos\.length\(\)\)/.test(vs));
    check('kotlin: a video with a length is never a photo, even when its formats did not come', /fun imagesOf[\s\S]{0,900}optDouble\("duration", 0\.0\) > 0\) return/.test(vs));
    check('kotlin: a mixed post says where its videos are, and an img_index read gives the video at that place, and fails when that video is gone instead of giving the first one', /out\.put\("video_items", videos\)/.test(vs) && /val position = if \(keepsPhotos\(read\.url\)\) VideoHosts\.photoPosition\(read\.url\) else null[\s\S]{0,400}requestedVideoMissing\(raw, position\)\) throw[\s\S]{0,300}trim\(raw, position[,)]/.test(vs) && /fun requestedVideoMissing/.test(vs) && /fun trim\(raw: JSONObject, position: Int\? = null[,)]/.test(vs));
    const pq = read(`${KT}videosites/PlaylistQueue.kt`);
    check('kotlin queue: a backup restore uses its saved page and has no picker snapshot', read('utils/backup/import.ts').includes('restore-$') &&
      pq.includes('isPhoto(q, e) && eid.startsWith("photo-")'));
    check('kotlin queue: compare the resolved item before adding a photo or video', /!batch && \(isPhoto\(q, e\)[\s\S]{0,500}matchesPostEntry\(eid, position, photo, identity\)[\s\S]{0,250}VIDEO_UNAVAILABLE[\s\S]{0,150}return[\s\S]{0,100}addPhoto\(c/.test(pq));
    check('kotlin queue: photo entries read the post without the place, then add the photo at the entry\'s place as a plain file', pq.includes('"photo")') && /isPhoto\(q, e\)\) VideoHosts\.postLink\(url\)/.test(pq) && /fun isPhoto\(q: JSONObject, e: JSONObject\): Boolean = q\.optString\("quality"\) == "photo" \|\| e\.optString\("kind"\) == "photo"/.test(pq) && /\(e\["kind"\] as\? String\)\?\.takeIf \{ it == "photo" \|\| it == "video" \}\?\.let \{ entry\.put\("kind", it\) \}/.test(pq) && /fun addPhoto[\s\S]{0,600}photoPosition\(url\) \?: 1[\s\S]{0,300}it\.position == position/.test(pq) && /internal val addLock: Any get\(\) = VideoWork\.lock/.test(pq) && /synchronized\(addLock\)[\s\S]{0,200}"running"\) return[\s\S]{0,200}if \(!VideoSites\.routeMatches\(routeId\)\) return\s*val res = EngineHost\.addDownload\(photo\.url/.test(pq));
    check('kotlin queue: restored adds use the current hold and skip refresh, and Start all releases only the queue’s own downloads',
      /spec\["paused"\] == true\) q\.put\("paused", true\)/.test(pq) &&
      /private fun holdOf\(q: JSONObject\)[^\n]*optBoolean\("paused", false\)/.test(pq) &&
      /val add = extra \+ mediaAddOptions\(fresh\)/.test(pq) &&
      /playlistExtra\(q, e\) \+ mediaAddOptions\(fresh\)/.test(pq) &&
      /holdOf\(q\) \+ \("skipWaitingLinkRefresh" to true\)/.test(pq) &&
      /q\.remove\("paused"\)[\s\S]{0,160}q\.put\("backupReleased", true\)/.test(pq) &&
      /resumeOwnedDownload\(id, origin, snapshot\(\)\)\s*\{\s*EngineHost\.resumeRestoredDownload\(it, target\.transferInstance, allowed\)/.test(pq) &&
      /val allowed = \{ EngineHost\.restoreQueueAllowed\(c, id, pausesBefore\) \}/.test(pq) &&
      /videoQueueStartAll[^\n]*\n\s*val pausesBefore = firstTapPauses\?\.toLong\(\) \?: EngineHost\.pauseAllsSoFar\(\)\s*videoWork\(promise\) \{ [^\n]*PlaylistQueue\.startAll\(it, id, pausesBefore\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt')));
    const flow = read(`${KT}share/QuickVideoFlow.kt`);
    check('background and card: mixed positions are independent of first video formats',
      flow.includes('private fun isMixed(): Boolean = video?.info?.mixed == true') && !flow.includes('mixed == true && hasVideo()') &&
      read(`${KT}videosites/VideoJobs.kt`).includes('withVideos = info.mixed,'));
    check('post admission: resolve photo collisions under the add lock before persisting the outcome',
      /private fun addPhoto[\s\S]*?synchronized\(addLock\)[\s\S]*?videoAddHeld[\s\S]*?EngineHost\.addDownload\(photo.url[\s\S]*?selected\.settlePhotoCollision[\s\S]*?EngineHost::retryDownload[\s\S]*?persistCommitResult/.test(pq));
    check('post admission: a repeat share checks each marked original before the photo add',
      /private fun addPhoto[\s\S]*?PostMediaAdmission\(url, eid\)[\s\S]*?val claimSnap = snapshot\(\)\s*val rows = Json\.list\(claimSnap\["downloads"\]\)\s*if \(!claim\(c, qid, eid, there = \{ selected\.hasCopy\(rows\) \}, snap = claimSnap\)\) return[\s\S]*?EngineHost\.addDownload\(photo\.url/.test(pq));
    check('post admission: a page or an unmarked job cannot prove a video duplicate',
      pq.includes('if (!batch && e.optString("kind") == "video") PostMediaAdmission(url, eid)') &&
      pq.includes('postVideo.checkedAdd(res, Json.list(duplicateSnap["downloads"]), option?.video?.url)') && /answer = checked\s*checked/.test(pq) &&
      /full = commit\(c, qid, eid, snap = claimSnap\) \{ fresh ->[\s\S]*?duplicateSnap = snapshot\(\)[\s\S]*?postVideo\.hasCopy/.test(pq));
    check('kotlin card: the switch limits All to mixed posts and Photo to posts with photos',
      /Kind\.ALL\.takeIf \{ isMixed\(\) \},[\s\S]*?Kind\.PHOTO\.takeIf \{ hasPhoto\(\) \}/.test(flow) &&
      /private fun hasPhoto\(\): Boolean = video\?\.info\?\.photos\?\.isNotEmpty\(\) == true/.test(flow));
    check('kotlin card: Photo and Audio defaults are preserved while explicit choices survive the read',
      /explicit != null -> explicit\s*Kind\.ALL in available -> Kind\.ALL/.test(flow) &&
      /Kind\.VIDEO !in available && Kind\.AUDIO !in available && Kind\.PHOTO in available -> Kind\.PHOTO/.test(flow) &&
      /Kind\.VIDEO !in available -> Kind\.AUDIO\s*Kind\.AUDIO !in available -> Kind\.VIDEO/.test(flow));
    check('kotlin card: user picks reach the queue, empty picks cannot start it', flow.includes('val picked = selection.picked(postTiles(v.info, withVideos))') &&
      flow.includes('if (picked.isEmpty()) return') && flow.includes('itemsSpec(v.info, link, withVideos, quality, picked)') && flow.includes('postEntries(picked, count, base, withVideos)'));
    const picker = read(`${KT}share/PostPicker.kt`);
    check('large boards recycle their views, and a recycled one lets go of its picture and its preview',
      !picker.includes('for (tile in post.tiles)') && !/post\.tiles\.(map|forEach)/.test(picker) && picker.includes('RecyclerView.Adapter<Holder>') &&
      picker.includes('override fun onViewRecycled(holder: Holder) = holder.tile.free()') && /fun free\(\) \{\s*preview = null\s*put\(null\)/.test(picker));
    check('the picture area gets one exact height, so a long post never lays out every item to be measured',
      /class PictureArea[\s\S]*?room \?: return setMeasuredDimension\(width, 0\)[\s\S]*?makeMeasureSpec\(height, MeasureSpec\.EXACTLY\)/.test(picker) &&
      read(`${KT}share/QuickShareCard.kt`).includes('scroll.pictures = view.pictures'));
    check('the carousel and the album share the ticks and the place, and a new read starts both over',
      /selection = PostSelection\(\)\s*place = PostPlace\(\)/.test(flow) && flow.includes('PostChoices(tiles, selection, place, !leaving, postPreviews)') &&
      picker.includes('post.place.switchView(post.tiles.size)'));
    const runVideo = pq.slice(pq.indexOf('private fun runVideo('));
    check('legacy post recovery requires an exact mark before another read',
      pq.split('if (legacyPost(q, e)) return@recoveredAdd null').length === 3 &&
      runVideo.indexOf('if (legacyPost(q, e)) {') > runVideo.indexOf('BatchRules.recoveredAdd(list, qid, eid, batch)') &&
      runVideo.indexOf('if (legacyPost(q, e)) {') < runVideo.indexOf('val holder = "queue-$qid-$eid"'));
    check('kotlin card: Select all, the view switch, Close and the whole-screen button are spoken as buttons, ticks are check boxes',
      ['bulk', 'switchView', 'close', 'button'].every((b) => picker.includes(`${b}.spokenAs(BUTTON)`)) && picker.includes('BUTTON = "android.widget.Button"') &&
      picker.includes('info.className = type') && /class TickBox\([^)]*\) : CheckBox\(context\)/.test(picker));
    check('kotlin card: a picture says its state, the switch names what it does and the count is announced',
      picker.includes('QuickShareText.pictureState(name, picked)') && picker.includes('switchView.contentDescription = if (asAlbum) QuickShareText.SHOW_ONE_BY_ONE else QuickShareText.SHOW_ALBUM') &&
      picker.includes('count.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE'));
    check('kotlin card: the picker takes every colour from the palette', !/parseColor|Color\.(?!TRANSPARENT)|0x[0-9A-Fa-f]{6}|"#/.test(picker));
    check('both pickers disable unidentified videos and count only available choices',
      gridSrc.includes('disabled={disabled || !tile.selectable}') && gridSrc.includes('itemCount === available') &&
      gridSrc.includes("itemTiles.filter(t => t.kind === 'video' && t.checked)") &&
      picker.includes('it.isEnabled = ready && tile.selectable') && picker.includes('n == available') &&
      quickResource('UNKNOWN_VIDEO', 'maglev_quick_unknown_video', CP.photoCopy.unknownVideo));
    check('native previews: evict drawables, the whole screen included, and release every slot on detach',
      picker.includes('if (bitmap == null) image.setImageDrawable(null)') && /setOnDismissListener \{\s*image\.setImageDrawable\(null\)/.test(picker) &&
      /override fun onDetachedFromWindow\(\) \{[\s\S]*?dialog\?\.dismiss\(\)[\s\S]*?if \(!isAttachedToWindow\) post\.previews\.show\(emptyList\(\)\)/.test(picker));
    check('native previews: one loader across card redraws and rejected URLs finish the request',
      flow.includes('private val postPreviews = PostPreviews<Bitmap>') && flow.includes('return done(null)'));
    check('kotlin card: only the views a list has on screen ask for a preview, and tapping a picture shows it whole', read(`${KT}share/QuickShareCard.kt`).includes('PostPicker(') &&
      picker.includes('previewsNear(whole, near(') && /fun near\(list: RecyclerView\)[\s\S]*?eachTile\(list\)/.test(picker) && /private fun eachTile[^\n]*\n\s*for \(i in 0 until list\.childCount\)/.test(picker) &&
      picker.includes('else showWhole(index)') && picker.includes('setImageBitmap(bitmap)'));
    const tilesOf = flow.slice(flow.indexOf('private fun postTiles('), flow.indexOf('fun itemsSpec('));
    check('kotlin card: a picture is scaled to its box, and the carousel and the whole screen ask for the larger size, never the original',
      flow.includes('pictureSize(bounds.outWidth, bounds.outHeight, box)') && /private fun showWhole[\s\S]*?tile\.whole\?\.let \{ link ->\s*PreviewCell<Bitmap>\(link/.test(picker) && !picker.includes('identity') &&
      /if \(shape == Shape\.PAGE\) tile\.whole else tile\.preview/.test(picker) && tilesOf.includes('photoPreview(it.url, it.preview)') && tilesOf.includes('photoPreview(it.url, it.whole)'));
    check('kotlin: with no size of the original\'s shape, the longest of the nearest shape is shown, not the list thumbnail',
      /val near = nearestShape\(best, smaller\) \?: return null\s*if \(!sameShape\(near, best\)\) \{\s*val cut = smaller\.filter \{ sameShape\(it, near\) \}\.sortedBy \{ it\.side \}\s*return cut\.firstOrNull \{ minOf\(it\.w, it\.h\) >= CUT_WIDTH \} \?: cut\.last\(\)/.test(read(`${KT}videosites/VideoSiteInfo.kt`)));
    check('kotlin card: the row of small pictures does not wait for the large ones beside the page in the middle',
      /listOfNotNull\(whole\) \+ pages\.take\(1\) \+ outwards\(small, at\) \+ pages\.drop\(1\)/.test(read(`${KT}share/PostPreviews.kt`)));
    {
      const bytes = (name) => (new RegExp('const val ' + name + ' = ([\\d *]+)').exec(flow)?.[1] ?? '0').split('*').reduce((n, part) => n * Number(part), 1);
      // The largest rendition asked for is X's, 1200 by 1200, and a PNG of a photo can come close to its bare pixels.
      check('kotlin card: a picture of 1200 by 1200 fits the size limit in any format, and three of them are kept where an eighth of the app\'s memory allows it',
        bytes('MAX_PICTURE') >= 1200 * 1200 * 3 && bytes('MAX_PICTURE') < 5e6 &&
        /const val PREVIEW_BYTES = 3 \* MAX_PICTURE\n/.test(flow) && flow.includes('LruCache<String, ByteArray>(minOf(PREVIEW_BYTES.toLong(), Runtime.getRuntime().maxMemory() / 8).toInt())'));
    }
    check('kotlin card: the small row is centred by a width that is known before the row is shown',
      /private fun centre\([\s\S]*?scrollToPositionWithOffset\(index, \(pictures\.width - item\) \/ 2/.test(picker) && !picker.includes('list.width'));
    check('kotlin card: the album\'s cropped square never stands in for the whole picture',
      /if \(inView === pages\) eachTile\(pages\) \{ if \(it\.index == index\) seen = it\.shown \}/.test(picker) && picker.split('seen = it.shown').length === 2);
    check('kotlin card: the one big picture is neither fetched nor drawn while the picker shows the pictures',
      /private fun fetchCardPicture\(\) \{[^}]*if \(picture != null \|\| choosing\(\)\) return/.test(flow) && /picture = b\s*if \(!choosing\(\)\) host\.render\(\)/.test(flow) &&
      /setKind\(next\)\s*fetchCardPicture\(\)\s*host\.render\(\)/.test(flow));
    check('kotlin card: a larger size that doesn\'t come leaves the small one, under the same address rules, before "No preview"',
      flow.includes('listOfNotNull(cell.link, cell.spare).distinct().filter(::mayFetch)') && /private fun mayFetch\([\s\S]*?startsWith\("https:\/\/", ignoreCase = true\)[\s\S]*?!LocalHost\.isLanHost/.test(flow) &&
      flow.includes('links.firstNotNullOfOrNull { pictureAt(it, cell.box) }') && picker.includes('?.let { cellOf(it, tile.preview) }') && picker.includes('spare = if (seen == null) tile.preview else null'));
    check('kotlin card: a picture that lands after its view took another item is dropped',
      /cell = PreviewCell\(link, box\(shape\), spare\) \{ if \(preview === cell\) put\(it\) \}/.test(picker) && !picker.includes('::put'));
    check('kotlin card: Photo and All go to the queue, All with the videos and each photo marked', /if \(photo \|\| all\) \{ downloadItems\(all\); return \}/.test(flow) && /if \(withVideos\) e \+ \("kind" to \(if \(isPhoto\) "photo" else "video"\)\)/.test(read(`${KT}share/PostSelection.kt`)) && /PlaylistQueue\.start\(app, granted\)/.test(flow));
    const C = (await import('../constants/copy.ts')).photoCopy;
    check('kotlin card: the All words are the app\'s', quickResource('ALL', 'maglev_quick_all', C.allLabel)
      && quickText.includes('if (quality == "best") text(R.string.maglev_quick_all_one_by_one_best)')
      && quickText.includes('else text(R.string.maglev_quick_all_one_by_one, quality)')
      && android.maglev_quick_all_one_by_one_best === C.allOneByOne('best')
      && formatAndroid(android.maglev_quick_all_one_by_one, '720p') === C.allOneByOne('720p')
      && C.youllGetItems(3, 2) === "You'll get 3 photos and 2 videos" && C.youllGetItems(1, 1) === "You'll get 1 photo and 1 video" && C.youllGetItems(0, 2) === "You'll get 2 videos");
    check('kotlin card: the photo words are the app\'s', quickResource('PHOTO', 'maglev_quick_photo', C.label)
      && quickText.includes('text(R.string.maglev_quick_youll_get_photo_with_size, width, height)')
      && formatAndroid(android.maglev_quick_youll_get_photo_with_size, 1080, 1350) === C.youllGetOne(1080, 1350)
      && quickText.includes('fun picked(n: Int, total: Int) = text(R.string.maglev_quick_picked, n, total)')
      && formatAndroid(android.maglev_quick_picked, 3, 6) === C.picked(3, 6)
      && quickResource('SELECT_ALL', 'maglev_quick_select_all', C.pickAll)
      && quickResource('CLEAR_ALL', 'maglev_quick_clear_all', C.clearAll)
      && quickResource('NO_PREVIEW', 'maglev_quick_no_preview', C.noPreview)
      && quickResource('PHOTOS_ONE_BY_ONE', 'maglev_quick_photos_one_by_one', C.oneByOne));
    check('post photos mark their generated suffix for the transfer finishing the file',
      /fun photoAddOptions\([\s\S]*?opts\["photoSuffix"\] = true/.test(kInfo)
      && read(`${KT}videosites/PlaylistQueue.kt`).includes('VideoSiteInfo.photoAddOptions(photo, url, name, folder'));
    check('kotlin info: both builders pick photos the same way', read(`${KT}videosites/VideoSiteInfo.kt`).includes('fun photosOf') && read(`${KT}videosites/VideoSiteInfo.kt`).includes('photosOf(r),'));
    const opts = read('app/download-options.tsx');
    check('options: Photo saves one photo as a file and a carousel through the queue, each with its place', /photos\.length === 1[\s\S]{0,300}startDownload\(p\.url, \{ pageUrl: photoPage\(url, p\.position, photos\.length\)/.test(opts) && /videoQueueStart\(\{[\s\S]{0,200}quality: all \? allQueueQuality\(videoPrefs\.streamQuality\) : 'photo'/.test(opts));
    check('options: All lists every photo and video to pick, and marks each photo in the queue', DO.postEntries(grid, 'https://www.instagram.com/p/example/', 'Garden', true).map(e => e.kind).join() === 'video,photo,photo' && opts.includes('entries: postEntries(itemTiles, url, base, all)') && /activeModeOf\(mode, choices, modeTouched\)/.test(opts) && /modeChoices\(displayed, photos\.length, videoItems\.length, info\?\.audioSources\.length\)/.test(opts));
    check('queue grant: a read that used your account sends its site and the yes with the All and Photo queues, from the screen and from the card', /\.\.\.\(accountSite && accountOn \? \{ usedSite: accountSite, useAccount: true \} : \{\}\)/.test(opts) && /VideoJobs\.postQueueSpec\(items, link, noSession, v\.accountSite, generation\)/.test(flow) && /PlaylistQueue\.start\(app, granted\)/.test(flow));
    check('queue names: an All video is saved under the entry title, a playlist video under the site title', /e\.optString\("kind"\) == "video"\) e\.optString\("title"\)\.ifEmpty \{ null \} else null/.test(pq) && /addOptions\(info, row, url, folder, (?:batch|tag), named = named, noSite = hidden, account = account\)/.test(pq) && /cleanTitle\(named \?: info\.title\)/.test(read(`${KT}videosites/VideoSiteInfo.kt`)));
    check('queue retry: each entry keeps its kind from the engine to the retry request, so a retried photo stays a photo', /"kind" to \(if \(e\.has\("kind"\)\) e\.optString\("kind"\) else null\)/.test(pq) && /kind\?: 'photo' \| 'video' \| null/.test(read('modules/maglev-engine/src/MaglevEngine.types.ts')) && /url: e\.url, \.\.\.\(e\.kind === 'photo' \|\| e\.kind === 'video' \? \{ kind: e\.kind \} : \{\}\)/.test(read('app/choose-videos.tsx')));
    check('a read of a pasted link with a place that holds a photo opens the post; only a queue read fails when its video is gone', /read\.queueId != null && requestedVideoMissing\(raw, position\)/.test(vs));
    check('queue guide: the boundary guide names the photo quality and the entry kinds', read('handbook/engine-boundary.md').includes("`quality` is `photo` for a queue of one post's photos") && read('modules/maglev-engine/src/MaglevEngine.types.ts').includes("kind?: 'photo' | 'video'"));
    check('account choices: the Photo and All screen shows the same account controls as the video form, and the card asks its next-time question on Photo and All', (opts.match(/\{accountControls\}/g) || []).length === 2 && /question = nextTimeQuestion\(v\)/.test(flow) && (flow.match(/nextTimeQuestion\(v\)/g) || []).length === 2);
    check('single photo: switching from All to Photo saves the one photo even when it was unticked there', /photos\.length === 1 && activeMode === 'photo' \? photos : photos\.filter/.test(opts));
    // JioSaavn: a song is one page; an album, playlist, featured list or artist opens Choose videos, in the app and on the card.
    check('jiosaavn: a song link is read at once', V.isVideoLink('https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk') && V.isVideoLink('https://www.saavn.com/s/song/hindi/Saathiya/O-Humdum-Suniyo-Re/KAMiazoCblU') && V.videoSiteName('https://www.jiosaavn.com/song/a/b') === 'JioSaavn' && !V.isVideoLink('https://www.jiosaavn.com/'));
    const PLs = await import('../utils/videoPlaylist.ts');
    const lists = ['https://www.jiosaavn.com/album/96/buIOjYZDrNA_', 'https://www.jiosaavn.com/s/playlist/2279fbe391defa793ad7076929a2f5c9/mood-english/LlJ8ZWT1ibN5084vKHRj2Q__', 'https://www.jiosaavn.com/featured/taaza-tunes/Me5RridRfDk_', 'https://www.jiosaavn.com/artist/krsna-songs/rYLBEve2z3U_'];
    check('jiosaavn: albums, playlists, featured lists and artists are playlists', lists.every((u) => PLs.isPlaylistUrl(u) && V.isVideoLink(u)), lists.filter((u) => !PLs.isPlaylistUrl(u)));
    // The music links: each row is [link, isVideoLink, isMusicLink, isSongListUrl, isPlaylistUrl]. VideoSitesTest.kt runs the same table.
    {
      const table = [
        ['https://soundcloud.com/ethmusic/lostin-powers-she-so-heavy', true, true, false, false],
        ['https://soundcloud.com/ethmusic/sets/summer-mix', true, true, true, true],
        ['https://soundcloud.com/ethmusic/sets/summer-mix/s-AbC123', true, true, true, true],
        ['https://soundcloud.com/ethmusic/lostin-powers-she-so-heavy/s-AbC123', true, true, false, false],
        ['https://on.soundcloud.com/AbCd123', true, true, false, false],
        ['https://soundcloud.com/ethmusic/likes', false, true, false, false],
        ['https://soundcloud.com/ethmusic/likes/s-AbC123', false, true, false, false],
        ['https://soundcloud.com/ethmusic/tracks', false, true, false, false],
        ['https://soundcloud.com/ethmusic/info', false, true, false, false],
        ['https://soundcloud.com/ethmusic', false, true, false, false],
        ['https://music.youtube.com/watch?v=MgNrAu2pzNs&si=x', true, true, false, false],
        ['https://music.youtube.com/browse/MPREb_gTAcphH99wE', true, true, true, true],
        ['https://music.youtube.com/playlist?list=OLAK5uy_kAbC123', true, true, false, true],
        ['https://music.youtube.com/playlist?list=RDCLAK5uy_kAbC123', true, true, false, true],
        ['https://music.youtube.com/playlist?list=RDabc123', true, true, false, false],
        ['https://artist.bandcamp.com/track/some-song', true, true, false, false],
        ['https://artist.bandcamp.com/album/some-album', true, true, true, true],
        ['https://artist.bandcamp.com', false, true, false, false],
        ['https://artist.bandcamp.com/music', false, true, false, false],
        ['https://artist.bandcamp.com/merch', false, true, false, false],
        ['https://audiomack.com/song/roosh-williams/extraordinary', true, true, false, false],
        ['https://audiomack.com/roosh-williams/song/extraordinary', true, true, false, false],
        ['https://audiomack.com/album/flytunezcom/tha-tour-part-2-mixtape', true, true, true, true],
        ['https://audiomack.com/flytunezcom/album/tha-tour-part-2-mixtape', true, true, true, true],
        ['https://audiomack.com/song/roosh-williams', false, true, false, false],
        ['https://audiomack.com/flytunezcom/playlist/summer', false, true, false, false],
        ['https://audiomack.com/roosh-williams', false, true, false, false],
      ];
      const wrong = table.filter(([u, video, music, songs, playlist]) =>
        V.isVideoLink(u) !== video || V.isMusicLink(u) !== music || V.isSongListUrl(u) !== songs || PLs.isPlaylistUrl(u) !== playlist);
      check('music links: SoundCloud tracks, sets and private links, YouTube Music songs, albums and curated lists, Bandcamp tracks and albums (an artist home page is no link) and Audiomack songs and albums read as they should; a profile tab is not a track', wrong.length === 0, wrong.map((r) => r[0]));
      check('a curated YouTube Music list is a playlist, an automatic mix is not', PLs.extractYouTubePlaylistUrl('https://music.youtube.com/watch?v=x&list=RDCLAK5uy_kAbC123') === 'https://www.youtube.com/playlist?list=RDCLAK5uy_kAbC123' && PLs.extractYouTubePlaylistUrl('https://www.youtube.com/watch?v=x&list=RDabc') === null);
    }
    // A list entry with no link of its own. The lists are what yt-dlp prints for a flat read, made by its own extractors
    // from invented songs; VideoSitesTest.kt trims the same files.
    {
      const list = (n) => fixture(`list-${n}`);
      const rows = (n) => PLs.buildVideoPlaylistInfo(list(n)).entries;
      check('music lists: SoundCloud, Bandcamp, Mixcloud and Audiomack give each song a link of its own, and a song with no title is numbered',
        ['soundcloud-set', 'bandcamp-album', 'mixcloud-playlist', 'audiomack-album'].every((n) => rows(n).length === 2 && !rows(n).some((e) => /youtu/.test(e.url)))
          && rows('soundcloud-set').map((e) => e.title).join() === 'First Light,Song 2', rows('soundcloud-set').map((e) => e.title));
      check('kotlin: only a YouTube entry turns a bare id into a YouTube link',
        /if \(fromYouTube && [^\n]*\) return "https:\/\/www\.youtube\.com\/watch\?v=\$id"/.test(kt));
      const info = PLs.buildVideoPlaylistInfo({ ...list('bandcamp-album'), no_link: 2 });
      check('a list says how many entries came without a link', info.noLink === 2 && PLs.buildVideoPlaylistInfo(list('bandcamp-album')).noLink === 0 && PLs.buildVideoPlaylistInfo({ no_link: -1 }).noLink === 0, info.noLink);
      const { playlistCopy } = await import('../constants/copy.ts');
      const line = (music, n) => playlistCopy(music).noLink?.(n);
      check('the line names songs or videos, one or several',
        line(true, 1) === '1 song left out. The site gave no link to it.' && line(true, 3) === '3 songs left out. The site gave no links to them.'
          && line(false, 1) === '1 video left out. The site gave no link to it.' && line(false, 3) === '3 videos left out. The site gave no links to them.', [line(true, 1), line(false, 3)]);
      const choose = read('app/choose-videos.tsx');
      check('Choose videos shows that line, and each further page adds to its count',
        /noLink > 0 \? <Text style=\{styles\.meta\}>\{C\.noLink\(noLink\)\}<\/Text> : null/.test(choose) && choose.includes('setNoLink(info.noLink)') && choose.includes('setNoLink((n) => n + info.noLink)'));
      const flow = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
      check('the video card counts them apart from private and removed ones', flow.includes('o.optInt("no_link", 0)') && flow.includes('count - shown - noLink') && flow.includes('QuickShareText.noLinkLine(pl.noLink, songs)'));
    }
    check('jiosaavn: a song, another host and a YouTube watch link are not', !PLs.isPlaylistUrl('https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk') && !PLs.isPlaylistUrl('https://evil.test/album/a/b') && !PLs.isPlaylistUrl('https://www.youtube.com/watch?v=abc&list=PL1') && PLs.isPlaylistUrl('https://www.youtube.com/playlist?list=PL1'));
    check('jiosaavn: a list starts on Audio whatever the Video setting', PLs.defaultPlaylistQuality('1080', 'video', lists[0]) === 'audio' && PLs.defaultPlaylistQuality('1080', 'video', 'https://www.youtube.com/playlist?list=PL1') === 'best');
    const song = V.buildVideoSiteInfo({ title: 'Leja Re', id: 'OQsEfQFVUXk', extractor_key: 'JioSaavnSong', duration: 224, formats: [128, 320].map((k) => ({ format_id: String(k), url: `https://aac.saavncdn.com/${k}.mp4`, ext: 'm4a', abr: k, vcodec: 'none', protocol: 'https' })) });
    check('jiosaavn: a song is Audio only, from the 320 kbps file', song.options.length > 0 && song.options.every((o) => o.audioOnly) && song.audioSources.some((x) => x.kbps === 320 && x.codec === 'aac'), song.options.map((o) => o.id));
    const labels = (await import('../utils/downloadOptions.ts')).OPTIONS_COPY;
    const musicUrl = 'https://michips.bandcamp.com/track/bgm-pack-i-nano';
    check('The page prompt identifies the host and media and offers a tap to read',
      labels.readPrompt(musicUrl, 'michips.bandcamp.com').title === 'Read this song from michips.bandcamp.com'
        && labels.readPrompt(musicUrl, 'michips.bandcamp.com').icon === 'file-audio'
        && labels.readPrompt('https://youtu.be/aqz-KE-bpKQ', 'youtu.be').icon === 'file-video'
        && labels.readPrompt(musicUrl, 'michips.bandcamp.com').label === 'Read this song'
        && labels.readPrompt('https://youtu.be/aqz-KE-bpKQ', 'youtu.be').title === 'Read this video from youtu.be'
        && read('app/download-options.tsx').includes('onPress: () => void startRead(false, null)'));
    check('Download options names a song during the first read and retry, leaving videos unchanged',
      labels.readingFor?.(musicUrl, false) === 'Reading the song…'
        && labels.readingFor(musicUrl, true) === 'Checking the song again…'
        && labels.readingFor('https://youtu.be/aqz-KE-bpKQ', false) === 'Reading the video…'
        && /accessibilityLiveRegion="polite">\{C\.readingFor\(url,/.test(read('app/download-options.tsx')));
    check('A quiet refresh checks the song or video again using the same link as the full screen',
      labels.readingFor(musicUrl, true) === 'Checking the song again…'
        && labels.readingFor('https://youtu.be/aqz-KE-bpKQ', true) === 'Checking the video again…'
        && /refresh === 'checking'\s*\?\s*<Banner\b[^>]*title=\{C\.readingFor\(url, true\)\}/.test(read('app/download-options.tsx')));
    check('The heading checks Add a link retries, previous errors and earlier answers',
      read('app/download-options.tsx').includes('C.readingFor(url, fresh || !!errorCode || !!raw)'));
    check('Transfers uses the job link for a song read and gives playlists priority',
      /j\.state === 'reading'\s*\?\s*isPlaylistUrl\(j\.url\) \? C\.reading : OPTIONS_COPY\.readingFor\(j\.url, false\)/.test(read('components/transfers/WorkRows.tsx')));
    const readingFlow = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
    const failureTitle = (await import('../constants/copy.ts')).videoReadErrorTitle;
    check('A failed song read names the song and preserves specific errors and other media',
      failureTitle('SITE_FAILED', false, true) === "Couldn't read this song"
        && V.videoSiteErrorMessage('SITE_FAILED', null, false, true) === "Couldn't read this song. Try again."
        && failureTitle('SITE_FAILED', true) === "Couldn't read this post"
        && failureTitle('SITE_FAILED') === "Couldn't read this video"
        && failureTitle('NETWORK', false, true) === failureTitle('NETWORK')
        && V.videoSiteErrorMessage('SITE_BLOCKS_READER', null, false, true) === V.videoSiteErrorMessage('SITE_BLOCKS_READER'));
    const songForm = read('app/download-options.tsx');
    check('The error uses the link type on both the form and the share card, excluding playlists',
      songForm.includes('videoReadErrorTitle(errorCode, isPostLink(url), isMusicLink(url), linkKind(url) === \'page\')')
        && songForm.includes('videoSiteErrorMessage(code, details, isPostLink(url), isMusicLink(url), linkKind(url) === \'page\')')
        && readingFlow.includes('song = !isPlaylistLink && VideoHosts.isMusic(app, url)')
        && whenBranch(errorTitle, 'else').includes('song -> text(R.string.maglev_quick_error_title_failed_song)')
        && android.maglev_quick_error_title_failed_song === failureTitle('SITE_FAILED', false, true));
    check('Quick Share gives playlists priority and calls a music link a song while reading',
      /list -> QuickShareText\.READING_PLAYLIST\s+VideoHosts\.isMusic\(app, url\) -> QuickShareText\.READING_SONG/.test(readingFlow)
        && quickResource('READING_SONG', 'maglev_quick_reading_song', 'Reading the song…'));
    const ktHosts = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoHosts.kt');
    check('jiosaavn: the card, its background job and both screens ask the same playlist question', /isPlaylistLink get\(\) = VideoHosts\.isPlaylist\(app, url\)/.test(read(`modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt`)) && read(`modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoJobs.kt`).includes('VideoHosts.isPlaylist(c, url)') && ktHosts.includes('fun isSongList') && read('app/add-download.tsx').includes('isPlaylistUrl(input)') && read('app/download-options.tsx').includes('isPlaylistUrl(url)'));
    check('jiosaavn: a queue entry with only sound saves as Audio, and list links lose yt-dlp\'s own fragment', /val soundOnly = postVideo == null && info != null && info\.options\.isNotEmpty\(\) && info\.options\.none \{ !it\.audioOnly \}\s*val quality = if \(soundOnly\) "audio"/.test(read(`modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt`)) && kt.includes('#__youtubedl_smuggle=') && kt.includes('plainEntryUrl(rawUrl)'));
    // Snapchat: Spotlight and short links are read; stories and profiles end on their own message; a broken reader says so.
    check('snapchat: Spotlight, short links, stories and profiles are on the list; the home page is not', ['https://www.snapchat.com/spotlight/W7_abc', 'https://www.snapchat.com/@someone/spotlight/W7_abc', 'https://snapchat.com/t/AbCd1234', 'https://story.snapchat.com/p/x', 'https://www.snapchat.com/add/someone', 'https://www.snapchat.com/@someone'].every((u) => V.isVideoLink(u) && V.videoSiteName(u) === 'Snapchat') && !V.isVideoLink('https://www.snapchat.com/'));
    {
      const { spotlightPage, findFinishedSpotlight } = await import('../utils/alreadyDownloaded.ts');
      const clip = 'https://www.snapchat.com/spotlight/W7_a-b';
      const result = { site: 'SnapchatSpotlight', id: 'W7_a-b', webpageUrl: clip };
      const short = 'https://snapchat.com/t/AbCd1234';
      const creator = 'https://www.snapchat.com/@someone/spotlight/W7_a-b/?ref=abc';
      const saved = (pageUrl) => ({ state: 'finished', fromRead: true, pageUrl, urlDisplay: 'https://media.sc-cdn.net/file' });
      check('snapchat: retain the validated public page for refresh across all entry forms',
        [short, creator, clip, clip + '?share=1', 'https://www.snapchat.com:443/t/AbCd1234'].every(url => spotlightPage(url, result) === clip));
      check('snapchat: reject mismatched metadata and unrelated, private or malformed URLs',
        [clip + 'x', creator.replace('W7', 'w7'), short + '/more', 'https://story.snapchat.com/t/AbCd1234', 'https://example.org/t/AbCd1234', short.replace('https://', 'https://user@')].every(url => spotlightPage(url, result) == null)
        && [null, { ...result, site: 'Generic' }, { ...result, id: 'other' }, { ...result, webpageUrl: clip + '?ref=abc' }].every(info => spotlightPage(short, info) == null));
      check('snapchat: warn on finished canonical or creator aliases and exact older shares only',
        [short, creator, clip].every(url => [creator, clip, url].every(old => findFinishedSpotlight(url, clip, [saved(old)])?.pageUrl === old))
        && findFinishedSpotlight(short, clip, [saved('https://www.snapchat.com:443/t/AbCd1234/?ref=1')]) != null
        && !findFinishedSpotlight(short, clip, [saved(short + 'x'), saved(short + '?item=other'), saved(short + '#different'), saved(clip.toLowerCase()), { ...saved(clip), state: 'downloading' }]));
      const sound = { ...saved(clip), sound: true };
      const image = { ...saved(clip), fromRead: false };
      check('snapchat: a browser image or audio track is not the video and video is not audio',
        !findFinishedSpotlight(short, clip, [image, sound], false)
        && !findFinishedSpotlight(short, clip, [saved(clip)], true)
        && findFinishedSpotlight(short, clip, [sound], true) === sound);
      const oldSound = { ...saved(clip), name: 'clip.M4A' };
      check('snapchat: audio extensions only stand in for a missing sound flag',
        findFinishedSpotlight(short, clip, [oldSound], true) === oldSound
        && !findFinishedSpotlight(short, clip, [oldSound])
        && findFinishedSpotlight(short, clip, [{ ...oldSound, sound: false }]) != null);
      const jobs = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoJobs.kt');
      check('a Video job pins the shown clip before dropping expired formats and verifies it before lookup or add',
        /capturePostVideo\(j, answer\)[\s\S]*?if \(state == "adding"\)/.test(jobs) &&
        /resolvePostVideo\(j, first\)[\s\S]*?VideoHosts\.photoLink\(url, position\)/.test(jobs) &&
        (jobs.match(/postVideoAdmission\(j, info\)/g) ?? []).length === 2);
      check('legacy Video jobs preserve their saved clip before expiry, retry, failure or a resumed read can replace the answer',
        /fun retry\([\s\S]*?preservePostVideo\(j\)\s*j\.put\("state", "waiting"\)/.test(jobs) &&
        /private fun read\([\s\S]*?preservePostVideo\(j\)[\s\S]*?val first = JSONObject\(VideoSites\.read/.test(jobs) &&
        /step\(c, id, "adding"\) \{\s*preservePostVideo\(it\)[\s\S]*?it\.remove\("answer"\)/.test(jobs) &&
        /private fun markFailed\([\s\S]*?preservePostVideo\(j\)\s*j\.remove\("answer"\)/.test(jobs));
      const recovery = jobs.split('private fun lookUp(')[1].split('private fun add(')[0];
      const addJob = jobs.split('private fun add(')[1].split('private fun addPhotos(')[0];
      check('fresh legacy Video jobs persist their selected clip before restart lookup or an add',
        /private fun loadAddingJob\([\s\S]*?synchronized\(VideoWork\.lock\) \{[\s\S]*?if \(preservePostVideo\(j\)\) VideoWork\.save\(c, j\)/.test(jobs) &&
        [recovery, addJob].every(body => body.includes('loadAddingJob(c, id)') &&
          body.indexOf('loadAddingJob(c, id)') < body.indexOf('postVideoAdmission(j, info)')));
      check('job recovery resolves Spotlight format and requires a picture match for explicit Video',
        recovery.includes('val videoOnly = j.optBoolean("videoOnly")') &&
        /kindFor\(.*quality.*videoOnly, audioOnly\)/.test(recovery) &&
        recovery.includes('transfer.matches(it, audio)') &&
        jobs.includes('pageLinkMatches(row["page_url"] as? String, original) && isSound(row) == audio'));
      check('whole-post recovery bypasses single-download lookup before a queue is written',
        /if \(info == null \|\| queuePost\(info, quality, videoOnly, audioOnly\)\) return step/.test(recovery) &&
        recovery.indexOf('queuePost(') < recovery.indexOf('nativeListTorrents()'));
      const queueStart = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt')
        .split('fun start(c: Context, spec:')[1].split('private fun audioSnapshot')[0];
      check('whole-post publication replaces only its live parent under the work lock',
        queueStart.includes('val id = parentJob ?: VideoWork.newId("queue")') &&
        queueStart.includes('q.put("parentJob", parentJob)') &&
        /synchronized\(addLock\) \{[\s\S]*?parent\?\.optString\("kind"\) != "job" \|\| parent\.optString\("state"\) != "adding"[\s\S]*?VideoWork\.save\(c, q, sync = true\)/.test(queueStart));
      const postAdmission = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PostAdmission.kt');
      check('Quick Video publishes a verified item mark recognizable by All and checks it during recovery',
        /postVideoId\(job\)\?\.takeIf \{ it\.isNotBlank\(\) && it == info\.id \}/.test(postAdmission) &&
        postAdmission.includes('PostMediaAdmission(url, VideoSiteInfo.postId(it, photo = false, identity = id), it)') &&
        /postVideo\?\.hasCopy\(listOf\(row\)\) == true/.test(jobs) &&
        /postVideo\?\.let \{ mapOf\("origin" to it\.entryId\) \}/.test(jobs) &&
        /TransferPage\(url, result, info, postVideoAdmission\(j, info\), postVideoId\(j\) != null\)/.test(recovery));
      check('a single-video add clears either kind of failed Video request while retaining a known whole post',
        /!it\.optBoolean\("wholePost"\)/.test(jobs) &&
        /ordinaryVideo && !audio \|\| it\.optBoolean\("videoOnly"\) == completed\.optBoolean\("videoOnly"\)/.test(jobs));
      check('snapchat: both forms save the validated page and show the finished file',
        ['app/add-download.tsx', 'app/download-options.tsx'].every(path => {
          const form = read(path);
          return form.includes('spotlightPage(') && form.includes('pageUrl: spotlight ??') && form.includes('findFinishedSpotlight(') && form.includes('notices.addDownload.alreadyDownloaded');
        }));
    }
    check('snapchat: only complete clip and share paths match',
      ['HtTpS://Snapchat.COM/t/AbC/?x=1', 'https://www.snapchat.com/@user/spotlight/W7_a-b/'].every((u) => V.isVideoLink(u))
      && ['t/id/more', 'spotlight/id/more', '@user/spotlight/id/more', 'spotlight/id.jpg', 't/id.jpg'].every((p) => !V.isVideoLink('https://snapchat.com/' + p)));
    // Preserve the response code. A successful page with no clip is a different failure.
    const spotlightRead = /internal fun fetchSpotlight\([\s\S]*?\r?\n    \}/.exec(kt)?.[0] ?? '';
    check('snapchat: validate the address before account handoff or opening a public request',
      /SnapchatSpotlight\.allowed\(at, expected\)[\s\S]*?if \(local\(url\)\)[\s\S]*?checkStop\(\)[\s\S]*?account\(target\)[\s\S]*?open\(url\)/.test(spotlightRead));
    check('snapchat: only HTTP responses can report a removed clip',
      !kt.includes('snapchatFailure(404)') && !kt.includes('snapchatFailure(410)')
      && spotlightRead.includes('val status = conn.responseCode')
      && spotlightRead.includes('if (status != 200) throw snapchatFailure(status)')
      && /SnapchatSpotlight\.parse\(page, html\)\s*\?: throw VideoSitesException\(NO_VIDEO,/.test(spotlightRead));
    check('snapchat: both codes end on Close with their own words', ['SITE_SNAPCHAT_DOWN', 'SITE_SNAPCHAT_STORY'].every((c) => V.videoSiteErrorAction(c).primary === 'close' && V.videoSiteErrorAction(c).secondary === null) && M.SITE_SNAPCHAT_DOWN === "Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later." && M.SITE_SNAPCHAT_STORY === "Snapchat stories and profiles can't be saved.");
    check('snapchat: public reads use the matching Spotlight page, with guarded redirects and cancellation',
      kt.includes('SnapchatSpotlight.parse(') && kt.includes('VideoHosts.isSnapchatStory(')
      && kt.includes('instanceFollowRedirects = false') && kt.includes('OwnNetwork.isOwn(')
      && spotlightRead.includes('stop.track(conn)') && spotlightRead.includes('stop.untrack(conn)') && kt.includes('fetchSpotlight(read.url, read.photoStop, account, ::checkStop)') && !kt.includes('snapchatError(e)'));
    const snapUrl = 'https://cf-st.sc-cdn.net/d/example.27.IRZXSOY';
    const snap = V.buildVideoSiteInfo({ extractor_key: 'SnapchatSpotlight', duration: 14, formats: [
      { format_id: 'spotlight', url: snapUrl, protocol: 'https', ext: 'mp4', width: 540, height: 960 },
    ] });
    check('snapchat: the extensionless MP4 is a single video download with its own sound',
      snap.options[0]?.video.url === snapUrl && !snap.options[0].audio && !snap.options[0].audioOnly && snap.options[0].ext === 'mp4');
  }
  check('the plugin copies the host list into the APK for Kotlin', read('plugins/withShareIntents.js').includes("'videoHosts.json'") && read('plugins/withShareIntents.js').includes("'readerSites.json'"));
  check('vk: one video page, also opened over a feed or wall by ?z=, not a feed, profile or video list; the browser and refresher only take one video there', ['https://vk.com/video-1_2', 'https://vk.com/clip-1_2', 'https://vk.com/video_ext.php?oid=-1&id=2', 'https://vk.com/feed?z=video-1_2%2Fpl_cat', 'https://vk.com/wall-1_2?z=clip-1_2', 'https://vkvideo.ru/video-1_2'].every((u) => V.isVideoLink(u)) && ['https://vk.com/feed', 'https://vk.com/id123', 'https://vk.com/videos-123', 'https://vk.com/video/@club', 'https://vk.com/feed?z=photo1_2'].every((u) => !V.isVideoLink(u) && !V.isReadableSiteUrl(u)) && V.isReadableSiteUrl('https://vk.com/video-1_2') && V.isReadableSiteUrl('https://www.youtube.com/@channel'));
  check('vk: a video opened over a feed or wall reads as its own page (clip stays a clip), any other link is left alone; kotlin reads the same', V.vkVideoLink('https://vk.com/feed?z=video-22822305_456239018') === 'https://vk.com/video-22822305_456239018' && V.vkVideoLink('https://m.vk.com/feed?w=x&z=video-1_2%2Fabc') === 'https://vk.com/video-1_2' && V.vkVideoLink('https://vk.com/wall-1_5?z=clip-1_2') === 'https://vk.com/clip-1_2' && V.vkVideoLink('https://vk.com/video-1_2_abc') === 'https://vk.com/video-1_2' && V.vkVideoLink('https://vk.com/feed') === 'https://vk.com/feed' && V.vkVideoLink('https://example.com/feed?z=video-1_2') === 'https://example.com/feed?z=video-1_2' && /VideoHosts\.vkVideoLink\(clean\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSites.kt')));
  check('new hosts: one video page, not a channel', V.isVideoLink('https://clips.twitch.tv/Abc') && !V.isVideoLink('https://www.twitch.tv/somechannel') && V.isVideoLink('https://fb.watch/abc/') && !V.isVideoLink('https://www.linkedin.com/feed/') && V.videoSiteName('https://www.bilibili.com/video/BV1xx411c7mD') === 'Bilibili');
  const gradle = read('modules/maglev-engine/android/build.gradle');
  check('library module only: no ffmpeg, no aria2c', /youtubedl-android:library:\d/.test(gradle) && !/youtubedl-android:(ffmpeg|aria2c)/.test(gradle));
  const rsOpts = readRustModule('native/maglev-core/src/http_dl/driver.rs');
  check('rust: parts option, mutually exclusive with stream', /pub parts: Option<PartsSpec>/.test(rsOpts) && /opts\.stream\.is_some\(\)/.test(rsOpts));
  const rsStream = read('native/maglev-core/src/http_dl/stream/mod.rs');
  check('rust: parts become a video track and an audio track (mux_needed)', /pub fn parts_resolved/.test(rsStream) && /TrackRole::Video/.test(rsStream) && /fn parts_options_parse/.test(rsStream));
  const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
  check('bridge: both calls, none through the engine restart rule', /public videoSitesResolve/.test(bridge) && /public async videoSitesVersion/.test(bridge) && !/this\.route\('videoSites/.test(bridge));
  const mock = read('modules/maglev-engine/src/MaglevMockEngine.ts');
  check('mock engine never invents video qualities', /videoSitesResolve[\s\S]{0,200}VIDEO_SITES_UNAVAILABLE/.test(mock));
  const screen = read('app/add-download.tsx');
  check('screen reads video pages and shows the reading state', screen.includes('videoSitesResolve') && screen.includes('readingLine(urlRef.current, pageRead)') && screen.includes('isVideoLink'));
  check('screen exposes Sound chips and forwards extractAudio', screen.includes('label={addCopy.sound}') && addCopy.sound === 'Sound' &&
    screen.includes('extractAudio: true') && screen.includes('applySoundQuality'));
  check('screen: Open in browser for login and unsupported errors', screen.includes('errorOffersBrowser') &&
    screen.includes('label: addCopy.openBrowser, onPress: () => openBrowser(') && addCopy.openBrowser === 'Open in browser');
  check('screen: never says yt-dlp', !/yt-dlp|ytdlp/i.test(screen));
  const mh = await import('../utils/browser/mediaHit.ts');
  const ytHit = { kind: 'video', url: null, unusable: 'blob', videoClass: 'blob', poster: null, linkHref: null, alt: '', pageUrl: 'https://m.youtube.com/watch?v=jNQXAC9IVRw' };
  const ytMenu = mh.buildMediaMenu(ytHit);
  check('long-press on a YouTube video offers Download this video for the page, no dead-end note', ytMenu.note === null && ytMenu.items[0]?.id === 'download-page-video' && ytMenu.items[0]?.url === ytHit.pageUrl);
  const otherMenu = mh.buildMediaMenu({ ...ytHit, pageUrl: 'https://example.com/v' });
  check('other blob videos offer Found without an unsupported warning', otherMenu.note === null && otherMenu.items.some(i => i.id === 'show-found') && !otherMenu.items.some((i) => i.id === 'download-page-video'));
  check('browser sends the page to the add sheet', /onDownloadPage=\{\(u\) => afterDownloadSheet\(\(\) => router\.push\(\{ pathname: '\/add-download', params: \{ url: u, foundOn: page\?\.url \?\? '', \.\.\.privateParam\(page\?\.private\) \} \}\)\)\}/.test(read('app/browser.tsx')));
  {
    const br = read('app/browser.tsx');
    check('browser warms one video page\'s read after 2 s, plain, capped per site, and leaves with the page',
      /scheduleEarlyRead\(/.test(br) && /privateTab: tab\??\.private/.test(br) && /signInForTab\(activeId\)/.test(br)
        && /earlySites\.has\(/.test(br) && /getBrowserPrefs\(\)\.privateBrowsing/.test(br)
        && /maglevEngine\.videoSitesResolve\(url, id, fresh, mode\)/.test(br) && /maglevEngine\.videoSitesCancel\(id\)/.test(br));
  }
  const share = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareActivity.kt');
  // 1.3: a shared video page gets the Quick card at once; its More options opens Download options with the link and the read it holds.
  check('shared video-site page opens the Quick card', /WEB_PAGE && VideoHosts\.videoPage\(applicationContext, cls\.source\) != null\)[\s\S]{0,600}startVideo\(link, viaPage = false, fromPage = fromBrowser, viaAlias = aliasLink != null\)/.test(share));
  check('the Quick card\'s More options opens Download options and hands its read over', /maglev:\/\/download-options\?url=/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt')));
  check('the share card reads the shared host list, not a copy', !/VIDEO_SITE_HOSTS = listOf/.test(share) && read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoHosts.kt').includes('"videoHosts.json"'));
  // On a phone, R8 stripped commons-compress's reflectively registered zip classes and
  // init failed with "class X is not a concrete class" ("Video sites aren't available in this build").
  const rules = read('modules/maglev-engine/android/consumer-rules.pro');
  check('R8 keeps the yt-dlp library and the commons-compress zip classes it registers by reflection',
    rules.includes('-keep class com.yausername.** { *; }') && rules.includes('-keep class org.apache.commons.compress.archivers.zip.** { *; }'));

  // ---- fresh links for a refused download (yt-dlp update, same quality again)
  const R = await import('../utils/videoSiteRefresh.ts');
  check('quality: "Title 1080p.mp4" is 1080', JSON.stringify(R.qualityOfName('Big Buck Bunny 1080p.mp4')) === JSON.stringify({ height: 1080, audioOnly: false, hdr: false }));
  check('quality: deduplicated "Title 1080p (2).mp4" is 1080', JSON.stringify(R.qualityOfName('Title 1080p (2).mp4')) === JSON.stringify({ height: 1080, audioOnly: false, hdr: false }));
  check('quality: a name with no height has none', R.qualityOfName('Clip.mp4').height === null && !R.qualityOfName('Clip.mp4').audioOnly);
  check('quality: .m4a is audio only', R.qualityOfName('Song.m4a').audioOnly === true && R.qualityOfName('Song.m4a').height === null);
  check('quality: a .webm with no height is the site\'s own sound, one with a height is a video', R.qualityOfName('Song.webm').audioOnly === true && R.qualityOfName('Clip 720p.webm').audioOnly === false && R.qualityOfName('Clip 720p.webm').height === 720);
  check('quality: a 4-digit height in the title is not taken from the middle', R.qualityOfName('Top 720p Moments 480p.mp4').height === 480);
  check('quality: "Title 2160p HDR.mp4" is 2160 and HDR; a plain name is not', R.qualityOfName('Sky 2160p HDR.mp4').hdr === true && R.qualityOfName('Sky 2160p HDR.mp4').height === 2160 && R.qualityOfName('Sky 2160p.mp4').hdr === false && R.qualityOfName('Sky 2160p HDR (2).mp4').hdr === true);
  {
    const hdrFmt = (id, v, h, extra) => ({ format_id: id, url: `https://a.test/${id}`, ext: 'mp4', vcodec: v, acodec: 'none', height: h, width: Math.round(h * 16 / 9), tbr: 9000, filesize: 9000000, protocol: 'https', ...extra });
    const aud = { format_id: '140', url: 'https://a.test/140.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129, tbr: 129, filesize: 129000, protocol: 'https' };
    const both = V.buildVideoSiteInfo({ title: 'Sky', formats: [aud, hdrFmt('s', 'avc1.640028', 1080), hdrFmt('h', 'vp9.2', 1080, { dynamic_range: 'HDR10', ext: 'webm' })] });
    check('refresh: an HDR download is refreshed to its HDR row, an SDR one to the SDR row', R.pickSameOption(both, 'Sky 1080p HDR.mp4').id === 'h+140' && R.pickSameOption(both, 'Sky 1080p.mp4').id === 's+140');
    const sdrOnly = V.buildVideoSiteInfo({ title: 'Sky', formats: [aud, hdrFmt('s', 'avc1.640028', 1080)] });
    check('refresh: an HDR download is never silently swapped for the SDR picture', R.pickSameOption(sdrOnly, 'Sky 1080p HDR.mp4') === null);
  }
  check('pick: same height from a fresh page', R.pickSameOption(yt, `${yt.title} 720p.mp4`)?.height === 720);
  check('pick: audio only gets the audio option', R.pickSameOption(yt, `${yt.title}.m4a`)?.id === 'audio-140');
  check('pick: a height the page no longer has gives null', R.pickSameOption(yt, 'X 4320p.mp4') === null);
  {
    const two = { options: [{ id: 'w', height: 720, ext: 'webm', audioOnly: false }, { id: 'm', height: 720, ext: 'mp4', audioOnly: false }] };
    check('pick: of two rows at one height the one in the saved file\'s container wins, so a refresh keeps its codec', R.pickSameOption(two, 'X 720p.mp4')?.id === 'm' && R.pickSameOption(two, 'X 720p.webm')?.id === 'w' && R.pickSameOption(two, 'X 720p.mkv')?.id === 'w');
  }
  check('pick: no height (Instagram) takes the only plain video', R.pickSameOption(ig, 'Reel.mp4')?.id === '2');
  check('pick: .m4a on combined site picks its audio extraction option', R.pickSameOption(x, 'Post.m4a')?.extractAudio === true && R.pickSameOption(ig, 'Reel.m4a')?.extractAudio === true);
  check('pick: no height on a page of many qualities gives null', R.pickSameOption(yt, 'Clip.mp4') === null);
  const dl = (o) => ({ id: 'd1', state: 'needs_link', name: 'A 1080p.mp4', pageUrl: 'https://www.youtube.com/watch?v=1', error: { code: 'LINK_REFUSED' }, ...o });
  const t0 = 1_000_000_000;
  check('refresh: a refused YouTube download with no try yet', R.shouldRefresh(dl({}), undefined, t0));
  check('refresh: an expired link too', R.shouldRefresh(dl({ error: { code: 'LINK_EXPIRED' } }), undefined, t0));
  check('refresh: the screen asks Kotlin for its turn at most every 30 seconds', !R.shouldRefresh(dl({}), t0 - 29_000, t0) && R.shouldRefresh(dl({}), t0 - 30_000, t0));
  check('refresh: a read names its download and says whether you tapped', /^refresh-auto:d1:/.test(R.refreshReadId('d1', true)) && /^refresh-tap:d1:/.test(R.refreshReadId('d1', false)) && R.refreshReadId('d1', true) !== R.refreshReadId('d1', true));
  check('refresh: not for sign-in, other states, other sites or no page', !R.shouldRefresh(dl({ error: { code: 'AUTH_REQUIRED' } }), undefined, t0)
    && !R.shouldRefresh(dl({ state: 'error' }), undefined, t0) && !R.shouldRefresh(dl({ pageUrl: 'https://example.com/a' }), undefined, t0) && !R.shouldRefresh(dl({ pageUrl: null }), undefined, t0));
  // A download started from a read refreshes on any site; one the browser found refreshes only on a listed host.
  const off = 'https://www.mixcloud.com/a/b/';
  check('refresh: a marked download on an unlisted site refreshes', R.shouldRefresh(dl({ pageUrl: off, fromRead: true }), undefined, t0));
  check('refresh: an unmarked download on an unlisted site does not (a browser-found one, or one from before the mark)', !R.shouldRefresh(dl({ pageUrl: off }), undefined, t0) && !R.shouldRefresh(dl({ pageUrl: off, fromRead: false }), undefined, t0));
  check('refresh: a listed host refreshes marked or not', R.shouldRefresh(dl({ fromRead: true }), undefined, t0) && R.shouldRefresh(dl({ fromRead: false }), undefined, t0) && R.shouldRefresh(dl({}), undefined, t0));
  check('refresh: a mark with no page has nothing to read', !R.shouldRefresh(dl({ pageUrl: null, fromRead: true }), undefined, t0));
  check('refresh: a marked download still obeys the state, the code and the time between asks', !R.shouldRefresh(dl({ pageUrl: off, fromRead: true, state: 'error' }), undefined, t0)
    && !R.shouldRefresh(dl({ pageUrl: off, fromRead: true, error: { code: 'AUTH_REQUIRED' } }), undefined, t0) && !R.shouldRefresh(dl({ pageUrl: off, fromRead: true }), t0 - 1000, t0));
  const gone = dl({ id: 'gone', pageUrl: off, fromRead: true });
  check('refresh: the card offers Update for a marked unlisted download, then Paste new link once a try failed', R.offersFreshLink(gone) && (R.noteRefreshFailed(gone), !R.offersFreshLink(gone)) && (R.noteRefreshWorked('gone'), R.offersFreshLink(gone)));
  const ytGone = dl({ id: 'ytgone' });
  check('refresh: a failed try on a listed host keeps Update (a yt-dlp update can fix it)', (R.noteRefreshFailed(ytGone), R.offersFreshLink(ytGone)));
  const hookSrc = read('components/transfers/useVideoSiteRefresh.ts');
  check('refresh: the page is read with the default sign-in mode (never forced on or off, and never your account for a private download) and a playlist on an unlisted page is not guessed at', hookSrc.includes('videoSitesResolve(readUrl, refreshReadId(d.id, auto), true, signIn)') && hookSrc.includes('const signIn = privateReadMode(null, d.stats?.noSite === true && d.stats.account !== true);') && !/videoSitesResolve\([^)]*'(on|off)'/.test(hookSrc) && /!listed && \(raw\?\._type === 'playlist'/.test(hookSrc));
  const ENGINE_KT2 = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  check('mark: Kotlin addOptions (job, queue, streams) and both screens set fromRead; the browser adds do not', read(ENGINE_KT2 + 'videosites/VideoSiteInfo.kt').includes('opts["fromRead"] = true')
    && read('app/add-download.tsx').includes('fromRead: true') && read('app/download-options.tsx').includes('fromRead: true')
    && !read('components/browser/startFound.ts').includes('fromRead') && !read('components/browser/StreamSheet.tsx').includes('fromRead'));
  // A refresh marks its link fromRead only so Kotlin adds that read's cookies; the engine never changes the mark after the add.
  const actionsRs = read('native/maglev-core/src/http_dl/driver/actions.rs');
  const refreshRs = actionsRs.slice(actionsRs.indexOf('pub async fn refresh_url('), actionsRs.indexOf('pub(super) fn start_over('));
  const driverRs = read('native/maglev-core/src/http_dl/driver.rs');
  const bindRs = driverRs.slice(driverRs.indexOf('impl NewLinkBind'), driverRs.indexOf('fn paused_link_fit('));
  check('mark: a refresh sends it for the read\'s cookies only; the engine never changes the mark on a new link', /fromRead: true/.test(hookSrc)
    && refreshRs.length > 0 && bindRs.length > 0 && !/from_read/.test(refreshRs) && !/from_read/.test(bindRs));
  const DC = await import('../utils/downloadCopy.ts');
  check('card: says Video sites need an update for a refused video-site download', DC.downloadStatus(dl({})).lead === 'Video sites need an update');
  check('card: the button is Update, then Paste new link', DC.downloadActions(dl({})).map((a) => a.label).join() === 'Update,Paste new link');
  check('card: other sites keep Paste new link', DC.downloadActions(dl({ pageUrl: 'https://example.com/a' })).map((a) => a.label).join() === 'Paste new link');
  // One you paused before the restart (or Pause all, or Stop Maglev) keeps that pause: the read's link leaves it paused,
  // so it never flashes an error no read has shown yet, and Resume takes the pause back.
  const RK = await import('../utils/videoSiteRefresh.ts');
  const kept = (code, id) => dl({ id, keepsPause: true, error: { code } });
  const labels = (d) => DC.downloadActions(d).map((a) => a.label).join();
  check('card: a wait that keeps your pause says Paused while its page is read again, with Resume first',
    ['LINK_EXPIRED', 'LINK_REFUSED'].every((code) => DC.downloadStatus(kept(code, 'kept-' + code)).lead === 'Paused'
      && labels(kept(code, 'kept-' + code)) === 'Resume,Update,Paste new link' && DC.downloadCaption(kept(code, 'kept-' + code)) === null));
  // A read that keeps failing must not hide behind Paused for good: the real lead and its button show, Resume last.
  const refusedRead = kept('LINK_REFUSED', 'kept-failed');
  RK.noteRefreshFailed(refusedRead);
  check('card: a kept pause whose read failed shows the refusal and Update, then Resume',
    DC.downloadStatus(refusedRead).lead === 'Video sites need an update' && labels(refusedRead) === 'Update,Paste new link,Resume');
  const expiredFailed = kept('LINK_EXPIRED', 'kept-expired-failed');
  RK.noteRefreshFailed(expiredFailed);
  check('card: a kept pause whose expired link found no new one says Link expired, and Paused again once a read worked',
    DC.downloadStatus(expiredFailed).lead === 'Link expired · Update' && (RK.noteRefreshWorked(expiredFailed.id), DC.downloadStatus(expiredFailed).lead === 'Paused'));
  check('card: a wait without a kept pause offers no Resume', !labels(dl({})).includes('Resume'));
  // A failed read changes no snapshot, so the screens subscribe; a download that left its wait forgets its failed read.
  {
    let told = 0;
    const off = RK.subscribeRefreshMarks(() => told++);
    const v0 = RK.refreshMarksVersion();
    const left = kept('LINK_REFUSED', 'kept-left');
    RK.noteRefreshFailed(left);
    RK.noteRefreshFailed(left);
    const toldOnce = told === 1 && RK.refreshMarksVersion() === v0 + 1;
    RK.forgetLeftWaits([{ id: 'kept-left', state: 'needs_link' }]);
    const keptWhileWaiting = RK.refreshFailed('kept-left');
    const toldBefore = told;
    RK.forgetLeftWaits([{ id: 'kept-left', state: 'queued' }]);
    off();
    check('card: a failed read tells the screens once, and is forgotten when the download leaves its wait',
      toldOnce && keptWhileWaiting && !RK.refreshFailed('kept-left') && told === toldBefore + 1 && DC.downloadStatus(left).lead === 'Paused');
  }

  // ---- TikTok (issue 689): links signed for the read's cookies, a restart, and a pasted page
  // TikTok signs each video link for the `tt_chain_token` cookie its page set; fetched without it, the link gets 403.
  // yt-dlp lists those cookies per format; Kotlin keeps them in memory and hands them to Rust, never to the app.
  const tiktok = V.buildVideoSiteInfo(fixture('tiktok'));
  check('tiktok: the read lists its qualities with the page as Referer and never a cookie', tiktok.options.length >= 3
    && tiktok.options.every((o) => V.engineHeaders(o.video).Referer === 'https://www.tiktok.com/@tiktok/video/7366196093748546821' && !V.engineHeaders(o.video).Cookie)
    && !JSON.stringify(fixture('tiktok')).includes('"cookies"'));
  const readCookies = read(ENGINE_KT2 + 'videosites/ReadCookies.kt');
  const engineHostSrc = read(ENGINE_KT2 + 'EngineHost.kt');
  const addBody = engineHostSrc.slice(engineHostSrc.indexOf('fun addDownload('), engineHostSrc.indexOf('fun pauseDownload('));
  // Scope both contracts to the whole method, including destination checks before the native call.
  const refreshBody = engineHostSrc.match(/^    fun refreshDownloadUrl\([\s\S]*?^    \}$/m)?.[0] ?? '';
  check('tiktok: every add and every new link gets the cookies the read set for that link, before Rust sees the options',
    /ReadCookies\.addTo\(opts, url\)\s*\n(\s*\/\/[^\n]*\n)*\s*val pausesBefore = pauseAlls\.get\(\)\s*\n\s*val optsJson = Json\.toJson\(opts\)\s*\n\s*val added = NotStarted\.held \{\s*\n\s*val added = call \{ NativeCore\.nativeAddDownload\(url, optsJson\)/.test(addBody)
    // The same link given to a download that waits for it gets the same options, cookies included.
    && /call \{ NativeCore\.nativeRefreshDownloadUrl\(id, url, optsJson\) \}/.test(addBody)
    && /ReadCookies\.addTo\(opts, url\)\s*\n\s*return admitting \{\s*val target = [^\n]+\s*copying\.startRows\(transferTargets\(id, download = true\) \+ target\) \{\s*call \{ NativeCore\.nativeRefreshDownloadUrl\(id, url, Json\.toJson\(opts\)\)/.test(refreshBody));
  // A plain add of the link a download waits for is you starting it (`start`), so a pause kept from before a restart
  // doesn't hold it; Add to queue sends no `start`. A link given on its page (the app's read, a paste) never carries it.
  check('relink: a plain add sends start with the link a download waits for; Add to queue and refreshDownloadUrl never do',
    /val linkJson = if \(paused\) optsJson else Json\.toJson\(LinkedHashMap\(opts\)\.apply \{ put\("start", true\) \}\)\s*\n\s*giveWaitingLink\(c, waitingId, url, linkJson, paused, pausesBefore\)/.test(addBody)
    && /val paused = opts\["paused"\] == true/.test(addBody)
    && /opts\.remove\("start"\)[\s\S]*ReadCookies\.addTo\(opts, url\)\s*\n\s*return admitting \{\s*val target = [^\n]+\s*copying\.startRows\(transferTargets\(id, download = true\) \+ target\) \{\s*call \{ NativeCore\.nativeRefreshDownloadUrl\(id, url, Json\.toJson\(opts\)\)/.test(refreshBody));
  check('tiktok: the read notes each kept format\'s cookies by its link; the answer never carries them', /trim\(raw, position, cookies\)/.test(kt) && /val keepsCookies = ReadCookies\.noteRead\(cookies, routeId = read\.route\.id\)/.test(kt) && /!keepsCookies\) store\(context, read\.url, text, read\.route\)/.test(kt)
    && !/"cookies"/.test(kt.slice(kt.indexOf('private val FORMAT_KEYS'), kt.indexOf('fun requestedVideoMissing'))));
  check('tiktok: the cookies stay in memory (no file, no preferences) and go to Rust as per-host Cookies',
    !/File\(|openFileOutput|SharedPreferences|getSharedPreferences/.test(readCookies) && readCookies.includes('headers["Cookies"] = merged'));
  // A restart loses the signed link and the cookies: the download waits as an expired link the app refreshes, never "Needs sign-in".
  const lost = dl({ pageUrl: 'https://www.tiktok.com/@tiktok/video/7366196093748546821', fromRead: true, error: { code: 'LINK_EXPIRED', message: 'This link expired. It needs a fresh one to continue.' } });
  check('tiktok: a link lost on restart refreshes by itself and the card says Link expired · Update', R.shouldRefresh(lost, undefined, t0)
    && DC.downloadStatus(lost).lead === 'Link expired · Update' && DC.linkProblem(lost).body === 'This link expired. It needs a fresh one to continue.');
  // Paste new link: what the TikTok app shares is the video's page. It is read like the first add, never probed as a file.
  const ttDl = { pageUrl: 'https://www.tiktok.com/@tiktok/video/7366196093748546821', fromRead: true };
  check('paste: a video-site page link on a read download is read as a page', R.pastedLinkUse(ttDl, 'https://www.tiktok.com/@tiktok/video/7366196093748546821?_r=1') === 'read');
  check('paste: a file link goes to the engine as it is, and so does any link on a download no read made', R.pastedLinkUse(ttDl, 'https://cdn.example/v.mp4') === 'file'
    && R.pastedLinkUse({ pageUrl: 'https://example.com/a', fromRead: false }, 'https://www.tiktok.com/@a/video/1') === 'file');
  check('paste: a pasted link the engine calls a page is read as one; a refused media link reads the download\'s own page; a read download only', R.pasteNeedsRead(ttDl, 'NOT_A_FILE') && R.pasteNeedsRead(ttDl, 'LINK_REFUSED')
    && !R.pasteNeedsRead(ttDl, 'FILE_CHANGED') && !R.pasteNeedsRead({ pageUrl: 'https://example.com/a', fromRead: false }, 'NOT_A_FILE')
    && R.pageToRead(ttDl, 'NOT_A_FILE', 'https://example.com/p') === 'https://example.com/p' && R.pageToRead(ttDl, 'LINK_REFUSED', 'https://cdn.example/v.mp4') === ttDl.pageUrl);
  const detail = read('app/download/[id].tsx');
  check('paste: the download page reads a pasted page with that link and shows the engine\'s answer to the read\'s link', detail.includes('refreshVideoSiteDownload(d, actions.newLink, false, text)') && detail.includes('pageToRead(d, res.code, text)')
    && detail.includes('url: res.link?.url ?? text, options: res.link?.options') && detail.includes('{ ...choice.options, restart: true }')
    && /const pageUrl = page \?\? d\.pageUrl/.test(read('components/transfers/useVideoSiteRefresh.ts')));

  // ---- yt-dlp stays current
  // The library's updater trusted a saved tag, deleted the copy in use before the new one was in place and never
  // checked a checksum. Maglev now fetches yt-dlp's stable release files itself and checks them against SHA2-256SUMS.
  const rel = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/YtDlpRelease.kt');
  check('kotlin updates yt-dlp from the stable release files, checked against SHA2-256SUMS, never through the library',
    rel.includes('https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS') && /got != latest\.sha256/.test(kt) && !kt.includes('updateYoutubeDL'));
  const resolveBody = kt.slice(kt.indexOf('fun resolve'), kt.indexOf('fun classify'));
  check('kotlin: resolve never updates or waits on an update', !/update|autoUpdate/i.test(resolveBody.replace(/\/\/.*$/gm, '')) && !kt.includes('shouldAutoUpdate'));
  check('kotlin: one update at a time', /synchronized\(updateLock\)/.test(kt) && kt.includes('"checkedAt"'));
  const upd = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSitesUpdater.kt');
  check('kotlin: daily unique periodic work, unmetered unless mobile data is allowed, cancelled when off',
    /PeriodicWorkRequest\.Builder\(VideoSitesUpdateWorker::class\.java, 1, TimeUnit\.DAYS\)/.test(upd) && upd.includes('ExistingPeriodicWorkPolicy.KEEP') && /if \(mobileData\) NetworkType\.CONNECTED else NetworkType\.UNMETERED/.test(upd) && upd.includes('cancelUniqueWork(UNIQUE_PERIODIC)'));
  check('module exposes videoSitesStatus and videoSitesConfigure', mod.includes('AsyncFunction("videoSitesStatus")') && mod.includes('AsyncFunction("videoSitesConfigure")') && /public async videoSitesConfigure/.test(bridge));
  {
    const dir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/';
    const updater = read(dir + 'VideoSites.kt');
    const install = read(dir + 'YtDlpInstall.kt');
    const match = updater.slice(updater.indexOf('if (running == latest.sha256)'), updater.indexOf('val markedBad'));
    const skipped = updater.slice(updater.indexOf('if (markedBad && !manual'), updater.indexOf('val priorTries'));
    check('skipping an old failed release cannot manufacture another rollback', skipped.includes('UPDATE_FAILED') && !skipped.includes('RESULT_ROLLED_BACK'));
    check('matching bytes require a successful launch before current', /probeInstalled\(context\)[\s\S]*!probe.ok[\s\S]*RESULT_CURRENT/.test(match));
    check('a failed restored launch has its own outcome', /Os.rename\(prev.path, current.path\)[\s\S]*afterRestore\(test\)[\s\S]*testRun\(context/.test(install) && updater.includes('Outcome.UNAVAILABLE'));
    check('diagnostics cannot prevent rollback when the library directory is inaccessible',
      /runCatching\s*\{[^}]*nativeLibraryDir[^}]*libpython\.so[^}]*canExecute/.test(install));
    check('a failed rollback blocks ordinary reads and version probes inside the shared lock',
      /r\.lock\(\)\s*try \{\s*if \(backup\.exists\(\)\) throw RestorePending\(\)\s*return block\(\)/.test(install) &&
      install.includes('reading(prevFile(context), block)') && install.includes('TestRun = reading(context)') &&
      updater.includes('YtDlpInstall.reading(context) {') && updater.includes('catch (e: YtDlpInstall.RestorePending)'));
    check('both handoff paths retire a still-reserved source under the same lock',
      /private fun handOverLocked[\s\S]{0,240}retireReservation\(from, reserved, cancelledEarly\)[\s\S]{0,100}readsByHolder.remove\(from\)/.test(updater));
    check('the first caller and every joiner stop waiting when their own hold ends',
      updater.includes('awaitRead(readsLock, read.done) { readsByHolder[holder] === read }') &&
      updater.includes('read.done.countDown()\n            readsLock.notifyAll()') &&
      updater.includes('readsLock.notifyAll()\n        val read = readsByHolder.remove(from) ?: return false') &&
      updater.includes('val found = readsByHolder.remove(holder)\n            readsLock.notifyAll()') &&
      !updater.includes('if (starts) run(context, read) else read.done.await()'));
    check('a waiting read can leave startup without stopping another reader',
      updater.includes('startup.await(stopped)') && updater.includes('ensureReadReady(context) { read.killing }') &&
      read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt').includes('VideoSites.prepare(app, h)'));
    check('a cancelled read stops after shared initialization and after waiting for a file swap',
      /startup\.await\(stopped\)[\s\S]{0,150}if \(stopped\(\)\) throw VideoSitesException\(CANCELLED/.test(updater) &&
      /YtDlpInstall\.reading\(context\) \{\s*if \(read.killing\) throw VideoSitesException\(CANCELLED/.test(updater));
    check('a backup prevents a successful install report until removed',
      install.includes('if (!discardBackup(prev)) return InstallResult(Outcome.FAILED)'));
    check('pending recovery cannot be mistaken for a photo or a retryable site failure',
      updater.includes('throw VideoSitesException(RESTORE_PENDING,') && /Restart Maglev/.test(M.SITE_RESTORE_PENDING) &&
      V.videoSiteErrorAction('SITE_RESTORE_PENDING').primary === 'close' && V.videoJobAction('SITE_RESTORE_PENDING') === 'show');
    check('startup repair probes after library init', /YoutubeDL.init\(context\)[\s\S]{0,600}verifyRecovery\(context\)/.test(updater));
    const copy = await import('../constants/selfUpdateCopy.ts');
    const settings = read('components/settings/VideoSiteUpdates.tsx');
    check('reader help distinguishes the app location from downloads', /Apps.*Maglev.*Storage.*Internal storage/.test(copy.videoSitesCopy.results.unavailable) &&
      /download folder/i.test(copy.videoSitesCopy.results.unavailable) && !read('constants/selfUpdateCopy.ts').includes('the one that works'));
    const addReader = read('app/add-download.tsx');
    const startupGuard = updater.indexOf('readerFailure(t, youtube)');
    check('current launch evidence precedes outdated advice and uses no persisted status',
      startupGuard >= 0 && startupGuard < updater.indexOf('if ((e.code == FAILED || e.code == MAY_NEED_LOGIN) && !YtDlpInstall.runsCheckedDownload(context))') &&
      !updater.includes('readerStartFailed(context)') && !addReader.includes('getVideoSitesReport'));
    check('reader and JS failures both explain how to move the app without changing the download folder',
      ['SITE_READER_FAILED', 'SITE_JS_ENGINE_FAILED'].every(c => /internal storage/i.test(M[c]) &&
        /download folder/.test(M[c]) && !/reinstall/i.test(M[c])) && V.videoSiteErrorAction('SITE_READER_FAILED').primary === 'retry');
    check('the app and card both name the reader failure and allow another read',
      updater.includes('ReaderFailure.READER -> throw VideoSitesException(READER_FAILED, READER_FAILED_MESSAGE)') &&
      updater.includes('ReaderFailure.JAVASCRIPT -> throw VideoSitesException(JS_ENGINE_FAILED, JS_ENGINE_FAILED_MESSAGE)') &&
      V.videoSiteErrorMessage('SITE_READER_FAILED') === M.SITE_READER_FAILED &&
      V.videoJobAction('SITE_READER_FAILED') === 'try_again');
    check('the manual result carries the current worker failure across the bridge',
      mod.includes('"failure" to r.failure') && bridge.includes('failure?:') && updater.includes('failure: String?'));
    check('manual waiting is bounded across update and report', updater.includes('manualCheck.await') &&
      settings.includes('Promise.race') && /finally\s*\{[\s\S]{0,180}setChecking\(false\)/.test(settings));
    // Exercise the actual Settings callback with a stalled bridge, then let its answer arrive late.
    const ts = require('typescript');
    const js = ts.transpileModule(settings, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    const notices = [], writes = [], timers = new Map(), screen = {};
    let press, late, update, report;
    const hooks = {
      useState: value => [value, next => writes.push(next)],
      useRef: current => ({ current }),
      useEffect: () => {},
      useCallback: fn => { press = fn; return fn; },
    };
    const modules = {
      react: hooks, 'react/jsx-runtime': { jsx() {}, jsxs() {} },
      'maglev-engine': { maglevEngine: { videoSitesUpdate: () => update() } },
      '../../context/EngineContext': { useEngineActions: () => ({ showNotice: n => notices.push(n.message) }) },
      '../../constants/copy': { listsCopy: {} }, '../../constants/selfUpdateCopy': copy,
      '../../constants/settingsBCopy.ts': { settingsBCopy },
      '../../utils/prefs/update': { useUpdatePrefs: () => [{}] },
      '../../utils/videoSitesStatus': { getVideoSitesReport: () => report() },
    };
    require('node:vm').runInNewContext(js, {
      exports: screen, require: name => modules[name] ?? {}, Promise,
      setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: fn => timers.delete(fn),
    });
    screen.VideoSiteUpdates();
    update = () => new Promise(resolve => { late = resolve; });
    report = async () => ({ result: 'current' });
    const pending = press();
    check('one overall deadline starts before the native reply', timers.size === 1 && [...timers.values()][0] === 240000);
    for (const expire of timers.keys()) expire();
    await pending;
    check('timeout releases Check now and explains the worker may finish', writes.at(-1) === false &&
      writes.includes(copy.videoSitesCopy.results.waiting) && !timers.size);
    late({ ok: true, status: 'current' });
    await new Promise(resolve => setImmediate(resolve));
    check('a late answer never announces success', !notices.length && writes.at(-1) === false);
    update = async () => ({ ok: true, status: 'failed', version: '2026.12.06' });
    report = async () => ({ result: 'failed', errorKind: 'error', error: 'raw probe error' });
    await press();
    check('an earlier launch failure cannot diagnose a new failure', notices.at(-1) === copy.videoSitesCopy.notices.failed);
    update = async () => ({ ok: true, status: 'failed', failure: 'error', version: null });
    report = async () => ({ result: 'rolledBack' });
    await press();
    check('a failed launch shows recovery without raw errors', notices.at(-1) === copy.videoSitesCopy.notices.unavailable);
    report = () => new Promise(() => {});
    const waitingReport = press();
    await new Promise(resolve => setImmediate(resolve));
    for (const expire of timers.keys()) expire();
    await waitingReport;
    check('a stalled status report shares the same deadline', writes.at(-1) === false &&
      writes.at(-2) === copy.videoSitesCopy.results.waiting && !timers.size);
    report = async () => { throw new Error('bridge'); };
    await press();
    check('even report rejection releases the button', writes.at(-1) === false && !timers.size);
    update = async () => ({ ok: false });
    report = async () => ({ result: 'rolledBack' });
    await press();
    check('a broken bridge cannot announce a historical rollback', notices.at(-1) === copy.videoSitesCopy.notices.failed);
    update = async () => ({ ok: true, status: 'failed', version: null });
    await press();
    check('a native wait timeout cannot claim the previous rollback', notices.at(-1) === copy.videoSitesCopy.notices.failed);
    update = async () => ({ ok: true, status: 'failed', version: '2026.12.06' });
    await press();
    check('a version alone cannot tie a saved rollback to this tap', notices.at(-1) === copy.videoSitesCopy.notices.failed);

    // Run Add's actual callback with a clock we can advance without waiting for native work.
    const callback = /const updateReaderAndRetry = [\s\S]*?\}, \[submit\]\);/.exec(addReader)[0];
    const addCode = addReader.slice(addReader.indexOf('const PAGE_READ_MS'), addReader.indexOf('export default function')) + callback;
    const phases = [], errors = [], token = { current: 0 };
    const retry = require('node:vm').runInNewContext(ts.transpileModule(addCode, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText + '\nupdateReaderAndRetry', {
      ...copy, ...modules['maglev-engine'], ...modules['../../utils/videoSitesStatus'], addCopy, token, Promise,
      useCallback: fn => fn, submit() { throw Error('unexpected submit'); },
      setPhase: p => phases.push(p), setErrorView: e => errors.push(e.body),
      setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: fn => timers.delete(fn),
    });
    const settle = () => new Promise(resolve => setImmediate(resolve));
    let lookups = 0;
    report = () => { lookups++; return new Promise(() => {}); };
    void retry();
    await settle();
    check('Add never waits for optional history after a failed update',
      lookups === 0 && phases.at(-1) === 'error' && errors.at(-1) === copy.videoSitesCopy.add.updateFailed && !timers.size);
    update = async () => ({ ok: true, status: 'failed', failure: 'error' });
    await retry();
    check('Add keeps timely launch help', errors.at(-1) === copy.videoSitesCopy.results.unavailable && !timers.size);
    update = async () => ({ ok: true, status: 'failed', failure: 'timeout' });
    await retry();
    check('Add identifies a slow startup and names the visible retry action',
      errors.at(-1).includes('took too long to start') && errors.at(-1).includes(copy.videoSitesCopy.add.updateNow) &&
      !errors.at(-1).includes('Check now') && read('app/add-download.tsx').includes('label: videoSitesCopy.add.updateNow, onPress: () => void updateReaderAndRetry()'));
    update = () => new Promise(resolve => { late = resolve; });
    const previous = retry();
    await settle();
    token.current++;
    late({ ok: true, status: 'failed', failure: 'error' });
    await previous;
    check('leaving Add suppresses late recovery', errors.length === 3 && !timers.size);
    update = () => new Promise(() => {});
    void retry();
    await settle();
    for (const expire of [...timers.keys()]) expire();
    await settle();
    check('a stalled update also releases Add', phases.at(-1) === 'error' && !timers.size);
    update = async () => ({ ok: true, status: 'failed', failure: 'blocked' });
    await retry();
    check('Add preserves a network hold without diagnosing a reader failure',
      errors.at(-1) === copy.videoSitesCopy.notices.blocked && lookups === 0);

    // Download options shows the same words, so its card has the button they name, and a tap reads the link again.
    const optionsSrc = read('app/download-options.tsx');
    const between = (from, to) => (optionsSrc.includes(from) ? optionsSrc.slice(optionsSrc.indexOf(from), optionsSrc.indexOf(to)) : '');
    const optionsJs = ts.transpileModule(between('  const updateReader = useCallback(', '  // Back from the sign-in tab with') +
      'function renderError() { const { phase, errorCode, errorText } = state; ' +
      between("  if (phase === 'error' || !info ||", '  const switchKinds = modeOptions(') + '}\nrenderError', {
      compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
    }).outputText;
    const card = { phase: 'error', errorCode: 'VIDEO_SITES_OUTDATED', errorText: null }, freshReads = [];
    const optionsToken = { current: 0 }, optionsTimer = { current: null };
    const dropLimit = () => { timers.delete(optionsTimer.current); optionsTimer.current = null; };
    const renderOptions = require('node:vm').runInNewContext(optionsJs, {
      ...V, ...copy, ...modules['maglev-engine'], state: card, info: null, picked: null, itemMode: false, url: 'https://example.test/video-page',
      Promise, useCallback: fn => fn, token: optionsToken, limitTimer: optionsTimer, dropLimit,
      cancelRead() { optionsToken.current++; dropLimit(); }, startRead(...args) { freshReads.push(args); },
      setPhase: p => { card.phase = p; }, setErrorText: t => { card.errorText = t; },
      setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, videoReadErrorTitle: () => 'title', C: { close: 'Close', tryAgain: 'Try again' }, close() {}, router: {},
      privateOpen: false, signInCopy: { openInBrowser: 'Browser' }, BROWSER_ACTION_ACCESSIBILITY_LABEL: 'Open in browser',
      React: { createElement: (type, props, ...children) => ({ type, props, children }) }, Screen: 'Screen', EmptyBlock: 'EmptyBlock',
    });
    const optionsButton = () => renderOptions().children[0].props.primary;
    const named = optionsButton().label === copy.videoSitesCopy.add.updateNow;
    check('Download options has the Update now its words name', V.videoSiteErrorMessage('VIDEO_SITES_OUTDATED').includes(copy.videoSitesCopy.add.updateNow) && named);
    if (named) {
      update = async () => ({ ok: true, status: 'failed', failure: 'blocked' });
      optionsButton().onPress();
      await settle();
      check('a failed update on Download options says why and keeps the button', card.phase === 'error' &&
        card.errorText === copy.videoSitesCopy.notices.blocked && optionsButton().label === copy.videoSitesCopy.add.updateNow && !freshReads.length && !timers.size);
      update = async () => ({ ok: true, status: 'updated', version: '2026.12.06' });
      optionsButton().onPress();
      await settle();
      check('after the update Download options reads the link again', card.phase === 'reading' && freshReads.length === 1 && freshReads[0][0] === true && !timers.size);
      update = () => new Promise(() => {});
      optionsButton().onPress();
      await settle();
      for (const expire of [...timers.keys()]) expire();
      await settle();
      check('a stalled update releases Download options', card.phase === 'error' && card.errorText === copy.videoSitesCopy.add.updateFailed && !timers.size);
      update = () => new Promise(resolve => { late = resolve; });
      optionsButton().onPress();
      optionsToken.current++;
      late({ ok: true, status: 'updated' });
      await settle();
      check('leaving Download options during an update starts no read', freshReads.length === 1);
      timers.clear();
    }

    // Choose videos shows them too, for a playlist. Its card has the same button, and a tap reads the playlist again.
    const chooseSource = read('app/choose-videos.tsx');
    const inChoose = (from, to) => (chooseSource.includes(from) ? chooseSource.slice(chooseSource.indexOf(from), chooseSource.indexOf(to)) : '');
    const chooseJs = ts.transpileModule(inChoose('  const updateReader = useCallback(', '  const loadMore = async') +
      'function renderError() { const { phase, errorCode, error } = state; ' +
      inChoose("  if (phase === 'error') {", '  const header = (') + '}\nrenderError', {
      compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
    }).outputText;
    const list = { phase: 'error', errorCode: 'VIDEO_SITES_OUTDATED', error: '' }, listReads = [], listToken = { current: 0 };
    let stoppedReads = 0, wentBack = 0;
    const renderList = require('node:vm').runInNewContext(chooseJs, {
      ...V, ...copy, ...modules['maglev-engine'], state: list, url: 'https://example.test/playlist', Promise, useCallback: fn => fn,
      token: listToken, modeRef: { current: 'on' }, stopRead() { stoppedReads++; }, read(mode) { listReads.push(mode); },
      setPhase: p => { list.phase = p; }, setError: t => { list.error = t; },
      setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: fn => timers.delete(fn),
      videoReadErrorTitle: () => 'title', C: { title: 'Choose videos', back: 'Back', tryAgain: 'Try again', readFailedTitle: 'title' }, onClose() { wentBack++; }, router: {},
      React: { createElement: (type, props, ...children) => ({ type, props, children }) }, Screen: 'Screen', EmptyBlock: 'EmptyBlock',
    });
    const listButtons = () => renderList().children[0].props;
    const listNamed = listButtons().primary.label === copy.videoSitesCopy.add.updateNow;
    check('Choose videos has the Update now its words name, and Back', listNamed && listButtons().secondary.label === 'Back');
    if (listNamed) {
      update = async () => ({ ok: true, status: 'failed', failure: 'blocked' });
      listButtons().primary.onPress();
      check('Update now on Choose videos stops a read still on its way and shows that it works', stoppedReads === 1 && list.phase === 'updating');
      await settle();
      check('a failed update on Choose videos says why and keeps the button', list.phase === 'error' && list.error === copy.videoSitesCopy.notices.blocked &&
        listButtons().primary.label === copy.videoSitesCopy.add.updateNow && !listReads.length && !timers.size);
      update = async () => ({ ok: true, status: 'updated', version: '2026.12.06' });
      listButtons().primary.onPress();
      await settle();
      check('after the update Choose videos reads the playlist again, with the account choice of the read that failed',
        list.phase === 'reading' && listReads.join() === 'on' && !timers.size);
      list.phase = 'error';
      update = () => new Promise(() => {});
      listButtons().primary.onPress();
      await settle();
      for (const expire of [...timers.keys()]) expire();
      await settle();
      check('a stalled update releases Choose videos', list.phase === 'error' && list.error === copy.videoSitesCopy.add.updateFailed && !timers.size);
      update = () => new Promise(resolve => { late = resolve; });
      listButtons().primary.onPress();
      listToken.current++;
      late({ ok: true, status: 'updated' });
      await settle();
      check('leaving Choose videos during an update starts no read', listReads.length === 1 && !timers.size);
      list.phase = 'error';
      listButtons().secondary.onPress();
      check('Back on that card closes Choose videos', wentBack === 1);
    }

    // While the update runs, each screen with that button says so. Afterwards it says again that it reads.
    const spoken = (source, from, to, scope) => {
      const at = source.indexOf(from);
      const js = ts.transpileModule('function renderReading() { const { phase } = state; ' + source.slice(at, source.indexOf(to, at)) + '}\nrenderReading', {
        compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
      }).outputText;
      return (phase) => {
        const state = { phase }, live = [];
        const walk = (node) => {
          if (Array.isArray(node)) node.forEach(walk);
          else if (node?.props?.accessibilityLiveRegion === 'polite') live.push(node.children.flat().join(''));
          else if (node?.children) walk(node.children);
        };
        walk(require('node:vm').runInNewContext(js, {
          ...copy, addCopy, state, styles: {}, close() {}, onClose() {}, Screen: 'Screen', View: 'View', Text: 'Text', ProgressBar: 'ProgressBar', Button: 'Button',
          React: { createElement: (type, props, ...children) => ({ type, props, children }) }, ...scope,
        })());
        return live.join('|');
      };
    };
    const reads = 'reads it';
    const says = {
      'Download options': spoken(optionsSrc, '  // ---------- Reading ----------', '  // ---------- Error ----------', { url: 'u', fresh: true, errorCode: null, raw: null, C: { readingFor: () => reads } }),
      'Choose videos': spoken(chooseSource, "  if (phase === 'updating' || phase === 'reading')", "  if (phase === 'error' && errorCode && isSignInCode", { C: { reading: reads } }),
      'Add a link': spoken(addReader, '  // ---------- Reading a video page ----------', '  // ---------- Probing ----------', { peek: null, pageRead: false, urlRef: { current: 'https://youtu.be/dQw4w9WgXcQ' }, readingLine: V.readingLine }),
    };
    for (const [screen, say] of Object.entries(says)) {
      check(`${screen} says that video support is updating, and TalkBack reads it`, say('updating') === 'Updating video support…');
      check(`${screen} says that it reads once the update is over`, say('reading') === (screen === 'Add a link' ? 'Reading the video…' : reads));
    }
    for (const [screen, source, name] of [['Download options', optionsSrc, 'updateReader'], ['Choose videos', chooseSource, 'updateReader'], ['Add a link', addReader, 'updateReaderAndRetry']]) {
      const at = source.indexOf(`  const ${name} = useCallback(`);
      const js = ts.transpileModule(source.slice(at, source.indexOf('  }, [', at)) + `  }, []);\n${name}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
      const steps = [];
      let answer;
      const run = require('node:vm').runInNewContext(js, {
        ...copy, Promise, useCallback: (fn) => fn, token: { current: 0 }, limitTimer: { current: null }, modeRef: {}, urlRef: {}, cancelRead() {}, stopRead() {}, dropLimit() {},
        maglevEngine: { videoSitesUpdate: () => new Promise((resolve) => { answer = resolve; }) }, readerWait: (call) => call(),
        setTimeout: () => 0, clearTimeout() {}, setPhase: (p) => steps.push(p), startRead: () => steps.push('read'), read: () => steps.push('read'), submit: () => steps.push('read'),
      });
      const running = run();
      await settle();
      const during = steps.join();
      answer({ ok: true, status: 'updated' });
      await running;
      check(`${screen} is updating until the update is over, then reads again`, during === 'updating' && steps.join() === 'updating,reading,read');
    }

    // Run the actual two Add callbacks and the error card they select. Supply only the screen and bridge edges.
    const { empty, sessionCopy, signInCopy } = Q;
    const { BROWSER_ACTION_ACCESSIBILITY_LABEL, isSignInCode, privateReadMode } = await import('../utils/signIn.ts');
    const { isEngineStopped } = await import('../utils/addErrorNotice.ts');
    const pageCallbacks = addReader.slice(addReader.indexOf('const showReadError = useCallback('), addReader.indexOf('  // Update now:'));
    const errorCards = addReader.slice(addReader.indexOf("  if (phase === 'error' && noVideo)"), addReader.indexOf('  // ---------- Ready: a video page'));
    const pageJs = ts.transpileModule(addCode.slice(0, addCode.indexOf('const updateReaderAndRetry')) + pageCallbacks +
      "function renderError() { const { phase, errorView, siteCode, noVideo, notAFile } = state; " + errorCards +
      '}\n({ submit, renderError })', {
      compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
    }).outputText;

    const RSites = await import('../utils/readerSites.ts');
    const page = 'https://example.test/video-page';
    for (const probeCode of ['NOT_A_FILE', 'LINK_REFUSED']) {
      for (const readerCode of ['SITE_READER_FAILED', 'SITE_RESTORE_PENDING', 'SITE_NO_VIDEO', 'SITE_NOT_SUPPORTED', 'UNRECOGNIZED_READER_ERROR', 'timeout', null]) {
        const state = {}, reads = [], probes = [], phases = [];
        let backs = 0;
        const canceled = [];
        const setters = Object.fromEntries(['AddError', 'BaseName', 'ErrorView', 'Message', 'NoVideo', 'NotAFile',
          'PageRead', 'Peek', 'Phase', 'Probe', 'ReaderOld', 'SignInLink', 'SiteCode', 'SiteDetails', 'StreamAllowLan', 'StreamItem', 'DetectedPrivate']
          .map(key => ['set' + key, value => {
            state[key[0].toLowerCase() + key.slice(1)] = value;
            if (key === 'Phase') phases.push(value);
          }]));
        const add = require('node:vm').runInNewContext(pageJs, {
          ...V, ...RSites, ...setters, state, addCopy, empty, sessionCopy, signInCopy, BROWSER_ACTION_ACCESSIBILITY_LABEL,
          cancelRead() {}, isSignInCode, privateReadMode, isEngineStopped, probeErrorView: DC.probeErrorView,
          token: { current: 0 }, urlRef: {}, readIdRef: {}, linkHeadersRef: {}, privateLinkRef: { current: false }, allowLanRef: {}, handed: { current: { url: '', page: '', file: false } },
          Promise, setTimeout: readerCode === 'timeout' ? fn => setTimeout(fn, 0) : setTimeout, clearTimeout, useCallback: fn => fn, resetState() {
            Object.assign(state, { noVideo: false, notAFile: false, siteCode: null, errorView: null });
          },
          normalizeIncoming: url => url, isTorrentSource: () => false, infoHashToMagnet: () => null,
          isDownloadLink: url => url === page, isCloudShareLink: () => false, isPlaylistUrl: () => false,
          getLinkHeaders: async () => ({}), streamKindOfLink: () => null, loadPlaybackSupport: async () => null,
          privateOpen: false, privatePage: false, opensPage: true, router: {}, probeStream() { throw Error('unexpected stream probe'); },
          probeUrl: async url => { probes.push(url); return { ok: false, code: probeCode }; },
          maglevEngine: {
            videoSitesPeek: async () => null,
            videoSitesCancel: async holder => { canceled.push(holder); },
            videoSitesResolve: async (url, holder, fresh) => {
              reads.push({ url, holder, fresh });
              if (readerCode === 'timeout') return new Promise(() => {});
              return readerCode ? { ok: false, code: readerCode } : { ok: true, json: '{"formats":[]}' };
            },
          },
          React: { createElement: (type, props, ...children) => ({ type, props, children }) },
          Screen: 'Screen', EmptyBlock: 'EmptyBlock', ExistingAfterError: 'ExistingAfterError', styles: {},
          SavedSignIn: 'SavedSignIn', signInLink: null, signsInHere: false, // these pages are refused for other reasons than a sign-in
          nameFromUrl: () => null, saveOptions: () => ({}), save: {}, close() {}, backToInput() { backs++; },
        });
        await add.submit(page);
        const { props } = add.renderError().children.find(node => node?.type === 'EmptyBlock');
        const label = probeCode + ' / ' + (readerCode ?? 'empty formats');
        check('quiet Add probes and reads the same page for ' + label, probes.join() === page && reads.length === 1 &&
          reads[0].url === page && !reads[0].fresh && state.pageRead && phases.join() === 'probing,reading,error');
        if (readerCode === 'timeout') {
          check('quiet Add releases only its own timed-out read after ' + probeCode,
            canceled.length === 1 && !!reads[0].holder && canceled[0] === reads[0].holder);
        }
        if (readerCode === 'SITE_READER_FAILED') {
          check('quiet Add keeps installation recovery for ' + probeCode, state.siteCode === readerCode &&
            props.body === V.videoSiteErrorMessage(readerCode) && props.primary.label === 'Try again');
          if (props.primary.label === 'Try again') {
            props.primary.onPress();
            await settle();
            check('quiet Add retries the same page with a fresh read after ' + probeCode,
              probes.length === 2 && reads.length === 2 && reads[1].url === page && reads[1].fresh);
          }
        } else if (readerCode === 'SITE_RESTORE_PENDING') {
          check('quiet Add keeps restart guidance for ' + probeCode, state.siteCode === readerCode &&
            props.body === V.videoSiteErrorMessage(readerCode) && props.primary.label === 'Back' && !props.secondary);
          if (props.primary.label === 'Back') props.primary.onPress();
          check('quiet Add leaves a pending restore without another probe after ' + probeCode, backs === 1 && probes.length === 1);
        } else {
          check('quiet Add preserves the original probe fallback for ' + label, state.siteCode === null &&
            props.body === DC.probeErrorView(probeCode).body &&
            props.primary.label === (probeCode === 'NOT_A_FILE' ? 'Open in browser' : 'Paste another link'));
        }
      }
    }

  }
  check('module exposes videoSitesUpdate off the main thread', /AsyncFunction\("videoSitesUpdate"\)[\s\S]*?EngineHost\.ioScope\.launch/.test(mod) && mod.includes('VideoSites.versionLabel'));
  check('bridge and mock expose videoSitesUpdate', /public async videoSitesUpdate/.test(bridge) && /videoSitesUpdate\(\)[\s\S]{0,200}status: 'current'/.test(mock) && read('modules/maglev-engine/src/MaglevEngine.types.ts').includes('videoSitesUpdate()'));
  check('refreshDownloadUrl passes options through', /refreshDownloadUrl = useCallback\(\(id: string, url: string, options: DownloadOptions = \{\}\) => maglevEngine\.refreshDownloadUrl\(id, url, options\)/.test(read('context/EngineContext.tsx')));
  const hook = read('components/transfers/useVideoSiteRefresh.ts');
  check('hook: read the page, same quality, new links with parts; update only when asked', hook.includes('if (updateFirst) await maglevEngine.videoSitesUpdate()') && hook.includes('pickSameOption') && hook.includes('partsOption(option)') && hook.includes('offer(refreshDownloadUrl, d.id'));
  {
    const partsDl = { stream: { kind: 'parts', segmentsDone: 0, segmentsTotal: 2 } };
    const hlsDl = { stream: { kind: 'hls', segmentsDone: 1, segmentsTotal: 10 } };
    const dashDl = { stream: { kind: 'dash', segmentsDone: 1, segmentsTotal: 10 } };
    const fileDlNull = { stream: null };
    const fileDlUndef = {};
    const partsOpt = { audio: { url: 'https://a.test/audio.m4a', headers: {} } };
    const hlsOpt = { audio: null, stream: 'hls' };
    const dashOpt = { audio: null, stream: 'dash' };
    const fileOpt = { audio: null };
    const ytJoined = R.pickSameOption(yt, `${yt.title} 1080p.mp4`) ?? R.pickSameOption(yt, `${yt.title} 720p.mp4`);
    check('refresh kind: parts, playlist and file downloads accept only matching option kinds',
      R.optionMatchesDownloadKind(partsDl, partsOpt)
      && Boolean(ytJoined?.audio) && R.optionMatchesDownloadKind(partsDl, ytJoined)
      && R.optionMatchesDownloadKind(hlsDl, hlsOpt)
      && R.optionMatchesDownloadKind(dashDl, dashOpt)
      && R.optionMatchesDownloadKind(hlsDl, dashOpt)
      && R.optionMatchesDownloadKind(fileDlNull, fileOpt)
      && R.optionMatchesDownloadKind(fileDlUndef, fileOpt));
    check('refresh kind: cross-kind pairs (parts/file, parts/playlist, file/playlist) are rejected',
      !R.optionMatchesDownloadKind(partsDl, fileOpt)
      && !R.optionMatchesDownloadKind(partsDl, hlsOpt)
      && !R.optionMatchesDownloadKind(hlsDl, partsOpt)
      && !R.optionMatchesDownloadKind(hlsDl, fileOpt)
      && !R.optionMatchesDownloadKind(fileDlNull, partsOpt)
      && !R.optionMatchesDownloadKind(fileDlUndef, partsOpt)
      && !R.optionMatchesDownloadKind(fileDlNull, hlsOpt)
      && !R.optionMatchesDownloadKind(fileDlUndef, dashOpt));
    check('refresh kind: hook uses three-way matcher and passes playlist-only stream flag to pickSameOption',
      hook.includes("pickSameOption(info, d.name, d.size, Boolean(d.stream && d.stream.kind !== 'parts'))")
      && hook.includes('!optionMatchesDownloadKind(d, option)'));
  }
  check('hook is mounted once, in the root layout', read('app/_layout.tsx').includes('useVideoSiteRefresh()') && !read('app/(tabs)/_layout.tsx').includes('useVideoSiteRefresh'));
  const dset = read('app/settings/downloads.tsx');
  const uset = read('app/settings/updates.tsx');
  const vset = read('app/settings/video-sites.tsx') + read('components/settings/VideoSiteUpdates.tsx');
  const idx = read('utils/settingsIndex.ts');
  check('settings: the video site update rows live on the Video sites page, not on Updates or Downloads', !dset.includes('Video sites') && !dset.includes('VideoSitesRow')
    && !uset.includes('Keep video sites working') && !uset.includes('VideoSitesSection')
    && !dset.includes('<VideoSiteUpdates') && !uset.includes('<VideoSiteUpdates') && vset.includes('<VideoSiteUpdates />')
    && vset.includes('title={settingsBCopy.videoUpdates.reader}') && settingsBCopy.videoUpdates.reader === 'Video reader'
    && vset.includes('title={settingsBCopy.videoUpdates.autoUpdate}') && settingsBCopy.videoUpdates.autoUpdate === 'Update automatically'
    && vset.includes('title={settingsBCopy.videoUpdates.mobileData}') && settingsBCopy.videoUpdates.mobileData === 'Update on mobile data'
    && vset.includes('videoSitesUpdate()'));
  check('settings: prefs default on / off and reach native', /videoSitesAuto: true, videoSitesMobile: false/.test(read('utils/prefs/update.ts')) && hook.includes('videoSitesConfigure(videoSitesAuto, videoSitesMobile)'));
  check('settings rows are searchable', ['video-sites-keep-working', 'video-sites-update-mobile', 'video-sites-helper'].every((id) => idx.includes(`"${id}"`)));

  // ---- A site that only streams (SoundCloud): no plain m4a, so the best AAC playlist is the Audio only row
  const sc = V.buildVideoSiteInfo(fixture('soundcloud'));
  check('soundcloud: one row, Audio only, from the 160 kbps AAC playlist', sc.options.length === 1 && sc.options[0].id === 'audio-hls_aac_160k' && sc.options[0].audioOnly, sc.options.map((o) => o.id));
  check('soundcloud: the row is a playlist for the stream path, with its Referer and User-Agent', sc.options[0].stream === 'hls' && sc.options[0].video.url.endsWith('aac160.m3u8') && V.engineHeaders(sc.options[0].video).Referer === 'https://soundcloud.com/' && V.engineHeaders(sc.options[0].video)['User-Agent'] === 'Mozilla/5.0');
  check('soundcloud: size is the bitrate times the length, shown as an estimate', sc.options[0].estBytes === 4_800_000 && sc.options[0].sizeExact === false && sc.options[0].label === 'Audio only · ~4.6 MB', sc.options[0].label);
  check('soundcloud: Opus playlists and the plain mp3 are not the pick', !sc.options.some((o) => /opus|mp3/.test(o.id)));
  const mp3Hls = V.buildVideoSiteInfo({ title: 'x', formats: [{ format_id: 'm', url: 'https://s.test/m.m3u8', ext: 'mp3', vcodec: 'none', acodec: 'mp3', abr: 128, protocol: 'm3u8_native' }] });
  check('stream rows: an MP3 playlist is not a row (only AAC is copied into an .m4a)', mp3Hls.options.length === 0, mp3Hls.options.map((o) => o.id));
  check('soundcloud: no sound tiers or tracks (the stream path takes the one rendition)', sc.audioOptions.length === 0 && sc.audioTracks.length === 0);
  const scNoRate = V.buildVideoSiteInfo({ title: 'x', formats: [{ format_id: 'a', url: 'https://s.test/a.m3u8', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', protocol: 'm3u8_native' }] });
  check('stream with no bitrate or length: the size stays unknown', scNoRate.options[0].estBytes === null && scNoRate.options[0].label === 'Audio only · —', scNoRate.options[0].label);
  // A locked playlist, a picture-only playlist and a DASH read with no manifest address are never offered.
  const unusable = V.buildVideoSiteInfo({
    title: 'x',
    formats: [
      { format_id: 'drm', url: 'https://s.test/d.m3u8', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 96, protocol: 'm3u8_native', has_drm: true },
      { format_id: 'vo', url: 'https://s.test/v.m3u8', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'none', height: 720, tbr: 1500, protocol: 'm3u8_native' },
      { format_id: 'dash', url: 'https://s.test/frag/', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 96, protocol: 'http_dash_segments' },
    ],
  });
  check('stream rows: locked, picture-only and manifest-less formats give no row', unusable.options.length === 0, unusable.options.map((o) => o.id));
  const dash = V.buildVideoSiteInfo({
    title: 'x', duration: 100,
    formats: [{ format_id: 'dash', url: 'https://s.test/frag/', manifest_url: 'https://s.test/m.mpd', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128, protocol: 'http_dash_segments' }],
  });
  check('dash: the row points at the manifest, not the fragment base', dash.options[0].stream === 'dash' && dash.options[0].video.url === 'https://s.test/m.mpd', dash.options[0]);
  // A site with muxed HLS only (some Twitch videos): one row per height, tallest first, plus its audio-only playlist.
  const hlsOnly = V.buildVideoSiteInfo({
    title: 'vod', duration: 600,
    formats: [
      { format_id: 'audio_only', url: 'https://s.test/a.m3u8', ext: 'mp4', vcodec: 'none', acodec: 'mp4a.40.2', tbr: 160, protocol: 'm3u8_native' },
      { format_id: '480p', url: 'https://s.test/480.m3u8', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'mp4a.40.2', height: 480, width: 852, tbr: 1000, protocol: 'm3u8_native' },
      { format_id: '720p', url: 'https://s.test/720.m3u8', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'mp4a.40.2', height: 720, width: 1280, tbr: 2500, protocol: 'm3u8_native' },
    ],
  });
  check('hls only: pictures tallest first, then Audio only, all playlists', hlsOnly.options.map((o) => `${o.height}:${o.id}:${o.stream}`).join() === '720:720p:hls,480:480p:hls,null:audio-audio_only:hls', hlsOnly.options.map((o) => o.id));
  check('hls only: the size is the bitrate times the length, an estimate', hlsOnly.options[0].estBytes === 187_500_000 && hlsOnly.options[0].label === '720p · ~179 MB', hlsOnly.options[0].label);
  // A plain file for a kind always wins: this list has a plain m4a and a plain mp4 next to playlists.
  const mixed = V.buildVideoSiteInfo({
    title: 'mixed', duration: 100,
    formats: [
      { format_id: 'hls-a', url: 'https://s.test/a.m3u8', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 256, tbr: 256, protocol: 'm3u8_native' },
      { format_id: 'a', url: 'https://s.test/a.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128, tbr: 128, filesize: 1_600_000, protocol: 'https' },
      { format_id: 'hls-720', url: 'https://s.test/720.m3u8', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'mp4a.40.2', height: 720, tbr: 3000, protocol: 'm3u8_native' },
      { format_id: 'p360', url: 'https://s.test/360.mp4', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'mp4a.40.2', height: 360, tbr: 500, filesize: 6_000_000, protocol: 'https' },
    ],
  });
  check('mixed: plain files win for both kinds and no playlist is listed', mixed.options.map((o) => o.id).join() === 'p360,audio-a' && mixed.options.every((o) => !o.stream), mixed.options.map((o) => o.id));
  check('plain-only reads (YouTube, X) have no playlist rows', [yt, x].every((i) => i.options.every((o) => !o.stream)));
  // A plain picture with sound can give Audio only by extraction, so a playlist sound is not added next to it.
  const plainPicture = V.buildVideoSiteInfo({
    title: 'half', duration: 100,
    formats: [
      { format_id: 'p360', url: 'https://s.test/360.mp4', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'mp4a.40.2', height: 360, tbr: 500, filesize: 6_000_000, protocol: 'https' },
      { format_id: 'hls-a', url: 'https://s.test/a.m3u8', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128, protocol: 'm3u8_native' },
    ],
  });
  check('plain picture: Audio only stays the plain extraction, not a playlist', plainPicture.options.map((o) => `${o.id}:${o.stream ?? 'file'}`).join() === 'p360:file,audio-extract-p360:file', plainPicture.options.map((o) => o.id));

  // ---- The stream start path: which variant of a probe a row takes
  const S = await import('../utils/videoSiteStream.ts');
  const master = {
    kind: 'hls', title: null, durationSec: 100, audioTracks: [{ id: 'a0', lang: 'en', name: null, bandwidth: null }],
    variants: [
      { id: 'v1', height: 1080, width: 1920, bandwidth: 3000000, codecs: 'avc1.640028,mp4a.40.2', estBytes: null, audio: 'separate' },
      { id: 'v2', height: 720, width: 1280, bandwidth: 1500000, codecs: 'avc1.64001f,mp4a.40.2', estBytes: null, audio: 'muxed' },
      { id: 'v3', height: null, width: null, bandwidth: 128000, codecs: 'mp4a.40.2', estBytes: null, audio: 'muxed' },
    ],
  };
  check('stream start: 720p takes the 720p variant', S.chooseStreamSelection(master, { height: 720, audioOnly: false }).variantId === 'v2');
  check('stream start: the tallest at or below the height; when all are taller, the shortest', S.chooseStreamSelection(master, { height: 1440, audioOnly: false }).variantId === 'v1' && S.chooseStreamSelection(master, { height: 480, audioOnly: false }).variantId === 'v2');
  const batchPicture = (...variants) => S.chooseStreamSelection({ ...master, variants }, { height: 720, audioOnly: false });
  const silent720 = { ...master.variants[1], id: 'silent', bandwidth: 4000000, audio: 'none' };
  const broken720 = { ...silent720, id: 'broken', audio: 'separate', audioTrackIds: ['missing'] };
  check('implicit batch picture prefers the playable same-height rendition over silent and missing sound', [silent720, broken720].every(v =>
    batchPicture(v, master.variants[1])?.variantId === 'v2' && batchPicture(master.variants[1], v)?.variantId === 'v2'));
  check('silent video remains a picture even when a separate audio-only variant exists',
    batchPicture(silent720, master.variants[2])?.variantId === 'silent' && batchPicture(broken720, master.variants[2]) === null);
  check('an audible picture above the preferred height cannot override a silent one within it',
    batchPicture(silent720, master.variants[0])?.variantId === 'silent');
  const audioPick = (...variants) => S.chooseStreamSelection({ ...master, variants }, { height: null, audioOnly: true });
  const silent = { ...master.variants[0], audio: 'none' };
  const absent = { ...master.variants[0], audioTrackIds: ['missing'] };
  check('audio extraction skips silent pictures and missing audio groups', [silent, absent].every(v =>
    audioPick(v) === null && audioPick(v, master.variants[1])?.variantId === 'v2'));
  check('audio extraction cannot guess an absent DASH audio track', S.chooseStreamSelection({
    ...master, kind: 'dash', variants: [master.variants[0]], audioTracks: [],
  }, { height: null, audioOnly: true }) === null);
  check('stream start: Audio only takes the variant with no picture', S.chooseStreamSelection(master, { height: null, audioOnly: true }).variantId === 'v3');
  check('stream start: a separate sound takes the first track', S.chooseStreamSelection(master, { height: 1080, audioOnly: false }).audioId === 'a0');
  const media = { kind: 'hls', title: null, durationSec: 100, audioTracks: [], variants: [{ id: 'v0', height: null, width: null, bandwidth: 0, codecs: null, estBytes: null, audio: 'muxed' }] };
  check('stream start: a media playlist has the one variant, for a picture or for sound', S.chooseStreamSelection(media, { height: null, audioOnly: true }).variantId === 'v0' && S.chooseStreamSelection(media, { height: 720, audioOnly: false }).variantId === 'v0');
  const calls = [];
  const deps = {
    probeStream: async (u, o) => { calls.push(['probe', u, o.headers]); return { ok: true, ...media }; },
    startDownload: async (u, o) => { calls.push(['add', u, o.stream, o.name, o]); return { ok: true, id: 'd1' }; },
  };
  const sharedUrl = 'https://site.test/master.m3u8';
  const readerAudio = (language, rank) => ({
    format_id: `audio-${language}`, language, language_preference: rank, vcodec: 'none', acodec: 'mp4a.40.2',
    url: `https://site.test/${language}.m4a`, ext: 'm4a', protocol: 'https', abr: 128,
  });
  const readerVideo = { url: sharedUrl, protocol: 'm3u8_native', height: 720 };
  const originalVideo = { ...readerVideo, format_id: 'original', language: 'en', vcodec: 'avc1', acodec: 'aac', width: 1280, tbr: 2000 };
  const dubbedVideo = { ...readerVideo, format_id: 'dubbed', language: 'de', vcodec: 'hvc1', acodec: 'mp4a.40.2', width: 960, tbr: 3000 };
  const readerSounds = [readerAudio('en', 10), readerAudio('de', -1)];
  const readPicture = (videos, pick, sounds = readerSounds) => V.buildVideoSiteInfo({ formats: [...sounds, ...videos] }, pick).options.find((row) => !row.audioOnly);
  const originalRow = readPicture([originalVideo, dubbedVideo]);
  const dubbedRow = readPicture([originalVideo, dubbedVideo], { track: 'de' });
  check('shared HLS: default and explicit reads pick different languages', originalRow?.id === 'original' && dubbedRow?.id === 'dubbed');

  const bestMuxed = { ...master.variants[1], id: 'dubbed-child', bandwidth: 3000000 };
  const dubbedChild = { ...bestMuxed, id: 'hevc-child', width: 960, codecs: 'hvc1.1.6.L120,mp4a.40.2' };
  const sharedMuxed = { ...master, audioTracks: [], variants: [{ ...bestMuxed, id: 'original-child', bandwidth: 2000000 }, dubbedChild] };
  const scoped = {
    ...sharedMuxed,
    audioTracks: [
      { id: 'other-de', lang: 'de' }, { id: 'scoped-de', lang: ' DE ' }, { id: 'scoped-en', lang: 'EN' },
    ],
    variants: [bestMuxed, dubbedChild].map(v => ({ ...v, audio: 'separate', audioTrackIds: ['scoped-de', 'scoped-en'] })),
  };
  const startFromProbe = async (row, probe) => {
    const adds = [];
    const result = await S.startVideoSiteStream({
      probeStream: async () => ({ ...probe, ok: true }),
      startDownload: async (url, { stream }) => { adds.push({ url, stream }); return { ok: true, id: 'sound-matrix' }; },
    }, row, {});
    return { result, adds };
  };
  for (const kind of ['hls', 'dash']) {
    const formats = streamsOnly.formats.slice(1).map(f => ({
      ...f, language: 'en', url: sharedUrl, manifest_url: 'https://site.test/shared.mpd',
      protocol: kind === 'dash' ? 'http_dash_segments' : 'm3u8_native',
    }));
    const row = V.buildVideoSiteInfo({ formats }, {}, phone({})).options[0];
    const compatible = { ...bestMuxed, id: 'avc', bandwidth: 1500000, codecs: 'mp4a.40.2, AVC1.64001F',
      audio: 'separate', ...(kind === 'hls' ? { audioTrackIds: ['de', 'en'] } : {}) };
    const fast = { ...compatible, id: 'av1', bandwidth: 3000000, codecs: 'av01.0.05M.08' };
    const launch = variants => startFromProbe(row, { ...master, kind, variants, audioTracks: [{ id: 'de', lang: 'de' }, { id: 'en', lang: 'en' }] });
    for (const order of [[fast, compatible], [compatible, fast]]) {
      const actual = await launch(order);
      check(`${kind} launch keeps the picked codec and language across probe order`,
        row.id === 'compatible' && actual.adds[0]?.stream.variantId === 'avc' && actual.adds[0]?.stream.audioId === 'en', actual);
    }
    if (kind === 'hls') {
      const scopedRate = await launch([{ ...compatible, id: 'de-picture', audioTrackIds: ['de'] },
        { ...compatible, id: 'en-picture', audioTrackIds: ['en'], bandwidth: 1800000 }]);
      check('HLS launch requires the chosen language before matching bitrate', scopedRate.adds[0]?.stream.variantId === 'en-picture');
    }
    const silent = await launch([{ ...compatible, audio: 'none' }]);
    check(`${kind} launch cannot replace a picture with sound by a silent rendition`, !silent.result.ok && silent.adds.length === 0);
    const aliases = V.buildVideoSiteInfo({ formats: [
      { ...formats[0], language: 'en_US' }, { ...formats[1], language: 'en-US', vcodec: 'h264' },
    ] }, {}, phone({})).options[0];
    const aliasLaunch = await startFromProbe(aliases, { ...master, kind, variants: [{ ...compatible, audio: 'muxed' }] });
    check(`${kind} h264 and avc1 can match across equivalent language tags`, aliases.id === 'compatible' && aliasLaunch.adds[0]?.stream.variantId === 'avc');
    const av1 = V.buildVideoSiteInfo({ formats: [formats[0]] }).options[0];
    const wrongDepth = await startFromProbe(av1, { ...master, kind, variants: [{ ...fast, audio: 'muxed', codecs: 'av01.0.05M.10' }] });
    check(`${kind} cannot substitute 10-bit AV1 for 8-bit`, !wrongDepth.result.ok && wrongDepth.adds.length === 0);
    const wrongProfile = await launch([{ ...compatible, codecs: 'avc1.4d401f' }]);
    check(`${kind} cannot substitute a different AVC profile`, !wrongProfile.result.ok && wrongProfile.adds.length === 0);
    const rates = await launch([{ ...compatible, id: 'larger', bandwidth: 2400000 }, compatible]);
    check(`${kind} launch resolves same-codec ties by the reader bitrate`, rates.adds[0]?.stream.variantId === 'avc', rates);
    for (const changed of [[fast], [compatible, { ...fast, id: compatible.id }], [fast, { ...compatible, codecs: {} }], [fast, { ...compatible, height: 480 }],
      [compatible, { ...compatible, id: 'copy' }]]) {
      const actual = await launch(changed);
      check(`${kind} launch declines changed or ambiguous pictures`, !actual.result.ok && actual.adds.length === 0, actual);
    }
  }
  const dubbedOnly = { formats: streamsOnly.formats.slice(1).map((f, i) => ({ ...f, language: i ? 'de' : 'en' })) };
  check('when only dubbed pictures exist codec ranking preserves the original row language',
    ids(V.buildVideoSiteInfo(dubbedOnly, {}, phone({}))) === '720:fast!');
  const malformed = V.buildVideoSiteInfo({ formats: [{ ...originalVideo, vcodec: {} }] }, {}, phone({}));
  check('malformed stream codec is treated as unknown', !malformed.options[0]?.wontPlay);
  for (const [mode, row, audioId] of [['automatic', originalRow, 'scoped-en'], ['explicit', dubbedRow, 'scoped-de']]) {
    const refused = await startFromProbe(row, sharedMuxed);
    check(`shared HLS: ${mode} muxed selection refuses without starting`, refused.result.code === 'STREAM_UNSUPPORTED' && refused.adds.length === 0, refused);
    const matched = await startFromProbe(row, scoped);
    check(`shared HLS: ${mode} chooses the uniquely matching scoped ID`, matched.result.ok && matched.adds[0]?.stream.audioId === audioId, matched);
  }

  for (const [name, ids, replacement] of [
    ['unscoped tracks', undefined, []],
    ['empty scope', [], []],
    ['base-language match alone', ['scoped-en'], [{ id: 'scoped-en', lang: 'en-US' }]],
    ['duplicate language inside scope', ['scoped-en', 'also-en'], [{ id: 'also-en', lang: 'en' }]],
    ['one ID with two languages', ['scoped-en'], [{ id: 'scoped-en', lang: 'en' }, { id: 'scoped-en', lang: 'de' }]],
    ['duplicate ID in the scope', ['scoped-en', 'scoped-en'], []],
    ['empty track ID', [''], [{ id: '', lang: 'en' }]],
  ]) {
    const tracks = scoped.audioTracks.filter((track) => !replacement.some((next) => next.id === track.id));
    const probe = { ...scoped, audioTracks: [...tracks, ...replacement], variants: [{ ...scoped.variants[0], audioTrackIds: ids }] };
    const refused = await startFromProbe(originalRow, probe);
    check(`shared HLS: ${name} refuses without starting`, refused.result.code === 'STREAM_UNSUPPORTED' && refused.adds.length === 0, refused);
  }

  const unknownVideo = { ...originalVideo, format_id: 'unknown', language: undefined };
  const unknownRow = readPicture([originalVideo, dubbedVideo, unknownVideo], {}, [readerAudio('fr', 10)]);
  check('shared HLS: the original-language read falls back to the unlabeled row', unknownRow?.id === 'unknown');
  const unknownRefused = await startFromProbe(unknownRow, scoped);
  check('shared HLS: an unlabeled row cannot bypass known conflicts', unknownRefused.result.code === 'STREAM_UNSUPPORTED' && unknownRefused.adds.length === 0, unknownRefused);

  const streamAudio = (language, rank) => ({ ...readerAudio(language, rank), url: sharedUrl, protocol: 'm3u8_native' });
  const audioRead = V.buildVideoSiteInfo({ formats: [streamAudio('en', 10), streamAudio('de', -1)] });
  const soundRow = audioRead.options.find((row) => row.audioOnly);
  const soundSource = audioRead.audioSources[0];
  for (const [name, row] of [['Audio only row', soundRow], ['Audio ladder source', { ...soundRow, video: soundSource.part }]]) {
    const refused = await startFromProbe(row, media);
    check(`shared HLS: ${name} refuses an unmapped variant without starting`, refused.result.code === 'STREAM_UNSUPPORTED' && refused.adds.length === 0, refused);
  }

  for (const [name, row, probe] of [
    ['unknown-only', readPicture([{ ...originalVideo, language: 'und' }, { ...dubbedVideo, language: 'unknown' }], {}, []), sharedMuxed],
    ['one identified language', readPicture([originalVideo, { ...dubbedVideo, language: 'mul' }]), sharedMuxed],
    ['same-language ladder', readPicture([originalVideo, { ...dubbedVideo, language: ' EN ' }]), sharedMuxed],
    ['different target height', readPicture([originalVideo, { ...dubbedVideo, height: 1080 }]), sharedMuxed],
    ['distinct child URLs', readPicture([originalVideo, { ...dubbedVideo, url: 'https://site.test/de.m3u8' }]), media],
    ['DASH', readPicture([{ ...originalVideo, protocol: 'http_dash_segments', manifest_url: 'https://site.test/master.mpd' }]), { ...sharedMuxed, kind: 'dash' }],
  ]) {
    const started = await startFromProbe(row, probe);
    check(`stream start keeps ordinary ${name} behavior`, started.result.ok && started.adds.length === 1 && started.adds[0].url === row.video.url, started);
  }
  const conflictingDash = readPicture([originalVideo, dubbedVideo].map(f => ({ ...f, protocol: 'http_dash_segments', manifest_url: 'https://site.test/master.mpd' })));
  const unresolvedDash = await startFromProbe(conflictingDash, { ...sharedMuxed, kind: 'dash' });
  check('shared DASH never substitutes a muxed language for a conflicting row', !unresolvedDash.result.ok && unresolvedDash.adds.length === 0);
  const started = await S.startVideoSiteStream(deps, sc.options[0], { name: 'Flickermood.m4a', pageUrl: 'https://soundcloud.com/forss/flickermood' });
  check('stream start: reads the playlist, then adds with the stream selection and the row\'s headers', started.ok && calls[0][0] === 'probe' && calls[1][2].variantId === 'v0' && calls[1][2].kind === 'hls' && calls[1][1] === sc.options[0].video.url, calls);
  check('stream start: Audio only asks the engine to take the sound out, so the file is an .m4a', calls[1][4].extractAudio === true);
  const mp3Start = await S.startVideoSiteStream(deps, sc.options[0], { name: 'Flickermood.mp3', audioFormat: 'mp3', mp3Bitrate: 0, audioTitle: 'Flickermood' });
  check('stream start: the MP3 choice goes along with the stream and the sound request', mp3Start.ok && calls[3][4].audioFormat === 'mp3' && calls[3][4].extractAudio === true && calls[3][4].stream.kind === 'hls' && calls[3][3] === 'Flickermood.mp3', calls[3]);
  const picRow = V.buildVideoSiteInfo({ title: 'x', duration: 60, formats: [{ format_id: 'h', url: 'https://s.test/h.m3u8', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'mp4a.40.2', height: 720, tbr: 1500, protocol: 'm3u8_native' }] }).options.find((o) => !o.audioOnly);
  await S.startVideoSiteStream(deps, picRow, { name: 'x.mp4' });
  check('stream start: a picture row sends no extractAudio', calls[calls.length - 1][4].extractAudio === undefined, calls[calls.length - 1]);
  const refused = await S.startVideoSiteStream({ ...deps, probeStream: async () => ({ ok: false, code: 'STREAM_PROTECTED', message: 'locked' }) }, sc.options[0], {});
  check('stream start: a playlist the engine refuses comes back as its own error, with nothing added', refused.ok === false && refused.code === 'STREAM_PROTECTED');

  // ---- Wiring: every add path sends a playlist row to the stream path
  const addScreen = read('app/add-download.tsx');
  const optsScreen = read('app/download-options.tsx');
  check('screens: both start a playlist row through startVideoSiteStream', addScreen.includes('startVideoSiteStream(') && optsScreen.includes('startVideoSiteStream('));
  check('screens: a playlist row has the same M4A/MP3 choice as a file row, and its MP3 options reach the stream start', !/asMp3 = [^;]*picked\.stream/.test(optsScreen) && !optsScreen.includes('streamRow') && /startVideoSiteStream\([^)]*withMp3/.test(optsScreen));
  check('kotlin: a sound row from a playlist asks the engine to extract the audio', read(`${'modules/maglev-engine/android/src/main/java/com/maglev/engine/'}videosites/VideoStreams.kt`).includes('"extractAudio" to true'));
  check('screens: stream-only reads on an unlisted page keep their own message instead of ending as a page link', /PAGE_READ_KEEPS[^;]*SITE_STREAM_ONLY/.test(addScreen));
  const ktDir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  check('kotlin: the background job and the playlist queue add a playlist row through VideoStreams', read(`${ktDir}videosites/VideoJobs.kt`).includes('VideoStreams.add(') && read(`${ktDir}videosites/PlaylistQueue.kt`).includes('VideoStreams.add('));
  check('kotlin: the trimmed read keeps manifest_url for DASH', read(`${ktDir}videosites/VideoSites.kt`).includes('"manifest_url"'));
  // ---- Edge cases (1.4) ----
  const queueSrc = read(`${ktDir}videosites/PlaylistQueue.kt`);
  const jobsSrc = read(`${ktDir}videosites/VideoJobs.kt`);
  const copySrc = read('constants/copy.ts');
  const chooseSrc = read('app/choose-videos.tsx');
  check('queue: one add takes at most 500 videos, in Kotlin and on the Choose videos screen, and the screen says so', queueSrc.includes('MAX_ENTRIES = 500') && queueSrc.includes('.take(MAX_ENTRIES)') && copySrc.includes('addLimit: 500') && chooseSrc.includes('.slice(0, C.addLimit)') && chooseSrc.includes('C.capNote('));
  check('queue: the runner looks again after it lets go, so a queue saved as it left is not left waiting', /drained = loop\(c\)/.test(queueSrc) && /if \(drained && nextRunning\(c\) != null\) kick\(c(, byUser = false)?\)/.test(queueSrc) && /return true/.test(queueSrc));
  check('job: the runner looks again after it lets go, so a Try again as it left is not left waiting', /if \(clean && [^\n]*in BUSY[\s\S]{0,60}kick\(c, id(, byUser = false)?\)/.test(jobsSrc));
  {
    const fnBody = (src, sig) => {
      const i = src.indexOf(sig);
      if (i < 0) return '';
      const rest = src.slice(i + sig.length);
      const next = rest.search(/\n    (?:\/\*\*|private |internal |fun |override |@)/);
      return src.slice(i, next < 0 ? src.length : i + sig.length + next);
    };
    const missingAdoptionResolvers = [...queueSrc.matchAll(/\badoptAdding\s*\(\s*\w+(?:\s*,\s*includeStopped\s*=\s*(?:true|false))?\s*\)(?!\s*\{)/g)]
      .map((call) => queueSrc.slice(0, call.index).split('\n').length);
    check('queue: every direct adoption supplies a resolver', missingAdoptionResolvers.length === 0, missingAdoptionResolvers);
    const batchAdoptionPaths = ['private fun stopLocked(', 'private fun storageFull(', 'private fun stopItself(', 'private fun stopSite(', 'private fun beginUndoLocked('];
    check('queue: Stop serializes with cleanup and calls its adoption path', /synchronized\(retryLock\)\s*\{\s*stopLocked\(c, id\)/.test(queueSrc));
    check('queue: Stop, disk full, reader failures and batch Undo use batch adoption',
      batchAdoptionPaths.every((sig) => /\badoptBatchAdds\(q\)/.test(fnBody(queueSrc, sig))));
    check('queue: every result after a Stop is written only while the queue runs (Stop wins over a read that finishes late)',
      /internal val addLock: Any get\(\) = VideoWork\.lock/.test(queueSrc) &&
      /\): Boolean = synchronized\(addLock\) \{[^}]*optString\("state"\) !in states\) return false/s.test(fnBody(queueSrc, 'private fun update(')) &&
      /\): Boolean = synchronized\(addLock\) \{[^}]*optString\("state"\) !in states\) return false/s.test(fnBody(queueSrc, 'private fun updateMemory(')) &&
      /if \(!claim\(c, qid, eid,[^\n]+\) return[\s\S]*?synchronized\(addLock\)[\s\S]*?optString\("state"\) != "running"\) return/.test(fnBody(queueSrc, 'private fun addPhoto(')) &&
      /val RUNNING = setOf\("running"\)/.test(queueSrc) &&
      /commitWithStore\([\s\S]*?lock = addLock/.test(fnBody(queueSrc, 'private fun commit(')) &&
      /synchronized\(lock\) \{[\s\S]*?optString\("state"\) != "running"\) return@synchronized null/.test(fnBody(queueSrc, 'internal fun commitWithStore(')) &&
      /claimWithStore\(VideoWork\.store, VideoWork\.dirOf\(c\), addLock/.test(fnBody(queueSrc, 'private fun claim(')) &&
      /synchronized\(lock\) \{[\s\S]*?optString\("state"\) != "running"\) return false/.test(fnBody(queueSrc, 'internal fun claimWithStore(')));
    // Adding the same playlist again once made "(1)" copies: the look-up in Transfers before `adding` ran for a batch only.
    const runVideoSrc = fnBody(queueSrc, 'private fun runVideo(');
    check('queue: a playlist video already in Maglev (same page, however spelled, same kind, not failed) or on its way in a Quick card job is "Already in Maglev", never added again',
      /val marked = claim\(\s*c,\s*qid,\s*eid,[^\n]*\n[^\n]*\n\s*there = \{ snap ->\s*val downloads = Json\.list\(snap\["downloads"\]\)\s*if \(postVideo != null\) postVideo\.hasCopy\(downloads\)\s*else copyInMaglev\(downloads, link, wantsSound\) \|\| VideoJobs\.liveJobFor\(c, link, wantsSound\)\s*\}/.test(runVideoSrc) &&
      // A failed (or removed) download is not "in Maglev": adding the playlist again gets that video back.
      /private val NOT_IN_MAGLEV = setOf\("error", "gone"\)/.test(queueSrc) && /d\["state"\] !in NOT_IN_MAGLEV && VideoJobs\.isSound\(d\) == sound && link\.matches/.test(queueSrc) &&
      // A restart at `adding` finds the playlist's own add by its mark, and an older entry only by the same kind.
      /"origin" to BatchRules\.mark\(qid, eid\)\) \+ playlistExtra\(q, e\)/.test(runVideoSrc) && /x\.put\("sound", wantsSound\)/.test(runVideoSrc) &&
      /VideoJobs\.isSound\(d\) == sound\) && copyInMaglev\(listOf\(d\), link/.test(runVideoSrc) &&
      // A failed copy's page is read afresh, and a refusal as that failed download's link tries it again instead.
      /VideoSites\.read\(c, readUrl, holder, failedCopy,/.test(runVideoSrc) && /else retakeFailed\(c, qid, eid, answer, duplicateSnap\)/.test(runVideoSrc) &&
      /it\["state"\] == "error" \}\) return/.test(fnBody(queueSrc, 'private fun retakeFailed(')) &&
      !/if \(batch\) snapshot\(\)/.test(runVideoSrc) && !/updateAdding\(/.test(runVideoSrc) &&
      /duplicate: 'Already in Maglev'/.test(copySrc));
    // A refusal as a failed download's link once tried that download again outside the lock: a queue added to wait for
    // Start all started it, and a Stop Maglev tapped meanwhile was passed by.
    const retakeSrc = fnBody(queueSrc, 'private fun retakeFailed(');
    check('queue: the retry of a failed download found again runs under the lock on the queue as it is now, preserves queued post and restored duplicates, and waits when Stop Maglev holds the queue',
      /synchronized\(addLock\) \{\s*val fresh = VideoWork\.load\(c, qid\) \?: return\s*if \(fresh\.optString\("state"\) != "running" \|\| protectsExistingDownload\(fresh\)\) return/.test(retakeSrc) &&
      /EngineHost\.videoAddHeld\(c, qid\) -> update\(c, qid, eid\) \{ _, y -> y\.put\("result", "waiting"\)/.test(retakeSrc) &&
      /fresh\.optBoolean\("paused", false\) -> update\([^\n]*\n[^\n]*put\("preexisting", true\)\.put\("retake", true\)/.test(retakeSrc) &&
      // The held and paused branches come first, so neither reaches the retry.
      retakeSrc.indexOf('videoAddHeld') < retakeSrc.indexOf('retryDownload') && retakeSrc.indexOf('"paused"') < retakeSrc.indexOf('retryDownload') &&
      /target\.retake -> EngineHost\.retryDownload\(id\)/.test(fnBody(queueSrc, 'fun startAll(')) &&
      /e\.optBoolean\("retake"\)/.test(queueSrc));
    // ...and its results header counts only what the queue added, with what was already in Maglev said apart.
    const PLc = (await import('../utils/videoPlaylist.ts'));
    const Sc = (await import('../constants/copy.ts')).PLAYLIST_COPY.summary;
    const again = Array.from({ length: 11 }, () => ({ result: 'duplicate' }));
    const notices = read(`${ktDir}videosites/VideoNotices.kt`);
    const already = plurals.maglev_video_notice_already_in_maglev;
    check('queue: adding a playlist again reads "Added 0 of 11. 11 already in Maglev." on the results, Transfers and the notice',
      PLc.addedCount(again) === 0 && PLc.alreadyCount(again) === 11 &&
      Sc.done(PLc.addedCount(again), 11, 0, PLc.alreadyCount(again)) === 'Added 0 of 11. 11 already in Maglev.' &&
      Sc.done(2, 5, 1, 2) === "Added 2 of 5. 2 already in Maglev. 1 couldn't be downloaded." && Sc.done(3, 3, 0) === 'Added 3 of 3.' &&
      /const requested = queue\.total \+ \(queue\.omittedVideos \?\? 0\);[\s\S]*?C\.summary\.done\(added, requested, notAddedCount\(queue\.entries\), already\)/.test(chooseSrc) &&
      /const requested = q\.total \+ \(q\.omittedVideos \?\? 0\);[\s\S]*?C\.summary\.done\(added, requested, notAddedCount\(q\.entries\), already\)/.test(read('components/transfers/WorkRows.tsx')) &&
      /addedCount\(q\.entries\) \+ alreadyCount\(q\.entries\) === q\.total/.test(read('components/transfers/useVideoWork.ts')) &&
      notices.includes('val alreadyLine = if (!batch && n.already > 0) quantity(R.plurals.maglev_video_notice_already_in_maglev, n.already, n.already) else null') &&
      /n\.already > 0 -> sentences\(\s*addedOf\(n\.added, n\.total\), alreadyLine/.test(notices) &&
      notices.includes('text(R.string.maglev_video_notice_added_of, added, total)') &&
      notices.includes('R.string.maglev_video_notice_join_sentences') &&
      formatAndroid(already?.one, 1) === '1 already in Maglev.' &&
      formatAndroid(android.maglev_video_notice_join_sentences, formatAndroid(android.maglev_video_notice_added_of, 0, 11), formatAndroid(already?.other, 11)) === Sc.done(0, 11, 0, 11));
  }
  const mp3Src = read(`${ktDir}storage/Mp3Route.kt`);
  check('mp3: the final name is claimed with an exclusive create just before the rename, so another file is never overwritten', mp3Src.includes('output.createNewFile()') && mp3Src.indexOf('output.createNewFile()') < mp3Src.indexOf('tmp.renameTo(output)'));
  const storeSrc = read(`${ktDir}videosites/signin/SignInStore.kt`);
  check('cookie failure cleanup checks the exact snapshot under the file lock before touching the saved import',
    /fun unreadableSnapshot[\s\S]*?synchronized\(SignInFiles\.lock\)[\s\S]*?!enc\.isFile \|\| !enc\.readBytes\(\)\.contentEquals\(raw\)[\s\S]*?enc\.delete\(\)[\s\S]*?writeAtomic\(infoFile/.test(storeSrc) &&
    /readKey\(\): SecretKey = KeystoreKey\.obtain\(ALIAS, sealedDataExists = true\)/.test(storeSrc));
  check('cookies import: both files are staged whole, then moved, and a half pair is settled on the next read', storeSrc.includes('private fun settleImport') && storeSrc.includes('ENC + STAGED') && storeSrc.includes('INFO + STAGED') && /fun readFileCookies[\s\S]*?settleImport\(c\)/.test(storeSrc) && !/writeAtomic\(encFile\(c\), packed\)/.test(storeSrc));
  const viewSrc = read(`${ktDir}browser/MaglevBrowserView.kt`);
  check('private browsing: a profile whose setProfile threw is handed back by name, so it is deleted', viewSrc.includes('PrivateProfiles.viewClosed(name)') && viewSrc.includes('PrivateProfiles.viewClosed(kept)') && !/PrivateProfiles\.viewClosed\(\)/.test(viewSrc));
  const engineSrc = read(`${ktDir}EngineHost.kt`);
  check('leftover temp files: Kotlin sweeps its own day-old .tmp files at start, and Rust does the same in its session folder', engineSrc.includes('SignInStore.sweepTmp(c)') && engineSrc.includes('VideoWork.sweepTmp(c)') && read(`${ktDir}util/StaleTmp.kt`).includes('DAY_MS') && readRustModule('native/maglev-core/src/engine.rs').includes('sweep_stale_tmp(&session_dir'));
  const refreshSrc = read('components/transfers/useVideoSiteRefresh.ts');
  check('refresh: a playlist row refreshes a stream download with the new playlist, never a file one', refreshSrc.includes('!optionMatchesDownloadKind(d, option)') && /if \(option\.stream\) \{[^}]*offer\(refreshDownloadUrl, d\.id, option\.video\.url/.test(refreshSrc));
  const SC = V.buildVideoSiteInfo(fixture('soundcloud'));
  check('refresh: a stream-only audio download picks the Audio only playlist row again, whether saved as m4a or mp3', R.pickSameOption(SC, 'Song.m4a')?.stream !== undefined && R.pickSameOption(SC, 'Song.mp3')?.id === R.pickSameOption(SC, 'Song.m4a')?.id);

  check('kotlin: a subtitle language is a plain code before it reaches a file name, and a queue gives every entry its own id', read(`${ktDir}videosites/VideoSites.kt`).includes('SUBTITLE_LANG.matches(lang)') && read(`${ktDir}videosites/VideoSites.kt`).includes('SUBTITLE_LANG.matches(l)') && read(`${ktDir}videosites/PlaylistQueue.kt`).includes('usedIds.add(eid)'));
  check('kotlin: work ids from the bridge never reach a path unless they are ours', read(`${ktDir}videosites/VideoWork.kt`).includes('safeId(id)'));
  check('kotlin: a Quick card that closed while its add ran does not queue more work on its stopped worker', /out\.duplicate -> \{[\s\S]*?if \(isDestroyed\) return[\s\S]*?worker\.execute/.test(read(`${ktDir}share/QuickShareActivity.kt`)));
  check('rust: the downloads list is saved one writer at a time through a temp file of its own', readRustModule('native/maglev-core/src/http_dl/driver.rs').includes('SAVE_LOCK.lock()') && read('native/maglev-core/src/meta.rs').includes('COUNTER.fetch_add'));

  // ---- the queue screen's Try again keeps the picks, the quality and the account choice
  const PL = await import('../utils/videoPlaylist.ts');
  const stopped = { state: 'done', listStoppedBy: 'SIGN_IN_MISSING', stoppedWhy: 'account', entries: [{ id: 'a', result: 'failed', code: 'SIGN_IN_MISSING' }, ...[2, 3, 4].map((n) => ({ id: `e${n}`, result: 'listStopped' })), { id: 'ok', result: 'added' }] };
  check('queue retry: a list that stopped itself retries its stopped entries too, not only the failed one', PL.retryableEntries(stopped.entries).length === 4);
  check('queue retry: Try these with my account shows for a list stopped for a missing account, not for another stop', PL.canTryWithAccount(stopped) && !PL.canTryWithAccount({ ...stopped, stoppedWhy: 'other' }) && !PL.canTryWithAccount({ ...stopped, state: 'running' }));
  {
    // A list a site stopped: what it never reached has not failed, and one tap goes on with all of it.
    const pinEntry = (n, more) => ({ id: `p${n}`, title: 'Pin', url: `https://www.pinterest.com/pin/${n}/`, ...more });
    const limited = { state: 'done', listStoppedBy: 'SITE_RATE_LIMITED', listStoppedSite: 'pinterest.com', stoppedWhy: 'other',
      entries: [pinEntry(1, { result: 'added' }), pinEntry(2, { result: 'failed', code: 'SITE_RATE_LIMITED', site: 'pinterest.com' }), ...[3, 4, 5].map((n) => pinEntry(n, { result: 'listStopped' }))] };
    check('a stopped list: entries never tried are not counted as failed', PL.notAddedCount(limited.entries) === 1 && PL.failedCount(limited.entries) === 1);
    check('a stopped list: everything it never reached can go on, also after a rate limit', PL.unreachedCount(limited) === 3 && PL.retryableEntries(limited.entries, 'done').length === 4);
    check('a list stopped for a missing account goes on through Try these with my account', PL.unreachedCount(stopped) === 0 && PL.unreachedCount({ ...limited, batch: true }) === 0 && PL.unreachedCount({ ...limited, state: 'running' }) === 0);
    // Whatever stopped the list and whatever became of the entry that failed: a button goes on with what waits.
    const wants = (q) => ({ resume: PL.unreachedCount(q) > 0, account: PL.canTryWithAccount(q) });
    for (const [what, first] of Object.entries({ failed: { result: 'failed', code: 'SIGN_IN_MISSING' }, 'went in alone': { result: 'added' }, 'already in Maglev': { result: 'duplicate' }, 'took too long': { result: 'timeout' }, 'failed for another reason': { result: 'failed', code: 'SITE_FAILED' } })) {
      const q = { ...stopped, entries: [{ id: 'a', ...first }, ...stopped.entries.slice(1)] };
      check('a stopped list: a button goes on with the rest when the first entry ' + what, wants(q).account && !wants(q).resume && ['SITE_RATE_LIMITED', 'SIGN_IN_PRIVATE', 'SIGN_IN_FILE_UNREADABLE', 'SIGN_IN_BROWSER_UNSUPPORTED'].every((by) => wants({ ...q, listStoppedBy: by, stoppedWhy: 'other' }).resume), wants(q));
    }
    check('a list stopped for a missing account with nothing left waiting or asking offers no account', !PL.canTryWithAccount({ ...stopped, entries: [{ id: 'a', result: 'added' }] }) && !PL.canTryWithAccount({ ...stopped, state: 'stopped', entries: [{ id: 'a', result: 'added' }, { id: 'b', result: 'stopped' }] }));
    check('a list stopped for a missing account: Try again counts only what runs without one', PL.failedCount(stopped.entries, stopped.stoppedWhy) === 0 && PL.failedCount([...stopped.entries, { result: 'timeout' }], stopped.stoppedWhy) === 1 && PL.failedCount(stopped.entries) === 1);
    // Transfers clears old rows by itself, but never one with entries that wait.
    {
      const ts = require('typescript'), VW = {}, copyModule = await import('../constants/copy.ts');
      require('node:vm').runInNewContext(ts.transpileModule(read('components/transfers/useVideoWork.ts'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
        { exports: VW, require: (id) => (id === '../../utils/videoPlaylist' ? PL : id === '../../constants/copy' ? copyModule : {}) });
      const list = (id, createdAt, q) => ({ ...q, id, createdAt, total: q.entries.length, noticeShowing: false });
      const newer = list('newer', 3000, { state: 'done', entries: [{ id: 'x', result: 'added' }, { id: 'y', result: 'failed', code: 'SITE_FAILED' }] });
      const old = { rate: list('rate', 1000, limited), account: list('account', 1100, stopped), resumed: list('resumed', 1200, { ...limited, state: 'stopped' }), full: list('full', 1300, { ...limited, state: 'full' }) };
      const all = new Set([...Object.keys(old), 'newer', 'plain']);
      check('a stopped list with entries that wait stays after a restart and when a newer list ends', VW.staleQueueIds([...Object.values(old), newer], all, 9e9).join() === 'newer', VW.staleQueueIds([...Object.values(old), newer], all, 9e9));
      const plain = list('plain', 1000, { ...limited, entries: limited.entries.slice(0, 2) });
      check('a list with nothing left waiting is still cleared', VW.staleQueueIds([plain, newer], new Set(), 9e9).join() === 'plain' && VW.staleQueueIds([plain], all, 9e9).join() === 'plain');
      const screen = read('app/choose-videos.tsx');
      check('queue gives pending and error states a visible signal', /if \(!queue\) \{[^]*?C.reading[^]*?<ProgressBar indeterminate/.test(screen) &&
        !screen.includes('styles.error') && /<Banner tone="danger" title=\{startError\}/.test(screen));
      check('a single stop action is full width without an empty button slot',
        /accountAction && stopAction \? <ButtonPair keepOrder>/.test(screen) && screen.includes('accountAction ?? stopAction'));
      // Render the real footer component and press its controls for the queue states it can receive.
      {
        const React = require('react');
        const start = screen.indexOf('function QueueActions(');
        const end = screen.indexOf('\nconst makeStyles', start);
        check('queue action component is present for behavioral tests', start >= 0 && end > start);
        if (start >= 0 && end > start) {
          const js = ts.transpileModule(screen.slice(start, end) + '\nQueueActions;', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
          const render = require('node:vm').runInNewContext(js, { React, Button: 'Button', ButtonPair: 'ButtonPair', C: { done: 'Done' }, workRowCopy: { remove: 'Remove' } });
          const pairSource = read('components/ui/ButtonPair.tsx');
          const pairJs = ts.transpileModule(pairSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
          {
            const tree = render({ canRetry: false, canRemove: true, retryLabel: 'Resume', busy: false, onRetry() {}, onRemove() {}, onDone() {} });
            check('Remove and Done form a pair when they are the only actions', tree.type === 'ButtonPair' && React.Children.toArray(tree.props.children).map((b) => b.props.label).join(',') === 'Done,Remove');
          }
          for (const [name, scale, wrapped] of [['normal width', 1, false], ['large text and stacked', 2, true]]) {
            const module = { exports: {} };
            const mocks = {
              react: { ...React, useState: (initial) => [initial === null ? (wrapped ? scale : null) : initial, () => {}], useRef: (initial) => ({ current: initial }) },
              'react-native': { View: 'View', StyleSheet: { create: (styles) => styles }, useWindowDimensions: () => ({ fontScale: scale, width: 320 }) },
              '../../constants/theme': { spacing: { sm: 8 } },
            };
            new Function('require', 'module', 'exports', pairJs)((id) => mocks[id], module, module.exports);
            const tree = render({ canRetry: true, canRemove: true, retryLabel: 'Resume', busy: false, onRetry() {}, onRemove() {}, onDone() {} });
            const children = React.Children.toArray(tree.props.children);
            const pair = children[0];
            const drawn = module.exports.ButtonPair(pair.props);
            const halves = React.Children.toArray(drawn.props.children);
            const labels = halves.map((half) => half.props.children.props.label);
            const bases = halves.map((half) => Object.assign({}, ...half.props.style).flexBasis);
            check('waiting footer visual and accessibility order: ' + name, labels.join(',') === 'Remove,Resume' && children[1].props.label === 'Done' && bases.every((basis) => basis === (wrapped ? '100%' : 132)), { labels, bases });
            const two = render({ canRetry: false, canRemove: true, retryLabel: 'Resume', busy: false, onRetry() {}, onRemove() {}, onDone() {} });
            const drawnTwo = module.exports.ButtonPair(two.props);
            const twoHalves = React.Children.toArray(drawnTwo.props.children);
            const twoLabels = twoHalves.map((half) => half.props.children.props.label);
            const twoBases = twoHalves.map((half) => Object.assign({}, ...half.props.style).flexBasis);
            check('Remove and Done visual and accessibility order: ' + name, twoLabels.join(',') === 'Remove,Done' && twoBases.every((basis) => basis === (wrapped ? '100%' : 132)), { labels: twoLabels, bases: twoBases });
          }
          // Render the actual surrounding footer, including the optional actions above QueueActions.
          const footerStart = screen.indexOf('<View style={styles.bottom}>', screen.indexOf('function QueueView('));
          const footerEnd = screen.indexOf('\n        </View>', footerStart) + '\n        </View>'.length;
          const footerJs = ts.transpileModule('function footer() { return (' + screen.slice(footerStart, footerEnd) + '); }\nfooter;', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
          for (const [name, reopen, account, retries, removable, expected] of [
            ['choose again takes precedence over account', { url: 'old' }, true, 0, false, 'Choose again,Done'],
            ['choose again and Done', { url: 'old' }, false, 0, false, 'Choose again,Done'],
            ['try account and Remove/Resume/Done', null, true, 1, true, 'Try account,Remove,Resume,Done'],
            ['try account and Remove/Done', null, true, 0, true, 'Try account,Done,Remove'],
            ['try account and Retry/Done', null, true, 1, false, 'Try account,Done,Resume'],
          ]) {
            const calls = [];
            const footer = require('node:vm').runInNewContext(footerJs, {
              React, View: 'View', Text: 'Text', Button: 'Button', QueueActions: render, styles: { bottom: {}, error: {} },
              undoIncomplete: false, reopen, canTryWithAccount: () => account, bulkRetryCount: () => 1, queue: { state: 'done' }, keepsWaiting: () => removable, queuePaused: () => false,
              retryable: retries, unreached: retries, noRoom: false, busy: false, stopping: false,
              C: { chooseAgain: 'Choose again', tryAgain: 'Try again', tryAgainFailed: () => 'Retry failed' },
              signInCopy: { queueTryWithAccount: 'Try account' }, workRowCopy: { resume: 'Resume' }, notices: { engine: { retryNoSpace: 'No space' } },
              router: { push: (destination) => calls.push(destination.pathname) }, tryWithAccount: () => calls.push('account'), retry: () => calls.push('retry'), remove: () => calls.push('remove'), done: () => calls.push('done'),
            });
            const buttons = [];
            const visit = (node) => { if (!React.isValidElement(node)) return; if (node.type === 'Button') buttons.push(node); if (node.type === render) { visit(render(node.props)); return; } React.Children.forEach(node.props.children, visit); };
            visit(footer());
            buttons.forEach((button) => button.props.onPress());
            const expectedCalls = expected.split(',').map((label) => ({ 'Choose again': '/download-options', 'Try account': 'account', Remove: 'remove', Resume: 'retry', Done: 'done' })[label]);
            check('optional queue controls stay available: ' + name, buttons.map((b) => b.props.label).join(',') === expected && calls.join(',') === expectedCalls.join(','), { calls });
          }
          for (const [name, canRetry, canRemove, expected] of [
            ['waiting with resume', true, true, 'Remove,Resume,Done'],
            ['waiting without resume', false, true, 'Done,Remove'],
            ['full with retry', true, false, 'Done,Resume'],
            ['finished', false, false, 'Done'],
          ]) {
            const calls = [];
            const tree = render({ canRetry, canRemove, retryLabel: 'Resume', busy: false, onRetry: () => calls.push('retry'), onRemove: () => calls.push('remove'), onDone: () => calls.push('done') });
            const buttons = [];
            const visit = (node) => { if (!React.isValidElement(node)) return; if (node.type === 'Button') buttons.push(node); React.Children.forEach(node.props.children, visit); };
            visit(tree);
            buttons.forEach((button) => button.props.onPress());
            const wantCalls = expected.split(',').map((label) => ({ Remove: 'remove', Resume: 'retry', Done: 'done' })[label]);
            check('queue controls and callbacks: ' + name, buttons.map((b) => b.props.label).join(',') === expected && calls.join(',') === wantCalls.join(','));
            if (canRemove && canRetry) check('Done remains the last footer control: ' + name, buttons.at(-1)?.props.label === 'Done');
            const disabled = render({ canRetry, canRemove, retryLabel: 'Resume', busy: true, onRetry() {}, onRemove() {}, onDone() {} });
            const flags = []; const walk = (node) => { if (!React.isValidElement(node)) return; if (node.type === 'Button') flags.push(node.props.disabled); React.Children.forEach(node.props.children, walk); }; walk(disabled);
            check('queue controls are disabled while busy: ' + name, flags.length > 0 && flags.every(Boolean));
          }
        }
      }
      check('Done on the list closes it, keeps what waits and takes its notification down', /const done = async[\s\S]{0,140}queuePaused\(queue\) \|\| queue\.cleanupPending \|\| queue\.undoRetryable\)\) \{ onClose\(\); return; \}[\s\S]{0,170}if \(queue && keepsWaiting\(queue\)\) await maglevEngine\.videoWorkSeen\(id\);\s*else await maglevEngine\.videoWorkDismiss\(id\);\s*onClose\(\);/.test(screen)
        && /AsyncFunction\("videoWorkSeen"\)[\s\S]{0,120}VideoNotices\.cancel\(it, id\)/.test(read(`${ktDir}MaglevEngineModule.kt`)));
      check('the screen wires Remove only for a kept, unpaused list after cleanup and removal retry settle', /canRemove=\{keepsWaiting\(queue\) && !queuePaused\(queue\) && !queue\.cleanupPending && !queue\.undoRetryable\}[\s\S]{0,400}onRemove=\{\(\) => void remove\(\)\}/.test(screen));
      check('the header keeps the original Back handler', /<Screen title=\{isBatch \? BC\.detailsTitle : queue\.title \|\| C\.title\} onBack=\{onClose\}>/.test(screen));
      check('a list Stop Maglev paused is still running for the engine, so its screen offers no Remove', VW.queuePaused({ ...old.rate, state: 'paused' }) && ['done', 'stopped', 'full'].every((state) => !VW.queuePaused({ ...old.rate, state })));
      check('a Remove the engine refuses does not close the screen as if it had worked', /const remove = async[\s\S]{0,200}const res = await maglevEngine\.videoWorkDismiss\(id\);\s*if \(res\.ok\) return onClose\(\);[^;]*setBusy\(false\);\s*reload\.current\(\);/.test(screen));
      {
        const start = screen.indexOf('  const done = async () => {');
        const end = screen.indexOf('  // A finished list runs', start);
        const js = ts.transpileModule(screen.slice(start, end) + '\n({ done, remove });', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
        for (const [name, waiting, initialBusy, accepted, action, expected] of [
          ['Done preserves waiting entries', true, false, true, 'done', 'busy,seen,close'],
          ['Done clears an ordinary finished list', false, false, true, 'done', 'busy,dismiss,close'],
          ['Remove forgets the waiting list', true, false, true, 'remove', 'busy,dismiss,close'],
          ['a refused Remove reloads instead of closing', true, false, false, 'remove', 'busy,dismiss,ready,reload'],
          ['a busy Done does nothing', true, true, true, 'done', ''],
          ['a busy Remove does nothing', true, true, true, 'remove', ''],
        ]) {
          const calls = [];
          const handlers = require('node:vm').runInNewContext(js, {
            busy: initialBusy, stopInFlight: { current: false }, queue: { waiting }, id: 'queue', keepsWaiting: (q) => q.waiting, queuePaused: () => false,
            setBusy: (v) => calls.push(v ? 'busy' : 'ready'), onClose: () => calls.push('close'), reload: { current: () => calls.push('reload') },
            maglevEngine: { videoWorkSeen: async () => { calls.push('seen'); }, videoWorkDismiss: async () => { calls.push('dismiss'); return { ok: accepted }; } },
          });
          const React = require('react');
          const startActions = screen.indexOf('function QueueActions(');
          const endActions = screen.indexOf('\nconst makeStyles', startActions);
          const actionsJs = ts.transpileModule(screen.slice(startActions, endActions) + '\nQueueActions;', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
          const renderActions = require('node:vm').runInNewContext(actionsJs, { React, Button: 'Button', ButtonPair: 'ButtonPair', C: { done: 'Done' }, workRowCopy: { remove: 'Remove' } });
          const tree = renderActions({ canRetry: true, canRemove: true, retryLabel: 'Resume', busy: initialBusy, onRetry() {}, onDone: handlers.done, onRemove: handlers.remove });
          let selected;
          const find = (node) => { if (!React.isValidElement(node)) return; if (node.type === 'Button' && node.props.label === (action === 'done' ? 'Done' : 'Remove')) selected = node; React.Children.forEach(node.props.children, find); };
          find(tree);
          await selected.props.onPress();
          check('queue outcome: ' + name, calls.join(',') === expected, calls);
        }
      }
      // A list from a private tab leaves no title or link behind: it goes as a finished list does.
      const hidden = { ...old.rate, noSite: true };
      check('a list from a private tab is not kept for what waits', !PL.keepsWaiting(hidden) && PL.unreachedCount(hidden) === 3 && VW.staleQueueIds([hidden], all, 9e9).join() === 'rate' && VW.staleQueueIds([{ ...hidden, createdAt: 1 }, newer], new Set(), 9e9).join() === 'rate');
      // Saved by position before posts had links of their own: only Choose again is left, so nothing waits.
      const byPlace = list('place', 1000, { ...limited, quality: 'photo', pageUrl: 'https://www.pinterest.com/pin/1/', entries: limited.entries.map((e, i) => ({ ...e, id: `photo-${i + 1}`, kind: 'photo' })) });
      check('an old list nothing can go on with is not kept and does not say Waiting', PL.waitingCount(byPlace) === 0 && !PL.keepsWaiting(byPlace) && VW.staleQueueIds([byPlace], new Set(['place']), 9e9).join() === 'place'
        && /reopen && item\.result === 'listStopped' \? signInCopy\.queueListStopped/.test(screen));
      // The reason holds only while the entry that gave it still has it, and only for a list that ended by itself.
      const why = (q) => VW.listStoppedLine(q), bare = copyModule.signInCopy.queueListStopped;
      check('a stopped list says why', why(limited) === 'The list stopped. pinterest.com is limiting your account or connection for now.' && why({ ...stopped, listStoppedSite: 'pinterest.com' }) === "The list stopped. Maglev isn't signed in to pinterest.com.");
      for (const [what, q] of [['a rate limit', limited], ['a missing account', { ...stopped, listStoppedSite: 'pinterest.com' }]]) {
        const inNow = { ...q, entries: q.entries.map((e) => (e.result === 'failed' ? { ...e, result: 'added', code: null } : e)) };
        check('once the entry that failed on ' + what + ' went in, the list no longer gives that reason', why(inNow) === bare, why(inNow));
        for (const state of ['running', 'stopped', 'full']) check('a list in the state ' + state + ' gives no reason of its own, after ' + what, why({ ...q, state }) === null, why({ ...q, state }));
      }
      const disk = [{ id: 'a', result: 'added' }, { id: 'b', result: 'no_space' }, { id: 'c', result: 'listStopped' }, { id: 'd', result: 'failed', code: 'SITE_BLOCKS_READER' }];
      // A list that filled the storage waits for space: Done and a restart keep it, for a playlist and for a batch, which
      // Transfers knows by its counts and the list's own screen by its entries.
      const count = (o) => ({ added: 0, duplicate: 0, failed: 0, timeout: 0, noSpace: 0, stopped: 0, listStopped: 0, removed: 0, waiting: 0, ...o });
      for (const [what, q] of [
        ['a playlist', { entries: disk.filter((e) => e.result !== 'listStopped') }], ['a batch on its own screen', { batch: true, entries: disk, counts: count({ added: 1, noSpace: 1, listStopped: 1, failed: 1 }) }],
        ['a batch on Transfers', { batch: true, entries: [], counts: count({ added: 1, duplicate: 1, noSpace: 2 }) }],
      ]) {
        const full = { id: 'full', title: 'List', pageUrl: '', state: 'full', createdAt: 1, total: 4, done: 4, ...q };
        check('a full list stays for what is left: ' + what, PL.keepsWaiting(full) && PL.waitingCount(full) === 0 && (q.batch || VW.staleQueueIds([full, newer], new Set(['full']), 9e9).join() === ''));
        check('a full list from a private tab goes as any finished list: ' + what, !PL.keepsWaiting({ ...full, noSite: true }));
        check('a list that ended another way is not kept for space: ' + what, !PL.keepsWaiting({ ...full, state: 'stopped' }));
      }
      check('a full list with everything in is not kept', !PL.keepsWaiting({ id: 'f', state: 'full', batch: true, total: 2, entries: [], counts: count({ added: 1, duplicate: 1 }) })
        && !PL.keepsWaiting({ id: 'f', state: 'full', total: 1, entries: [disk[0]] }));
      const { noRoomLeft } = await import('../components/transfers/freeSpace.ts'), GB = 1024 ** 3, MB = 1024 ** 2, phone = { totalBytes: 128 * GB };
      check('storage still full: known when what is free is no more than the reserve, on the phone or on the card it saves to',
        noRoomLeft({ ...phone, freeBytes: 0 }) && noRoomLeft({ ...phone, freeBytes: GB }) && noRoomLeft({ ...phone, freeBytes: 50 * GB, targetFreeBytes: 100 * MB }) && noRoomLeft({ totalBytes: 16 * GB, freeBytes: 500 * MB }));
      check('storage no longer full, or not known: Try again goes on', !noRoomLeft({ ...phone, freeBytes: GB + 1 }) && !noRoomLeft({ ...phone, freeBytes: -1 }) && !noRoomLeft(null) && !noRoomLeft({ ...phone, freeBytes: 50 * GB, targetFreeBytes: null }));
      {
        const queueSource = read(`${ktDir}videosites/PlaylistQueue.kt`);
        const grants = read(`${ktDir}videosites/signin/SignInGrants.kt`);
        const retry = queueSource.split('private fun retryFailedLocked(')[1].split('private fun saveFailure')[0];
        check('full and done retries reactivate only existing revocable consent', /SignInGrants\.resumeQueue\(c, id\)/.test(retry) && !/q0\.optBoolean\("useAccount"\)/.test(retry) && /"full"/.test(retry));
        check('the grant store parks and resumes existing grants without creating one', /fun parkQueue\(/.test(grants) && /fun resumeQueue\(/.test(grants) && /optBoolean\("active", true\)/.test(grants));
        const bridgeStop = read(`${ktDir}MaglevEngineModule.kt`).split('AsyncFunction("videoQueueStopAccount")')[1].split('AsyncFunction("videoSitesUpdate")')[0];
        check('an account stop arriving after the queue becomes full still removes its grant', /q != null && q\.optString\("kind"\) == "queue"/.test(bridgeStop) && !/optString\("state"\)/.test(bridgeStop) && /SignInGrants\.revokeQueue\(c, id\)/.test(bridgeStop));
      }
      {
        const source = read('app/choose-videos.tsx');
        const start = source.indexOf('  const retry = async () => {', source.indexOf('function QueueView('));
        const end = source.indexOf('\n  if (gone && !queue)', start);
        const code = ts.transpileModule(source.slice(start, end) + '\nretry;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
        for (const [name, space, result, expected] of [
          ['enough space', { ok: true, totalBytes: 128 * GB, freeBytes: 3 * GB }, { ok: true }, 'space,retry,reload'],
          ['still full', { ok: true, totalBytes: 128 * GB, freeBytes: 0 }, { ok: true }, 'space,noRoom'],
          ['space unknown', null, { ok: true }, 'space,retry,reload'],
          ['space check throws', 'throws', { ok: true }, 'space,retry,reload'],
          ['retry refused', { ok: true, totalBytes: 128 * GB, freeBytes: 3 * GB }, { ok: false }, 'space,retry,refused'],
        ]) {
          const calls = [];
          const handler = require('node:vm').runInNewContext(code, {
            queue: { state: 'full', entries: disk, folder: 'folder', title: 'List', pageUrl: 'https://example.com' }, busy: false, stopInFlight: { current: false },
            retryableEntries: PL.retryableEntries, noRoomLeft, id: 'old', haptic() {}, setBusy() {}, setNoRoom: (v) => { if (v) calls.push('noRoom'); },
            setRefused: (v) => { if (v) calls.push('refused'); }, setStopping() {}, reload: { current: () => calls.push('reload') },
            maglevEngine: { getFreeSpace: async (folder) => { calls.push(folder === 'folder' ? 'space' : 'wrong folder'); if (space === 'throws') throw new Error('unavailable'); return space; }, videoQueueRetryFailed: async (id) => { calls.push(id === 'old' ? 'retry' : 'wrong queue'); return result; }, videoQueueStart: async () => { calls.push('new queue'); return { ok: true }; }, videoWorkDismiss: async () => calls.push('dismiss') },
            router: { replace: () => calls.push('replace') }, prefs: {}, defaultPlaylistQuality() {}, retryFailedHere() {},
          });
          await handler();
          check('full retry uses the same queue: ' + name, calls.join(',') === expected, calls);
        }
      }
      check('storage full: Try again starts over with every entry that is not in', PL.retryableEntries(disk, 'full').map((e) => e.id).join() === 'b,c', PL.retryableEntries(disk, 'full'));
    }
    // The notice of a stopped list says why with the same sentences as the list itself.
    {
      const notices = read(`${ktDir}videosites/VideoNotices.kt`), C = (await import('../constants/copy.ts')).signInCopy;
      const stoppedLine = notices.slice(notices.indexOf('    fun stoppedLine('), notices.indexOf('    fun result('));
      const expected = [
        ['maglev_video_notice_sign_in_missing', C.listStoppedNotSignedIn('pinterest.com'), 'pinterest.com'],
        ['maglev_video_notice_rate_limited', C.listStoppedRateLimited('pinterest.com'), 'pinterest.com'],
        ['maglev_video_notice_youtube_rate_limited', C.listStoppedRateLimited('youtube.com')],
        ['maglev_video_notice_private_browsing', C.listStoppedReasons.SIGN_IN_PRIVATE],
        ['maglev_video_notice_import_cookies_again', C.listStoppedReasons.SIGN_IN_FILE_UNREADABLE],
        ['maglev_video_notice_browser_sign_in_unsupported', C.listStoppedReasons.SIGN_IN_BROWSER_UNSUPPORTED],
        ['maglev_video_notice_list_stopped', C.queueListStopped],
        ['maglev_video_notice_list_stopped_reason', C.queueListStoppedLine('Example reason'), 'Example reason'],
      ];
      check('the notice of a stopped list has the words of the list', /val stopped = QueueText\.stoppedLine\(/.test(notices) &&
        expected.every(([key, value, ...args]) => stoppedLine.includes(`R.string.${key}`) && formatAndroid(android[key], ...args) === value));
    }
    const words = (await import('../constants/copy.ts'));
    check('a stopped list: an entry never tried says Waiting', PL.entryResultLabel(limited.entries[2], words.PLAYLIST_COPY.results) === 'Waiting');
    const resumes = /unreachedCount\((q|queue)\)[\s\S]*?unreached > 0 \? workRowCopy\.resume : [^\n]*C\.tryAgainFailed\(/;
    check('a stopped list: the button says Resume on its screen and in Transfers, and counts only what failed otherwise', resumes.test(read('app/choose-videos.tsx')) && resumes.test(read('components/transfers/WorkRows.tsx')));
    const again = read(`${ktDir}videosites/PlaylistQueue.kt`).split('private fun retryFailedLocked(')[1].slice(0, 4000);
    check('a stopped list: Kotlin runs what was never reached whatever stopped it, but leaves a missing account to its own button', /else r == "listStopped" && BatchRules\.restGoesOn\(why, withAccount\)/.test(again)
      && /fun restGoesOn\(why: String, withAccount: Boolean\): Boolean = withAccount \|\| why != "account"/.test(read(`${ktDir}videosites/PlaylistQueue.kt`)));
    // Each row names its own site and says post or song, as every other screen does.
    const row = (code, url, more) => PL.entryResultLabel({ result: 'failed', code, url, ...more }, words.PLAYLIST_COPY.results);
    const pinUrl = 'https://www.pinterest.com/pin/1/';
    check('a row names the site that limits it, not YouTube', row('SITE_RATE_LIMITED', pinUrl, { site: 'pinterest.com' }) === 'pinterest.com is limiting your account or connection for now. Try again later.'
      && row('SITE_RATE_LIMITED', 'https://youtu.be/a', { site: 'youtube.com' }).startsWith('YouTube is limiting') && row('SITE_RATE_LIMITED', 'https://youtu.be/a').startsWith('YouTube is limiting')
      && PL.entryResultLabel({ result: 'failed', code: 'SITE_RATE_LIMITED', url: 'https://www.reddit.com/r/a/comments/1/b/', site: 'reddit.com', kind: 'video' }, words.linkBatchCopy.results, words.linkBatchCopy.failedByKind).startsWith('reddit.com is limiting'));
    check('a row about a post or a song never says video', row('SITE_FAILED', pinUrl) === "Couldn't read this post. Try again." && row('SITE_FAILED', 'https://soundcloud.com/a/b') === "Couldn't read this song. Try again."
      && row('SITE_NEEDS_LOGIN', pinUrl, { site: 'pinterest.com' }) === 'pinterest.com only shows this post to people who are signed in.'
      && row('SITE_SIGN_IN_REFUSED', pinUrl, { site: 'pinterest.com' }).startsWith("Your pinterest.com account can't see this post.")
      && row('SITE_FAILED', 'https://vimeo.com/1') === "Couldn't read this video. Try again.");
    // yt-dlp's own names for the readers of the sites an account belongs to (its extractor list, 2026.8.19; the part before ":").
    const names = JSON.parse(read('scripts/fixtures/video-sites/ytdlp-extractors.json'));
    const table = read(`${ktDir}videosites/signin/SignInSites.kt`).split('val EXTRACTORS')[1].split('const val YOUTUBE')[0];
    const known = Object.fromEntries([...table.matchAll(/"([\w.]+)" to\s+"([^"]+)"/g)].flatMap(([, site, list]) => list.split(', ').map((n) => [n, site])));
    for (const [site, list] of Object.entries(names.sites)) {
      const missing = list.filter((n) => known[n.split(':')[0].toLowerCase()] !== site);
      check(`every yt-dlp reader of ${site} names it`, missing.length === 0, missing);
    }
    check('a reader of another site is never named as one of these', names.others.every((n) => !known[n.split(':')[0].toLowerCase()]));
  }
  // Own names: the edge-case block above already holds the Kotlin queue and the whole screen.
  const chooseScreen = read('app/choose-videos.tsx');
  const queueView = chooseScreen.slice(chooseScreen.indexOf('function QueueView'));
  check('queue retry: the plain retry starts with the queue\'s own quality, folder, sign-in mode and site', /quality: queue\.quality \?\?/.test(queueView) && queueView.includes('queue.folder') && queueView.includes("queue.signIn ?? 'auto'") && queueView.includes('usedSite: queue.usedSite'));
  check('queue retry: the queue screen offers Try these with my account and Stop using my account through the bridge', queueView.includes('videoQueueRetryWithAccount(id)') && queueView.includes('videoQueueStopAccount(id)') && queueView.includes('signInCopy.queueTryWithAccount') && queueView.includes('listStoppedLine(queue)'));
  check('queue retry: the queue list sends quality, signIn and folder', /"quality" to q\.optString\("quality"/.test(read(`${ktDir}videosites/PlaylistQueue.kt`)) && /"folder" to/.test(read(`${ktDir}videosites/PlaylistQueue.kt`)));
  check('queue screen: a failed read is asked again before the list is called gone', /if \(!res\?\.ok\) \{[\s\S]*?READ_RETRIES[\s\S]*?setTimeout/.test(queueView));
  check('launch: /choose-videos waits for the engine like the other launch targets', /ENGINE_FIRST_ROUTE = [^\n]*choose-videos/.test(read('app/_layout.tsx')));
  check('queue screen: with large text on a narrow phone, Try again sits under the video instead of squeezing its title', /canRetryOne && !narrow && styles\.resultRowInline/.test(queueView) && /narrow \? undefined : styles\.resultText/.test(queueView));
  check('picker: a screen reader hears a video\'s length, or that it is unavailable, on its checkbox', /accessibilityLabel=\{[^\n]*item\.unavailable \? C\.unavailable : dur/.test(chooseScreen));

  // ---- the sound ladder: sources, rungs, formats, what each pick saves
  {
  const AL = await import('../utils/audioLadder.ts');
  const fmtA = (id, extra) => ({ format_id: id, url: `https://a.test/${id}`, vcodec: 'none', protocol: 'https', ...extra });
  const srcOf = (formats, duration = 100) => V.buildVideoSiteInfo({ title: 'T', id: 'x', duration, extractor_key: 'Youtube', uploader: 'Chan', formats }).audioSources;
  const ids = (list) => list.map((x) => x.id).join();
  const accepted = srcOf([
    fmtA('o', { ext: 'webm', acodec: 'opus', abr: 160 }), fmtA('a', { ext: 'm4a', acodec: 'mp4a.40.2', abr: 128 }), fmtA('m', { ext: 'mp3', acodec: 'mp3', abr: 192 }),
    fmtA('f', { ext: 'flac', acodec: 'flac', abr: 900 }), fmtA('w', { ext: 'wav', acodec: 'pcm_s16le' }),
    fmtA('v', { ext: 'webm', acodec: 'vorbis', abr: 100 }), fmtA('e', { ext: 'mp4', acodec: 'ec-3', abr: 100 }), fmtA('d-drc', { ext: 'webm', acodec: 'opus', abr: 90 }),
    fmtA('l', { ext: 'm4a', acodec: 'mp4a.40.2', abr: 90, has_drm: true }), fmtA('u', { ext: 'ogg', acodec: 'ac-3', abr: 90 }),
  ]);
  check('sources: opus, aac, mp3, flac and wav are accepted; vorbis, ec-3, -drc, DRM and unknown codecs are not', accepted.map((x) => x.codec).sort().join() === 'aac,flac,mp3,opus,wav' && !accepted.some((x) => /^(v|e|l|u|d-drc)$/.test(x.id)), accepted.map((x) => x.id));
  const oSrc = accepted.find((x) => x.id === 'o');
  check('sources: kbps rounds abr, the extension stays the file\'s own, a size is estimated from the bitrate and the length', oSrc.kbps === 160 && oSrc.ext === 'webm' && oSrc.estBytes === 2000000 && oSrc.sizeExact === false, oSrc);
  check('sources: a stated size is exact', srcOf([fmtA('o', { ext: 'webm', acodec: 'opus', abr: 160, filesize: 123 })])[0].sizeExact === true);

  const SRC = (id, codec, kbps, extra) => ({ id, codec, kbps, ext: codec === 'opus' ? 'webm' : codec === 'aac' ? 'm4a' : codec, estBytes: kbps ? kbps * 1000 : null, sizeExact: false, part: { url: `https://a.test/${id}`, headers: {}, size: null }, ...extra });
  const one = AL.audioLadder([SRC('o', 'opus', 128), SRC('a', 'aac', 128)], 'original');
  check('ladder: Opus 128 and AAC 128 are one rung, Opus first', one.length === 1 && one[0].sources.map((x) => x.id).join() === 'o,a' && !one[0].best && !one[0].smallest, one);
  const yt4 = AL.audioLadder([SRC('o160', 'opus', 160), SRC('a128', 'aac', 128), SRC('o70', 'opus', 70), SRC('o50', 'opus', 50)], 'original');
  check('ladder: 160, 128, 70, 50 are four rungs, Best on top and Smallest at the bottom', yt4.map((r) => r.kbps).join() === '160,128,70,50' && yt4[0].best && !yt4[0].smallest && yt4[3].smallest && !yt4[1].best && !yt4[1].smallest);
  check('ladder: a rung joins a file within 10% (or 8 kbps)', AL.audioLadder([SRC('a', 'aac', 130), SRC('b', 'aac', 120)], 'm4a').length === 1 && AL.audioLadder([SRC('a', 'aac', 130), SRC('b', 'aac', 100)], 'm4a').length === 2);
  check('ladder: the format cuts the sources (opus keeps Opus, m4a keeps AAC, mp3 keeps all)', AL.audioLadder([SRC('o', 'opus', 128), SRC('a', 'aac', 64)], 'opus').length === 1 && AL.audioLadder([SRC('o', 'opus', 128), SRC('a', 'aac', 64)], 'm4a')[0].sources[0].id === 'a' && AL.audioLadder([SRC('o', 'opus', 128), SRC('a', 'aac', 64)], 'mp3').length === 2);
  const withLossless = AL.audioLadder([SRC('f', 'flac', 900), SRC('a', 'aac', 128), SRC('o', 'opus', 64)], 'original');
  check('ladder: lossless is one rung on top', withLossless[0].lossless && withLossless[0].kbps === 900 && withLossless.length === 3 && withLossless[0].best && withLossless[2].smallest);
  check('ladder: no bitrate shares one rung at the end', (() => { const l = AL.audioLadder([SRC('a', 'aac', 128), SRC('b', 'aac', null), SRC('c', 'opus', null)], 'original'); return l.length === 2 && l[1].kbps === null && l[1].sources.length === 2; })());
  check('ladder: a playlist ranks after a plain file in a rung', AL.audioLadder([SRC('s', 'aac', 128, { stream: 'hls' }), SRC('p', 'aac', 128)], 'm4a')[0].sources[0].id === 'p');
  check('ladder: no sources, no rungs', AL.audioLadder([], 'original').length === 0 && AL.pickRung([], 'best') === null);
  check('pickRung: Best, Smallest and caps', AL.pickRung(yt4, 'best').kbps === 160 && AL.pickRung(yt4, 'smallest').kbps === 50 && AL.pickRung(yt4, '160').kbps === 160 && AL.pickRung(yt4, '128').kbps === 128 && AL.pickRung(yt4, '96').kbps === 70 && AL.pickRung(yt4, '64').kbps === 50);
  check('pickRung: a cap under every rung takes the last one; a cap never takes lossless', AL.pickRung(yt4, '64').kbps === 50 && AL.pickRung(AL.audioLadder([SRC('f', 'flac', 900), SRC('a', 'aac', 128)], 'original'), '160').kbps === 128 && AL.pickRung(AL.audioLadder([SRC('a', 'aac', 300)], 'm4a'), '64').kbps === 300);

  check('formatsOffered: nothing with no sources; Best quality, Original and MP3 always, Opus and M4A when the codec is there', AL.formatsOffered([]).length === 0 && AL.formatsOffered([SRC('o', 'opus', 1)]).join() === 'best,original,opus,mp3' && AL.formatsOffered([SRC('a', 'aac', 1)]).join() === 'best,original,m4a,mp3' && AL.formatsOffered([SRC('o', 'opus', 1), SRC('a', 'aac', 1)]).join() === 'best,original,opus,m4a,mp3');
  check('effectiveFormat: Opus falls to M4A, else Original; M4A falls to MP3; no sources keeps M4A (or MP3)', AL.effectiveFormat('opus', [SRC('a', 'aac', 1)]) === 'm4a' && AL.effectiveFormat('opus', [SRC('m', 'mp3', 1)]) === 'original' && AL.effectiveFormat('m4a', [SRC('o', 'opus', 1)]) === 'mp3' && AL.effectiveFormat('opus', [SRC('o', 'opus', 1)]) === 'opus' && AL.effectiveFormat('opus', []) === 'm4a' && AL.effectiveFormat('mp3', []) === 'mp3' && AL.effectiveFormat('original', []) === 'm4a');
  check('fallbackNote: names the pair, nothing when the setting is used', AL.fallbackNote('opus', 'm4a') === 'No Opus sound here, so M4A is picked.' && AL.fallbackNote('opus', 'original') === 'No Opus sound here, so Original is picked.' && AL.fallbackNote('m4a', 'mp3') === 'No M4A sound here, so MP3 is picked.' && AL.fallbackNote('opus', 'opus') === null && AL.fallbackNote('mp3', 'mp3') === null);

  const o160 = SRC('o', 'opus', 160);
  const a128 = SRC('a', 'aac', 128);
  const sv = (src, f, m = 'variable') => JSON.stringify(AL.audioSaveOf(src, f, m));
  check('audioSaveOf: Original keeps the file\'s extension, a playlist becomes an extract', AL.audioSaveOf(o160, 'original', 'variable').ext === 'webm' && !AL.audioSaveOf(o160, 'original', 'variable').audioFormat && AL.audioSaveOf(SRC('s', 'aac', 128, { stream: 'hls' }), 'original', 'variable').extractAudio === true && AL.audioSaveOf(SRC('s', 'aac', 128, { stream: 'hls' }), 'original', 'variable').ext === 'm4a');
  check('audioSaveOf: M4A is a plain download that gets its tags, or an extract for a playlist', sv(a128, 'm4a') === '{"ext":"m4a","extractAudio":false,"audioFormat":"m4a","mp3Bitrate":null}' && AL.audioSaveOf(SRC('s', 'aac', 128, { stream: 'dash' }), 'm4a', 'variable').extractAudio === true && AL.audioSaveOf(SRC('s', 'aac', 128, { stream: 'dash' }), 'm4a', 'variable').audioFormat === 'm4a');
  check('audioSaveOf: Opus asks for the Opus rewrap, MP3 for the conversion with its bitrate (0 is variable)', sv(o160, 'opus') === '{"ext":"opus","extractAudio":false,"audioFormat":"opus","mp3Bitrate":null}' && AL.audioSaveOf(o160, 'mp3', 'variable').mp3Bitrate === 0 && AL.audioSaveOf(a128, 'mp3', '320').mp3Bitrate === 320 && AL.audioSaveOf(a128, 'mp3', '96').audioFormat === 'mp3' && AL.mp3Kbps('variable') === 0 && AL.mp3Kbps('192') === 192);

  const withSize = (src, bytes, exact) => ({ ...src, estBytes: bytes, sizeExact: exact });
  const r1 = (src) => AL.audioLadder([src], 'original')[0];
  check('rungLabel: kbps, size (exact plain, estimate "~")', AL.rungLabel(r1(withSize(o160, 4300000, true)), 'original', 'variable', 100) === 'Opus · 160 kbps · 4.1 MB' && AL.rungLabel(r1(withSize(o160, 4300000, false)), 'original', 'variable', 100) === 'Opus · 160 kbps · ~4.1 MB');
  check('rungLabel: Best and Smallest only on two or more rungs', AL.rungLabel(yt4[0], 'original', 'variable', 100).includes('160 kbps · Best · ') && AL.rungLabel(yt4[3], 'original', 'variable', 100).includes('50 kbps · Smallest · ') && !/Best|Smallest/.test(AL.rungLabel(yt4[1], 'original', 'variable', 100)) && !/Best|Smallest/.test(AL.rungLabel(one[0], 'original', 'variable', 100)));
  check('rungLabel: lossless, no bitrate and an unknown size', AL.rungLabel(AL.audioLadder([withSize(SRC('f', 'flac', null), 32505856, true)], 'original')[0], 'original', 'variable', 100) === 'Lossless (FLAC) · 31.0 MB' && AL.rungLabel(AL.audioLadder([withSize(SRC('w', 'wav', null), 1, true)], 'original')[0], 'original', 'variable', 100).startsWith('Lossless (WAV)') && AL.rungLabel(r1(withSize(SRC('a', 'aac', null), 3145728, true)), 'original', 'variable', null) === 'AAC · 3.0 MB' && AL.rungLabel(r1(withSize(o160, null, false)), 'original', 'variable', null) === 'Opus · 160 kbps · —');
  check('rungEstimate: an MP3 is always an estimate: constant bitrate times length, variable at most 190 or the source', JSON.stringify(AL.rungEstimate(r1(o160), 'mp3', '192', 100)) === '{"bytes":2400000,"exact":false}' && AL.rungEstimate(r1(o160), 'mp3', 'variable', 100).bytes === 2000000 && AL.rungEstimate(r1(SRC('h', 'aac', 320)), 'mp3', 'variable', 100).bytes === 2375000 && AL.rungEstimate(r1(o160), 'mp3', '192', null).bytes === null);
  // A rung with no source (the sound taken out of a combined video has no ladder) must size an MP3, never throw.
  const bare = (kbps = null) => ({ kbps, lossless: false, sources: [], best: true, smallest: true });
  let bareOk = true;
  try {
    bareOk = AL.rungEstimate(bare(), 'mp3', 'variable', 100).bytes === 2375000 && AL.rungEstimate(bare(96), 'mp3', 'variable', 100).bytes === 1200000 && AL.rungEstimate(bare(), 'mp3', '192', 100).bytes === 2400000 && AL.rungEstimate(bare(), 'mp3', 'variable', null).bytes === null && AL.rungEstimate(bare(), 'm4a', 'variable', 100).bytes === null && AL.rungEstimate(bare(), 'm4a', 'variable', 100).exact === false && AL.sourceFor(bare()) === undefined && AL.rungLabel(bare(), 'mp3', 'variable', 100).includes('Audio');
  } catch (e) { bareOk = false; }
  check('rungEstimate: a rung with no source sizes an MP3 (variable at most 190 or its own kbps, fixed as chosen) and gives no size for other formats', bareOk);
  let xOk = false;
  try {
    // The Download options path for X: no sound-only sources, so the MP3 is sized from a rung built without any.
    const xi = V.buildVideoSiteInfo(fixture('x'));
    const dur = xi.durationSec ?? 100;
    xOk = xi.audioSources.length === 0 && ['variable', '128', '320'].every((m) => { const b = AL.rungEstimate(bare(), 'mp3', m, dur).bytes; return b === null || Number.isFinite(b); });
  } catch (e) { xOk = false; }
  check('the X fixture with MP3 Variable gives a number or null without throwing', xOk);
  check('mp3AboveSource: the source kbps when a fixed bitrate is higher, else null', AL.mp3AboveSource(r1(o160), '320') === 160 && AL.mp3AboveSource(r1(o160), '128') === null && AL.mp3AboveSource(r1(o160), 'variable') === null && AL.mp3AboveSource(AL.audioLadder([SRC('f', 'flac', 900)], 'original')[0], '320') === null && AL.mp3AboveSource(r1(SRC('n', 'aac', null)), '320') === null);
  check('notes: the Opus note is plain English', AL.OPUS_NOTE === "Some car stereos and older players can't play Opus." && AL.mp3AboveSourceNote(160) === 'Higher than the source (160 kbps): bigger, not better');

  // A YouTube-like read: Opus and AAC at several rates, a -drc copy, surround, and two languages; nothing else changes.
  const ytLike = fixture('youtube');
  const ytSrc = yt.audioSources;
  check('youtube sources: the opus and aac files, never the -drc copies', ytSrc.map((x) => x.id).sort().join() === '139,140,249,250,251', ytSrc.map((x) => x.id));
  check('youtube sources: kbps and extension per file', ytSrc.find((x) => x.id === '251').kbps === 129 && ytSrc.find((x) => x.id === '251').ext === 'webm' && ytSrc.find((x) => x.id === '251').sizeExact === true && ytSrc.find((x) => x.id === '140').codec === 'aac');
  const ytLadder = AL.audioLadder(ytSrc, 'original');
  check('youtube ladder: Opus 129 and AAC 129 are one row, Opus first', ytLadder[0].kbps === 129 && ytLadder[0].sources.map((x) => x.id).join() === '251,140', ytLadder.map((r) => [r.kbps, ids(r.sources)]));
  check('youtube ladder: M4A keeps only AAC, Opus only Opus', AL.audioLadder(ytSrc, 'm4a').every((r) => r.sources.every((x) => x.codec === 'aac')) && AL.audioLadder(ytSrc, 'opus').every((r) => r.sources.every((x) => x.codec === 'opus')));
  const ytPlan = AL.pickRung(AL.audioLadder(ytSrc, 'opus'), 'best');
  const ytOpt = AL.audioOptionFor(yt, AL.sourceFor(ytPlan), AL.audioSaveOf(AL.sourceFor(ytPlan), 'opus', 'variable'), 'x');
  check('youtube: the Opus pick is an Audio only row on the .webm file, saved as .opus', ytOpt.audioOnly && ytOpt.ext === 'opus' && ytOpt.estBytes === 10202210 && ytOpt.sizeExact === true && !ytOpt.stream && ytOpt.audio === null, ytOpt);
  // Best quality: the top rung of every codec, saved in its natural form.
  const bestOf = (sources, quality = 'best') => { const rung = AL.pickRung(AL.audioLadder(sources, 'best'), quality); const src = AL.sourceFor(rung); return { rung, src, save: AL.audioSaveOf(src, 'best', 'variable') }; };
  const ytBest = bestOf(ytSrc);
  check('best quality, YouTube: the top rung takes Opus 251 over the AAC at the same rate, saved as an .opus through the rewrap', ytBest.src.id === '251' && ytBest.save.ext === 'opus' && ytBest.save.audioFormat === 'opus' && ytBest.save.extractAudio === false, ytBest.save);
  check('best quality: a cap still applies (Up to 96 takes the 70 kbps Opus as .opus), and the AAC-only ladder below Opus stays AAC', bestOf(ytSrc, '96').src.codec === 'opus' && bestOf(ytSrc, '96').rung.kbps < 96 && bestOf(ytSrc.filter((x) => x.codec === 'aac')).save.ext === 'm4a');
  const aacOnly = srcOf([fmtA('a1', { ext: 'm4a', acodec: 'mp4a.40.2', abr: 128 }), fmtA('a2', { ext: 'm4a', acodec: 'mp4a.40.5', abr: 48 })]);
  const aacBest = bestOf(aacOnly);
  check('best quality, an AAC-only site: the top AAC as an .m4a, a plain download that only gets its tags', aacBest.src.id === 'a1' && aacBest.save.ext === 'm4a' && aacBest.save.audioFormat === 'm4a' && !aacBest.save.extractAudio, aacBest.save);
  check('best quality, an AAC playlist: copied out as a tagged .m4a', JSON.stringify(AL.audioSaveOf(SRC('s', 'aac', 160, { stream: 'hls' }), 'best', 'variable')) === '{"ext":"m4a","extractAudio":true,"audioFormat":"m4a","mp3Bitrate":null}');
  check('Original on an AAC file stays the site\'s file, untagged', !AL.audioSaveOf(a128, 'original', 'variable').audioFormat);
  const song = V.buildVideoSiteInfo({ title: 'Leja Re', id: 'x', extractor_key: 'JioSaavnSong', album: 'Leja Re', artists: ['Sandesh Shandilya', 'Dhvani Bhanushali', 'Sandesh Shandilya'], track_number: 3, formats: [] });
  check('song tags: the artists joined once each, the album and the track number', song.artist === 'Sandesh Shandilya, Dhvani Bhanushali' && song.album === 'Leja Re' && song.trackNumber === 3, song);
  const plainVideo = V.buildVideoSiteInfo({ title: 'T', id: 'x', extractor_key: 'Youtube', uploader: 'Chan', artist: '  ', track_number: 0, formats: [] });
  check('song tags: none on a plain video (the uploader stays the artist the app falls back to)', plainVideo.artist === null && plainVideo.album === null && plainVideo.trackNumber === null && plainVideo.uploader === 'Chan');
  const flacSite = srcOf([fmtA('f', { ext: 'flac', acodec: 'flac', abr: 900 }), fmtA('a', { ext: 'm4a', acodec: 'mp4a.40.2', abr: 128 })]);
  const flacBest = bestOf(flacSite);
  check('best quality, a FLAC site: the FLAC is kept as it is, with no conversion', flacBest.rung.lossless && flacBest.save.ext === 'flac' && !flacBest.save.audioFormat && !flacBest.save.extractAudio, flacBest.save);
  check('best quality: lossless only when the quality is Best (a cap takes the AAC), and an MP3 or WAV source is kept as it is', bestOf(flacSite, '160').src.codec === 'aac' && bestOf(flacSite, '128').save.ext === 'm4a' && AL.audioSaveOf(SRC('m', 'mp3', 192), 'best', 'variable').ext === 'mp3' && !AL.audioSaveOf(SRC('m', 'mp3', 192), 'best', 'variable').audioFormat && AL.audioSaveOf(SRC('w', 'wav', null), 'best', 'variable').ext === 'wav');
  check('best quality: always offered, and is itself with sources; with none the Audio only row is M4A', AL.effectiveFormat('best', ytSrc) === 'best' && AL.effectiveFormat('best', []) === 'm4a' && AL.formatsOffered(ytSrc)[0] === 'best' && AL.resolvedFormat(ytBest.src, 'best') === 'opus' && AL.resolvedFormat(aacBest.src, 'best') === 'm4a' && AL.resolvedFormat(flacBest.src, 'best') === 'original' && AL.resolvedFormat(ytBest.src, 'mp3') === 'mp3');
  const PB = await import('../utils/prefs/browser.ts');
  check('share setting: the card by default and for a backup without it; Download right away stays; an unknown value reads as the card',
    PB.defaultBrowserPrefs().shareAction === 'card' && PB.normalizeBrowserPrefs({}).shareAction === 'card' &&
      PB.normalizeBrowserPrefs({ shareAction: 'download' }).shareAction === 'download' && PB.normalizeBrowserPrefs({ shareAction: 'now' }).shareAction === 'card');
  {
    const ctx = read('context/SettingsContext.tsx');
    const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
    const prefsKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickSharePrefs.kt');
    check('share setting reaches Kotlin: the push, the bridge and QuickSharePrefs (share_action, card unless download)',
      /shareAction: p\.shareAction/.test(ctx) && /shareAction: audio\.shareAction === 'download' \? 'download' : 'card'/.test(bridge) &&
        /KEY_SHARE_ACTION = "share_action"/.test(prefsKt) && /rules\["shareAction"\][\s\S]{0,80}SHARE_ACTIONS/.test(prefsKt) && /getString\(KEY_SHARE_ACTION, "card"\) == "download"/.test(prefsKt));
    const page = read('app/settings/video-sites.tsx');
    const shareLabel = page.indexOf('label={videoSitesCopy.shareAction.label}');
    const saveAsLabel = page.indexOf('label={settingsBCopy.videoSites.saveAs}');
    check('share setting is the first card on Video sites, and asks for notifications when Download right away is picked',
      shareLabel > 0 && shareLabel < saveAsLabel && settingsBCopy.videoSites.saveAs === 'Save as' &&
      /if \(shareAction === 'download'[^\n]+\{[\s\S]*?await maglevEngine\.requestNotifications\(\)/.test(page));
    {
      const VS = V;
      const C = (await import('../constants/copy.ts')).videoSitesCopy.shareAction;
      check('share caption names why the card still opens', VS.shareActionCaption('card', true, false) === C.captionCard && VS.shareActionCaption('download', false, true) === C.captionDownload &&
        VS.shareActionCaption('download', true, true) === C.captionAsk && VS.shareActionCaption('download', true, false) === C.captionNoNotifications);
    }
    {
      const jobs = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoJobs.kt');
      const perms = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/permissions/PermissionHelper.kt');
      check('a Cancel between the saved read and its reservation stops the read: the job check and the reserve are one step under the lock',
        /synchronized\(VideoWork\.lock\) \{\s*val here = VideoWork\.load\(c, id\) != null\s*if \(here\) VideoSites\.reserve\(holder\)/.test(jobs));
      check('a failure is posted under the lock Cancel deletes under, so a cancelled job gets no alert back',
        /VideoWork\.save\(c, j\)\s*notify\(c, j, code, extra\)/.test(jobs) && /VideoWork\.save\(c, fresh\)\s*\/\/[^\n]*\n\s*notify\(c, fresh, ended, null\)/.test(jobs));
      check('the duplicate check tells sound from video by the saved kind, not the extension (an original .webm sound is not a video)',
        /download\["sound"\] as\? Boolean \?: \(ext in AUDIO_EXTS\)/.test(jobs) && /if \(o\.audioOnly \|\| o\.extractAudio\) opts\["sound"\] = true/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSiteInfo.kt')));
      const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
      const gate = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/service/NoticeGate.kt');
      check('Video sites settings counts a blocked Needs you channel as notifications off and opens that channel (or the app page while all are off)',
        /"videoAlerts" to/.test(perms) && /videoAlerts === 'denied'/.test(page) && /openNotificationSettings\('problems'\)/.test(page) &&
          /areNotificationsEnabled\(\)\) Notifications\.openAppSettings\(c\)\s*else Notifications\.openChannelSettings\(c, Notifications\.CH_NEEDS_YOU\)/.test(mod));
      check('a block on the old Problems channel is not kept as a switch nobody can reach: it only queues the one-time note',
        !/problemsMuted|problems_muted/.test(gate) && /KEY_MOVED_NOTE, true/.test(gate));
    }
    check('settings search finds the share setting', /"video-sites-share-action",\s*"When you share a link"/.test(read('utils/settingsIndex.ts')));
  }
  check('audio format setting: the default is Best quality; a saved M4A, Opus, Original or MP3 stays; an unknown value reads as Best quality', PB.defaultBrowserPrefs().audioFormat === 'best' && PB.normalizeBrowserPrefs({}).audioFormat === 'best' && ['m4a', 'opus', 'original', 'mp3', 'best'].every((f) => PB.normalizeBrowserPrefs({ audioFormat: f }).audioFormat === f) && PB.normalizeBrowserPrefs({ audioFormat: 'wma' }).audioFormat === 'best');
  const qsp = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickSharePrefs.kt');
  const alk = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/AudioLadder.kt');
  check('kotlin: Best quality is the default and a saved m4a still reads, and it resolves like the screen (Opus to opus, AAC to m4a, the rest original)', /DEFAULT_AUDIO_FORMAT = "best"/.test(qsp) && /AUDIO_FORMATS = setOf\("best", "original", "opus", "m4a", "mp3"\)/.test(qsp) && /fun resolvedFormat/.test(alk) && /"opus" -> "opus"\s+"aac" -> "m4a"\s+else -> "original"/.test(alk) && /add\("best"\)/.test(alk) && /audioFormat\?: 'best' \| 'original' \| 'opus' \| 'm4a' \| 'mp3'/.test(read('modules/maglev-engine/src/MaglevEngine.types.ts')));
  check('video rows and tiers are unchanged by the sources', yt.options.length === 9 && aud.id === 'audio-140' && aud.ext === 'm4a' && yt.audioOptions.map((t) => t.tier).join() === 'small,normal');

  // A track that only exists as Opus still has sources; dubs choose by the same track rules as the video rows.
  const dub = (id, lang, rank, codec, abr, ext = codec === 'opus' ? 'webm' : 'm4a') => fmtA(id, { ext, acodec: codec === 'opus' ? 'opus' : 'mp4a.40.2', abr, language: lang, language_preference: rank });
  const dubbed = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [
    dub('en-a', 'en', 10, 'aac', 128), dub('en-o', 'en', 10, 'opus', 130), dub('de-a', 'de', -1, 'aac', 128), dub('de-o', 'de', -1, 'opus', 130),
  ] });
  check('dubbed: sources are the original language\'s files, in both codecs', ids(dubbed.audioSources.slice().sort((a, b) => a.id.localeCompare(b.id))) === 'en-a,en-o' && dubbed.trackKey === 'en');
  const picked = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [
    dub('en-a', 'en', 10, 'aac', 128), dub('en-o', 'en', 10, 'opus', 130), dub('de-a', 'de', -1, 'aac', 128), dub('de-o', 'de', -1, 'opus', 130),
  ] }, { track: 'de' });
  check('dubbed: a language picked by hand gives that language\'s files', ids(picked.audioSources.slice().sort((a, b) => a.id.localeCompare(b.id))) === 'de-a,de-o');
  const opusOnly = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [
    dub('en-o', 'en', 10, 'opus', 130), dub('de-o', 'de', -1, 'opus', 128), dub('de-a', 'de', -1, 'aac', 128),
  ] });
  check('when the original is only Opus the sources follow the video rows\' track (the AAC one), not a track the rows can\'t use', ids(opusOnly.audioSources.slice().sort((a, b) => a.id.localeCompare(b.id))) === 'de-a,de-o' && opusOnly.trackKey === 'de');
  const opusOriginal = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [dub('en-o', 'en', 10, 'opus', 130), dub('de-o', 'de', -1, 'opus', 128)] });
  check('a ranked read with no AAC at all: the original track\'s Opus is found', ids(opusOriginal.audioSources) === 'en-o' && opusOriginal.trackKey === null);
  const noAac = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [fmtA('o', { ext: 'webm', acodec: 'opus', abr: 130 }), fmtA('o2', { ext: 'webm', acodec: 'opus', abr: 60 })] });
  check('opus only, no AAC at all: sources exist, trackKey is null, no Audio only row from the old rule', noAac.audioSources.length === 2 && noAac.trackKey === null && !noAac.options.some((o) => o.audioOnly));
  const audioModes = DO.modeChoices(noAac.options, 0, 0, noAac.audioSources.length);
  check('Opus-only pages open in Audio with Opus and MP3 available',
    DO.activeModeOf('video', audioModes) === 'audio' && DO.modeOptions(audioModes).join() === 'audio' &&
    AL.formatsOffered(noAac.audioSources).join() === 'best,original,opus,mp3');
  const grouped = AL.audioLadder([SRC('aac', 'aac', 130), SRC('opus', 'opus', 124)], 'best')[0];
  check('nearby rates: use the selected source for the codec, rate and MP3 warning',
    AL.rungLabel(grouped, 'best', 'variable', 60).startsWith('Opus · 124 kbps') && AL.mp3AboveSource(grouped, '128') === 124);
  const surround = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [
    fmtA('st', { ext: 'm4a', acodec: 'mp4a.40.2', abr: 128, audio_channels: 2 }), fmtA('51', { ext: 'm4a', acodec: 'mp4a.40.2', abr: 384, audio_channels: 6 }),
  ] });
  check('stereo is preferred in the sources too', ids(surround.audioSources) === 'st');

  // A site that only streams keeps its AAC playlist; plain sound files hide the playlists; an X video has none.
  const sc2 = V.buildVideoSiteInfo(fixture('soundcloud'));
  check('stream-only site: sources are the plain files when there are any (SoundCloud\'s MP3), never the playlists next to them', sc2.audioSources.length === 1 && sc2.audioSources[0].codec === 'mp3' && !sc2.audioSources[0].stream);
  const hlsOnly = V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Soundcloud', formats: [fmtA('h', { url: 'https://a.test/h.m3u8', protocol: 'm3u8_native', ext: 'm4a', acodec: 'mp4a.40.2', abr: 160 })] });
  check('stream-only site: with no plain sound file the AAC playlist is the source, marked as a stream', hlsOnly.audioSources.length === 1 && hlsOnly.audioSources[0].stream === 'hls' && hlsOnly.audioSources[0].ext === 'm4a');
  check('extract-only sites (X, Instagram) have no sources, so they keep the extract row', V.buildVideoSiteInfo(fixture('x')).audioSources.length === 0 && V.buildVideoSiteInfo(fixture('instagram')).audioSources.length === 0);

  // The refresh finds the row for a download saved from the ladder.
  const RR = await import('../utils/videoSiteRefresh.ts');
  const opusName = RR.pickSameOption(yt, 'T.opus');
  check('refresh: an .opus name picks the Opus source', opusName && opusName.ext === 'opus' && opusName.estBytes === 10202210, opusName);
  check('refresh: a .webm name picks the Opus file as it is; a .m4a name still picks the AAC row', RR.pickSameOption(yt, 'T.webm').ext === 'webm' && RR.pickSameOption(yt, 'T.m4a').id === 'audio-140' && RR.pickSameOption(yt, 'T.mp3')?.ext === 'mp3');
  check('refresh: the size picks between sources of one codec', RR.pickSameOption(yt, 'T.opus', 5186043).estBytes === 5186043 && RR.pickSameOption(yt, 'T.m4a', 3871021).estBytes === 3871021);
  check('refresh: flac and wav names pick their source, and an extension no source fits falls back to the old row', RR.pickSameOption(V.buildVideoSiteInfo({ title: 'T', id: 'x', duration: 100, extractor_key: 'Youtube', formats: [fmtA('f', { ext: 'flac', acodec: 'flac', abr: 900 })] }), 'T.flac').ext === 'flac' && RR.pickSameOption(sc2, 'T.opus')?.id === 'audio-hls_aac_160k');

  }
  // ---- MP3 progress covers the whole conversion; Download options waits for its re-check
  const DCP = await import('../utils/downloadCopy.ts');
  const mp3Row = (muxProgress) => ({ id: 'a', name: 'S.mp3', state: 'verifying', audioConvert: { format: 'mp3', kbps: 0, title: '', artist: '', coverPath: '' }, muxProgress, size: 4100000, downloaded: 4100000, downBps: 0, eta: -1, folder: '/x' });
  const mp3Lead = (m) => DCP.downloadStatus(mp3Row(m), null, undefined, {}).lead;
  check('mp3 row: says Making MP3 before the conversion has reported, with no number', mp3Lead(null) === 'Making MP3…' && mp3Lead(-1) === 'Making MP3…' && DCP.audioConvertFraction(mp3Row(null)) === null);
  check('mp3 row: a percent shows all the way through, including the copy at 900 to 990', DCP.audioConvertFraction(mp3Row(500)) === 0.5 && DCP.audioConvertFraction(mp3Row(950)) === 0.95 && mp3Lead(990) === 'Making MP3…' && DCP.downloadStatus(mp3Row(995), null, undefined, {}).pct === '99%');
  check('mp3 row: only 1000 (file in place) says Finishing, and a plain join still does', mp3Lead(1000) === 'Finishing' && DCP.downloadStatus({ ...mp3Row(null), audioConvert: null }, null, undefined, {}).lead === 'Finishing');
  const opusRow = (muxProgress) => ({ ...mp3Row(muxProgress), name: 'S.opus', audioConvert: { format: 'opus', kbps: 0, title: '', artist: '', coverPath: '' } });
  const opusLead = (p) => DCP.downloadStatus(opusRow(p), null, undefined, {}).lead;
  check('opus row: says Making the Opus file, never Making MP3, through the copy and until the file is in place', opusLead(null) === 'Making the Opus file…' && opusLead(500) === 'Making the Opus file…' && opusLead(990) === 'Making the Opus file…' && opusLead(1000) === 'Finishing' && DCP.audioConvertFraction(opusRow(950)) === 0.95);
  check('opus route: the copy out of app storage reports its share (the MP3 route\'s own copy), after a rewrap that stops at the decode cap', /Mp3Route\.copyDurably\(work, tmp, isCancelled, onProgress\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/OpusRoute.kt')) && /PERMILLE_CAP = Mp3Converter\.DECODE_PERMILLE_CAP/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/OpusRoute.kt')));
  const convKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/Mp3Converter.kt');
  const routeKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/Mp3Route.kt');
  check('kotlin: decode fills 0 to 900 and the copy out of app storage reports the rest, one chunk at a time', convKt.includes('const val DECODE_PERMILLE_CAP = 900') && /copyDurably\(work, tmp, isCancelled, onProgress\)/.test(routeKt) && routeKt.includes('SYNC_PERMILLE') && routeKt.includes('onProgress(1000)'));
  check('rust: an event that leaves a download in Verifying keeps its conversion percent', /if before != State::Verifying \{\s*rec\.mux_progress = None;/.test(readRustModule('native/maglev-core/src/http_dl/driver.rs')));
  check('download options: a tap during the re-check waits and then starts, and the old two-tap banner is gone', /refreshingRef\.current\) \{[^}]*startAfterReadRef\.current = true/.test(optsScreen) && optsScreen.includes('startAfterReadRef') && !optsScreen.includes("'updated'") && !/refresh === 'checking';\s*return/.test(optsScreen));
  check('download options: the stale timer and a quiet re-check never start under a running add', /!refreshingRef\.current && !addingRef\.current\) void startRead/.test(optsScreen) && /quiet && addingRef\.current\) return/.test(optsScreen));
  check('add a link: Try again with my account skips probeUrl and forwards fresh + signIn on pageGuess',
    /isVideoLink\(input\)\s*\|\|\s*signIn === 'on'/.test(addScreen) && /if \(pageGuess\) \{\s+read \?\?= await readSite\(input, mine, true, fresh, signIn, privateLink\);/.test(addScreen));
  check('site rate-limit copy names Instagram instead of YouTube when site is instagram.com',
    V.videoSiteErrorMessage('SITE_RATE_LIMITED', { site: 'instagram.com' }) === 'instagram.com is limiting your account or connection for now. Try again later.'
      && V.videoSiteErrorMessage('SITE_RATE_LIMITED', { site: 'youtube.com' }).startsWith('YouTube is limiting')
      && CP.signInCopy.listStoppedRateLimited('instagram.com') === 'instagram.com is limiting your account or connection for now.'
      && CP.signInCopy.listStoppedRateLimited('youtube.com').startsWith('YouTube is limiting'));

  // ---- One plain address (podcasts, voice notes, short clips) and sound files no one marked as sound. The same fixtures run in Kotlin.
  const rowLine = (o) => `${o.id} ${o.ext} ${o.audioOnly ? 'sound' : o.stream ?? `${o.height}p`}`;
  const soundLine = (s) => `${s.id} ${s.codec} ${s.ext}`;
  for (const [set, name] of [['one-address', 'one address'], ['unmarked-sound', 'unmarked sound']]) {
    for (const [site, c] of Object.entries(fixture(set))) {
      const info = V.buildVideoSiteInfo(c.read);
      check(`${name}: ${site} gives its rows`, info.options.map(rowLine).join() === c.options.join(), info.options.map(rowLine));
      check(`${name}: ${site} gives its sounds`, info.audioSources.map(soundLine).join() === c.sounds.join(), info.audioSources.map(soundLine));
    }
  }
  const AL = await import('../utils/audioLadder.ts');
  const podcast = V.buildVideoSiteInfo(fixture('one-address').iheart.read);
  check('one address: an episode follows the Audio settings (kept as it is, or made an MP3)', JSON.stringify(AL.audioSaveOf(podcast.audioSources[0], 'best', 'variable')) === '{"ext":"mp3","extractAudio":false,"audioFormat":null,"mp3Bitrate":null}' && AL.audioSaveOf(podcast.audioSources[0], 'mp3', '128').mp3Bitrate === 128);
  const wavSite = V.buildVideoSiteInfo(fixture('one-address').hypergryph.read);
  check('one address: a fresh link finds the same file again by its name', R.pickSameOption(podcast, 'Part One.mp3')?.video.url === podcast.audioSources[0].part.url && R.pickSameOption(wavSite, 'Flame Shadow.wav')?.ext === 'wav' && R.pickSameOption(V.buildVideoSiteInfo(fixture('one-address').tmz.read), 'No Charges 315p.mp4')?.id === '0');
  const plainHttp = JSON.parse(JSON.stringify(fixture('one-address').iheart.read));
  Object.assign(plainHttp.formats[0], { url: plainHttp.formats[0].url.replace('https:', 'http:'), protocol: 'http' });
  const mp3List = JSON.parse(JSON.stringify(fixture('one-address').iheart.read));
  Object.assign(mp3List.formats[0], { url: 'https://s.test/a.m3u8', protocol: 'm3u8_native' });
  check('one address: http only stays refused, and an unmarked playlist of sound is judged as before', V.buildVideoSiteInfo(plainHttp).options.length === 0 && V.buildVideoSiteInfo(mp3List).options.map(rowLine).join() === '0 mp4 hls');
  check('kotlin: one address becomes a list of one before anything asks for the formats', /val list = formatsOf\(src\)/.test(kt) && !/optJSONArray\("formats"\)/.test(kt.slice(kt.indexOf('fun requestedVideoMissing'), kt.indexOf('private const val MAX_IMAGES'))));

  await require('./test-video-sites-sound-refresh')();
  for (const script of ['test-private-video-handoff.js', 'test-options-sound-refresh.js', 'test-video-format-regressions.js']) {
    const result = spawnSync(process.execPath, [path.join(__dirname, script)], { cwd: ROOT, stdio: 'inherit' });
    check(script, result.status === 0, result.error?.message ?? result.signal ?? result.status);
  }

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nvideo sites: all checks passed');
})();
