#!/usr/bin/env node
// Joins the jobs' answers into one table and a short report.
//   node report.mjs <sites.json> <folder with probe-*.json> <verdicts.jsonl> <out folder>
import fs from 'node:fs';
import path from 'node:path';
import { chosenOption, mediaInfo, PAGE_READ_MS, READS_PAGE_AFTER } from './rules.mjs';

const [listFile, probeDir, verdictFile, outDir] = process.argv.slice(2);
const list = JSON.parse(fs.readFileSync(listFile, 'utf8'));
const rows = fs.readdirSync(probeDir).filter((f) => /^probe-\d+\.json$/.test(f))
  .flatMap((f) => JSON.parse(fs.readFileSync(path.join(probeDir, f), 'utf8')));
const verdicts = new Map((fs.existsSync(verdictFile) ? fs.readFileSync(verdictFile, 'utf8') : '')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((v) => [v.id, v]));

// Order for the list of losses: the sites most people have heard of first. A judgement, not a measurement.
const KNOWN = ('youtube.com facebook.com instagram.com tiktok.com twitter.com reddit.com vimeo.com dailymotion.com ' +
  'twitch.tv soundcloud.com pinterest.com linkedin.com tumblr.com snapchat.com vk.com bsky.app bilibili.com ' +
  'rumble.com streamable.com imgur.com 9gag.com bandcamp.com mixcloud.com audiomack.com jiosaavn.com ' +
  'archive.org ted.com bbc.co.uk bbc.com cnn.com nytimes.com theguardian.com espn.com flickr.com dropbox.com ' +
  'google.com apple.com bloomberg.com cnbc.com nbc.com cbsnews.com foxnews.com aljazeera.net washingtonpost.com ' +
  'wsj.com imdb.com weibo.com xiaohongshu.com douyin.com youku.com iqiyi.com nicovideo.jp naver.com hotstar.com ' +
  'sonyliv.com kick.com odysee.com bitchute.com loom.com zoom.us udemy.com khanacademy.org arte.tv zdf.de ' +
  'ardmediathek.de france.tv rai.it rtve.es globo.com ok.ru rutube.ru coub.com substack.com patreon.com ' +
  't.me wikimedia.org microsoft.com sharepoint.com box.com yandex.ru mail.ru nhl.com nba.com nfl.com mlb.com ' +
  'fifa.com olympics.com redbull.com spiegel.de dw.com npr.org tubitv.com pbs.org').split(' ');
const rank = (site) => { const i = KNOWN.indexOf(site); return i < 0 ? KNOWN.length : i; };
const byFame = (a, b) => rank(a.site) - rank(b.site) || a.site.localeCompare(b.site);

/** Why yt-dlp's read failed, from its own error text. The first match wins. */
const ERRORS = [
  ['needs browser impersonation', /impersonat/i],
  ['bot check', /captcha|not a bot|anti-bot|cloudflare|client challenge/i],
  ['blocked in this country', /not (made )?available (in|from) your|geo[- .]?restrict|available in your (country|location|region)|in your (country|location|region)/i],
  ['needs a sign-in', /log[ -]?in|sign[ -]?in|--cookies|registered users|premium|subscri|password|authenticat|HTTP Error 401/i],
  ['rate limited', /HTTP Error 429|rate.?limit|too many requests/i],
  ['DRM', /\bdrm\b/i],
  ['dead test link', /HTTP Error 4(04|10)|not found|removed|no longer (available|exists)|does not exist|unavailable|private video|deleted|expired/i],
  ['refused (403)', /HTTP Error 403|forbidden/i],
  ['server error (5xx)', /HTTP Error 5\d\d/i],
  ['can\'t connect', /timed out|unable to connect|failed to resolve|name or service|certificate|connection (reset|refused)|transport/i],
  ['no video on the page', /no video|no formats|no media/i],
  ['link not supported', /unsupported url/i],
];
const why = (error) => ERRORS.find(([, re]) => re.test(error))?.[0] ?? 'extractor broken or other';

function ytdlp(row) {
  if (row.testError) return { ok: false, reason: 'the test itself failed' };
  if (!row.read) return { ok: false, reason: row.timedOut ? 'time-out (45 s)' : why(row.error ?? '') };
  if (!row.ytdlpAddress) return { ok: false, reason: 'no address in the answer' };
  return row.ytdlpAddress.ok ? { ok: true } : { ok: false, reason: `the address doesn't answer (${row.ytdlpAddress.detail})` };
}

/** Why the quality list came out empty, from the formats Kotlin handed on. */
function emptyReason(formats) {
  if (!formats.length) return 'no video in the answer';
  const files = formats.filter((f) => f.protocol === 'https' || f.protocol === 'http');
  if (!files.length) return `only pieces or protocols Maglev can't save (${[...new Set(formats.map((f) => f.protocol))].join(', ')})`;
  const picture = files.filter((f) => f.acodec === 'none' && f.vcodec !== 'none');
  const sound = files.filter((f) => f.vcodec === 'none');
  const single = files.filter((f) => !picture.includes(f) && !sound.includes(f));
  if (picture.length && !sound.length && !single.length) return 'picture only, no sound to join';
  if (picture.length && !sound.some((f) => f.ext === 'm4a' || /^mp4a/.test(f.acodec ?? ''))) return 'no joinable sound';
  return `only formats Maglev drops (${[...new Set(files.map((f) => f.ext ?? '?'))].join(', ')})`;
}

function maglev(row) {
  if (row.route === 'share') return { ok: null, reason: 'a share link: Maglev reads it without yt-dlp, not tested' };
  if (row.route === 'playlist') return { ok: null, reason: 'a playlist link: the playlist picker, not tested' };
  if (row.testError) return { ok: null, reason: 'the test itself failed' };
  if (row.asFile && !READS_PAGE_AFTER.includes(row.asFile)) {
    if (row.asFile === 'stream') return { ok: true, note: 'a stream link: the stream sheet, not run' };
    if (row.asFile === 'file') {
      return /^\d+ (video|audio|image|application\/octet)/.test(row.asFileDetail ?? '')
        ? { ok: true, note: 'saved as a file' }
        : { ok: false, reason: `saved as a file without reading the page (${row.asFileDetail})` };
    }
    return { ok: false, reason: `the file check ends with an error, the page is never read (${row.asFile})` };
  }
  const v = verdicts.get(row.id);
  if (!v) return { ok: null, reason: 'no verdict from the Kotlin job' };
  if (v.crash) return { ok: false, reason: `Maglev's trim fails: ${v.crash}` };
  const slow = row.route === 'unlisted' && row.ms > PAGE_READ_MS;
  if (row.timedOut) return { ok: false, reason: row.route === 'unlisted' ? 'time-out (20 s)' : 'time-out (45 s here)' };
  if (slow) return { ok: false, reason: 'time-out (20 s)' };
  if (v.code) return { ok: false, reason: v.code };
  let info;
  try { info = mediaInfo(v.trimmed); } catch (e) { return { ok: false, reason: `Maglev's quality list fails: ${String(e.message).slice(0, 100)}` }; }
  if (info.photos.length) return { ok: true, note: 'photos' };
  const option = chosenOption(info);
  if (!option) return { ok: false, reason: emptyReason(v.trimmed.formats ?? []) };
  if (option.audioOnly && row.route !== 'music' && (v.trimmed.formats ?? []).some((f) => f.vcodec && f.vcodec !== 'none')) {
    return { ok: false, reason: 'only the sound is offered, not the video' };
  }
  const note = option.stream ? `${option.stream} stream: the stream download itself is not run` : undefined;
  if (option.video.url !== row.fetchedUrl) return { ok: true, note: note ?? 'address not asked' };
  if (row.maglevAddress && !row.maglevAddress.ok) return { ok: false, reason: `the address doesn't answer (${row.maglevAddress.detail})` };
  return { ok: true, note };
}

const results = rows.map((row) => {
  const y = ytdlp(row);
  const m = maglev(row);
  const bucket = m.ok === null ? 'not tested' : m.ok ? (y.ok ? 'works in both' : 'works in Maglev only') : y.ok ? 'Maglev loses it' : 'yt-dlp fails';
  return {
    site: row.site, extractor: row.extractor, url: row.url, test: row.test, route: row.route, seconds: row.ms ? Math.round(row.ms / 100) / 10 : null,
    bucket, ytdlp: y, maglev: m, asFile: row.asFile, error: row.error || undefined,
  };
}).sort(byFame);

const count = (items, key) => Object.entries(items.reduce((a, x) => ({ ...a, [key(x)]: (a[key(x)] ?? 0) + 1 }), {}))
  .sort((a, b) => b[1] - a[1]);
const table = (head, body) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`,
  ...body.map((r) => `| ${r.map((c) => String(c ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')).join(' | ')} |`)].join('\n');
const in_ = (bucket) => results.filter((r) => r.bucket === bucket);
const lost = in_('Maglev loses it');
const risky = results.filter((r) => r.route === 'unlisted' && r.maglev.ok && r.seconds > PAGE_READ_MS / 2000);

const short = [
  '# Which sites work in Maglev',
  '',
  `yt-dlp ${list.ytdlp_run ?? list.ytdlp}. ${results.length} of ${list.sites.length} sites on the list have an answer; one link per site.`,
  '',
  table(['Outcome', 'Sites'], count(results, (r) => r.bucket)),
  '',
  '## Why Maglev loses sites that yt-dlp reads',
  table(['Reason', 'Sites'], count(lost, (r) => r.maglev.reason.replace(/ \((\d{3} [^)]*|[a-z0-9, _]+)\)$/i, ''))),
  '',
  '## Why yt-dlp itself fails',
  table(['Reason', 'Sites'], count(in_('yt-dlp fails'), (r) => r.ytdlp.reason)),
  '',
  '## Sites Maglev loses, most known first',
  table(['Site', 'Extractor', 'Route', 'Seconds', 'Reason'], lost.map((r) => [r.site, r.extractor, r.route, r.seconds, r.maglev.reason])),
  '',
  '## Left off the list',
  table(['Reason', 'Extractors'], Object.entries(list.excluded)),
  '',
  `Dropped when the list met this yt-dlp: ${JSON.stringify(list.dropped_on_refresh ?? {})}. Extractors newer than the reviewed list, not tested: ${(list.new_extractors_not_tested ?? []).length}.`,
  '',
  '## What this run cannot tell',
  '- GitHub\'s servers are in US data centres. A country block, a bot check, a 403 or a rate limit here may not happen on a phone on a home or mobile network, and a site that works here may be blocked elsewhere.',
  `- A phone is slower than the runner. ${risky.length} sites off the list took over 10 s here and are close to the 20 s limit.`,
  '- One test link per site: a dead or unusual test link says little about the site.',
  '- Only the first 64 KB of one address is asked for. Whole downloads, joining, playback and stream downloads are not run.',
  '- Sign-ins, the in-app browser\'s Find videos, and Maglev\'s own photo and Snapchat readers are not run.',
  '- "Checked as a file", the read options and the 20 s limit are copies of Maglev\'s rules; trim, the read checks, error codes and the quality list are Maglev\'s own code.',
  '',
].join('\n');

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'report.md'), short);
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ ytdlp: list.ytdlp_run ?? list.ytdlp, results }, null, 1));
const full = table(['Site', 'Outcome', 'yt-dlp', 'Maglev', 'Seconds'], results.map((r) =>
  [r.site, r.bucket, r.ytdlp.ok ? 'works' : r.ytdlp.reason, r.maglev.ok ? (r.maglev.note ?? 'works') : r.maglev.reason, r.seconds]));
const summary = `${short}\n## Every site\n${full}\n`;
// A step summary takes 1 MB.
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.slice(0, 1_000_000));
console.log(short.slice(0, 4000));
