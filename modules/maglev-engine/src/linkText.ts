/**
 * Links that hold raw spaces. A signed file link often carries a file name in its query
 * ("response-content-disposition=attachment; filename=App.apk"), and apps hand it over unescaped. Everything that reads
 * a link out of text stops at the first space, so such a link was cut, refused, or sent to a search engine with its
 * access key in it. These helpers turn it into one plain link first.
 *
 * Pure. The Kotlin twin is android/.../share/LinkText.kt. Both are tested against linkText.fixture.json, which is the
 * table of cases for the rule below. Keep the two in step.
 *
 * An app that hands over an address says where it ends, so there every space counts (`linkFromApp`). In any other text a
 * link ends at its first space, except for two kinds of link:
 * - its last value is a content disposition ("attachment; filename=My App.apk"): the link goes on to the end of that name
 * - it stands in quotes, and the last word before the closing quote goes on with its query ("?q=two words&page=2")
 * A line break, a tab or a wide space always ends it. In doubt the link ends: "https://site/d/AbC Movie.mkv" is far more
 * often a link and the name of its file. Nothing is joined before the site's name has ended, so the site is always the
 * one before the first space: a name, a password or a mail address further on ("https://nas:8443, ask me@mail.test") can
 * never become part of it.
 */

/** Endings that finish a file name. Longer than the share card's list: here a match only decides where a name stops. */
export const NAME_ENDINGS = [
  'zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'iso', 'img', 'dmg', 'exe', 'msi', 'apk', 'deb',
  'mp4', 'mkv', 'webm', 'avi', 'mov', 'm4v', 'mp3', 'flac', 'wav', 'ogg', 'opus', 'm4a', 'aac',
  'pdf', 'epub', 'cbz', 'cbr', 'torrent', 'xapk', 'apks', 'apkm', 'jar', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'txt', 'srt', 'vtt', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'csv', 'json', 'bin', 'm3u8', 'mpd',
] as const;

/** `\s` is every kind of space here. In Kotlin's patterns it is not, so the twin has the list. */
const WORD = /\S+/g;
/** What a link can go on after. More spaces than this in a row are a gap in the text. */
const GAP = /^ {1,8}$/;
const LINK_START = /https?:\/\/[^/?#"'<>]/gi;
const BARE_HASH = /^(?:[0-9a-f]{40}|[a-z2-7]{32})$/i;
const NO_SCHEME_LINK = /^[a-z0-9-]+(?:\.[a-z0-9-]+){1,20}(?::\d+)?\//i;
/** A site's name that has ended: only what comes after it can grow. */
const SITE_DONE = /^https?:\/\/[^\s/?#"'<>]+[/?]/i;
/** A `?` before the `&` is another link's query. */
const NEXT_VALUE = /^[^?]*?&[a-z0-9_.*[\]%-]+=/i;
const FIRST_VALUE = /[^?]\?[a-z0-9_.*[\]%-]+=/i;
const DISPOSITION = /[?&][^?&="<>]*=(?:attachment|inline)(?:;|%3B)/gi;
/** The space before the name is already escaped, so whoever wrote the link escaped the name too: a raw space after it ends the link. */
const ESCAPED_NAME = /(?:;|%3B)(?:%20|\+)+filename\*?(?:=|%3D)[^&]*$/i;
const FILE_END = new RegExp(`\\.(?:${NAME_ENDINGS.join('|')})$`, 'i');
/** Words looked at past a space. A file name with more words than this is not told apart from a sentence. */
const MAX_WORDS = 12;
/** A link or a word longer than this is left as it is, and one link is joined at most this many times: 2 MB of text stays quick. */
const MAX_LINK = 8192;
const MAX_JOINS = 64;

const escapeQuotes = (s: string): string => s.replace(/"/g, '%22').replace(/'/g, '%27').replace(/</g, '%3C').replace(/>/g, '%3E');
/**
 * `filename*=UTF-8''name`: every reader takes a quote as the end of a link, so these two are escaped even when nothing is
 * joined. Only the first quotes in a link, and only in its query: after any other quote the link has ended.
 */
const escapeLongName = (s: string): string => {
  const at = s.search(/["'<>]/);
  if (at < 0 || !s.startsWith("''", at) || !s.slice(0, at).includes('?') || !/\*(?:=|%3D)[a-z0-9-]{1,20}$/i.test(s.slice(0, at))) return s;
  return `${s.slice(0, at)}%27%27${s.slice(at + 2)}`;
};
const endsLikeFile = (s: string): boolean => FILE_END.test(trimEnding(s));

/** Where the last link in a word starts, or -1. A link inside another link's path or query is part of that link. */
function linkStart(word: string): number {
  // Most words examined while extending a file name cannot start a web link.
  if (!word.includes('://') || /magnet:/i.test(word)) return -1;
  let at = -1;
  for (const m of word.matchAll(LINK_START)) {
    if (m.index === 0 || !/[a-z0-9_=&?/%]/i.test(word[m.index - 1])) at = m.index;
  }
  return at;
}

/** How many of `words` go on with a content disposition at the end of a link. `written` is the link before anything was joined. */
function goesOnWithName(link: string, written: string, words: readonly string[]): number {
  if (!words.length || link.includes('#') || ESCAPED_NAME.test(written)) return 0;
  let start = -1;
  for (const match of link.matchAll(DISPOSITION)) start = match.index;
  if (start < 0 || !link.slice(0, start + 1).includes('?') || /["<>]/.test(link.slice(0, start))) return 0;
  const value = link.slice(start + 1);
  // Another value has begun, or a bracket ended the link. An `&` inside a quoted name is part of the name.
  if (/[&<>]/.test(value.replace(/"[^"]*"?/g, ''))) return 0;
  if (value.split('"').length % 2 === 0) return words.findIndex((w) => w.includes('"')) + 1;
  if (/(?:;|%3B)$/i.test(value)) return /^filename\*?(?:=|%3D)/i.test(words[0]) ? 1 : 0;
  if (!/filename\*?(?:=|%3D)[^"]*$/i.test(value) || endsLikeFile(link)) return 0;
  const end = words.findIndex((w) => w.includes('?') || NEXT_VALUE.test(w) || endsLikeFile(w));
  return end >= 0 && !words[end].includes('?') ? end + 1 : 0;
}

/** Whether `words`, all that is left up to the closing quote, are the rest of the link: the last one goes on with its query. */
function goesOnWithQuery(link: string, words: readonly string[]): boolean {
  if (words.length === 0 || /["<>#]/.test(link) || endsLikeFile(link)) return false;
  if (words.some((w) => /^[([{?&]/.test(w)) || words.slice(0, -1).some((w) => w.includes('?'))) return false;
  const last = words[words.length - 1];
  return link.includes('?') ? NEXT_VALUE.test(last) : FIRST_VALUE.test(last) && /^https?:\/\/[^/?#]+\/[^?#]/i.test(link);
}

const endsLink = (word: string): boolean => word.length > MAX_LINK || linkStart(word) >= 0 || /magnet:/i.test(word) || BARE_HASH.test(word) || NO_SCHEME_LINK.test(word);

/**
 * The same text with each link that holds raw spaces written as one plain link. `typed` is the text of the address bar: a
 * link that is all of it is read as if it stood in quotes.
 */
export function joinLinks(text: string, typed = false): string {
  const src = text ?? '';
  // Only literal spaces can join words. A filename*=UTF-8'' query also needs escaping.
  if ((!src.includes(' ') && !src.includes("''")) || !/https?:\/\//i.test(src)) return src;
  const words: string[] = [];
  const gaps: string[] = []; // gaps[i] is what stands before words[i]
  let at = 0;
  for (const m of src.matchAll(WORD)) {
    gaps.push(src.slice(at, m.index));
    words.push(m[0]);
    at = m.index + m[0].length;
  }
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const start = linkStart(words[i]);
    if (start < 0) {
      out.push(gaps[i], words[i]);
      continue;
    }
    const before = words[i].slice(0, start);
    // Inside quotes or angle brackets the link stops at the closing one, whatever follows.
    const open = before.slice(-1);
    const closer = open === '<' ? '>' : open === '"' || open === "'" ? open : '';
    const cut = (w: string): string => (closer && w.includes(closer) ? w.slice(0, w.indexOf(closer)) : w);
    const first = words[i].slice(start);
    let link = cut(first);
    let rest = first.slice(link.length);
    let closed = rest !== '';
    let last = i;
    for (let n = 0; n < MAX_JOINS && !closed && SITE_DONE.test(link) && last + 1 < words.length && link.length < MAX_LINK; n++) {
      const ahead: string[] = [];
      let shut = false;
      let k = last + 1;
      while (!shut && ahead.length < MAX_WORDS && k < words.length && GAP.test(gaps[k]) && !endsLink(words[k])) {
        const word = cut(words[k]);
        ahead.push(word);
        shut = word !== words[k];
        k++;
      }
      const whole = (shut && open !== '<') || (typed && i === 0 && start === 0 && k === words.length);
      const take = goesOnWithName(link, cut(first), ahead) || (whole && goesOnWithQuery(link, ahead) ? ahead.length : 0);
      if (take === 0) break;
      for (let j = last + 1; j <= last + take; j++) {
        const w = cut(words[j]);
        link += '%20'.repeat(gaps[j].length) + w;
        rest = words[j].slice(w.length);
        closed = rest !== '';
      }
      last += take;
    }
    out.push(gaps[i], before, last > i ? escapeQuotes(link) : escapeLongName(link), rest);
    i = last;
  }
  out.push(src.slice(at));
  return out.join('');
}

const WEB_LINK = /^https?:\/\/[^\s/?#"'<>]+([/?#])?/i;

/** Spaces, and the marks nobody sees that chat apps and copied right-to-left text put around a link. */
const UNSEEN = /[\s\u{ad}\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{2069}\u{feff}]/u;
const CLOSERS: Readonly<Record<string, string>> = { '<': '>', '"': '"', "'": "'", '`': '`', '“': '”', '‘': '’', '«': '»', '(': ')', '[': ']', '{': '}' };

/** The text without spaces and unseen marks at its ends. By index, like every trim here: a pattern would be slow on a long run. */
export function trimUnseen(text: string): string {
  let from = 0;
  let to = text.length;
  while (from < to && UNSEEN.test(text[from])) from++;
  while (to > from && UNSEEN.test(text[to - 1])) to--;
  return text.slice(from, to);
}

/** The text without the characters of `chars` at its end. */
export function trimEnding(text: string, chars = '.,;:!?)]}'): string {
  let to = text.length;
  while (to > 0 && chars.includes(text[to - 1])) to--;
  return text.slice(0, to);
}

/** A link as it stands in a sentence: up to the quote or bracket that closes it, without the full stop after it. */
function inSentence(link: string, opener: string): string {
  const closer = CLOSERS[opener] ?? '';
  let url = link;
  // A round or square bracket can be part of a link, so only the last one closes it.
  const bracket = closer !== '' && ')]}'.includes(closer);
  if (closer && !bracket && url.includes(closer)) url = url.slice(0, url.indexOf(closer));
  url = trimEnding(trimUnseen(url), '.,;:!?');
  return bracket && url.endsWith(closer) ? trimEnding(url.slice(0, -1), '.,;:!?') : url;
}

/** A query, a password or a part after `#` can hold a key. */
const MAY_HOLD_KEY = /^https?:\/\/(?:[^/?#]*@|[^?#]*[?#].)/i;

/**
 * The link in text typed or pasted into the address bar, or null when the text is not one. Text that begins with a link
 * opens that link, also in quotes or brackets: it may carry an access key, so it never goes to a search engine. For the
 * same reason a link that may hold a key opens from the middle of a sentence. What is left is a question and gives
 * nothing away: a bare site with words after it ("https://example.org is this site down"), or words before a plain link.
 */
export function typedLink(text: string): string | null {
  const joined = joinLinks(trimUnseen(text ?? ''), true);
  const links = [...joined.matchAll(/https?:\/\/[^\s/?#"'<>]+(?:[/?#]\S*)?/gi)];
  if (links.length === 0) return null;
  const [first] = links;
  if (first[0].length === joined.length) return joined;
  const written = (m: RegExpExecArray): string => inSentence(m[0], trimUnseen(joined.slice(Math.max(0, m.index - 8), m.index)).slice(-1));
  const before = trimUnseen(joined.slice(0, first.index));
  // "https://name:text" with an @ somewhere after it may be a name and a password with a space in it. It opens as far as
  // the space, which gives nothing away. A port and a mail address look the same, and there that is the right link.
  const lastAt = joined.lastIndexOf('@');
  const named = /https?:\/\/[^/?#:@]*:/iy;
  const holdsKey = (m: RegExpExecArray): boolean => {
    named.lastIndex = m.index;
    return MAY_HOLD_KEY.test(written(m)) || (lastAt > m.index && named.test(joined));
  };
  if (before !== '' && !(before.length === 1 && before in CLOSERS)) {
    const kept = links.find(holdsKey);
    return kept ? written(kept) : null;
  }
  const url = written(first);
  const alone = first.index + first[0].length === joined.length;
  return alone || links.length > 1 || holdsKey(first) || !/^https?:\/\/[^/?#]+\/?$/i.test(url) ? url : null;
}

/**
 * A link another app handed over as a link: all of it is the link, whatever is in it. Each kind of space is escaped as
 * itself, so the server gets the file name it knows: a wide space in a Japanese name is not a plain one. Null when it is
 * no web link.
 */
export function linkFromApp(raw: string): string | null {
  const t = (raw ?? '').trim();
  const m = WEB_LINK.exec(t);
  if (!m) return null;
  // What follows a bare site is words: there is no path or query they could be in.
  if (!m[1]) return trimEnding(m[0], '.,;:!?');
  return escapeQuotes(t.replace(/[\t\r\n]+/g, '').replace(/\s/g, (space) => encodeURIComponent(space)));
}

/** Percent-decoding. In a value that is not UTF-8 (`caf%E9.apk`) only the plain ASCII escapes are read, the rest stay as written. */
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s.replace(/%([0-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
}

/** The first value of a query parameter, still escaped. Names are compared without case. */
function queryValue(url: string, name: string): string | null {
  const q = url.indexOf('?');
  if (q < 0) return null;
  for (const part of url.slice(q + 1).split('#')[0].split('&')) {
    const eq = part.indexOf('=');
    if (eq > 0 && decode(part.slice(0, eq)).toLowerCase() === name) return part.slice(eq + 1);
  }
  return null;
}

/**
 * What a signed link says about its own answer: storage services send the `Content-Disposition` written in the link.
 * `attachment` there means the link gives a file, whatever its path looks like. Null when it says no such thing.
 */
export function linkAttachment(url: string): { name: string | null } | null {
  let file = false;
  for (const key of ['response-content-disposition', 'rscd']) {
    const value = decode((queryValue(url, key) ?? '').replace(/\+/g, ' ')).trim();
    if (!/^attachment(?:\s*;|$)/i.test(value)) continue;
    file = true;
    const long = /;\s*filename\*\s*=\s*[a-z0-9-]*'[^']*'([^;]+)/i.exec(value)?.[1];
    const plain = /;\s*filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(value);
    const name = (long ? decode(long.trim()) : plain ? plain[1] ?? plain[2] : '').split(/[/\\]/).pop()?.trim();
    if (name) return { name };
  }
  return file ? { name: null } : null;
}

function utc(stamp: string): number | null {
  const m = /^(\d{4})-?(\d\d)-?(\d\d)(?:T(\d\d):?(\d\d)(?::?(\d\d))?(?:\.\d+)?Z?)?$/i.exec(stamp);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : null;
}

/** The end of life written in a signed link (ms), or null. */
function linkEnd(url: string): number | null {
  const has = (name: string) => queryValue(url, name) !== null;
  const text = (name: string) => decode(queryValue(url, name) ?? '');
  if (has('se') && has('sig')) return utc(text('se'));
  for (const kind of ['x-amz', 'x-goog']) {
    const from = utc(text(`${kind}-date`));
    const life = text(`${kind}-expires`);
    if (from !== null && /^\d{1,9}$/.test(life)) return from + Number(life) * 1000;
  }
  if (/^\d{9,11}$/.test(text('expires')) && ['signature', 'key-pair-id', 'awsaccesskeyid', 'googleaccessid'].some(has)) {
    return Number(text('expires')) * 1000;
  }
  const body = /^[^.]+\.([a-z0-9_-]+)\./i.exec(text('jwt'))?.[1];
  if (!body) return null;
  try {
    const exp = /"exp"\s*:\s*(\d{9,11})(?!\d)/.exec(atob(body.replace(/-/g, '+').replace(/_/g, '/')))?.[1];
    return exp ? Number(exp) * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * True when a signed link says its time is over. Only a reason for a refusal the server already gave: the phone's clock
 * may be wrong, so this alone never stops a link from being tried.
 */
export function isExpiredLink(url: string, now: number = Date.now()): boolean {
  const end = linkEnd(url ?? '');
  return end !== null && end <= now;
}
