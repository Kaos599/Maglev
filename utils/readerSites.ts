// The check "is this link a file?" is not the last word for a site the video reader knows: such a site can answer it with
// an error, with nothing, or with JSON or a script, although its page holds a video. Pure; plain node can import this file.
// Kotlin's `ReaderSites` (videosites/ReaderSites.kt) follows it rule for rule.
import { READER_SITES } from '../constants/readerSites.generated.ts';
import { isCloudShareLink } from './linkRecognised.ts';
import { isVideoSiteUrl } from './videoSites.ts';

const SITES: ReadonlySet<string> = new Set(READER_SITES);

/** Endings of a web page's address. Any other ending names a file. A site's player is often a `.js` address. */
const PAGE_ENDING = /^(?:html?|xhtml|shtml|php\d?|aspx?|jspx?|cfm|cgi|do|js)$/i;

/** True when the address ends in a file name ("/a/film.mp4", "/data.json"), so a page is not what it opens. */
function namesFile(url: string): boolean {
  const path = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(url.trim())?.[1] ?? '';
  const ending = /\.([a-z0-9]{1,5})$/i.exec(path.slice(path.lastIndexOf('/') + 1))?.[1];
  return ending !== undefined && /[a-z]/i.test(ending) && !PAGE_ENDING.test(ending);
}

/** The link's host, or one it is a subdomain of, is a site the reader knows. */
export function isReaderSite(url: string): boolean {
  if (isVideoSiteUrl(url)) return true;
  const host = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i.exec(url.trim())?.[1].toLowerCase().replace(/\.$/, '') ?? '';
  const labels = host.split('.');
  return labels.some((_, i) => SITES.has(labels.slice(i).join('.')));
}

/** The link may be a page of a site the reader knows. A cloud share link and an address that names a file never are. */
export function mayBeReaderPage(url: string): boolean {
  return isReaderSite(url) && !isCloudShareLink(url) && !namesFile(url);
}

/** What the check answered, with the fields of `probeUrl`. */
export interface CheckAnswer {
  ok: boolean;
  code?: string;
  httpStatus?: number | null;
  contentType?: string | null;
}

const DATA_TYPE = /^(?:application|text)\/(?:[\w.-]+\+)?(?:json|javascript|x-javascript|ecmascript)\s*(?:;|$)/i;

/**
 * What the check's answer leads to: `file` (save it), `page` (read the page once; when it holds nothing, this answer is
 * shown after all) or `final` (show it now). A web page and a refusal lead to a read for any link. An error, no answer,
 * and JSON or a script lead there only when `mayBePage`. A busy server (429, 503) and a sign-in (401) are always final.
 */
export function afterCheck(answer: CheckAnswer, mayBePage: boolean): 'file' | 'page' | 'final' {
  if (answer.ok) return mayBePage && DATA_TYPE.test((answer.contentType ?? '').trim()) ? 'page' : 'file';
  const code = (answer.code ?? '').toUpperCase();
  if (code === 'NOT_A_FILE' || code === 'LINK_REFUSED' || code === 'SITE_CHECK') return 'page';
  if (!mayBePage) return 'final';
  // INTERNAL is what the check says when its own time ran out.
  if (code === 'NETWORK' || code === 'INTERNAL') return 'page';
  return code === 'HTTP_STATUS' && ![401, 429, 503].includes(answer.httpStatus ?? 0) ? 'page' : 'final';
}
