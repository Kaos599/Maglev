// Maglev's own rules for a pasted link, as far as they run without a phone.
//
// Real code, imported: which links are video pages or playlists, the share links, and the quality list
// (utils/videoSites.ts), and whether the page is read after the file check (utils/readerSites.ts). The Kotlin steps between them (trim, checkReadable, classify) run for real in
// SiteSupportVerdictTest.kt. Copied here, because it lives in Rust or in a screen: the "checked as a file" answer
// (classify_probe in native/maglev-core/src/http_dl/rules.rs), the options of a read (videoOnce and runRequest in
// VideoSites.kt) and the 20 s a screen gives a site that isn't on the list (PAGE_READ_MS in app/add-download.tsx).
import { buildVideoSiteInfo, defaultVideoOption, isMusicLink, isVideoLink, vkVideoLink } from '../../utils/videoSites.ts';
import { isPlaylistUrl } from '../../utils/videoPlaylist.ts';
import { isCloudShareLink } from '../../utils/linkRecognised.ts';
import { afterCheck, mayBeReaderPage } from '../../utils/readerSites.ts';
import { streamKindOfLink } from '../../components/browser/streamChoice.ts';

export const PAGE_READ_MS = 20_000;

const hostOf = (url) => {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
};
const under = (host, site) => host === site || host.endsWith(`.${site}`);
export const isPinterest = (url) => under(hostOf(url), 'pinterest.com') || hostOf(url) === 'pin.it';
export const keepsPhotos = (url) => under(hostOf(url), 'instagram.com') || isPinterest(url);
const isYouTube = (url) => ['youtube.com', 'youtu.be', 'youtube-nocookie.com'].some((s) => under(hostOf(url), s));

/** Where Add a link sends a pasted link. */
export function routeOf(url) {
  if (isCloudShareLink(url)) return 'share';
  if (isPlaylistUrl(url)) return 'playlist';
  if (isVideoLink(url)) return isMusicLink(url) ? 'music' : 'listed';
  return streamKindOfLink(url) ? 'stream' : 'unlisted';
}

/** The options Maglev's read adds to yt-dlp. */
export function ytdlpOptions(url, { pluginDir, qjs }) {
  const args = ['--dump-single-json', '--no-warnings', '--socket-timeout', '20', '--plugin-dirs', pluginDir];
  if (isPinterest(url)) args.push('--playlist-end', '501');
  else args.push('--no-playlist');
  if (keepsPhotos(url)) args.push('--ignore-no-formats-error');
  if (qjs) {
    args.push('--js-runtimes', `quickjs:${qjs}`);
    if (isYouTube(url)) args.push('--extractor-args', 'youtube:player_client=default,-tv_samsung');
  }
  return args;
}

export const readUrl = (url) => vkVideoLink(url);

const CHECK_MARKS = ['_cf_chl_opt', 'captcha-delivery.com', '/.well-known/ddos-guard/', '/.well-known/sgcaptcha/'];

/** What Maglev's engine says to a link it checks as a file: file, stream, page, check, refused, auth or status N. */
export function fileAnswer(status, contentType, cfMitigated, start, url) {
  const type = (contentType ?? '').trim().toLowerCase();
  const page = type.startsWith('text/html') || type.startsWith('application/xhtml');
  if ((cfMitigated ?? '').toLowerCase() === 'challenge') return 'check';
  if (page && [200, 401, 403, 429, 503].includes(status)) {
    const low = start.toLowerCase();
    if (CHECK_MARKS.some((m) => low.includes(m)) || /\/_incapsula_resource[^"'<> \n]*(swudnsai=|incident_id=)/.test(low)) return 'check';
  }
  if (status === 200 || status === 206) {
    if (page) return 'page';
    const main = type.split(';')[0].trim();
    const path = url.split(/[?#]/)[0].toLowerCase();
    if (/^(application\/(vnd\.apple\.mpegurl|x-mpegurl|dash\+xml)|audio\/(x-)?mpegurl)$/.test(main) || /\.(m3u8|mpd)$/.test(path)) return 'stream';
    return 'file';
  }
  if (status === 401) return 'auth';
  if (status === 403) return 'refused';
  return `status ${status}`;
}

const CODES = { page: 'NOT_A_FILE', refused: 'LINK_REFUSED', check: 'SITE_CHECK', auth: 'AUTH_REQUIRED', stream: 'IS_STREAM', 'no answer': 'NETWORK' };

/** Whether Add a link reads the page after this answer of the file check: the app's own rule (utils/readerSites.ts). */
export function readsPageAfter(asFile, contentType, url) {
  const answer = asFile === 'file' ? { ok: true, contentType }
    : asFile.startsWith('status ') ? { ok: false, code: 'HTTP_STATUS', httpStatus: Number(asFile.slice(7)) }
      : { ok: false, code: CODES[asFile] };
  return afterCheck(answer, mayBeReaderPage(url)) === 'page';
}

/** One plain address becomes a list of one, as Kotlin's trim does it (formatsOf in VideoSites.kt). */
function withFormats(item) {
  if (!item || item.formats || item.entries || !item.url || !['', 'video'].includes(item._type ?? '')) return item;
  return { ...item, formats: [{ ...item, format_id: item.format_id ?? '0' }] };
}

/** The entry of a several-video page that Kotlin's trim keeps, with its formats. Only to pick the address to try. */
export function firstEntry(raw) {
  if (raw.formats || !Array.isArray(raw.entries)) return withFormats(raw);
  const entries = raw.entries.map(withFormats);
  const entry = entries.find((e) => e?.formats?.length) ?? entries[0];
  return entry ? { ...entry, extractor_key: entry.extractor_key ?? raw.extractor_key } : raw;
}

export function mediaInfo(raw) {
  return buildVideoSiteInfo(firstEntry(raw), {}, null);
}

/** The row Download starts on. */
export function chosenOption(info) {
  return defaultVideoOption(info.options, '1080') ?? info.options[0] ?? null;
}
