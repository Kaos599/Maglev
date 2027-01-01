// "You already downloaded this": finds a finished download for the link being added. Pure; plain node can import it.
import type { DownloadSnapshot } from '../modules/maglev-engine/src/MaglevEngine.types.ts';

/** Query parameters that only say where a link was shared from, never which page it is. */
const TRACKING = /^(utm_.*|si|s|t|feature|ref|ref_src|ref_url|fbclid|igsh|igshid|pp)$/i;

/** One key per page: lower-case host without www or m, x.com and twitter.com alike, youtu.be as youtube.com/watch, no tracking. */
export function linkKey(url: string): string {
  const m = /^https?:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec((url ?? '').trim());
  if (!m) return '';
  let host = m[1].toLowerCase().replace(/^(www|m|mobile)\./, '');
  let path = m[2] === '/' ? '' : m[2].replace(/\/+$/, '');
  const params = (m[3] ?? '').replace(/^\?/, '').split('&').filter(Boolean);
  if (host === 'twitter.com') host = 'x.com';
  if (host === 'youtu.be') {
    params.unshift(`v=${path.replace(/^\//, '')}`);
    host = 'youtube.com';
    path = '/watch';
  }
  const kept = params.filter((p) => !TRACKING.test(p.split('=')[0])).sort();
  return `${host}${path}${kept.length ? `?${kept.join('&')}` : ''}`;
}

/** A shortened file URL can only identify an added URL with no query. Saved page URLs retain their query. */
export function finishedLinkKey(d: { state?: string; pageUrl?: string | null; urlDisplay?: string }): string {
  if (d.state !== 'finished') return '';
  if (d.pageUrl) return linkKey(d.pageUrl);
  const key = linkKey(d.urlDisplay ?? '');
  return key.includes('?') ? '' : key;
}

/**
 * The finished download whose page or link is the one being added, or null. A download keeps the page it came from
 * (a video page) or its own link without the query; the second only counts when the link being added has no query either.
 */
export function findFinishedDownload<T extends Pick<DownloadSnapshot, 'state' | 'pageUrl' | 'urlDisplay'>>(link: string, downloads: readonly T[]): T | null {
  const key = linkKey(link);
  if (!key) return null;
  return downloads.find((d) => finishedLinkKey(d) === key) ?? null;
}

/** A short token is not a clip ID. Only the public reader can associate it with a Spotlight page. */
function spotlightPath(link: string): string | undefined {
  return /^https:\/\/(?:www\.)?snapchat\.com(?::443)?(\/[^?#\s\\]*)(?:[?#]|$)/i.exec(link.trim())?.[1];
}

/** Only a valid short path is comparable without a previously resolved clip ID. */
function shortToken(path: string): string | undefined {
  return /^\/t\/([\w-]+)\/?$/.exec(path)?.[1];
}

/** For a saved short link, ignore sharing parameters only. Leave other queries and fragments distinct. */
function sharedToken(link: string): string | undefined {
  const token = shortToken(spotlightPath(link) ?? '');
  if (!token || link.includes('#')) return undefined;
  const query = link.indexOf('?');
  if (query < 0) return token;
  for (const part of link.slice(query + 1).split('&')) {
    const key = part.split('=', 1)[0];
    if (!TRACKING.test(key) && !/^share(?:_id)?$/i.test(key)) return undefined;
  }
  return token;
}

function clipId(path: string): string | undefined {
  return /^\/(?:@[^/]+\/)?spotlight\/([\w-]+)\/?$/.exec(path)?.[1];
}

/** Keep the verified clip for refresh even after the short redirect expires. */
export function spotlightPage(link: string, read: { site: string; id: string; webpageUrl: string | null } | null): string | null {
  if (read?.site !== 'SnapchatSpotlight' || !/^[\w-]+$/.test(read.id)) return null;
  const page = `https://www.snapchat.com/spotlight/${read.id}`;
  if (read.webpageUrl !== page) return null;
  const path = spotlightPath(link);
  return path && (clipId(path) === read.id || shortToken(path)) ? page : null;
}

/** Older transfers retained the creator path or the original short URL. Never guess what a different token meant. */
export function findFinishedSpotlight<T extends Pick<DownloadSnapshot, 'state' | 'pageUrl' | 'sound' | 'fromRead' | 'name'>>(link: string, page: string, downloads: readonly T[], sound = false): T | null {
  const id = clipId(spotlightPath(page) ?? '');
  if (!id) return null;
  const token = sharedToken(link);
  return downloads.find((row) => {
    if (row.state !== 'finished' || !row.fromRead || !row.pageUrl) return false;
    // VideoJobs.isSound uses the extension only for transfers that predate the sound flag.
    const audio = row.sound ?? /\.(m4a|mp3|opus|ogg|oga|flac|wav|aac|weba)$/i.test(row.name);
    if (audio !== sound) return false;
    return row.pageUrl === link || clipId(spotlightPath(row.pageUrl) ?? '') === id
      || (!!token && sharedToken(row.pageUrl) === token);
  }) ?? null;
}
