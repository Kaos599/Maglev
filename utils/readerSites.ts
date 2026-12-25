// The check "is this link a file?" is not the last word for a site the video reader knows: such a site can answer it with
// an error, with nothing, or with JSON or a script, although its page holds a video. Pure; plain node can import this file.
// Kotlin's `ReaderSites` (videosites/ReaderSites.kt) follows it rule for rule.
import { READER_SITES } from '../constants/readerSites.generated.ts';
import { VIDEO_HOST_RULES } from '../constants/videoHosts.generated.ts';
import { isCloudShareLink } from './linkRecognised.ts';

const SITES: ReadonlySet<string> = new Set(READER_SITES);
const LISTED: ReadonlySet<string> = new Set(VIDEO_HOST_RULES.flatMap((h) => [h.host, ...(h.also ?? [])]));

/** Endings of a web page's address. Any other ending names a file. A site's player is often a `.js` address. */
const PAGE_ENDING = /^(?:html?|xhtml|shtml|php\d?|aspx?|jspx?|cfm|cgi|do|js)$/i;

/** True when the address ends in a file name ("/a/film.mp4", "/data.json"), so a page is not what it opens. */
function namesFile(url: string): boolean {
  const path = /^https?:\/\/[^/?#]+([^?#]*)/i.exec(url.trim())?.[1] ?? '';
  const ending = /\.([a-z0-9]{1,5})$/i.exec(path.slice(path.lastIndexOf('/') + 1))?.[1];
  return ending !== undefined && /[a-z]/i.test(ending) && !PAGE_ENDING.test(ending);
}

/**
 * The link's host is one whose pages the reader takes: a listed video site, a host in the list, or any host under a
 * `*.` entry. A company's other hosts (its mail, its accounts, its file store) never count: a link there is often private
 * or signed, and must not be asked for a second time.
 */
export function isReaderSite(url: string): boolean {
  const host = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i.exec(url.trim())?.[1].toLowerCase().replace(/\.$/, '') ?? '';
  if (LISTED.has(host.replace(/^(?:www|m|mobile)\./, '')) || SITES.has(host.replace(/^www\./, ''))) return true;
  const labels = host.split('.');
  return labels.some((_, i) => i > 0 && SITES.has(`*.${labels.slice(i).join('.')}`));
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
 * What the server itself says no with, or that there is nothing here. It is said at once and never followed by a read:
 * a sign-in (401), a paywall (402), a proxy that wants a password (407), a page that is gone (404, 410), too many asks
 * (429), a page closed for legal reasons (451) and a busy server (503). A video found behind one of these would be offered
 * without a word of what the site said.
 *
 * 403 is not among them, because it doesn't say why. Many sites refuse the plain check and give the reader's own request
 * the page. That request is one more ordinary one and solves no check, also where the refusal was a check for a person
 * (SITE_CHECK). When a sign-in, a check or a lock is what stands there, the reader meets it too, no video is found, and the
 * site's no is what is shown. A 403 to a link that carried a sign-in comes as AUTH_REQUIRED, which is final.
 */
const SAID_NO: readonly number[] = [401, 402, 404, 407, 410, 429, 451, 503];

/**
 * What the check's answer leads to: `file` (save it), `page` (read the page once; only a video or sound really found
 * replaces a file, and any other answer is shown when the page holds nothing) or `final` (show it now). A web page and a
 * refusal without a reason lead to a read for any link. Another error, no answer, and JSON or a script lead there only when
 * `mayBePage`.
 */
export function afterCheck(answer: CheckAnswer, mayBePage: boolean): 'file' | 'page' | 'final' {
  if (answer.ok) return mayBePage && DATA_TYPE.test((answer.contentType ?? '').trim()) ? 'page' : 'file';
  const code = (answer.code ?? '').toUpperCase();
  if (code === 'NOT_A_FILE' || code === 'LINK_REFUSED' || code === 'SITE_CHECK') return 'page';
  if (!mayBePage) return 'final';
  // INTERNAL is what the check says when its own time ran out.
  if (code === 'NETWORK' || code === 'INTERNAL') return 'page';
  return code === 'HTTP_STATUS' && !SAID_NO.includes(answer.httpStatus ?? 0) ? 'page' : 'final';
}
