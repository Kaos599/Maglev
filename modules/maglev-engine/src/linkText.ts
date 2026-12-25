/**
 * Links that hold raw spaces or line breaks. A signed file link often carries a file name in its query
 * ("response-content-disposition=attachment; filename=App.apk"), and apps hand it over unescaped. Everything that reads
 * a link out of text stops at the first space, so such a link was cut, refused, or sent to a search engine with its
 * access key in it. These helpers turn it into one plain link first.
 *
 * Pure. The Kotlin twin is android/.../share/LinkText.kt. Both are tested against linkText.fixture.json, which is the
 * table of cases for the rule below. Keep the two in step.
 *
 * An app that hands over an address says where it ends, so there every space counts (`linkFromApp`). In any other text a
 * link ends at its first space or line break, unless what follows clearly continues it:
 * - a value after a `;` ("attachment; filename=...")
 * - the rest of a quoted value, up to its closing quote
 * - the rest of an attachment's file name, up to its file ending or the next `&key=`
 * - a link alone on its line, or in quotes, whose last word goes on with its query ("?q=two words&page=2")
 * - a next line that goes on with the query
 * In doubt the link ends. "https://site/d/AbC Movie.mkv" is far more often a link and the name of its file.
 * Nothing is joined before the site's name has ended, so the site is always the one before the first space: a name, a
 * password or a mail address further on ("https://nas:8443, ask me@mail.test") can never become part of it.
 */

/** Endings that finish a file name. Longer than the share card's list: here a match only decides where a name stops. */
export const NAME_ENDINGS = [
  'zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'iso', 'img', 'dmg', 'exe', 'msi', 'apk', 'deb',
  'mp4', 'mkv', 'webm', 'avi', 'mov', 'm4v', 'mp3', 'flac', 'wav', 'ogg', 'opus', 'm4a', 'aac',
  'pdf', 'epub', 'cbz', 'cbr', 'torrent', 'xapk', 'apks', 'apkm', 'jar', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'txt', 'srt', 'vtt', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'csv', 'json', 'bin', 'm3u8', 'mpd',
] as const;

const WORD = /[^ \t\r\n\f\v\xa0]+/g;
const LINK_START = /https?:\/\/[^/?#"'<>]/gi;
const BARE_HASH = /^(?:[0-9a-f]{40}|[a-z2-7]{32})$/i;
const NO_SCHEME_LINK = /^[a-z0-9-]+(?:\.[a-z0-9-]+){1,20}(?::\d+)?\//i;
/** A site's name that has ended: only what comes after it can grow. */
const SITE_DONE = /^https?:\/\/[^\s/?#"'<>]+[/?]/i;
/** A `?` before the `&` is another link's query. */
const NEXT_VALUE = /^[^?]*?&[a-z0-9_.*[\]%-]+=/i;
const FIRST_VALUE = /[^?]\?[a-z0-9_.*[\]%-]+=/i;
const ANY_VALUE = /^[a-z0-9_*-]+(?:=|%3D)/i;
const KEY_VALUE = /^[a-z0-9_.*[\]%-]+=/i;
const FILE_END = new RegExp(`\\.(?:${NAME_ENDINGS.join('|')})$`, 'i');
/** Words looked at past a space. A file name with more words than this is not told apart from a sentence. */
const MAX_WORDS = 12;
/** A link or a word longer than this is left as it is, and one link is joined at most this many times: 2 MB of text stays quick. */
const MAX_LINK = 8192;
/** More spaces than this in a row are a gap in the text, not part of a link. */
const MAX_GAP = 8;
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
  if (/magnet:/i.test(word)) return -1;
  let at = -1;
  for (const m of word.matchAll(LINK_START)) {
    if (m.index === 0 || !/[a-z0-9_=&?/%]/i.test(word[m.index - 1])) at = m.index;
  }
  return at;
}

/** A `;` at the end of a link: another part of the same value follows. */
const goesOnAfterSemicolon = (link: string, word: string): boolean => /(?:;|%3B)$/i.test(link) && ANY_VALUE.test(word);

/**
 * How many of the words after a link belong to it. `words` are the ones left on its line. `whole`: the link and these
 * words are all there is on the line, or between the quotes.
 */
function sameLine(link: string, words: readonly string[], whole: boolean): number {
  if (words.length === 0) return 0;
  const query = link.includes('?');
  const quoted = query ? link.lastIndexOf('="') : -1;
  if (quoted >= 0 && !link.includes('"', quoted + 2)) {
    const close = words.findIndex((w) => w.includes('"'));
    if (close >= 0) return close + 1;
  }
  // A quote or bracket that opened no value is the end of the link.
  if (/["<>]/.test(quoted >= 0 ? link.slice(0, link.indexOf('="')) : link)) return 0;
  if (query && goesOnAfterSemicolon(link, words[0])) return 1;
  if (link.includes('#') || endsLikeFile(link)) return 0;
  const lower = link.toLowerCase();
  const name = lower.lastIndexOf('filename');
  if (query && lower.includes('attachment') && name >= 0 && /^filename\*?(?:=|%3d)[^&]*$/.test(lower.slice(name))) {
    const end = words.findIndex((w) => w.includes('?') || NEXT_VALUE.test(w) || endsLikeFile(w));
    if (end >= 0 && !words[end].includes('?')) return end + 1;
  }
  if (!whole || words.some((w) => /^[([{?&]/.test(w)) || words.slice(0, -1).some((w) => w.includes('?'))) return 0;
  const last = words[words.length - 1];
  return (query ? NEXT_VALUE : FIRST_VALUE).test(last) && (query || /^https?:\/\/[^/?#]+\/[^?#]/i.test(link)) ? words.length : 0;
}

/** Whether the first word of the next line goes on with the link. A lone word never does: it may be a password or a name. */
function nextLine(link: string, word: string): boolean {
  if (/["<>]/.test(link)) return false;
  if (!link.includes('?')) return /^\?[a-z0-9_.*[\]%-]+=/i.test(word);
  if (NEXT_VALUE.test(word)) return true;
  if (link.endsWith('&')) return KEY_VALUE.test(word);
  // The link stopped inside an escape, and the next word finishes it.
  const cut = /%[0-9a-f]?$/i.exec(link);
  if (cut) return /^[0-9a-f]{2}/i.test(cut[0].slice(1) + word) && /[=&%]/.test(word);
  return goesOnAfterSemicolon(link, word);
}

const lineBreaks = (gap: string): number => gap.replace(/\r\n?/g, '\n').split('\n').length - 1;
const endsLink = (word: string): boolean => word.length > MAX_LINK || linkStart(word) >= 0 || /magnet:/i.test(word) || BARE_HASH.test(word) || NO_SCHEME_LINK.test(word);

/** The same text with each link that holds raw spaces or line breaks written as one plain link. */
export function joinLinks(text: string): string {
  const src = text ?? '';
  if (!/https?:\/\//i.test(src)) return src;
  const words: string[] = [];
  const gaps: string[] = []; // gaps[i] is what stands before words[i]
  let at = 0;
  for (const m of src.matchAll(WORD)) {
    gaps.push(src.slice(at, m.index));
    words.push(m[0]);
    at = m.index + m[0].length;
  }
  const newLine = (i: number): boolean => i >= words.length || lineBreaks(gaps[i]) > 0;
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
      const wrapped = newLine(last + 1);
      let take = 0;
      if (wrapped) {
        const w = words[last + 1];
        if (lineBreaks(gaps[last + 1]) === 1 && !endsLink(w) && nextLine(link, cut(w))) take = 1;
      } else {
        const ahead: string[] = [];
        let shut = false;
        let k = last + 1;
        while (!shut && ahead.length < MAX_WORDS && !newLine(k) && gaps[k].length <= MAX_GAP && !endsLink(words[k])) {
          ahead.push(cut(words[k]));
          shut = cut(words[k]) !== words[k];
          k++;
        }
        const alone = before === '' && (i === 0 || newLine(i)) && newLine(k);
        take = sameLine(link, ahead, shut || alone);
      }
      if (take === 0) break;
      for (let k = last + 1; k <= last + take; k++) {
        const w = cut(words[k]);
        link += (wrapped ? '' : '%20'.repeat(gaps[k].length)) + w;
        rest = words[k].slice(w.length);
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
  const joined = joinLinks(trimUnseen(text ?? ''));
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

/** A link another app handed over as a link: all of it is the link, whatever is in it. Null when it is no web link. */
export function linkFromApp(raw: string): string | null {
  const t = (raw ?? '').trim();
  const m = WEB_LINK.exec(t);
  if (!m) return null;
  // What follows a bare site is words: there is no path or query they could be in.
  if (!m[1]) return trimEnding(m[0], '.,;:!?');
  return escapeQuotes(t.replace(/[\t\r\n]+/g, '').replace(/\s/g, '%20'));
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
