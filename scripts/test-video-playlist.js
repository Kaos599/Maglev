#!/usr/bin/env node
// YouTube playlist support: URL matching, playlist parsing, per-video quality matching, and native/UI wiring.
// Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  }
}

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

(async () => {
  const P = await import('../utils/videoPlaylist.ts');
  const V = await import('../utils/videoSites.ts');

  console.log('playlist url detection');
  check(
    'accepts dedicated YouTube playlist URLs and rejects watch/mix/non-YouTube URLs',
    P.isYouTubePlaylistUrl('https://www.youtube.com/playlist?list=PL12345')
      && P.isYouTubePlaylistUrl('https://m.youtube.com/playlist?list=PLabc_123')
      && !P.isYouTubePlaylistUrl('https://www.youtube.com/playlist?list=RDMMabc')
      && !P.isYouTubePlaylistUrl('https://www.youtube.com/watch?v=abc&list=PL12345')
      && !P.isYouTubePlaylistUrl('https://vimeo.com/playlist?list=PL12345'),
  );
  check(
    'extractYouTubePlaylistUrl converts watch+list and skips auto-mixes',
    P.extractYouTubePlaylistUrl('https://www.youtube.com/watch?v=abc&list=PLxyz987') === 'https://www.youtube.com/playlist?list=PLxyz987'
      && P.extractYouTubePlaylistUrl('https://youtube.com/playlist?list=PLxyz987') === 'https://www.youtube.com/playlist?list=PLxyz987'
      && P.extractYouTubePlaylistUrl('https://www.youtube.com/watch?v=abc&list=RDxyz987') === null
      && P.extractYouTubePlaylistUrl('https://www.youtube.com/watch?v=abc') === null,
  );

  console.log('playlist parsing and quality picking');
  const info = P.buildVideoPlaylistInfo({
    id: 'PLabc',
    title: 'MixTape: Best / 2026?',
    webpage_url: 'https://www.youtube.com/playlist?list=PLabc',
    truncated: true,
    entries: [
      { id: 'v1', title: 'First Track', url: 'https://www.youtube.com/watch?v=v1', duration: 185 },
      { id: 'v1', title: 'Duplicate URL', url: 'https://www.youtube.com/watch?v=v1', duration: 185 },
      { id: 'v2', title: '', url: 'https://www.youtube.com/watch?v=v2', duration: null },
      { id: 'bad', title: 'Relative', url: 'v3', duration: 10 },
    ],
  });
  check(
    'buildVideoPlaylistInfo cleans title, deduplicates URLs, drops invalid entries, preserves truncated flag',
    info.title === 'MixTape Best 2026'
      && info.truncated === true
      && info.entries.length === 2
      && info.entries[0].title === 'First Track'
      && info.entries[1].title === 'v2',
  );
  check(
    'formatPlaylistDuration formats mm:ss and hh:mm:ss cleanly',
    P.formatPlaylistDuration(185) === '3:05'
      && P.formatPlaylistDuration(3665) === '1:01:05'
      && P.formatPlaylistDuration(null) === '',
  );

  const yt = V.buildVideoSiteInfo(JSON.parse(read('scripts/fixtures/video-sites/youtube.json')));
  check(
    'pickPlaylistOption picks exact height, falls back under cap, and finds audio only',
    P.pickPlaylistOption(yt, '720p')?.height === 720
      && P.pickPlaylistOption(yt, '1080p')?.height === 1080
      && P.pickPlaylistOption(yt, 'audio')?.audioOnly === true,
  );
  const lowCapSite = V.buildVideoSiteInfo({
    title: 'Small',
    formats: [
      { format_id: '140', url: 'https://a.test/140.m4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128, filesize: 1000, protocol: 'https' },
      { format_id: '136', url: 'https://a.test/720.mp4', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'none', height: 720, tbr: 1000, filesize: 5000, protocol: 'https' },
    ],
  });
  check(
    'pickPlaylistOption falls back to smallest available video when everything exceeds cap',
    P.pickPlaylistOption(lowCapSite, '360p')?.height === 720,
  );

  console.log('wiring contracts');
  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoSites.kt');
  const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
  const mock = read('modules/maglev-engine/src/MaglevMockEngine.ts');
  const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  const screen = read('app/add-download.tsx');
  check(
    'Kotlin flat playlist resolver sets --flat-playlist --yes-playlist and caps at 100',
    kt.includes('fun resolvePlaylist(')
      && kt.includes('fun trimPlaylist(')
      && kt.includes('--flat-playlist')
      && kt.includes('--yes-playlist')
      && kt.includes('MAX_PLAYLIST_ENTRIES = 100'),
  );
  check(
    'module, TS types, bridge, and mock expose videoSitesResolvePlaylist without engine route()',
    mod.includes('AsyncFunction("videoSitesResolvePlaylist")')
      && types.includes('videoSitesResolvePlaylist(url: string)')
      && /public videoSitesResolvePlaylist\(url: string\)/.test(bridge)
      && !/this\.route\('videoSitesResolvePlaylist/.test(bridge)
      && /videoSitesResolvePlaylist\(_url: string\)[\s\S]{0,200}VIDEO_SITES_UNAVAILABLE/.test(mock),
  );
  check(
    'add-download wires playlist resolution, Open full playlist, checklist, and no jargon',
    screen.includes('videoSitesResolvePlaylist')
      && screen.includes('Open full playlist')
      && screen.includes('PLAYLIST_QUALITIES')
      && !/yt-dlp|ytdlp/i.test(screen),
  );

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nvideo playlist: all checks passed');
})();
