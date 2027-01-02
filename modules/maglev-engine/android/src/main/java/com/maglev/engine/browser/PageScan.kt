package com.maglev.engine.browser

import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * One thing the injected page script found. [type] is `video`, `audio`, `image`, `meta-image`, `meta-video`, `caption` or `link`.
 * [name] is the row's own name when the page gave one (an embed's title), else null. [download] is an explicit anchor filename hint, possibly empty. [mime] is the playlist type the
 * page declares for an address whose ending does not identify the file.
 */
data class ScanEntry(val url: String, val type: String, val width: Int, val height: Int, val name: String? = null, val embedUrl: String? = null, val slot: Int = 0, val playerTitle: String? = null, val mime: String? = null, val download: String? = null)

/** What one report from the page holds. [wikiPage]: the document is a wiki's page about a file, though its address ends like the file's. */
data class ScanReport(val entries: List<ScanEntry>, val eme: Boolean, val blob: Boolean, val userAgent: String? = null, val locked: Boolean = false, val wikiPage: Boolean = false)

// Use the same title rules before either scanner gives an item its first usable name.
private const val PLAYER_TITLE_JS = """
  // Compare with the document that owns the player, including when it lives in an iframe.
  var titleHost = '';
  try { titleHost = new URL(document.URL || document.baseURI).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) {}
  var titleSite = titleHost.split('.').slice(0, -1).join('.');
  var titleText = /[a-z0-9\u00c0-\u1fff\u3040-\ud7ff]/i;
  try { titleText = new RegExp('[\\p{L}\\p{N}]', 'u'); } catch (e) {}
  function playerTitle(pt){
    pt = typeof pt === 'string' ? pt.slice(0, 120)
      .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
      .replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+${'$'}/g, '') : '';
    // A player often mounts with a control label before it learns the episode name.
    var label = pt.toLowerCase().replace(/^www\./, '');
    if (pt && (label === titleHost || label === titleSite || !titleText.test(pt) || /^(?:[a-z0-9-]+\.)+(?:[a-z0-9-]+[/:?#]|[a-z]{2,}${'$'})/i.test(pt)
        || /^(?:play(?: video| audio)?|(?:video|audio|media)(?: player)?|player|home|downloads?|untitled|loading|redirecting)[\s.!…]*${'$'}/i.test(pt)
        || /^(?:https?:|about:|blob:|data:|file:|just a moment|attention required|checking your browser|one moment|please wait)/i.test(pt)
        || /\.(?:m3u8|mpd)(?:[?#]|${'$'})/i.test(pt))) pt = '';
    return pt;
  }
"""

private const val DASH_ROOT_JS = """
  function dashRoot(text){
    var at = 0, end;
    while (at < text.length && /\s/.test(text.charAt(at))) at++;
    if (text.slice(at, at + 5) === '<?xml') {
      end = text.indexOf('?>', at + 5);
      if (end < 0) return '';
      at = end + 2;
    }
    for (;;) {
      while (at < text.length && /\s/.test(text.charAt(at))) at++;
      if (text.slice(at, at + 4) !== '<!--') return text.slice(at);
      end = text.indexOf('--', at + 4);
      if (end < 0 || text.charAt(end + 2) !== '>') return '';
      at = end + 3;
    }
  }
"""

/**
 * Reads playlists that are written out as text. [names] answers what one is ([m], empty for no playlist) and the
 * playlists it names ([rows]): the qualities of an HLS main playlist, or where a DASH one says it lives. [inside] finds
 * such playlists in a script, quoted or in base64, and in the data: addresses there.
 *
 * A quality whose sound is a list of its own is left out: saved by itself it would be a silent film. So is an address
 * with a placeholder in it. The pieces a playlist names are no files, so a playlist that names only those gives no row.
 */
internal const val PLAYLIST_TEXT_JS = """
  var HLS = 'application/vnd.apple.mpegurl', DASH = 'application/dash+xml', TEXT_CAP = 262144;
  function address(raw, base){
    if (!raw || raw.length > 2048 || /[{}<>\s"\\]/.test(raw)) return '';
    try {
      var url = new URL(raw, base);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href.length > 2048) return '';
      return /(?:^|\/)(?:ads?|advertisement|preroll|beacon|pixel)(?:[.\/]|$)/i.test(url.pathname) ? '' : url.href.split('#')[0];
    } catch (e) { return ''; }
  }
  function fields(line){
    var out = {}, field = /([A-Z0-9-]+)=(?:"([^"]*)"|([^",]*))(?:,\s*|$)/y, pair;
    field.lastIndex = line.indexOf(':') + 1;
    while (field.lastIndex < line.length && (pair = field.exec(line))) out[pair[1]] = pair[2] === undefined ? pair[3] : pair[2];
    return out;
  }
  $DASH_ROOT_JS
  function names(text, base){
    var rows = [], m, url;
    text = text.replace(/^\s+/, '');
    var dashText = dashRoot(text);
    if (/^<MPD[\s>]/.test(dashText)) {
      // One way to match only: two parts that both take spaces would keep the tab busy for minutes on a long run of them.
      m = /<Location(?:\s[^>]{0,200})?>([^<]{1,2200})<\/Location>/.exec(dashText);
      url = m && address(m[1].trim().replace(/&amp;/g, '&'), base);
      return { m: DASH, rows: url ? [{ u: url, m: DASH }] : [] };
    }
    if (!/^#EXTM3U(?:\s|$)/.test(text)) return { m: '', rows: rows };
    // By group of sounds: whether one of them is part of the quality itself.
    var sounds = {}, next = null, best = {}, seen = false;
    text.split(/\r?\n|\r/).forEach(function(raw){
      var line = raw.trim(), a, id;
      if (/^#EXT-X-MEDIA:/.test(line)) {
        a = fields(line);
        id = '@' + a['GROUP-ID'];
        if (a.TYPE === 'AUDIO') sounds[id] = sounds[id] || !a.URI;
      } else if (/^#EXT-X-STREAM-INF:/.test(line)) next = fields(line);
      else if (line && line.charAt(0) !== '#') {
        if (next) rows.push({ a: next, raw: line });
        next = null;
      }
    });
    rows = rows.filter(function(row){
      row.size = /^(\d{1,5})x(\d{1,5})$/i.exec(row.a.RESOLUTION || '');
      row.rate = Number(row.a.BANDWIDTH) || 0;
      row.seen = !!row.size || !row.a.CODECS || !row.a.CODECS.split(',').every(function(c){ return /^\s*(?:mp4a|ac-3|ec-3|opus|flac|mp3)/i.test(c); });
      row.u = address(row.raw, base);
      return row.u && (row.a.AUDIO === undefined || sounds['@' + row.a.AUDIO]);
    });
    rows.forEach(function(row){ seen = seen || row.seen; });
    // One row for each height, the best of it. The sound alone counts only where there is no picture at all.
    rows.forEach(function(row){
      var key = row.size ? row.size[2] : row.u;
      if ((!seen || row.seen) && (!best[key] || best[key].rate < row.rate)) best[key] = row;
    });
    rows = Object.keys(best).map(function(key){ return best[key]; }).sort(function(a, b){ return a.rate - b.rate; }).slice(-6);
    return { m: HLS, rows: rows.map(function(row){
      return { u: row.u, m: HLS, w: row.size ? Number(row.size[1]) : undefined, h: row.size ? Number(row.size[2]) : undefined };
    }) };
  }
  function unbase(s){
    try {
      s = s.replace(/\\/g, '');
      if (s.indexOf('%') >= 0) s = decodeURIComponent(s);
      return atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, ''));
    } catch (e) { return ''; }
  }
  // The text in the quotes around [at], with its escapes undone. A script can hold JSON as text, so quotes and escapes
  // can be one inside the other. A page can also have a script that is nothing but the playlist.
  function quoted(s, at){
    var from = at - 1, deep = 0, end = at, q, n;
    while (from >= 0 && at - from < 20 && /\s/.test(s.charAt(from))) from--;
    if (from < 0) return s.slice(at, at + TEXT_CAP);
    q = s.charAt(from);
    if (q !== '"' && q !== "'" && q !== '`') return '';
    while (s.charAt(from - 1 - deep) === '\\' && deep < 8) deep++;
    while ((end = s.indexOf(q, end + 1)) >= 0 && end - at <= TEXT_CAP) {
      n = 0;
      while (s.charAt(end - 1 - n) === '\\') n++;
      if (deep ? n === deep : n % 2 === 0) return unescaped(s.slice(at, end - deep), deep);
    }
    return '';
  }
  function unescaped(s, deep){
    for (var i = 0; i <= deep && i < 3; i++) s = s.replace(/\\(?:u([0-9a-f]{4})|x([0-9a-f]{2})|([\s\S]))/gi, function(all, u, x, c){
      if (u || x) return String.fromCharCode(parseInt(u || x, 16));
      return c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c === '\n' ? '' : c;
    });
    return s;
  }
  // What a data: address holds: a playlist, or text that names the address of one.
  function data(s, at, base){
    var head = /data:(?:(?:application|audio|video|text)\/(?!javascript|css|wasm|(?:x-)?font)[\w.+-]*)?((?:;[\w.=-]+)*),/iy, m, body, found, one, rows = [];
    head.lastIndex = at;
    if (!(m = head.exec(s))) return rows;
    body = s.slice(head.lastIndex, head.lastIndex + TEXT_CAP);
    if (/;base64$/i.test(m[1])) body = unbase(/^(?:[\w+\/=-]|\\\/|%2[BF]|%3D)*/i.exec(body)[0]);
    else try { body = decodeURIComponent(/^[^"'`\s<>\\]*/.exec(body)[0]); } catch (e) { return rows; }
    found = names(body, base);
    if (found.m) return found.rows;
    one = /https?:\/\/[^\s"'<>\\{}]{1,2048}?\.(m3u8|mpd)(?:[?#][^\s"'<>\\{}]*)?(?=[\s"'<>\\]|$)/gi;
    while (rows.length < 5 && (m = one.exec(body))) if ((found = address(m[0], base))) rows.push({ u: found, m: m[1].toLowerCase() === 'mpd' ? DASH : HLS });
    return rows;
  }
  // Every kind of place has ten tries, so a script full of pictures in base64 costs no more than another.
  function inside(s, base){
    var out = [], had = {};
    [['#EXTM3U', function(at){ return names(quoted(s, at), base).rows; }],
     ['<MPD', function(at){
       var end = s.indexOf('</MPD>', at);
       return names(unescaped(s.slice(at, Math.min(end < 0 ? s.length : end, at + TEXT_CAP)), 0), base).rows;
     }],
     ['I0VYVE0zV', function(at){ return names(unbase(/^(?:[\w+\/=-]|\\\/)*/.exec(s.slice(at, at + TEXT_CAP))[0]), base).rows; }],
     ['data:', function(at){ return data(s, at, base); }]].forEach(function(kind){
      var at = -1, tries = 0;
      while (tries++ < 10 && (at = s.indexOf(kind[0], at + 1)) >= 0) kind[1](at).forEach(function(row){
        if (had[row.u]) return;
        had[row.u] = true;
        out.push(row);
      });
    });
    return out;
  }
"""

/**
 * The page scan: the script we inject and the parser for what it sends back.
 * Everything the page sends is untrusted: [parse] checks the nonce, the size and every field.
 */
object PageScan {
    /** The only name the page sees. The bridge has one method. */
    const val BRIDGE_NAME = "MaglevScan"
    const val MAX_REPORT_CHARS = 256 * 1024
    const val MAX_ENTRIES = 300
    const val MAX_URL_CHARS = 2048
    const val MAX_UA_CHARS = 512
    private val types = setOf("video", "audio", "image", "meta-image", "meta-video", "caption", "link", "pdf", "more-image")
    const val PDF_MIME = "application/pdf"
    /** What a file is when only its type, not its address, says that it is a PDF. */
    internal val PDF = Classified("document", "pdf", null, false)

    /**
     * Installs the scan: finds media, large images, og tags and file links; reads what the page says about its own
     * video (structured data, player meta tags, lazy media attributes, media addresses in inline scripts and in a
     * player's data- settings, known video embeds); reports on DOM changes at most once a second; wraps
     * `navigator.requestMediaKeySystemAccess` to report DRM once. Placeholder `%NONCE%` is replaced per page load.
     * Running it again with the same nonce only triggers a rescan. Injected into the main frame only
     * (`evaluateJavascript` runs there); [FrameScan] runs the same sources in every other frame.
     */
    private fun mainScript(nonce: String): String = """
(function(){
  var B = window.MaglevScan, N = "$nonce", address = document.URL;
  if (!B) return;
  if (window.__maglevN === N) { if (window.__maglevScanNow) window.__maglevScanNow(false); return; }
  // An address change inside the page brings a new scan. Left running, each old one would read the whole page again on
  // every change, for reports nobody takes any more.
  try { if (window.__maglevScanStop) window.__maglevScanStop(); } catch (e) {}
  window.__maglevN = N;
  var emeSent = false, lockSent = false, wikiSent = false;
  // Many players ask which protection the phone has before they load anything, so only lock() warrants a warning.
  function eme(){ if (emeSent) return; emeSent = true; post({ items: [], eme: true }); }
  // Protected media really plays here: the browser met encrypted data, or a player holds keys.
  function lock(){ if (lockSent) return; lockSent = emeSent = true; post({ items: [], eme: true, locked: true }); }
  // The UA this page was served to, reported once per page load. Frames of the page share it.
  setTimeout(function(){ try { post({ items: [], ua: navigator.userAgent }); } catch (e) {} }, 0);
${sources(max = 500, scanExtra = "      if (m.mediaKeys) lock();", after = "    var blob = blobSeen && !blobSent;\n    if (blob) blobSent = true;\n    if (list.length || blob) post({ items: list, blob: blob });\n    if (!wikiSent && FILE.test(document.URL) && wikiPage(new URL(document.URL))) { wikiSent = true; post({ items: [], wikiPage: true }); }")}
  try {
    var nav = navigator, orig = nav.requestMediaKeySystemAccess;
    if (orig && !orig.__mg) {
      var w = function(){ eme(); return orig.apply(this, arguments); };
      w.__mg = 1;
      nav.requestMediaKeySystemAccess = w;
    }
  } catch (e) {}
  try { listen(document, 'encrypted', lock, true); } catch (e) {}
  window.__maglevScanStop = stop;
  window.__maglevScanNow = function(reset){ if (reset) { sent = {}; titled = {}; typed = {}; downloaded = {}; count = 0; budget = 200000; look = 2000000; scriptsSeen = new WeakMap(); longText = new WeakMap(); } if (timer) { clearTimeout(timer); timer = 0; } scan(); };
  scan();
})();
"""

    /**
     * The scan both scripts run: every source, the per-script cap and the DOM-change triggers. [post] sends one
     * report; [scanExtra] runs inside the media loop (the main frame's DRM note); [after] is what a finished scan
     * does with its list. Shared so the main-frame scan and the every-frame scan can't drift apart.
     */
    internal fun sources(max: Int, scanExtra: String, after: String, frame: Boolean = false, post: String = "function post(o){ try { o.n = N; o.documentUrl = address; B.report(JSON.stringify(o)); } catch (e) {} }"): String {
        // A frame too small to show a player is a tracker: it reports nothing while it is that small (a resize is a
        // rescan), where the main frame always has a real window.
        return """
  var sent = {}, known = {}, revisit = false, count = 0, MAX = $max, timer = 0, last = 0, blobSeen = false, blobSent = false;
  // Where players keep their settings. At most 60 elements are read, and an element inside a link is a preview.
  var DATA = ['data-setup', 'data-config', 'data-player', 'data-stream', 'data-sources', 'data-video', 'data-video-url', 'data-video-src', 'data-file', 'data-hls', 'data-dash', 'data-mp4'];
  // How far a page's long scripts are searched for an address, over all of them, and what was found in each.
  var look = 2000000, longText = new WeakMap();
  // Script text rarely changes: one WeakMap keeps a rescan from regexing the same bundles every second.
  var titled = {}, typed = {}, typedNow = {}, downloaded = {}, live = {}, forceReport = false, scriptKeys = new WeakMap(), collecting = null;
  var scriptsSeen = new WeakMap(), budget = 200000;
  // Set while a search result inside a web component is read. [eyes] watches the page, [eyed] says for which components.
  var inside = false, eyes = null, eyed = new WeakSet(), roots = [];
  var WATCH = { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href', 'download', 'srcset', 'data-src', 'data-video-src', 'content', 'title', 'type', 'kind', 'hidden', 'data-maglev-hid', 'data-lazy-src'].concat(DATA) };
  // Generated by scripts/gen-file-registry.js. Check the resolved path before spending a report slot.
  var FILE = /\.(?:mp4|m4v|webm|mkv|mov|avi|wmv|flv|mpg|mpeg|ogv|3gp|m2ts|mxf|vob|mp3|m4a|aac|flac|ogg|opus|wav|wma|m4b|aiff|ape|caf|mka|wv|m3u8|mpd|pdf|epub|mobi|djvu|azw3|cbz|cbr|doc|docx|xls|xlsx|ppt|pptx|odt|ods|odp|txt|rtf|csv|md|nfo|fb2|xlsm|ppsx|zip|rar|7z|tar|gz|tgz|bz2|tbz2|xz|txz|zst|lz|lz4|cab|bz|gzip|lzma|zipx|srt|vtt|ttml|dfxp|ass|ssa|sub|torrent|apk|exe|msi|msix|appx|dmg|pkg|deb|rpm|flatpak|ipa|bat|cmd|scr|xapk|aab|apkm|apks|iso|gguf|parquet|stl|3mf)(?:[?#]|${'$'})/i;
  var EXTRA_NAME = /\.(?:ts|jpg|jpeg|png|gif|webp|avif|bmp|svg|heic)${'$'}/i;
  var INSTALLER = /\.(?:apk|exe|msi|msix|appx|dmg|pkg|deb|rpm|flatpak|ipa|bat|cmd|scr|xapk|aab|apkm|apks)${'$'}/i;
  function downloadName(raw){
    if (typeof raw !== 'string') return undefined;
    var name = raw.split(/[\/\\]/).pop().replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff<>:"|?*]/g, '').trim().replace(/^\.+|\.+${'$'}/g, '');
    if (name.length <= 120) return name;
    var dot = name.lastIndexOf('.');
    var suffix = dot > 0 && name.length - dot <= 8 ? name.slice(dot) : '';
    return name.slice(0, 120 - suffix.length).replace(/[\ud800-\udbff]${'$'}/, '').trim() + suffix;
  }
  function smoothPath(path){ return /\.isml?\/manifest$/i.test(path); }
  var WATCH_LIST = /(?:^|\/)watch\/m3u8\/?$/i;
  // A wiki that runs MediaWiki gives every file a page of its own, "/wiki/File:Title.webm", with more pages for its
  // subtitles and its discussion. File names can't hold a colon there, so a link that the wiki wrote with a name like
  // that leads to a page. Three links stay: one under another page's name, since a special page can send the file
  // itself, one the wiki marks as external, and one to another wiki with a different address scheme. The top of another
  // site is no sign of a wiki there. What made the page is looked up once a scan: a page that is no wiki can list
  // thousands of files with a colon in their names.
  var isWiki = false, wikiAsked = -1;
  function wikiPage(url, external){
    try {
      var path = decodeURIComponent(url.pathname), at = path.lastIndexOf('/') + 1, here = new URL(document.URL);
      if (!/^[^:]+:[^:]/.test(path.slice(at)) || path.slice(0, at).indexOf(':') >= 0) return false;
      var folder = url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1), other = url.host !== here.host;
      if ((external || other) && here.pathname.slice(0, here.pathname.lastIndexOf('/') + 1) !== folder || (other && folder === '/')) return false;
      if (isWiki || wikiAsked === last) return isWiki;
      wikiAsked = last;
      isWiki = /^MediaWiki\b/.test(document.querySelector('meta[name="generator"]').getAttribute('content'));
      return isWiki;
    } catch (e) { return false; }
  }
  function fileAddress(href, download, external){
    if (typeof href !== 'string' || !href || href.length > 2048 || /^\s*#/.test(href)) return '';
    // Skip URL parsing for ordinary navigation links. The raw check is only a cheap rejection.
    if (download == null && !FILE.test(href) && !/^[^?#]*%/.test(href) && !smoothPath(href.split(/[?#]/, 1)[0]) && !WATCH_LIST.test(href.split(/[?#]/, 1)[0])) return '';
    try {
      var url = new URL(href, document.baseURI);
      if (!/^https?:${'$'}/.test(url.protocol) || url.username || url.password) return '';
      if (download != null) return href.trim() && url.href;
      if (smoothPath(url.pathname) || WATCH_LIST.test(url.pathname)) return url.href;
      var tail = decodeURIComponent(url.pathname.substring(url.pathname.lastIndexOf('/') + 1));
      return !/[\/\\\x00-\x1f\x7f-\x9f?#]/.test(tail) && FILE.test(tail) && !wikiPage(url, external) ? url.href : '';
    } catch (e) { return ''; }
  }
  function isSubtitleLink(href){
    try { return /\.(?:srt|vtt|ttml|dfxp|ass|ssa|sub)${'$'}/i.test(new URL(href, document.baseURI).pathname); } catch (e) { return false; }
  }
  $post
  function abs(u){ try { return new URL(u, document.baseURI).href; } catch (e) { return ''; } }
  function mediaKey(t, u){ return (t === 'meta-video' ? 'video' : t) + ' ' + u; }
  $PLAYER_TITLE_JS
  function push(list, u, t, w, h, nm, embed, pt, mime, download){
    if (!u || typeof u !== 'string') return;
    if (/^blob:/i.test(u)) { if (!inside && (t === 'video' || t === 'audio')) blobSeen = true; return; }
    if (/^data:/i.test(u)) return;
    // A frame declares media only: its images and file links are the page's own scan's to read.
    if ($frame && t !== 'video' && t !== 'audio' && t !== 'meta-video' && t !== 'caption') return;
    u = abs(u);
    if (u.length > 2048 || !/^https?:/i.test(u)) return;
    var k = mediaKey(t, u);
    // Cache only admitted keys. Reuse them while the same script still declares them.
    if (collecting && (sent[k] || known[k] || count < MAX)) collecting[k] = collecting[k] || mime || '';
    pt = playerTitle(pt);
    // A title, playlist type or download name may arrive after the address. Send each once without taking another URL slot.
    // Keep one report for each stronger kind of evidence, so a placeholder can give way to an installer warning.
    var downloadEvidence = 0;
    if (download != null) downloadEvidence |= 1;
    if (download) downloadEvidence |= 2;
    if (FILE.test(download) || EXTRA_NAME.test(download)) downloadEvidence |= 4;
    if (INSTALLER.test(download)) downloadEvidence |= 8;
    if (sent[k]) {
      if ($frame) live[k] = sent[k];
      if (typedNow[k]) mime = undefined;
      if (mime) typedNow[k] = true;
      if ((!pt || titled[k]) && (!mime || typed[k] === mime) && !(downloadEvidence & ~(downloaded[k] || 0))) return;
    }
    // Frame retries may repeat a known item but never create a second allowance.
    if (!sent[k] && (!$frame || !known[k])) {
      if (count >= MAX) return;
      if ($frame) known[k] = count + 1;
      count++;
    }
    if (pt) titled[k] = true;
    if (mime) { typed[k] = mime; typedNow[k] = true; }
    if (downloadEvidence) downloaded[k] = (downloaded[k] || 0) | downloadEvidence;
    sent[k] = $frame ? (live[k] = known[k]) : 1;
    // Stay below both native report limits, even with long addresses and player titles.
    if (list.length >= 50) post({ items: list.splice(0) });
    list.push({ u: u, slot: known[k], embed: embed, pt: pt || undefined, m: mime, d: download, t: t, w: w | 0, h: h | 0, nm: typeof nm === 'string' ? nm.slice(0, 120) : '' });
  }
  function best(s){
    var out = '', bw = 0;
    String(s || '').split(',').forEach(function(p){
      var a = p.trim().split(/\s+/); if (!a[0]) return;
      var v = parseFloat(a[1] || '1') || 1;
      if (v >= bw) { bw = v; out = a[0]; }
    });
    return out;
  }
  function asText(v){ return typeof v === 'string' ? v : (v && typeof v.url === 'string' ? v.url : ''); }
  // A media object in JSON-LD, wherever it sits in the graph: contentUrl is the file, embedUrl the video player.
  function schemaType(types, name){
    var values = Array.isArray(types) ? types : [types];
    return values.some(function(t){ return typeof t === 'string' && t.replace(/^https?:\/\/schema\.org\//i, '') === name; });
  }
  function directKind(u, format){
    if (!fileAddress(u, '') || /^\s*\?/.test(u)) return '';
    var path;
    try { path = decodeURI(playerPath(u)); } catch (e) { return ''; }
    if (!path) return '';
    if (/\.(?:mp3|m4a|aac|flac|ogg|opus|wav|wma|m4b)$/i.test(path)) return 'audio';
    if (/\.(?:mp4|m4v|webm|mov|mkv|ogv)$/i.test(path)) return 'video';
    // MediaObject includes artwork. Only use an encoding hint on a path without a file extension.
    if (/\.[^/]+$/.test(path) || typeof format !== 'string') return '';
    var mime = format.split(';', 1)[0].trim().toLowerCase();
    if (/^audio\/(?:mpeg|mp4|aac|flac|ogg|opus|wav|webm)$/.test(mime)) return 'audio';
    return /^video\/(?:mp4|webm|quicktime|ogg)$/.test(mime) ? 'video' : '';
  }
  function structured(o, list, depth, episode){
    if (!o || typeof o !== 'object' || depth > 8) return;
    if (Object.prototype.toString.call(o) === '[object Array]') { for (var i = 0; i < o.length; i++) structured(o[i], list, depth + 1, episode); return; }
    var t = o['@type'], title = o.name || episode, podcast = schemaType(t, 'PodcastEpisode');
    if (schemaType(t, 'VideoObject')) {
      push(list, asText(o.contentUrl), 'video', 0, 0, null, undefined, title);
      var e = embedPage(asText(o.embedUrl));
      if (e) push(list, e, 'video', 0, 0, o.name, abs(asText(o.embedUrl)));
    } else if (schemaType(t, 'AudioObject')) {
      push(list, asText(o.contentUrl), 'audio', 0, 0, null, undefined, title);
    } else if (podcast || schemaType(t, 'MediaObject')) {
      var u = asText(o.contentUrl), kind = directKind(u, o.encodingFormat);
      if (kind) push(list, u, kind, 0, 0, null, undefined, title);
    }
    for (var k in o) if (k !== '@context') {
      var enclosure = podcast && /^(?:associatedMedia|encoding|audio|video)$/.test(k);
      structured(o[k], list, depth + 1, enclosure ? title : undefined);
    }
  }
  // A known video embed's player address as the video's own page, so the row reads it like any video link.
  function embedPage(u){
    if (!u) return '';
    u = abs(u);
    if (u.length > 2048) return '';
    var m;
    // videoseries and live_stream are 11 characters too, but they are lists and channels, not one video.
    if ((m = /^https?:\/\/(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})(?:[/?#]|${'$'})/i.exec(u)) && m[1] !== 'videoseries' && m[1] !== 'live_stream') return 'https://www.youtube.com/watch?v=' + m[1];
    if ((m = /^https?:\/\/(?:www\.)?dailymotion\.com\/embed\/video\/([A-Za-z0-9]+)(?:[/?#_]|${'$'})/i.exec(u)) ||
        (m = /^https?:\/\/geo\.dailymotion\.com\/player(?:\/[^/?#]+)?\.html\?(?:[^#]*&)?video=([A-Za-z0-9]+)(?:[&#]|${'$'})/i.exec(u))) return 'https://www.dailymotion.com/video/' + m[1];
    if ((m = /^https?:\/\/player\.vimeo\.com\/video\/([0-9]+)(?:[/?#]|${'$'})/i.exec(u))) return 'https://vimeo.com/' + m[1];
    return '';
  }
  // Page data often escapes an address: a slash as \/ or by its character code, a quote as \" inside quoted JSON.
  function plain(s){
    // The optional part makes every run of backslashes match once, so a long run is not tried again from each of its own.
    return s.replace(/\\+(?:(?:u00|x)([2-7][0-9a-f])|(["'\/]))?/gi, function(all, code, c){
      return c || (!code ? all : /5c/i.test(code) ? '' : String.fromCharCode(parseInt(code, 16)));
    });
  }
  // Some pages keep an address in base64 until play. It is one when the text decodes to a whole media address or
  // playlist: a page or a picture in base64 is of no use here. Quoted, so [addresses] reads it like any other.
  function decoded(s){
    var out = '', found = 0, tries = 0, at = -1, m, u;
    while (found < 10 && tries++ < 200 && (at = s.indexOf('aHR0c', at + 1)) >= 0) {
      // Inside another address it is that one's business: a picture service names its picture this way.
      if (at && !/["'`=(\s]/.test(s.charAt(at - 1))) continue;
      m = /^([\w+\/-]{16,2800})=*(?:["'`)\s]|$)/.exec(plain(s.slice(at, at + 3000)));
      if (!m) continue;
      try { u = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { continue; }
      if (!/^https?:\/\/[^"'\s<>{}\\\x00-\x1f\x7f-\xff]+$/i.test(u) || (!/\.(?:m3u8|mpd|isml?\/manifest|mp4|webm|mp3|m4a|aac|flac|ogg|opus|wav|wma|m4b)(?:[?#]|$)/i.test(u) && !WATCH_LIST.test(playerPath(u)))) continue;
      out += '\n\0\n"' + u + '"';
      found++;
    }
    return out;
  }
  // A long script is mostly not about the video. Keep the text around each media address or playlist type, so it
  // costs the text budget no more than a short script does.
  function around(s){
    var out = '', end = 0, m, from, to, edge = /["'\s<>]/;
    var re = /\.(?:m3u8|mpd|isml?\/manifest|mp4|webm|mp3|m4a|aac|flac|ogg|opus|wav|wma|m4b)\b|watch\\*\/m3u8\b|\b(?:mime)?type\\*["']?\s*:\s*\\*["'](?:hls|dash|smooth|mss|(?:application|audio).{1,16}(?:mpegurl|apple\.mpegurl|(?:dash|ms-sstr).{1,6}xml))\s*(?:;|\\*["'])/gi;
    while (out.length < 20000 && (m = re.exec(s))) {
      if (m.index < end) continue;
      from = Math.max(end, m.index - 600);
      to = Math.min(s.length, m.index + 600);
      // A signed address can be longer than that. Stop on a character no address holds.
      while (from > end && from > m.index - 2100 && !edge.test(s.charAt(from))) from--;
      while (to < s.length && to < m.index + 2100 && !edge.test(s.charAt(to))) to++;
      to = Math.min(s.length, to + 1);
      // The separator tells addresses() where a piece starts, so two far apart pieces never read as one entry.
      out += (from > end ? '\n\0\n' : '') + s.slice(from, to);
      end = to;
    }
    return out;
  }
  // The text of a script worth reading: all of a short one, the parts about media of a long one.
  function relevant(el, txt){
    var saved = longText.get(el);
    // Once the search limit is used up, a long script is read like any other: its start, out of the text budget.
    if (txt.length <= 20000 || ((!saved || saved.raw !== txt) && look <= 0)) return txt;
    if (!saved || saved.raw !== txt) {
      var part = txt.slice(0, Math.max(20000, look));
      look -= part.length;
      saved = { raw: txt, near: (decoded(part) + '\n\0\n' + around(part)).replace(/^\s*\0\s*|\s*\0\s*${'$'}/g, '') };
      longText.set(el, saved);
    }
    return saved.near;
  }
  // Inline configuration can list an ad break or the individual pieces alongside the player.
  // Check only the resolved path. The query can contain any text, including another address.
  function playerPath(raw){
    var path;
    try { path = new URL(raw, document.baseURI).pathname; } catch (e) { return ''; }
    if (/(?:^|\/)(?:ads?|advertisement|preroll|beacon|pixel)(?:[./]|$)/i.test(path) ||
        /\.(?:m4s|m4f|cmfv|cmfa|key)$/i.test(path) ||
        /\/(?:init(?:[-_.]\d+)?|(?:seg(?:ment)?|frag(?:ment)?|chunk)[-_.]?\d+)(?:\.(?:mp4|aac|m4a|webm))?$/i.test(path)) return '';
    return path;
  }
  function playlistPath(u){
    var path = playerPath(u);
    return path && !((FILE.test(path) && !/\.txt$/i.test(path)) || EXTRA_NAME.test(path) || /\.(?:html?|css|js|json)$/i.test(path));
  }
  function format(value){
    var kind = (value || '').split(';', 1)[0].trim();
    return /^(?:hls|dash|smooth|mss|audio\/(?:x-|vnd\.apple\.)?mpegurl|application\/(?:(?:x-)?mpegurl|octet-stream-m3u8|vnd\.apple\.mpegurl|vnd\.ms-sstr\+xml|dash\+xml))$/i.test(kind) ? kind : '';
  }
  function playlistMime(kind){
    if (/smooth|mss|ms-sstr/i.test(kind)) return 'application/vnd.ms-sstr+xml';
    return /dash/i.test(kind) ? 'application/dash+xml' : 'application/vnd.apple.mpegurl';
  }
  // Media addresses in text that is not markup: an inline script or a player's settings.
  function addresses(list, txt){
    var re, hit, guard = 0, open = [entry(null)], o, t;
    function entry(up){ return { key: {}, up: up, inside: 0, kids: [], hasSource: false }; }
    // An address that names a file is that file whatever the entry says. The next pass reads the media ones.
    function add(u, type){
      if (!u || guard >= 20 || !/^(?:https?:|\.{0,2})\/[^"'\\\s<>{}]{1,2048}$/i.test(u)) return;
      if (!playlistPath(u)) return;
      guard++;
      push(list, u, 'video', 0, 0, null, undefined, undefined, playlistMime(type));
    }
    txt = plain(txt);
    txt += decoded(txt);
    // An address with no ending counts only when its own entry says it is a playlist, or the player whose source or
    // sources hold that entry does. One pass over the braces and the quoted values: a brace inside a value is text
    // unless the value is JSON. Comments are skipped in short pieces, so text that only looks like one costs little.
    re = /[{}\]\0]|\/\/[^\n"'\0]{0,300}|\/\*[^\0]{0,500}?\*\/|([\w-]{1,64})["']?\s*:\s*(?:"(?![{[])([^"]*)"|'(?![{[])([^']*)')|\bsources?["']?\s*:\s*["']?(?:\[|(?={))/gi;
    while (guard < 20 && (hit = re.exec(txt))) {
      o = open[open.length - 1];
      t = hit[0].charAt(0);
      if (hit[1]) o.key[hit[1].toLowerCase()] = hit[2] || hit[3];
      else if (t === '/') {
        // After any other character it is part of an address or a pattern.
        if (hit.index && !/[\s;,(){}[\]]/.test(txt.charAt(hit.index - 1))) re.lastIndex = hit.index + 2;
      }
      else if (t === '\0') open = [entry(null)];
      else if (t === ']') o.inside = 0;
      else if (t === '{') { open.push(entry(o.inside ? o : null)); if (o.inside === 1) o.inside = 0; }
      else if (t !== '}') o.inside = /\[${'$'}/.test(hit[0]) ? 2 : 1;
      else {
        open.pop();
        // A piece of a long script can start inside an entry.
        if (!open.length) open.push(entry(null));
        var src = o.key.file || o.key.src;
        t = format(o.key.mimetype) || format(o.key.type);
        // A publisher may have a URL, but only a source with a media address displaces the player's URL.
        if (o.up && /^(?:https?:|\.{0,2})\//i.test(src || (t && o.key.url) || '')) {
          o.up.hasSource = true;
          if (!o.key.type && !o.key.mimetype) o.up.kids.push(src);
        }
        if (t) {
          add(src || (o.hasSource ? '' : o.key.url), t);
          for (hit = 0; hit < o.kids.length; hit++) add(o.kids[hit], t);
        }
      }
    }
    // A quoted address is an address; a bare "video.mp4" in code is not, and neither is a template with {braces}.
    re = /["'`]([^"'`\s<>{}]{0,2048}?(?:\.(?:m3u8|mpd|isml?\/manifest|mp4|webm|mp3|m4a|aac|flac|ogg|opus|wav|wma|m4b)|watch\/m3u8\/?)(?:[?#][^"'`\s<>{}]*)?)["'`]/gi;
    // Skip a short run of ads or pieces without spending all twenty media candidates on them.
    var inspected = 0;
    guard = 0;
    while (guard < 20 && inspected++ < 80 && (hit = re.exec(txt))) {
      var u = hit[1];
      if (u.indexOf('/') >= 0) {
        var path = playerPath(u);
        if (!path) continue;
        guard++;
        if (/\.(?:mp3|m4a|aac|flac|ogg|opus|wav|wma|m4b)$/i.test(path)) push(list, u, 'audio');
        else if (/\.(?:m3u8|mpd|isml?\/manifest|mp4|webm)$/i.test(path) || WATCH_LIST.test(path)) push(list, u, 'video');
      }
    }
  }
  // A poster can keep a real video at zero size until Play. Only measure likely ads.
  function hiddenAd(el, path){
    var label = (el.getAttribute('id') || '') + ' ' + (el.getAttribute('class') || '');
    return (/\b(ads?|advertisement|preroll|beacon|pixel)\b/i.test(label) || /(?:^|\/)(?:ads?|advertisement|preroll|beacon|pixel)(?:[./]|${'$'})/i.test(path)) &&
      (el.hidden || el.offsetWidth < 2 || el.offsetHeight < 2);
  }
  // Whether an element that only describes a player may add to the list. A blocked or hidden one says nothing, and one
  // inside a link previews another page.
  function describes(el){
    return el.getAttribute('data-maglev-hid') === null && !hiddenAd(el, '') && !(el.closest && el.closest('a[href],[data-maglev-hid]'));
  }
  // An open web component keeps its player out of the document's own searches, and no search finds the component. So the
  // first 4,000 elements of the page are asked one by one, for at most 20 components, those inside a component included.
  // One that is blocked, or sits in a link and so previews another page, is left alone.
  function components(){
    var out = [], from = [document], left = 4000, i, j, els, r;
    for (i = 0; i < from.length; i++) {
      els = i ? from[i].querySelectorAll('*') : document.getElementsByTagName ? document.getElementsByTagName('*') : [];
      for (j = 0; left > 0 && out.length < 20 && els[j]; j++) {
        left--;
        // In the page's own world a page can put anything under this name.
        try { r = els[j].shadowRoot; if (!r || r.nodeType !== 11 || !describes(els[j])) continue; } catch (e) { continue; }
        out.push(r);
        from.push(r);
        if (eyes && !eyed.has(r)) { eyed.add(r); eyes.observe(r, WATCH); }
      }
    }
    return out;
  }
  // What the document and its open components hold for [sel], the document's own first: [read] gets each one.
  function each(sel, max, read){
    var n = 0, i, j, els;
    for (i = -1; i < roots.length; i++) {
      els = (i < 0 ? document : roots[i]).querySelectorAll(sel);
      inside = i >= 0;
      // A clip inside a link previews what the link opens.
      for (j = 0; j < els.length && n < max; j++, n++) if (!inside || !els[j].closest || !els[j].closest('a[href]')) read(els[j]);
    }
    inside = false;
  }
  // A card that links to another page of this site previews that page. A player may link to its maker or to help, and
  // the fallback text inside a video element is never shown.
  function previews(el){
    var here = /^https?:\/\/(?:www\.)?([^/?#]+)([^#]*)/i.exec(abs(document.baseURI)), els, i, to;
    if (!here || /^(?:VIDEO|AUDIO)${'$'}/i.test(el.tagName) || !el.querySelectorAll) return false;
    els = el.querySelectorAll('a[href]');
    for (i = 0; i < els.length && i < 20; i++) {
      to = /^https?:\/\/(?:www\.)?([^/?#]+)([^#]*)/i.exec(abs(els[i].getAttribute('href')));
      if (to && to[1] === here[1] && to[2] !== here[2]) return true;
    }
    return false;
  }
  function settings(el){
    var out = '', i, v;
    if (!describes(el) || previews(el)) return out;
    for (i = 0; i < DATA.length; i++) if ((v = el.getAttribute(DATA[i]))) {
      v = v.trim();
      // A playlist-specific attribute supplies the missing type for an opaque address.
      if ((DATA[i] === 'data-hls' || DATA[i] === 'data-dash') && /^(?:https?:|\.{0,2})\/[^"'\\\s<>]{1,2048}$/i.test(v))
        out += '{type:"' + DATA[i].slice(5) + '",src:"' + v + '"}\n';
      else out += '"' + v + '"\n';
    }
    return out;
  }
  // An MSE element names a blob. Match its player's declared format to an actual
  // resource in this document, without reading requests or replacing player APIs.
  function activeManifest(list, m, kind){
    if (!/^blob:/i.test(m.currentSrc) || m.paused || m.ended || !m.readyState || m.mediaKeys) return;
    try {
      if (!describes(m)) return;
      var player, raw, type;
      if (m.ui && typeof m.ui.getControls === 'function') {
        // Shaka's cast proxy returns a virtual element even during local playback.
        var controls = m.ui.getControls();
        player = controls.getLocalPlayer ? controls.getLocalPlayer() : controls.getPlayer();
        if (player.getMediaElement() !== m || (player.drmInfo && player.drmInfo())) return;
        raw = player.getAssetUri();
        type = player.getManifestType();
      } else if (window.videojs && m.closest) {
        var container = m.closest('.video-js');
        if (!container || !container.id) return;
        player = window.videojs.getPlayer(container.id);
        if (!player || player.el() !== container || container.querySelector('.vjs-tech') !== m) return;
        var source = player.currentSource();
        if (!source || source.keySystems) return;
        raw = source.src;
        type = source.type;
      }
      if (typeof raw !== 'string' || raw.length > 2048 || typeof type !== 'string' || !format(type)) return;
      var url = fileAddress(raw, '');
      if (!url || !playlistPath(url)) return;
      var entries = window.performance.getEntriesByName(url, 'resource');
      var entry = entries[entries.length - 1];
      if (!entry || (entry.initiatorType !== 'fetch' && entry.initiatorType !== 'xmlhttprequest') ||
          (entry.responseStatus !== 200 && entry.responseStatus !== 206)) return;
      var mime = String(entry.contentType || '').split(';')[0].trim().toLowerCase();
      if (format(mime) && playlistMime(format(mime)) !== playlistMime(format(type))) return;
      if (mime && !/^(?:text\/plain|(?:binary|application)\/octet-stream|(?:text|application)\/xml)$/.test(mime) && !format(mime)) return;
      push(list, url, kind, 0, 0, null, undefined, m.getAttribute('title'),
        playlistMime(format(type)));
    } catch (e) {}
  }
  function declared(list, el, url, type){
    if (!url) return;
    var source = el.tagName === 'SOURCE';
    var player = source ? el.parentElement : el;
    if (player && (player.tagName === 'VIDEO' || player.tagName === 'AUDIO')) {
      if (player.getAttribute('data-maglev-hid') !== null || hiddenAd(player, abs(url).split(/[?#]/, 1)[0])) return;
    }
    var title = player && (player.tagName === 'VIDEO' || player.tagName === 'AUDIO') ? player.getAttribute('title') : '';
    var mime = source ? (el.getAttribute('type') || '').split(';', 1)[0].trim().toLowerCase() : '';
    if (!/^(?:application\/(?:vnd\.apple\.mpegurl|(?:x-)?mpegurl|octet-stream-m3u8|vnd\.ms-sstr\+xml|dash\+xml)|audio\/(?:x-|vnd\.apple\.)?mpegurl)${'$'}/.test(mime)) mime = undefined;
    push(list, url, type, 0, 0, null, undefined, title, mime);
  }
  // Only the last batch reconciles the frame. A removal without new URLs needs a report too.
  function finishFrame(list){
    var removed = Object.keys(sent).some(function(k){ return !live[k]; });
    sent = live;
    if (forceReport || removed || list.length) post({ items: list, live: Object.keys(live).map(function(k){ return live[k]; }) });
    forceReport = false;
  }
  var dirty = [], full = false, linkBase, linkOrder = new WeakMap();
  // Insertion or a newly linked anchor can move an existing one past the 3,000-link limit.
  // Re-index those batches in document order. For ordinary href edits the order hasn't changed.
  function links(list, changed){
    var els = changed, i;
    if (!changed || changed.some(function(a){ return !linkOrder.has(a); })) {
      els = document.querySelectorAll('a[href]');
      linkOrder = new WeakMap();
      for (i = 0; i < els.length && i < 3000; i++) linkOrder.set(els[i], i);
      if (changed) els = changed.filter(function(a){ return linkOrder.has(a); });
    }
    if (changed) els.sort(function(a, b){ return linkOrder.get(a) - linkOrder.get(b); });
    for (i = 0; i < els.length && i < 3000; i++) {
      var href = els[i].getAttribute('href');
      var download = els[i].getAttribute('download');
      var url = fileAddress(href, download, /(?:^|\s)external(?:\s|${'$'})/.test(els[i].getAttribute('class')));
      if (url) push(list, url, 'link', 0, 0, null, undefined, undefined, undefined,
        downloadName(download));
    }
  }
  // A link can change the meaning of a player's settings or preview. For those, PDF declarations,
  // open components and links outside this document, let the whole scan decide as usual.
  function plainLink(a){
    return a.tagName === 'A' && !a.firstElementChild && !a.shadowRoot && a.hasAttribute('href') &&
      !a.hasAttribute('type') && a.closest('html') === document.documentElement && !a.closest('[' + DATA.join('],[') + ']');
  }
  // What this scan listens to, so that it can let go of the page again.
  var hooks = [], stopped = false;
  function listen(target, type, run, capture){
    target.addEventListener(type, run, !!capture);
    hooks.push(function(){ target.removeEventListener(type, run, !!capture); });
  }
  function stop(){
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = 0;
    if (eyes) eyes.disconnect();
    hooks.forEach(function(off){ off(); });
    hooks = [];
  }
  function scan(scheduled){
    if (stopped) return;
    last = Date.now(); timer = 0;
    var changed = scheduled && !full ? dirty : null;
    dirty = []; full = false;
    if (!$frame && changed && changed.length && !window.__maglevAllImages && linkBase === document.baseURI && address === document.URL) {
      try {
        if (changed.every(plainLink)) {
          var updates = [];
          links(updates, changed);
          if (updates.length) post({ items: updates, blob: false });
          return;
        }
      } catch (e) {}
    }
    // A base change invalidates resolved addresses even when the script text has not changed.
    if (linkBase && linkBase !== document.baseURI) revisit = true;
    linkBase = document.baseURI;
    typedNow = {};
    if ($frame) {
      if (!owner) return;
      live = {};
      if (window.innerWidth < 2 || window.innerHeight < 2) { finishFrame([]); return; }
    }
    var list = [], i, els, m, t, txt, scripts, activeChecks = 0;
    roots = components();
    each('video,audio', Infinity, function(m){
      var t = m.tagName.toLowerCase(), ss, j;
$scanExtra
      if (!$frame && /^blob:/i.test(m.currentSrc) && !m.paused && activeChecks++ < 8) activeManifest(list, m, t);
      declared(list, m, m.currentSrc, t); declared(list, m, m.getAttribute('src'), t);
      ss = m.querySelectorAll('source');
      for (j = 0; j < ss.length; j++) declared(list, ss[j], ss[j].getAttribute('src'), t);
      if (!$frame) {
        ss = m.querySelectorAll('track[src]');
        for (j = 0; j < ss.length; j++) {
          var kind = (ss[j].getAttribute('kind') || 'subtitles').toLowerCase();
          if ((kind === 'subtitles' || kind === 'captions') && isSubtitleLink(ss[j].getAttribute('src')))
            push(list, ss[j].getAttribute('src'), 'link');
        }
      }
    });
    each('video track[src],audio track[src]', 64, function(track){
      var kind = track.getAttribute('kind') || 'subtitles', src = track.getAttribute('src');
      if (!/^(?:subtitles|captions)$/i.test(kind)) return;
      if (isSubtitleLink(src)) return push(list, src, 'caption');
      var url = fileAddress(src, '');
      if (!url || /\.[^/]+$/.test(new URL(url).pathname)) return;
      try {
        var rows = window.performance.getEntriesByName(url, 'resource'), last = rows[rows.length - 1];
        if (!last || (last.responseStatus !== 200 && last.responseStatus !== 206)) return;
        var mime = String(last.contentType || '').split(';')[0].trim().toLowerCase();
        if (/^(?:text\/(?:vtt|srt|x-ssa|x-ass)|application\/(?:ttml\+xml|dfxp\+xml|x-subrip))$/.test(mime))
          push(list, url, 'caption', 0, 0, null, undefined, undefined, mime);
      } catch (e) {}
    });
    els = document.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:video:secure_url"]');
    for (i = 0; i < els.length; i++) push(list, els[i].getAttribute('content'), 'meta-video');
    els = document.querySelectorAll('meta[name="twitter:player:stream"]');
    for (i = 0; i < els.length; i++) push(list, els[i].getAttribute('content'), 'meta-video');
    els = document.querySelectorAll('meta[property="og:audio"],meta[property="og:audio:url"],meta[property="og:audio:secure_url"]');
    for (i = 0; i < els.length; i++) push(list, els[i].getAttribute('content'), 'audio');
    // Lazy players keep the real address in a data attribute until they start.
    each('video[data-src],audio[data-src],video > source[data-src],audio > source[data-src],' +
         'video[data-video-src],video > source[data-video-src],audio > source[data-video-src],' +
         'video[data-lazy-src],audio[data-lazy-src],video > source[data-lazy-src],audio > source[data-lazy-src]', 100, function(m){
      var player = m.tagName === 'SOURCE' ? m.parentElement : m;
      if (!player || (player.tagName !== 'VIDEO' && player.tagName !== 'AUDIO')) return;
      var kind = player.tagName.toLowerCase();
      var lazy = m.getAttribute('data-lazy-src');
      declared(list, m, m.getAttribute('data-src'), kind);
      if (lazy && lazy.length <= 2048 && playerPath(lazy)) declared(list, m, lazy, kind);
      declared(list, m, m.getAttribute('data-video-src'), 'video');
    });
    // Structured data, inline scripts and player settings share one text budget per document, in that order.
    els = [];
    each('script:not([src])', 512, function(script){ els.push(script); });
    scripts = els.length;
    each('[' + DATA.join('],[') + ']', 60, function(m){ els.push(m); });
    for (i = 0; i < els.length && ($frame || budget > 0 || revisit); i++) {
      txt = i < scripts ? els[i].textContent || '' : settings(els[i]);
      if (!txt) continue;
      var ld = i < scripts && (els[i].getAttribute('type') || '').trim().toLowerCase() === 'application/ld+json';
      // Revisit a matching script even when its first pass used the last of the budget.
      var prior = scriptsSeen.get(els[i]);
      if (!ld && !(txt = relevant(els[i], txt))) continue;
      if (!ld) txt = txt.slice(0, Math.min(20000, Math.max(budget, prior ? prior.length : 0)));
      if (prior === txt) {
        if (!revisit) {
          // An earlier declaration may have disappeared. Replay this script if its type now wins.
          var cached = scriptKeys.get(els[i]) || {}, keys = Object.keys(cached);
          if (keys.every(function(k){ return sent[k] && (!cached[k] || typedNow[k] || typed[k] === cached[k]); })) {
            keys.forEach(function(k){
              if ($frame) live[k] = sent[k];
              if (cached[k]) typedNow[k] = true;
            });
            continue;
          }
        }
      } else {
        if (!budget || (ld && txt.length > budget)) continue;
        if (!ld) txt = txt.slice(0, budget);
        scriptsSeen.set(els[i], txt);
        budget -= txt.length;
      }
      collecting = {};
      if (ld) {
        try { structured(JSON.parse(txt), list, 0); } catch (e) {}
      } else {
        addresses(list, txt);
      }
      scriptKeys.set(els[i], collecting); collecting = null;
    }
    revisit = false;
    each('iframe[src],embed[src]', 50, function(m){
      if (m.getAttribute('data-maglev-hid') !== null || m.offsetWidth < 2 || m.offsetHeight < 2) return;
      var page = embedPage(m.getAttribute('src'));
      if (page) push(list, page, 'video', 0, 0, m.getAttribute('title'), abs(m.getAttribute('src')));
    });
    // Some pages load the player only after a tap or a scroll and keep its address until then. It can have no size yet.
    each('iframe[data-src],iframe[data-lazy-src],div[data-src]', 50, function(frame){
      var src = frame.getAttribute('data-src') || frame.getAttribute('data-lazy-src');
      var page = embedPage(src);
      if (page && !frame.hidden && describes(frame)) push(list, page, 'video', 0, 0, frame.getAttribute('title'), abs(src));
    });
    // Discover declared videos before a gallery or a long file list can exhaust the allowance.
    if (!$frame) {
      els = document.images;
      for (i = 0; i < els.length && i < 1000; i++) {
        m = els[i];
        if (m.naturalWidth >= 200 && m.naturalHeight >= 200) push(list, best(m.srcset) || m.currentSrc || m.src, 'image', m.naturalWidth, m.naturalHeight);
      }
      els = document.querySelectorAll('meta[property="og:image"],meta[property="og:image:url"],meta[property="og:image:secure_url"]');
      for (i = 0; i < els.length; i++) push(list, els[i].getAttribute('content'), 'meta-image');
      links(list);
      // WebView has no PDF viewer, so an embedded PDF is never asked for: only the page's own word tells it is there.
      els = document.querySelectorAll('embed[type="application/pdf" i],object[type="application/pdf" i],a[type="application/pdf" i]');
      for (i = 0; i < els.length && i < 50; i++) push(list, els[i].getAttribute('src') || els[i].getAttribute('data') || els[i].getAttribute('href'), 'pdf');
      // "Show all images": the pictures left out above as too small, and what the page paints as a background. They come
      // last and take no place in the page's own allowance, so a page full of icons can't push out a file.
      if (window.__maglevAllImages) {
        var more = 0, once = {};
        var extra = function(u, w, h){
          var had = count, k = mediaKey('more-image', abs(u));
          // A page repeats one icon hundreds of times. It takes one place.
          if (!u || once[k] || more >= 200 || sent[mediaKey('image', abs(u))] || sent[mediaKey('meta-image', abs(u))]) return;
          once[k] = true;
          push(list, u, 'more-image', w, h);
          if (sent[k]) more++;
          count = had;
        };
        els = document.images;
        for (i = 0; i < els.length && i < 1000; i++) {
          m = els[i];
          if (m.naturalWidth > 1 && m.naturalHeight > 1 && (m.naturalWidth < 200 || m.naturalHeight < 200)) extra(best(m.srcset) || m.currentSrc || m.src, m.naturalWidth, m.naturalHeight);
        }
        // Looking at every element costs time on each change of the page, so a hidden tab waits until it is shown.
        els = document.hidden ? [] : document.querySelectorAll('body,body *');
        for (i = 0; i < els.length && i < 2000 && more < 200; i++) {
          var bg = getComputedStyle(els[i]).backgroundImage, imageUrl = /url\((["']?)(.*?)\1\)/g, hit;
          if (bg && bg !== 'none') while ((hit = imageUrl.exec(bg))) extra(hit[2]);
        }
      }
    }
    if ($frame) finishFrame(list);
    else {
$after
    }
  }
  function schedule(linksOnly){
    if (linksOnly !== true) { full = true; dirty = []; }
    if (timer || stopped) return;
    timer = setTimeout(function(){ scan(true); }, Math.max(0, 1000 - (Date.now() - last)));
  }
  // Frame reports reconcile every live slot. Only the main document can send isolated link changes.
  function changes(records){
    if ($frame || full || !records || !records.length || records.length > 64) return schedule();
    for (var i = 0; i < records.length; i++) {
      var r = records[i], nodes;
      if (r.type === 'attributes' && (r.attributeName === 'href' || r.attributeName === 'download')) nodes = [r.target];
      else if (r.type === 'childList' && !r.removedNodes.length && r.addedNodes.length <= 64) nodes = r.addedNodes;
      else return schedule();
      for (var j = 0; j < nodes.length; j++) {
        if (nodes[j].tagName !== 'A') return schedule();
        if (dirty.indexOf(nodes[j]) === -1) dirty.push(nodes[j]);
        if (dirty.length > 64) return schedule();
      }
    }
    schedule(true);
  }
  function watch(){
    if (stopped) return;
    try {
      if (document.documentElement) { eyes = new MutationObserver(changes); eyes.observe(document.documentElement, WATCH); }
    } catch (e) {}
  }
  try {
    // Lazy images can gain dimensions without a DOM mutation. Capture their non-bubbling loads
    // and promote the pending batch once, preserving the image cap and document order.
    listen(document, 'load', function(event){
      var image = event.target;
      if (image && image.tagName === 'TRACK') { schedule(); return; }
      if ($frame || full || !image || image.tagName !== 'IMG') return;
      var minimum = window.__maglevAllImages ? 2 : 200;
      if (image.naturalWidth >= minimum && image.naturalHeight >= minimum) schedule();
    }, true);
    listen(document, 'loadedmetadata', schedule, true);
    if (!$frame) listen(document, 'playing', function(e){
      if (e.target && /^blob:/i.test(e.target.currentSrc)) schedule();
    }, true);
    listen(window, 'load', schedule);
    listen(window, 'resize', schedule);
    listen(document, 'visibilitychange', function(){ if (window.__maglevAllImages && !document.hidden) schedule(); });
    // At document start the root may not exist yet: watch from the moment it does.
    if (document.documentElement) watch();
    else listen(document, 'DOMContentLoaded', function(){ watch(); schedule(); });
  } catch (e) {}
"""
    }
    /** [allImages] is "Show all images": small pictures and backgrounds are reported too. Every scan of the page reads it. */
    fun scanScript(nonce: String, allImages: Boolean = false): String = "window.__maglevAllImages = $allImages;" + mainScript(nonce)

    /** Runs the scan again and resends everything (new items only reach JS; the tracker dedupes). */
    const val RESCAN_JS = "if (window.__maglevScanNow) window.__maglevScanNow(true);"

    private fun clamp(n: Int): Int = if (n < 0) 0 else if (n > 100_000) 100_000 else n

    /** Validates one report. Null when it is too big, not JSON, has a wrong nonce or holds nothing usable. */
    fun parse(json: String?, nonce: String, expectedUrl: String?): ScanReport? {
        if (json == null || json.length > MAX_REPORT_CHARS || nonce.isEmpty()) return null
        val o = try { JSONObject(json) } catch (_: Exception) { return null }
        if (o.optString("n", "") != nonce) return null
        val address = o.opt("documentUrl") as? String ?: return null
        if (expectedUrl.isNullOrEmpty() || address.substringBefore('#') != expectedUrl.substringBefore('#')) return null
        val ua = o.optString("ua", "").trim().takeIf { it.isNotEmpty() && it.length <= MAX_UA_CHARS }
        return ScanReport(entriesOf(o), o.optBoolean("eme", false), o.optBoolean("blob", false), ua, o.optBoolean("locked", false), o.optBoolean("wikiPage", false))
    }

    /** The items of one report object, each field checked and capped. Shared by the main-frame and frame reports. */
    internal fun entriesOf(o: JSONObject): List<ScanEntry> {
        val out = ArrayList<ScanEntry>()
        val arr = o.optJSONArray("items") ?: return out
        var i = 0
        while (i < arr.length() && out.size < MAX_ENTRIES) {
            val e = arr.optJSONObject(i++) ?: continue
            val url = e.optString("u", "")
            val type = e.optString("t", "")
            if (url.isEmpty() || url.length > MAX_URL_CHARS || type !in types) continue
            if (FoundClassifier.normalize(url) == null) continue
            // The row's own name (an embed's title), cleaned like every other text the tray shows.
            val name = (e.opt("nm") as? String)?.trim()?.replace(Regex("\\s+"), " ")?.take(120)?.takeIf { it.isNotEmpty() }
            val embed = e.opt("embed") as? String
            if (embed != null && (embed.length > MAX_URL_CHARS || FoundClassifier.normalize(embed) == null)) continue
            val title = if (type == "video" || type == "audio") {
                (e.opt("pt") as? String)?.take(120)?.trim()?.replace(Regex("\\s+"), " ")?.takeIf { it.isNotBlank() }
            } else null
            // The page's word never turns an address that names another file into a playlist. Text is what many servers
            // call a playlist, so it is no other file.
            val mime = (e.opt("m") as? String)?.takeIf {
                if (type == "caption") FoundClassifier.classifyCaption(url, it) != null
                else (type == "video" || type == "audio") && FoundClassifier.classifyPage(url).let { c -> c == null || c.ext == "txt" || FoundClassifier.watchPlaylist(url) } &&
                    FoundClassifier.classifyByMime(url, it) != null
            }
            val download = (e.opt("d") as? String)?.takeIf { type == "link" && it.length <= 120 }
            out.add(ScanEntry(url, type, clamp(e.optInt("w", 0)), clamp(e.optInt("h", 0)), name, embed, e.optInt("slot", 0), title, mime, download))
        }
        return out
    }

    /** A response type can identify an opaque or text playlist, but cannot override a known file type. */
    internal fun classifyDownload(url: String, mime: String?): Classified? {
        val named = FoundClassifier.classifyPage(url)
        if (FoundClassifier.watchPlaylist(url)) {
            val type = mime?.substringBefore(';')?.trim()?.lowercase()
            if (!type.isNullOrEmpty() && type !in setOf("text/plain", "application/octet-stream", "binary/octet-stream")) {
                return FoundClassifier.classifyByMime(url, type) ?: FoundClassifier.classifyWhole(url, type)
            }
        }
        if (named == null || named.ext == "txt") {
            val playlist = FoundClassifier.classifyByMime(url, mime)?.takeIf { it.stream != null }
            if (playlist != null) return playlist
        }
        return named
    }

    /**
     * Turns a scan entry into an item, or null when it doesn't qualify. [referer] is the origin of the frame that
     * declared it: a player inside another site's frame fetches its file with that frame as Referer, not the top page.
     */
    fun toItem(e: ScanEntry, pageUrl: String, pageTitle: String, referer: String? = null): FoundItem? {
        val downloadName = e.download?.let(PageFileName::clean)?.takeIf { it.isNotEmpty() }
        val declaredType = downloadName?.let(FoundClassifier::classifyFilename)
        val c = when (e.type) {
            "video", "meta-video" -> FoundClassifier.classifyByMime(e.url, e.mime) ?: FoundClassifier.classifyPage(e.url, "video")
            "audio" -> FoundClassifier.classifyByMime(e.url, e.mime) ?: FoundClassifier.classifyPage(e.url, "audio")
            "caption" -> FoundClassifier.classifyCaption(e.url, e.mime)
            "image" -> if (e.width >= 200 && e.height >= 200) FoundClassifier.classifyPage(e.url, "image") else null
            "meta-image" -> FoundClassifier.classifyPage(e.url, "image")
            "more-image" -> FoundClassifier.classifyPage(e.url, "image")
            "pdf" -> FoundClassifier.classifyPage(e.url) ?: PDF
            "link" -> {
                val known = FoundClassifier.classifyPage(e.url)
                val file = known ?: declaredType ?: Classified("other", null, null, false).takeIf { e.download != null }
                file?.copy(installer = file.installer || declaredType?.installer == true)
            }
            else -> null
        } ?: return null
        val name = downloadName?.takeUnless { c.stream != null && declaredType?.installer == true }
        return FoundClassifier.item(
            e.url, c, if (e.type == "more-image") "page-more" else "page", pageUrl, pageTitle, mime = e.mime ?: PDF_MIME.takeIf { e.type == "pdf" && c.ext == "pdf" },
            width = e.width.takeIf { it > 0 }, height = e.height.takeIf { it > 0 },
            referer = referer, name = name ?: e.name, playerTitle = e.playerTitle, declaredName = name != null, explicitDownload = e.type == "link" && e.download != null,
        )
    }
}

/**
 * One message from [StreamSniff.SCRIPT]: a playlist the frame fetched ([url], [mime]), a `blob:` video ([blob]), an
 * address the page lists as loaded by a video or audio element ([url], [media] says which), a PDF it fetched ([media] is
 * "pdf"), what the frame's players play now ([playing]), the playlists that the one at [url] names ([names]), or a whole
 * file a script loaded for a player ([url], [mime], and in [whole] its size, 0 when nobody said or its bytes don't
 * agree; [complete] when its bytes still describe all of it), or that a look found a piece of a stream ([piece]), or with [locked] that the frame plays something protected.
 * With [written] nothing fetched the playlist at [url]: one that is written out in the page names it, as a quality of
 * [width] by [height] when it says so. That one can also be the answer from [of], and then [url] counts only if the page
 * sent something to get it. With [answered] the page's own scripts read a playlist from [url] ([PageAnswers]).
 */
data class SniffMessage(
    val url: String?,
    val mime: String?,
    val blob: Boolean,
    val media: String? = null,
    val playing: Playing? = null,
    val names: Set<String>? = null,
    val whole: Long? = null,
    val piece: Boolean = false,
    val locked: Boolean = false,
    /** With [blob]: no blob was seen, but pieces of a stream that only a player asks for. */
    val pieces: Boolean = false,
    val complete: Boolean = false,
    val written: Boolean = false,
    val width: Int? = null,
    val height: Int? = null,
    val of: String? = null,
    val answered: Boolean = false,
)

/**
 * Finds the playlists a player fetches in any frame, by the type the server answered with. The WebView only shows
 * Maglev the request, never the response, and players on streaming sites hide playlists behind addresses like
 * `/s/deeznuts.txt` or `/uwu/v1.<opaque>`. The page's own Resource Timing entries carry the response type, so this
 * reads them with a `PerformanceObserver` (`buffered`, so a playlist fetched before the script ran still counts).
 * If the type is misleading, a blob player can trigger bounded prefix checks after native approval. The same checks tell
 * a whole film or song a script loaded for the player.
 * The same entries name what a video or audio element loaded, wherever the element is. An entry appears only once its
 * load ends: a long file can play for minutes before it is listed, or until the player moves on.
 * The script leaves the player's fetch and XMLHttpRequest functions intact. What those bring that no list names comes from
 * [PageAnswers], which runs in the page's own world.
 *
 * It runs at document start in every frame. In Maglev's isolated world the page can neither see [WORLD_OBJECT] nor
 * send through it. A WebView without isolated worlds runs the same code in the page's world as [PAGE_SCRIPT]: the
 * script copies the message object into its own closure and deletes the global before any page script runs. It also reports a `<video>` playing from a `blob:` address, which the main-frame page scan
 * cannot see inside a cross-origin player frame.
 */
object StreamSniff {
    /** Keep a prefix check out of the player's own request history. */
    const val INSPECTION_ACCEPT = "application/vnd.apple.mpegurl, application/dash+xml, */*;q=0.1"

    /** No picture is wider or higher than this. */
    private const val MAX_SIDE = 16384
    /** The web-message object in the isolated world. */
    const val WORLD_OBJECT = "maglevSniff"
    /** The web-message object in the page's world. Not a name a page would look for; the script removes it at once. */
    const val PAGE_OBJECT = "_mgq7Zk3x9"
    /** Playlists one frame reports at most. A player that refetches with new tokens can't flood the bridge. */
    const val MAX_PER_FRAME = 50
    /** Currently playing direct media URLs one frame reports at most. */
    const val MAX_PLAYING_URLS = 10

    /** Room for the addresses of one playback report, below [MAX_MESSAGE_CHARS]. */
    const val MAX_PLAYING_CHARS = 7 * 1024

    /** A frame reports playback, and the tray hears of it, at most once in this time. */
    const val PLAYING_WAIT_MS = 1000L
    /** Addresses one frame asks about when the WebView can't tell the response type itself. */
    const val MAX_PROBES = 40
    /** Probes in flight at once. The rest wait, so a page that fires many fetches can't open dozens of connections. */
    const val PROBE_CONCURRENCY = 3
    /** A probe that has not answered by then is dropped, so a slow server can't hold a slot or a connection open. */
    const val PROBE_TIMEOUT_MS = 4000
    const val MAX_MESSAGE_CHARS = 8 * 1024
    /** Qualities, sounds and subtitles taken from one main playlist at most. */
    const val MAX_NAMES = 64
    /** Playlists one frame reads for what they name, at most. Its own browser cache mostly has them. */
    const val MAX_NAME_READS = 32

    /** The script for the isolated world. */
    val SCRIPT = script(WORLD_OBJECT)

    /** The same script for a WebView that has no isolated worlds. */
    val PAGE_SCRIPT = script(PAGE_OBJECT)

    /**
     * Which of the frame's players play, and the file or playlist each one holds. It reports after a player's event,
     * never after a request: a request only helps to name what a new player holds, and that name then stays with the
     * player's address. With a second media-source player in the frame it can't tell whose request it saw, so it says
     * nothing for a player it has not named yet. It polls nothing and searches nothing.
     */
    private const val PLAYING_JS = """
    playing = (function(){
    var players = new Set(), started = new WeakMap(), told = '[[],[]]', waiting = false, timer = 0, lookedAt = -$PLAYING_WAIT_MS;
    var lists = [], crowded = false, extra = new Set();
    // One entry per media-source address: when it was first seen, the playlist it was named after, and the evidence.
    var opened = new Map();
    function addressOf(el){
      // A camera or a worker's stream plays instead of any address the element still carries.
      if (el.srcObject) return '';
      var raw = el.currentSrc || (el.getAttribute && el.getAttribute('src')) || el.src || '';
      var sources = !raw && el.querySelectorAll ? el.querySelectorAll('source') : [];
      for (var i = 0; i < sources.length && !raw; i++) raw = sources[i].getAttribute('src');
      try { return raw ? new URL(raw, document.baseURI).href : ''; } catch (e) { return ''; }
    }
    function isBlob(u){ return u.slice(0, 5) === 'blob:'; }
    function plays(el, u){
      return !el.paused && !el.ended && !el.error && (el.readyState >= 3 || started.get(el) === u);
    }
    function forget(el){
      players.delete(el);
      extra.delete(el);
      ['pause', 'ended', 'emptied', 'error'].forEach(function(k){ el.removeEventListener(k, follow); });
    }
    /** A media source, whose address says nothing about what it plays. */
    function isSource(el, u){ return isBlob(u) || !!el.srcObject; }
    /** A paused file can be forgotten: it is followed again when it plays. A source still counts for telling players apart. */
    function matters(el){
      var u = addressOf(el);
      return plays(el, u) || (isSource(el, u) && el.isConnected !== false);
    }
    function admit(el){
      if (players.has(el)) return true;
      if (players.size >= 32) players.forEach(function(p){ if (!matters(p)) forget(p); });
      if (players.size >= 32) {
        if (extra.size < 32) extra.add(el);
        else crowded = true;
        return false;
      }
      extra.delete(el);
      players.add(el);
      // A player taken off the page still pauses, but the document no longer hears it.
      ['pause', 'ended', 'emptied', 'error'].forEach(function(k){ el.addEventListener(k, follow); });
      return true;
    }
    function follow(ev){
      var el = ev.target;
      if (!ev.isTrusted || !el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return;
      var u = addressOf(el);
      // A page can hold a wall of clips that never play.
      if (!players.has(el) && !isSource(el, u) && ev.type !== 'play' && ev.type !== 'playing') return;
      if (ev.type === 'playing') started.set(el, u);
      if (!admit(el)) return;
      if (isBlob(u) && !opened.has(u)) {
        if (opened.size >= 50) opened.delete(opened.keys().next().value);
        opened.set(u, { since: performance.now(), list: null, proof: null, mixed: false });
      }
      if (ev.type !== 'loadstart' && ev.type !== 'loadedmetadata') later();
    }
    /** The media sources the frame's players hold now. */
    function sources(){
      var held = [];
      players.forEach(function(el){
        var u = addressOf(el);
        if (isSource(el, u) && (el.isConnected !== false || plays(el, u))) held.push(u);
      });
      return held;
    }
    /**
     * Whether a segment can be one of this playlist's. Below a folder everything counts. A playlist at the root of its
     * host has the whole host below it, so there only a numbered media file that carries the playlist's name does:
     * /live.m3u8 owns /live0.ts and /live/12.ts, not /other0.ts. After a name that ends in a digit the number has to
     * stand apart, or /cam12.m3u8 could prove /cam1.m3u8.
     */
    function ownsSegment(l, at){
      if (l.dir) return at.indexOf(l.dir) === 0;
      if (!l.stem || at.indexOf(l.stem) !== 0) return false;
      var rest = at.slice(l.stem.length);
      return /^[-_.\/]?\d+\.(?:ts|m4s|mp4|m4v|m4a|aac|cmf[av])$/i.test(rest) && (/^\D/.test(rest) || !/\d$/.test(l.stem));
    }
    function heard(u, t, start){
      var p;
      try { p = new URL(u); } catch (e) { return; }
      var xmlList = xmlManifest(t) || xmlManifest(listType(u, t));
      var list = xmlList || !!TYPES[t] || !!listType(u, t);
      if (!list && !lists.length) return;
      var at = p.origin + p.pathname, full = u.split('#', 1)[0];
      var owned = null;
      if (!list) {
        // A segment counts only when one playlist can own it.
        var owners = lists.filter(function(l){ return l.at !== at && ownsSegment(l, at); });
        if (owners.length === 1) owned = owners[0];
      } else if (!xmlList) {
        // An HLS playlist below another is taken for one of its qualities, but never below one at the root of a host.
        // That is a guess, so the app marks nothing when the tray shows another film there.
        owned = lists.filter(function(l){ return !l.xmlList && l.dir && l.at !== at && at.indexOf(l.dir) === 0; })[0];
      }
      if (list && !owned) {
        var same = lists.findIndex(function(l){ return l.at === at; });
        if (same >= 0 && lists[same].u === full) return;
        if (same < 0 && lists.length >= 50) { crowded = true; return; }
        // A new query can name a different playlist. A segment at this path cannot choose between requests.
        // A previous request already attributed to a player can give way to a new one, such as after a token renewal.
        var previous = lists[same];
        var ambiguous = !!previous && !Array.from(opened.values()).some(function(o){ return o.list === previous; });
        var root = p.pathname.lastIndexOf('/') <= 0, stem = at.replace(/\.(?:m3u8|mpd)$/i, '');
        lists[same < 0 ? lists.length : same] = {
          u: full, at: at, xmlList: xmlList, ambiguous: ambiguous,
          dir: root ? '' : at.slice(0, at.lastIndexOf('/') + 1),
          stem: root && stem.slice(-1) !== '/' ? stem : ''
        };
      } else if (!owned || start === undefined || !note(owned, start)) return;
      if (waiting) later();
    }
    /** A request made after a player opened, under one playlist, says that player holds it. Two players make it a guess. */
    function note(l, start){
      var held = sources(), news = false;
      held.forEach(function(u){
        var o = opened.get(u);
        if (!o || o.list || o.mixed || start < o.since) return;
        if (held.length > 1 || (!o.proof && l.ambiguous) || (o.proof && o.proof.at !== l.at)) o.mixed = true;
        // The first address stays: a page can fetch its next video from the same path.
        else if (!o.proof) o.proof = l;
        else return;
        news = true;
      });
      return news;
    }
    function requested(e){
      var u = e.name;
      if (typeof u !== 'string' || u.length > 2048 || !/^https?:/i.test(u) || e.responseStatus >= 400) return;
      // The script's own look at a playlist is no sign of a player. It marks the address first.
      if (seen[u] || (e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest')) return;
      heard(u, String(e.contentType || '').split(';')[0].trim().toLowerCase(), e.startTime);
    }
    function claimed(l){
      var by = false;
      opened.forEach(function(o){
        var own = o.list || (o.mixed ? null : o.proof);
        if (own && own.at === l.at) by = true;
      });
      return by;
    }
    /**
     * The playlist a source is named after, decided once, when it first plays. Until then the page may fetch other
     * playlists, and one that no source claims could be the one that plays: then there is no name. No mark is better
     * than a mark on the wrong file.
     */
    function listOf(u, alone){
      var o = opened.get(u);
      if (!o) return null;
      if (!o.list && alone && !crowded && !extra.size && o.proof && !o.mixed && lists.every(claimed)) o.list = o.proof;
      return o.list;
    }
    /** A page can start and stop players as fast as it likes. Everything within one wait is one look at the players. */
    function later(){
      if (timer || !owner || detached) return;
      timer = setTimeout(tellPlaying, Math.max(150, lookedAt + $PLAYING_WAIT_MS - performance.now()));
    }
    function tellPlaying(){
      timer = 0;
      if (!owner || detached) return;
      lookedAt = performance.now();
      waiting = false;
      // Requests that ended just before the player's event may not have been handed over yet.
      if (observer && observer.takeRecords) check(observer.takeRecords(), owner);
      // Players over the limit get their turn when others are gone. A list, because admit puts them back when they don't fit.
      Array.from(extra).forEach(function(el){
        extra.delete(el);
        if (matters(el)) admit(el);
      });
      var urls = [], streams = [], size = 0, alone = sources().length === 1;
      players.forEach(function(el){
        var u = addressOf(el), into = urls;
        if (!plays(el, u)) return;
        if (isBlob(u)) {
          var l = listOf(u, alone);
          if (!l) { waiting = true; return; }
          u = l.u;
          if (!l.xmlList) into = streams;
        }
        if (!/^https?:/i.test(u) || u.length > 2048 || into.indexOf(u) >= 0) return;
        // The app refuses a message over MAX_MESSAGE_CHARS, so an address that does not fit is left out.
        var room = stringify.call(J, u).length + 1;
        if (urls.length + streams.length >= $MAX_PLAYING_URLS || size + room > $MAX_PLAYING_CHARS) return;
        size += room;
        into.push(u);
      });
      var now = stringify.call(J, [urls, streams]);
      if (now === told) return;
      told = now;
      send({ t: 'p', n: owner, u: urls, s: streams });
    }
    ['loadstart', 'playing', 'pause', 'ended', 'emptied', 'error'].forEach(function(k){ document.addEventListener(k, follow, true); });
    return {
      follow: follow,
      heard: heard,
      requested: requested,
      again: function(){
        told = '[[],[]]';
        if (players.size) later();
      }
    };
    })();
"""

    private fun playing(obj: String) = if (obj == WORLD_OBJECT) PLAYING_JS else ""

    private fun script(obj: String) = """
(function(){
  try {
    var h = window.$obj;
    if (!h || window.__maglevSniff) return;
    window.__maglevSniff = 1;
    // Keep what the script needs now, before page code can change it: in the page's world the message object and
    // the JSON functions are the page's to reach, so the object leaves the global and only this closure holds it.
    var post = h.postMessage, J = JSON, stringify = J.stringify;
    try { delete window.$obj; } catch (e) {}
    try { if (window.$obj) window.$obj = undefined; } catch (e) {}
    var TYPES = { 'application/vnd.apple.mpegurl': 1, 'application/x-mpegurl': 1, 'application/mpegurl': 1, 'application/octet-stream-m3u8': 1,
      'audio/mpegurl': 1, 'audio/x-mpegurl': 1, 'audio/vnd.apple.mpegurl': 1, 'application/dash+xml': 1, 'application/vnd.ms-sstr+xml': 1 };
    // Filled in by [PLAYING_JS], which only Maglev's own world gets.
    var playing = null, texts = null;
    var seen = {}, n = 0, probes = 0, blobSent = false;
    // Older WebViews (before Chrome 145) leave contentType off resource timing, so there the type is read from a
    // header-only fetch of the few requests that could be playlists (a script's own data fetches, not files with a known kind).
    var HAS_TYPE = typeof PerformanceResourceTiming === 'function' && 'contentType' in PerformanceResourceTiming.prototype;
    var NOT_LIST = /\.(?:m3u8|mpd|js|mjs|css|json|html?|wasm|woff2?|ttf|otf|ico|mp4|m4s|m4a|ts|aac|mp3|vtt|srt|ttml|dfxp|ssa|ass)$/i;
    function send(o){ try { post.call(h, stringify.call(J, o)); } catch (e) {} }
    // When this document began, and its address. The app saw its first requests before it heard of the page, and tells
    // them by this. An address that is too long or would need escaping is left out.
    var clock = Date.now, began = clock();
    function arrive(){
      var word = { ready: true }, at = window === window.top ? String(window.location.href).split('#')[0] : '';
      if (window === window.top) word.began = began;
      if (/^[!#-\[\]-~]{1,2048}$/.test(at)) word.at = at;
      send(word);
    }
    var owner = '', observer = null, detached = false, first = true, earlyBlob = false;
    function report(u, t, generation, timingOnly){
      if (!generation || generation !== owner) return;
      if (t === 'application/pdf') {
        if (!reported[u] && docs < 20) { reported[u] = true; docs++; send({ t: 'c', u: u, n: generation }); }
        return;
      }
      if (playing && TYPES[t]) playing.heard(u, t);
      if (!timingOnly && TYPES[t] && !xmlManifest(t)) track(u);
      if (!TYPES[t] || reported[u] || n >= $MAX_PER_FRAME) return;
      reported[u] = true;
      n++;
      send({ t: 'm', u: u, m: t, n: generation });
      if (t === 'application/dash+xml') trackDash(u);
    }
    var queue = [], pendingHeaders = [], inFlight = 0, active = new Set();
    // A blob player can fetch a playlist whose address and response type both look like page assets.
    // Reserve only a handful of small, script-requested resources. Native approval is per document.
    var candidates = [], reserved = 0, inspect = false, since = 0, reported = {};
    // A history update reaches this frame before Android can return its next binding.
    var visit = 0, pending = '';
    var routeStart = null;
    // What loads between an address change and the app's answer to it, kept until the new page is known.
    var held = [], holding = false;
    // Replies that could be a playlist, waiting for a player. Only the likeliest few are read: what was asked for, how
    // many addresses differ in a number only, and how many unlikely ones were read, by kind.
    var pool = [], shapes = {}, shapeCount = 0, used = {}, unlikely = 0;
    var CAPS = { asset: 2, style: 2, page: 1, xml: 2, media: 2, data: 2 };
    var HINT = /(?:^|[^a-z])(?:m3u8?|mpd|master|playlist|chunklist|manifest|hls|dash)(?:[^a-z]|$)/i;
    // Pieces of a stream that the page's scripts asked for, and whether the app was told of them.
    var pieces = {}, pieceCount = 0, signalled = false;
    // Whole files a script loads for a player: how many were looked at, and whether one turned out to be a piece.
    var wholes = 0, pieced = false, told = false, locked = false;
    // Media a page plays from an element the scan cannot reach (never added to the page, or inside a web component).
    // Which playlists belong together is written in the main one only: the order a page asks for them in proves nothing.
    // Reads for that have eight places of their own, or a live player's many playlists would use up those of `reserved`.
    var lists = [], listed = {}, total = 0, named = {}, reading = false, nameReads = 0, mains = 0;
    // DASH lists to read for the files they play from, two a page, and whether a script asked for a file they could name.
    var dashes = [], dashCount = 0, single = false;
    var NOT_FILE = /\.(?:ts|m3u8|mpd|jpe?g|png|gif|webp|avif|svg)$/i;
    var MEDIA = /\.(?:mp4|m4v|webm|mkv|mov|avi|mp3|m4a|aac|flac|ogg|opus|wav)$/i;
    var played = {}, loads = 0, files = 0, docs = 0;
    // The browser lists a poster as loaded by the video too, so this is only a hint: the app checks it against the
    // request it saw. A request already says what an address with a media ending is, but not that it is a whole file
    // and no piece of a stream. Those have a cap of their own, so a wall of clips leaves room for the unnamed ones.
    function loaded(u, by, t, generation){
      var path = u.split(/[?#]/)[0], named = MEDIA.test(path);
      if (played[u] || (named ? files : loads) >= $MAX_PER_FRAME || /^(?:image|text)\//.test(t) || NOT_FILE.test(path) || listType(u, t)) return;
      played[u] = true;
      if (named) files++;
      else loads++;
      send({ t: by === 'audio' ? 'a' : 'v', u: u, n: generation });
    }
    function route(url){
      var address = new URL(url);
      return address.pathname + address.search;
    }
    if (window === window.top && window.navigation && window.navigation.addEventListener) {
      window.navigation.addEventListener('currententrychange', function(event){
        if (event.isTrusted === false || detached) return;
        if (event.from && event.from.url && route(event.from.url) === route(window.location.href)) return;
        routeStart = performance.now();
        visit++;
        release();
        hold();
      });
    }
    /**
     * The page's own list of loads stops at 250 entries, so on a busy page a playlist asked for right after the address
     * change may never get into it. Listen on, and judge what came once the app has confirmed the new page.
     */
    function hold(){
      if (typeof PerformanceObserver !== 'function') return;
      holding = true;
      observer = new PerformanceObserver(function(l){ keep(l.getEntries()); });
      observer.observe({ type: 'resource', buffered: false });
    }
    function keep(list){
      for (var i = 0; i < list.length && held.length < 1000; i++) if (list[i].startTime >= routeStart) held.push(list[i]);
    }
    /** Whether one more address may be read: eight for a page, within the frame's forty requests. */
    function room(){
      return n < $MAX_PER_FRAME && reserved < 8 && probes < $MAX_PROBES && typeof AbortController === 'function' &&
        typeof fetch === 'function' && typeof TextDecoder === 'function';
    }
    /**
     * A script can load a whole film, or its sound, for a player from an address with no ending. The
     * type of the reply, or its size when the type says nothing, makes it worth a look. Pieces of a stream look the
     * same from here, so there are three looks for a page, and none once it has a playlist or a look found a piece.
     */
    function wholeFile(e, u, t){
      var size = e.decodedBodySize || 0, path = u.split(/[?#]/)[0];
      if (pieced || locked || wholes >= 3 || n || total || (e.responseStatus && e.responseStatus !== 200 && e.responseStatus !== 206)) return;
      // Another site's server mostly keeps the size to itself, and then it reads 0.
      if (/^(?:(?:video|audio)\/(?!mp2t|iso\.segment)|(?:application|binary)\/octet-stream$)/.test(t) ? size && size <= 131072 : t || size <= 131072) return;
      if (/\.[a-z][a-z0-9]{1,4}$/i.test(path) && !/\.(?:php|aspx?|jsp|cgi|bin|dat)$/i.test(path)) return;
      if (!(publicUrl(u) || frameUrl(u)) || oneUse(u)) return;
      seen[u] = 1;
      reserved++;
      wholes++;
      candidates.push({ url: u, body: true, file: true, type: t, size: size });
      return true;
    }
    /** What a reply calls itself. Servers give playlists any type at all. '' for one that can't be a playlist. */
    function kindOf(t, path){
      if (/^(?:video\/(?:mp2t|iso\.segment)|audio\/aacp?|text\/vtt)$/.test(t)) return '';
      if (/^(?:image|font)\/|javascript$/.test(t) || /\.(?:m?js|png|jpe?g|webp|gif|avif)$/i.test(path)) return 'asset';
      if (t === 'text/css' || /\.css$/i.test(path)) return 'style';
      if (t === 'text/html' || /\.html?$/i.test(path)) return 'page';
      // Newer WebViews report a DASH list as plain XML, the type of every feed and advert too. The body decides.
      if (/xml$/.test(t)) return 'xml';
      if (/^(?:video|audio)\//.test(t)) return 'media';
      return /^(?:text\/plain|(?:application|binary)\/octet-stream)?$/.test(t) ? 'plain' : 'data';
    }
    /** Keeps a small reply that could be a playlist. It is read only once a player is known, and only if it is likely. */
    function remember(e, u, t){
      if (!room() || pool.some(function(job){ return job.url === u; })) return;
      if (wholeFile(e, u, t)) return;
      if (e.responseStatus && e.responseStatus !== 200 && e.responseStatus !== 206) return;
      var url = publicUrl(u) || frameUrl(u), kind = url && kindOf(t, url.pathname);
      // The playlist of a long video can be this long as well. Only its start is read, and only when its type says nothing.
      var big = e.decodedBodySize > 131072;
      if (big && (controlled() || kind !== 'plain' || (/\.[a-z][a-z0-9]{1,4}$/i.test(url.pathname) && !/\.(?:txt|php|aspx?|jsp|cgi|bin|dat)$/i.test(url.pathname)))) return;
      if (!kind || oneUse(u)) return;
      // Asking a server for its data again can change something there, or use up an address. So that is read from the
      // browser's own copy or not at all, and only a page's own server has one this frame may read.
      var local = kind === 'data';
      if (local && !frameUrl(u)) return;
      if (/\.(?:m3u8|mpd|mp4|m4s|ts|aac|webm|vtt|srt|ttml|dfxp|ssa|ass|woff2?|ttf|otf)$/i.test(url.pathname)) return;
      // A page can stay open for hours and ask for a new address every second.
      var shape = url.origin + url.pathname.replace(/\d+/g, '#');
      if (shapes[shape]) shapes[shape]++;
      else if (shapeCount < 500) {
        shapeCount++;
        shapes[shape] = 1;
      }
      pool.push({
        url: u, body: true, local: local, size: e.decodedBodySize, big: big, large: e.decodedBodySize > 4096, kind: kind, shape: shape,
        hint: HINT.test(url.pathname + url.search), numbered: /(?:^|[\/_.-])\d+(?:\.\w+)?$/.test(url.pathname)
      });
      if (pool.length > 64) pool = ranked().slice(0, 48);
    }
    /** The likeliest first: an address that speaks of a playlist, then a type that says nothing, long ones after short ones, then the rest. */
    function ranked(){
      function rank(job){ return !job.hint && shapes[job.shape] > 2 ? 4 : job.big ? 2 : job.hint ? 0 : job.kind === 'plain' ? 1 : 3; }
      pool.forEach(function(job, i){ job.order = i; });
      return pool.sort(function(a, b){ return rank(a) - rank(b) || a.order - b.order; });
    }
    /**
     * Takes what is worth a read out of the pool. Scripts, pictures and the page's own data are seldom a playlist, so
     * together they get six of the eight places at most. A page can ask for its data by number, in any amount: those
     * leave one place for a reply that stands alone.
     */
    function pick(){
      var jobs = ranked();
      pool = [];
      jobs.forEach(function(job){
        if (!room() || reported[job.url]) return;
        if (job.big) {
          if (used.big >= 3) return;
          used.big = (used.big || 0) + 1;
        } else if (job.kind !== 'plain') {
          if (unlikely >= 6) return;
          // One of several numbered pictures tells enough about the others.
          if (!job.hint && ((used[job.kind] || 0) >= CAPS[job.kind] || (job.numbered && used[job.kind + '#']))) return;
          if (job.numbered) used[job.kind + '#'] = 1;
          used[job.kind] = (used[job.kind] || 0) + 1;
          unlikely++;
        } else if (!job.hint && shapes[job.shape] > 2) {
          if (used.run >= 7) return;
          used.run = (used.run || 0) + 1;
        }
        seen[job.url] = 1;
        reserved++;
        candidates.push(job);
      });
    }
    /**
     * Whether this is a piece of a stream. Two of them tell of a player no event does: one inside a closed component, or
     * one never added to the page.
     */
    function piece(u, t){
      var path = u.split(/[?#]/)[0];
      if (!/^video\/(?:mp2t|iso\.segment)$/.test(t) && !/\d[^\/]*\.(?:ts|m4s|m4f|cmf[av])$/i.test(path) &&
          !/(?:^|[^a-z])(?:seg(?:ment)?|frag(?:ment)?|chunk)[-_.]?\d+\.(?:mp4|aac|m4a|webm)$/i.test(path)) return false;
      if (!signalled && !pieces[path]) {
        pieces[path] = true;
        if (++pieceCount === 2) {
          signalled = true;
          send({ t: 'b', p: 1, n: owner });
        }
      }
      return true;
    }
    function xmlManifest(t){
      return t === 'application/dash+xml' || t === 'application/vnd.ms-sstr+xml';
    }
    /** A playlist by its address alone, or ''. */
    function listType(u, t){
      var path = u.split(/[?#]/, 1)[0].replace(/^https?:\/\/[^/]*/i, '');
      if (/(?:^|\/)[^/]+\.isml?\/manifest$/i.test(path)) return 'application/vnd.ms-sstr+xml';
      if (/\.mpd$/i.test(path)) return 'application/dash+xml';
      if (/\.m3u8$/i.test(path)) return 'application/vnd.apple.mpegurl';
      if (t === '' && !HAS_TYPE) return '';
      if (t && t !== 'text/plain' && !/^(application|binary)\/octet-stream$/.test(t)) return '';
      return /\/watch\/m3u8\/?$/i.test(path) ? 'application/vnd.apple.mpegurl' : '';
    }
    // The player's own cached response can include a signed-in or redirected manifest. Never
    // replay a credentialed request on the wire, or let a service worker turn a miss into one.
    function controlled(){
      try {
        return !!(window.navigator && window.navigator.serviceWorker && window.navigator.serviceWorker.controller);
      } catch (e) { return true; }
    }
    function observedUrl(u){
      try {
        var url = new URL(u);
        return !url.username && !url.password && /^https?:$/.test(url.protocol) ? url : null;
      } catch (e) { return null; }
    }
    function frameUrl(u){
      try {
        var url = observedUrl(u);
        return url && url.origin === new URL(window.location.href).origin ? url : null;
      } catch (e) { return null; }
    }
    /** The address, when it is one an inspection may ask: public, encrypted and with nothing private in it. */
    function publicUrl(u){
      var url;
      try { url = new URL(u); } catch (_) { return null; }
      return url.protocol !== 'https:' || url.port || url.username || url.password ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /\.(?:localhost|local|internal|lan|home|arpa)$/i.test(url.hostname) ? null : url;
    }
    /** The address a playlist is known by: without the directives a low-latency player adds to every reload. */
    function plain(u){
      var at = u.indexOf('?');
      if (at < 0) return u;
      var kept = u.slice(at + 1).split('&').filter(function(p){ return !/^_HLS_(?:msn|part|skip)(?:=|$)/i.test(p); });
      return u.slice(0, at) + (kept.length ? '?' + kept.join('&') : '');
    }
    /** Only Maglev's own world reads playlists for what they name. What the page's world sends, the page could have made up. */
    function track(u){
      if (!playing || listed[plain(u)] || total >= $MAX_PER_FRAME) return;
      listed[plain(u)] = true;
      total++;
      if (!oneUse(u) && (publicUrl(u) || frameUrl(u))) lists.push(u);
      read();
    }
    /** A DASH list can play from whole files of one track each. Alone those are a film with no sound, or only the sound. */
    function trackDash(u){
      if (!playing || listed[u] || dashCount >= 2 || oneUse(u) || !(publicUrl(u) || frameUrl(u))) return;
      listed[u] = true;
      dashCount++;
      dashes.push(u);
      read();
    }
    /**
     * Reads the playlists in the order the page asked for them, one at a time: the main one mostly comes first, and
     * then what it names needs no request. A playlist with no other beside it has nothing to be told apart from. Eight
     * are read, and two more for each that turned out to be a main one: a feed needs one or two for every video.
     */
    function read(){
      if (!inspect || reading || typeof AbortController !== 'function' || typeof fetch !== 'function' || typeof TextDecoder !== 'function') return;
      // Without a file it could name, a DASH list has nothing to tell.
      if (single && dashes.length && probes < $MAX_PROBES) {
        var dash = dashes.shift();
        seen[dash] = 1;
        probes++;
        reading = true;
        queue.push({ url: dash, body: true, list: true });
        pump();
        return;
      }
      while (total > 1 && lists.length && nameReads < Math.min($MAX_NAME_READS, 8 + 2 * mains) && probes < $MAX_PROBES) {
        var u = lists.shift();
        if (named[plain(u)]) continue;
        seen[u] = 1;
        nameReads++;
        probes++;
        reading = true;
        queue.push({ url: u, body: true, list: true });
        pump();
        return;
      }
    }
    /** Read a bounded prefix. A full response can contain more than the requested range. */
    async function start(r, job, signal){
      var max = job.list ? 65536 : 4096;
      var reader = r.body.getReader(), prefix = new Uint8Array(max), used = 0, chunk = { done: false };
      // Cache Storage readers have no associated fetch to abort.
      function stop(){ reader.cancel().catch(function(){}); }
      if (signal) signal.addEventListener('abort', stop);
      try {
        while (used < max) {
          chunk = await reader.read();
          if (chunk.done || !chunk.value.length) break;
          var part = chunk.value.subarray(0, max - used);
          prefix.set(part, used);
          used += part.length;
          // Many renditions can precede the first variant. Keep the rest of this same
          // chunk only for an HLS master candidate. The variant must still prove it.
          if (!job.file && !job.list && used === 4096) {
            var head = new TextDecoder().decode(prefix);
            if (/^#EXTM3U[ \t]*\r?\n/.test(head) && /\n#EXT-X-MEDIA:(?:[^\r\n]*,)?TYPE=(?:AUDIO|VIDEO|SUBTITLES|CLOSED-CAPTIONS)[,\r\n]/.test(head)) {
              max = 16384;
              var extended = new Uint8Array(max);
              extended.set(prefix);
              prefix = extended;
              var rest = chunk.value.subarray(part.length, part.length + max - used);
              prefix.set(rest, used);
              used += rest.length;
            }
          }
        }
        var range = r.status === 206 && /^bytes 0-(\d+)\/(\d+)$/i.exec(r.headers.get('content-range') || '');
        var all = r.status !== 206 || (range && Number(range[1]) + 1 === used && Number(range[2]) === used);
        return { text: new TextDecoder().decode(prefix.subarray(0, used)), whole: !!(chunk.done && all), bytes: prefix.subarray(0, used) };
      } finally {
        if (signal) signal.removeEventListener('abort', stop);
        stop();
      }
    }
    /** Tells the app which playlists the one at [u] names. A live playlist also points at its siblings, which counts for nothing. */
    function names(u, body, generation){
      if (!playing || generation !== owner) return;
      if (/^\s*</.test(body.text)) return tell(u, body.whole ? tracksOf(u, body.text) : [], generation);
      if (!/^#EXTM3U[ \t]*(?:\r?\n|$)/.test(body.text)) return;
      var lines = body.text.split(/\r?\n/), found = [], next = false;
      if (!body.whole) lines.pop();
      function add(raw){
        var url;
        try { url = new URL(raw, u).href.split('#')[0]; } catch (e) { return; }
        if (/^https?:/.test(url) && url.length <= 2048 && url !== u && found.length < $MAX_NAMES && found.indexOf(url) < 0) found.push(url);
      }
      lines.forEach(function(raw){
        var line = raw.trim();
        if (!line) return;
        if (line[0] !== '#') {
          if (next) add(line);
          next = false;
        } else if (/^#EXT-X-STREAM-INF:/.test(line)) next = true;
        else if (/^#EXT-X-(?:MEDIA|I-FRAME-STREAM-INF):/.test(line)) {
          var field = /([A-Z0-9-]+)=(?:"([^"]*)"|[^",]*)(?:,\s*|$)/y, pair;
          field.lastIndex = line.indexOf(':') + 1;
          while (field.lastIndex < line.length && (pair = field.exec(line))) if (pair[1] === 'URI' && pair[2]) add(pair[2]);
        }
      });
      if (found.length) mains++;
      tell(u, found, generation);
    }
    /**
     * The files a DASH list plays its tracks from, or none when the download of the list could not stand in for them: a
     * live or protected list, one of several periods, one with no length, one whose sound can't be joined to its picture.
     * These are the rules of the engine's own reader (stream/dash.rs): a list it refuses would leave nothing to save.
     * What isn't read here stays a row, so anything out of the ordinary ends the reading.
     */
    function tracksOf(u, text){
      var found = [], firsts = {}, open = [], periods = 0, length = '', at = 0, films = 0, sounds = 0, joins = 0, odd = false, tag;
      text = text.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, ' ');
      // A bare "&" is no XML. A player can forgive it, the engine does not.
      if (/<!|<(?:[\w.-]+:)?(?:ContentProtection|SegmentTemplate|SegmentList)\b|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(text)) return [];
      var tags = /\s*<(\/?)([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>([^<]*)/y;
      function attributes(raw){
        var out = {}, one = /\s+([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, hit;
        while ((hit = one.exec(raw))) out[hit[1]] = hit[2] === undefined ? hit[3] : hit[2];
        return out;
      }
      // Each level can name a base, and more than one server for it. The player picks any, the engine the first.
      function bases(){
        return open.reduce(function(from, level){
          var next = [];
          level.bases.forEach(function(raw){
            from.forEach(function(base){ try { if (next.length < 16) next.push(new URL(raw, base).href); } catch (e) {} });
          });
          return level.bases.length ? next : from;
        }, [u]);
      }
      /** Whether the engine can join this sound to a picture. Mirrors `incompatible_join_audio` in stream/mod.rs. */
      function joinable(codecs){
        return /(?:^|,)\s*(?:aac|mp4a|mp4a\.40\.[^,]*)\s*(?:,|$)/i.test(codecs || '') ||
          !/(?:^|,)\s*(?:opus|ac-3|ec-3|flac|vorbis|mp3|mp4a\.69|mp4a\.6b)\s*(?:[.,]|$)/i.test(codecs || '');
      }
      // The innermost open tag is a track that was read to its end. The engine looks for tracks in one place only.
      function track(){
        if (open.map(function(level){ return level.name; }).join('/') !== 'MPD/Period/AdaptationSet/Representation') return;
        var set = open[2].has, has = open[3].has, type = has.mimeType === undefined ? set.mimeType : has.mimeType;
        var film = set.contentType === 'video' || /^video\//.test(type);
        if (!film && set.contentType !== 'audio' && !/^audio\//.test(type)) {
          // Subtitles and pictures are no part of the film, so the download skips them.
          if (!type && !set.contentType) odd = true;
          return;
        }
        if (film) films++;
        else {
          sounds++;
          if (joinable(has.codecs === undefined ? set.codecs : has.codecs)) joins++;
        }
        // The list's own address is what the tracks start from, so one with no base of its own is no file.
        if (!open.some(function(level){ return level.bases.length; })) odd = true;
        bases().forEach(function(url, server){
          url = url.split('#')[0];
          if (url === u || !/^https?:/.test(url) || url.length > 2048 || !MEDIA.test(url.split('?')[0])) return;
          if (!server) firsts[url] = true;
          if (found.length < $MAX_NAMES && found.indexOf(url) < 0) found.push(url);
        });
      }
      while ((tag = tags.exec(text))) {
        at = tags.lastIndex;
        var name = tag[2], inside = open.length, has = attributes(tag[3]);
        if (tag[1]) {
          if (!inside || open[inside - 1].name !== name) return [];
          if (name === 'Representation') track();
          open.pop();
          continue;
        }
        if (!inside && name !== 'MPD') return [];
        if (name === 'MPD') {
          if (has.type === 'dynamic') return [];
          length = has.mediaPresentationDuration || '';
        }
        if (name === 'Period') {
          if (++periods > 1) return [];
          if (has.duration !== undefined) length = has.duration;
        }
        if (name === 'BaseURL' && inside && !tag[4] && tag[5].trim() && open[inside - 1].bases.length < 4) open[inside - 1].bases.push(tag[5].trim().replace(/&(?:amp|#38|#x26);/g, '&'));
        open.push({ name: name, bases: [], has: has });
        if (tag[4]) {
          if (name === 'Representation') track();
          open.pop();
        }
      }
      if (open.length || text.slice(at).trim() || odd || (films && sounds && !joins)) return [];
      if (!/^\s*P(?=.*[1-9])(?:\d+(?:\.\d+)?[YMWD])*(?:T(?:\d+(?:\.\d+)?[HMS])*)?\s*$/.test(length)) return [];
      // A single file is the whole film, so it can stand beside the list, on however many servers it is.
      return Object.keys(firsts).length > 1 ? found : [];
    }
    /** Sends what the list at [u] names. The app refuses a message over MAX_MESSAGE_CHARS, and one address alone can take a quarter of that. */
    function tell(u, found, generation){
      var part = [], base = stringify.call(J, u).length + 100, size = base;
      found.forEach(function(url){
        named[plain(url)] = true;
        var room = stringify.call(J, url).length + 1;
        if (part.length && size + room > $MAX_PLAYING_CHARS) {
          send({ t: 'l', n: generation, u: u, l: part });
          part = [];
          size = base;
        }
        part.push(url);
        size += room;
      });
      if (part.length) send({ t: 'l', n: generation, u: u, l: part });
    }
    function busy(url){
      return Array.from(active).some(function(f){ return f.url === url; });
    }
    function drain(){
      // Wait for an outstanding header before charging the fallback. It can already prove the playlist.
      var waiting = [];
      pick();
      for (var i = 0; i < candidates.length && probes < $MAX_PROBES && n < $MAX_PER_FRAME; i++) {
        var job = candidates[i];
        if (reported[job.url]) continue;
        if (busy(job.url)) waiting.push(job);
        else {
          probes++;
          queue.push(job);
        }
      }
      candidates = waiting;
      pump();
    }
    function probe(u){
      // A burst of timing entries can precede the player signal. Admit headers only as workers become free.
      if (controlled() || oneUse(u) || probes + pendingHeaders.length >= $MAX_PROBES || typeof fetch !== 'function') return;
      pendingHeaders.push(u);
      pump();
    }
    function pump(){
      while (inFlight < $PROBE_CONCURRENCY) {
        if (queue.length) run(queue.shift());
        else if (pendingHeaders.length && probes < $MAX_PROBES) {
          var next = pendingHeaders.findIndex(function(url){ return !busy(url); });
          if (next < 0) break;
          var url = pendingHeaders.splice(next, 1)[0];
          if (reported[url]) continue;
          probes++;
          run({ url: url, body: false });
        } else break;
      }
    }
    /** An address that calls itself good for one use. Reading it again would be the second. */
    function oneUse(u){
      return /(?:^|[?&\/_.-])(?:once|one[-_]?time|single[-_]?use|otp|nonce|ticket|sid)(?=[=&\/_.?-]|$)/i.test(u.replace(/^https?:\/\/[^\/]*/i, ''));
    }
    /**
     * What a film or song says about itself in its first bytes. [m] is its type and [sure] whether the bytes agree that
     * [size] is all of it: the first piece of a stream can carry the same start. '' for anything else, for a protected
     * file and for one that does not get as far as telling, and null for a piece of a stream.
     */
    function fileType(bytes, t, size){
      var s = '', sound = /^audio\//.test(t), at = 0, kind = '', sure = true, i;
      // One character a byte. TextDecoder turns some bytes into other characters.
      for (i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      function number(from){ return bytes[from] * 16777216 + bytes[from + 1] * 65536 + bytes[from + 2] * 256 + bytes[from + 3]; }
      if (/^(?:styp|moof|sidx|emsg|prft)$/.test(s.slice(4, 8)) || (bytes[0] === 71 && bytes[188] === 71) || /^\x1f\x43\xb6\x75/.test(s)) return null;
      if (s.slice(4, 8) === 'ftyp') {
        if (/^M4P|^(?:avif|avis|heic|heix|mif1|msf1)/.test(s.slice(8, 12)) || /pssh|encv|enca/.test(s)) return '';
        for (at = number(0); at + 8 <= bytes.length && at >= 8; at += Math.max(8, number(at))) {
          kind = s.slice(at + 4, at + 8);
          if (kind === 'moof' || kind === 'styp') return null;
          if (kind === 'sidx') sure = false;
          else if (!/^(?:free|skip|wide|uuid|pdin)$/.test(kind)) break;
          kind = '';
        }
        // The description comes last in some files. It is what tells a protected one, and it is out of reach there.
        if (kind !== 'moov' || s.indexOf('stsd', at) < 0) return '';
        return { m: sound || /^M4[AB]/.test(s.slice(8, 12)) ? 'audio/mp4' : /^qt/.test(s.slice(8, 12)) ? 'video/quicktime' : 'video/mp4', sure: sure && !/mvex|moof/.test(s.slice(at)) };
      }
      if (/^\x1a\x45\xdf\xa3/.test(s)) {
        var webm = /webm/.test(s.slice(0, 80)), head = s.split('\x1f\x43\xb6\x75')[0];
        // The track list tells protection: an entry for encryption inside the one for encodings.
        if ((!webm && !/matroska/.test(s.slice(0, 80))) || head.indexOf('\x16\x54\xae\x6b') < 0 || /\x6d\x80[\s\S]*\x50\x35/.test(head)) return '';
        at = s.indexOf('\x18\x53\x80\x67') + 4;
        var width = 1, first = bytes[at], length;
        while (width < 8 && !(first & (256 >> width))) width++;
        length = first & ((256 >> width) - 1);
        var open = length === (256 >> width) - 1;
        for (i = 1; i < width; i++) {
          length = length * 256 + bytes[at + i];
          open = open && bytes[at + i] === 255;
        }
        return { m: !webm ? 'video/x-matroska' : sound ? 'audio/webm' : 'video/webm', sure: at > 3 && !open && at + width + length === size };
      }
      // The pieces of a sound-only stream start with a tag of their own.
      if (/^ID3/.test(s)) return /com\.apple\.streaming/.test(s) ? null : !t || /^audio\/mp(?:eg|3)$/.test(t) ? { m: 'audio/mpeg', sure: true } : '';
      if (bytes[0] === 255 && (bytes[1] & 230) === 226 && /^audio\/mp(?:eg|3)$/.test(t)) return { m: 'audio/mpeg', sure: false };
      if (/^fLaC/.test(s)) return { m: 'audio/flac', sure: true };
      if (/^OggS/.test(s)) return sound || /OpusHead|vorbis/.test(s.slice(0, 80)) ? { m: 'audio/ogg', sure: false } : '';
      return /^RIFF[\s\S]{4}WAVE/.test(s) ? { m: 'audio/wav', sure: bytes[4] + bytes[5] * 256 + bytes[6] * 65536 + bytes[7] * 16777216 + 8 === size } : '';
    }
    /** The frame plays something protected, so a file its script loads could not be watched. */
    function lock(){
      if (locked) return;
      locked = true;
      candidates = candidates.filter(function(j){ return !j.file; });
      queue = queue.filter(function(j){ return !j.file; });
      if (told && owner) send({ t: 'd', x: 1, n: owner });
    }
    // Only in Maglev's own world: a page could notice a listener in its own.
    if ('$obj' !== '$PAGE_OBJECT') document.addEventListener('encrypted', lock, true);
    /** Tells the app of a whole file. Size 0 leaves the answer to what the player asked for, which only the app saw. */
    function tellFile(job, r, body, generation){
      if (generation !== owner || n || total || pieced || locked) return;
      var part = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
      var size = job.size || Number(part ? part[1] : r.status === 200 ? r.headers.get('content-length') : 0) || 0;
      var is = fileType(body.bytes, job.type, size);
      if (is === null) {
        pieced = true;
        candidates = candidates.filter(function(j){ return !j.file; });
        queue = queue.filter(function(j){ return !j.file; });
        // The files told before were most likely the first pieces.
        if (told) send({ t: 'd', n: generation });
      } else if (is && (!size || size > 131072)) {
        told = true;
        // With no size, an MP4 that describes all of its film up front, and not pieces to come, is most likely whole.
        var complete = !size && is.sure && /mp4|quicktime/.test(is.m) && body.bytes.length >= 4096;
        send({ t: 'f', u: job.url, m: is.m, z: is.sure ? size : 0, c: complete ? 1 : undefined, n: generation });
      }
    }
    /** What the start of a response proves it to be, or ''. */
    $DASH_ROOT_JS
    function manifest(body){
      var text = body.text;
      // A truncated prefix can end inside a URI. Only trust a complete line or a known end of body.
      if (/^#EXTM3U[ \t]*\r?\n/.test(text)) {
        var lines = text.split(/\r?\n/);
        if (!body.whole) lines.pop();
        var duration = false, segment = false, variant = false;
        for (var i = 1; i < lines.length; i++) {
          var line = lines[i].trim();
          if (!line) continue;
          if (line[0] !== '#') {
            if ((variant || (duration && segment)) && !/[<>\s]/.test(line)) return 'application/vnd.apple.mpegurl';
            variant = segment = false;
          } else if (/^#EXT-X-TARGETDURATION:[1-9]\d*$/.test(line)) duration = true;
          else if (/^#EXTINF:\d+(?:\.\d+)?,/.test(line)) segment = true;
          else if (/^#EXT-X-(?:I-FRAME-)?STREAM-INF:/.test(line)) {
            // CODECS can contain commas. A bandwidth inside a quoted value is not an attribute.
            var fields = line.slice(line.indexOf(':') + 1);
            var field = /([A-Z0-9-]+)=("[^"]*"|[^",]+)(?:,|$)/y;
            var rate = false, uri = false, parsed = 0, pair, names = new Set();
            while (parsed < fields.length && (pair = field.exec(fields))) {
              if (names.has(pair[1])) break;
              names.add(pair[1]);
              parsed = field.lastIndex;
              if (pair[1] === 'BANDWIDTH') rate = /^[1-9]\d*$/.test(pair[2]);
              if (pair[1] === 'URI') uri = /^"[^"<>\s]+"$/.test(pair[2]);
            }
            variant = rate && parsed === fields.length && !fields.endsWith(',');
            if (line.indexOf('#EXT-X-I-FRAME-') === 0) {
              if (variant && uri) return 'application/vnd.apple.mpegurl';
              variant = false;
            }
          }
        }
      }
      // Consume the root's complete attributes. An unrelated data-xmlns or a quoted example isn't evidence.
      var dashText = dashRoot(text);
      var root = /^<MPD((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*>/.exec(dashText);
      if (root) {
        var content = dashText.slice(root[0].length).replace(/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)/g, ' ');
        // Inspect direct children only. A prefix can stop before the closing MPD tag.
        function namespace(attributes) {
          var attrs = /\s+([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, attr, ns;
          while ((attr = attrs.exec(attributes))) {
            if (attr[1] === 'xmlns') {
              if (ns !== undefined) return '';
              ns = attr[2] === undefined ? attr[3] : attr[2];
            }
          }
          return ns;
        }
        var dash = 'urn:mpeg:dash:schema:mpd:2011';
        if (namespace(root[1]) !== dash) return '';
        var tags = /[^<]*<(\/?)([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
        var stack = [], tag;
        while ((tag = tags.exec(content))) {
          if (tag[1]) {
            if (stack.pop() !== tag[2]) break;
          } else {
            if (!stack.length && tag[2] === 'Period') {
              var ns = namespace(tag[3]);
              if (ns === undefined || ns === dash) return 'application/dash+xml';
            }
            if (!tag[4]) stack.push(tag[2]);
          }
        }
      }
      return '';
    }
    function run(job){
      var u = job.url;
      var generation = owner;
      if (!job.list && (reported[u] || n >= $MAX_PER_FRAME)) return;
      inFlight++;
      finish.url = u;
      finish.body = job.body;
      active.add(finish);
      var c = typeof AbortController === 'function' ? new AbortController() : null, done = false, timer;
      // Frees the slot once, whichever of answer, failure or timeout comes first.
      function finish(){
        if (done) return;
        done = true;
        active.delete(finish);
        clearTimeout(timer);
        if (c) c.abort();
        inFlight--;
        if (job.list) reading = false;
        // After any job: a check may just have proved the second playlist, the one the first waits for.
        read();
        if (inspect && candidates.length) drain();
        else pump();
      }
      timer = setTimeout(finish, $PROBE_TIMEOUT_MS);
      try {
        var options = c ? { signal: c.signal } : {};
        // Both paths are inspections. Neither should replace the player's original request metadata.
        options.referrerPolicy = 'no-referrer';
        options.credentials = 'omit';
        options.redirect = 'error';
        options.headers = { Accept: '$INSPECTION_ACCEPT' };
        if (job.body) {
          options.cache = 'force-cache';
          // A main playlist with many sounds and subtitles is longer than what proves a playlist.
          if (!job.list) options.headers.Range = job.large ? 'bytes=0-16383' : 'bytes=0-4095';
        }
        var cached = frameUrl(u);
        function lookup(){
          // A worker may synthesize a response or refetch on a cache miss. Read only the
          // exact entry already stored by this site, after the normal body grant.
          if (controlled()) {
            if (!job.body || !window.caches) return Promise.resolve(null);
            return window.caches.match(u).then(function(r){
              if (!r || done || r.redirected || r.url !== u || r.status !== 200) return null;
              var length = r.headers.get('content-length');
              if (job.size && length !== null && !r.headers.has('content-encoding') && Number(length) !== job.size) return null;
              return r;
            });
          }
          if (!cached) return job.local || !publicUrl(u) ? Promise.resolve(null) : fetch(u, options);
          return fetch(u, { signal: c.signal, mode: 'same-origin', credentials: 'same-origin',
            cache: 'only-if-cached', redirect: 'follow', referrerPolicy: 'same-origin',
            headers: { Accept: '$INSPECTION_ACCEPT' } }).catch(function(){ return null; }).then(function(r){
              if (done || job.local || (r && r.ok) || controlled() || !publicUrl(u)) return r;
              cached = null;
              return fetch(u, options);
            });
        }
        lookup().then(function(r){
          if (done || !r || r.status >= 400) return '';
          if (!job.body) {
            var type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
            return type && r.ok && !TYPES[type] ? listType(u, type) || type : type;
          }
          if (!r.ok || !r.body || (r.redirected && (!cached || !frameUrl(r.url)))) return '';
          if (r.status === 206 && !job.file) {
            var prefix = /^bytes 0-(\d+)\/(\d+|\*)$/i.exec(r.headers.get('content-range') || '');
            if (!prefix) return '';
            var span = Number(prefix[1]) + 1;
            if (!Number.isSafeInteger(span) || (prefix[2] !== '*' &&
                (!Number.isSafeInteger(Number(prefix[2])) || span > Number(prefix[2])))) return '';
            if (r.headers.has('content-encoding') ||
                (r.headers.has('content-length') && Number(r.headers.get('content-length')) !== span)) return '';
          }
          return start(r, job, c && c.signal).then(function(body){
            if (done || (span && body.bytes.length > span)) return '';
            if (job.list) {
              names(u, body, generation);
              return '';
            }
            if (job.file) {
              // A playlist with no ending and no type of its own looks the same until it is read.
              var list = manifest(body);
              if (!list) tellFile(job, r, body, generation);
              return list;
            }
            var t = manifest(body);
            // What it names is in the same text, unless the check ended too early to have all of it.
            if (t === 'application/vnd.apple.mpegurl' && body.whole) {
              if (!listed[plain(u)]) total++;
              listed[plain(u)] = true;
              names(u, body, generation);
            }
            return t;
          });
        }).then(function(t){
          if (!done) report(u, t, generation);
          finish();
        }).catch(finish);
      } catch (e) { finish(); }
    }
    function check(list, generation){
      if (owner !== generation) return;
      for (var i = 0; i < list.length; i++) {
        var e = list[i], u = e.name;
        if (e.responseStatus >= 400) continue;
        if (playing) playing.requested(e);
        if (typeof u !== 'string' || u.length > 2048 || !/^https?:/i.test(u) || reported[u]) continue;
        if (/\.isml?\/(?:qualitylevels\([^/]+\)\/)?fragments\(/i.test(u.split(/[?#]/)[0])) continue;
        // A previous route's request can finish after the new observer starts.
        if (since && typeof e.startTime === 'number' && e.startTime < since) continue;
        var t = String(e.contentType || '').split(';')[0].trim().toLowerCase();
        if (TYPES[t] || t === 'application/pdf') {
          report(u, t, generation);
          continue;
        }
        var media = e.initiatorType === 'video' || e.initiatorType === 'audio';
        if (!media && e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest') continue;
        // Resource Timing describes the player's successful load, even for a no-store
        // CDN or worker response. Treat the suffix as evidence only for compatible types.
        var playlistType = listType(u, t);
        var worker = e.workerStart > 0 && !media;
        if (playlistType && (!t || t === 'text/plain' || /^(application|binary)\/octet-stream$/.test(t) ||
            (xmlManifest(playlistType) && /^(text|application)\/xml$/.test(t)))) {
          var unknown = typeof e.responseStatus === 'undefined';
          var received = e.responseStatus === 200 || e.responseStatus === 206 || (worker && unknown);
          var tooShort = e.responseStatus !== 206 && e.decodedBodySize > 0 && e.decodedBodySize < 7;
          if (received && !tooShort && (publicUrl(u) || frameUrl(u) || (worker && observedUrl(u)))) {
            report(u, playlistType, generation, media || worker || /\/watch\/m3u8\/?$/i.test(u.split(/[?#]/, 1)[0]));
            continue;
          }
          // Older WebViews can still group HLS variants without advertising an unconfirmed load.
          if (unknown && !media && !worker && !xmlManifest(playlistType) && publicUrl(u)) track(u);
        }
        if (media) {
          loaded(u, e.initiatorType, t, generation);
          continue;
        }
        if (playlistType || seen[u] || (controlled() && e.responseStatus !== 200) || (e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest')) continue;
        if (piece(u, t)) continue;
        if (!single && MEDIA.test(u.split(/[?#]/)[0])) {
          single = true;
          read();
        }
        if (!HAS_TYPE && !NOT_LIST.test(u.split(/[?#]/)[0])) {
          seen[u] = 1;
          probe(u);
        }
        remember(e, u, t);
      }
      if (inspect && (pool.length || candidates.length)) drain();
    }
    // Only a granted legacy child lacks FrameScan. Read explicit DOM attributes, never resource timing or bodies.
    var stopDeclarations = null;
    function declare(grant){
      if (stopDeclarations) stopDeclarations();
      var timer = 0, changes, previous = '';
      $PLAYER_TITLE_JS
      function scan(){
        if (stopDeclarations !== stop) return;
        timer = 0;
        var items = [], urls = new Map(), limit = 8, remaining = 64;
        // Once full, allow a bounded look ahead for titles on duplicate sources.
        function canRead(){ return items.length < limit || remaining-- > 0; }
        function add(player, raw){
          if (!raw || raw.length > 2048) return;
          var link;
          try { link = new URL(raw, document.baseURI); } catch (e) { return; }
          var url = link.href, path = link.pathname.toLowerCase();
          if ((link.protocol !== 'https:' && link.protocol !== 'http:') || link.username || link.password || url.length > 2048 ||
              !listType(url)) return;
          // Like the main scan, allow a zero-size player waiting for Play unless it looks like an ad.
          var label = (player.getAttribute('id') || '') + ' ' + (player.getAttribute('class') || '');
          if ((/\b(ads?|advertisement|preroll|beacon|pixel)\b/i.test(label) ||
               /\/(ads?|advertisement|preroll|beacon|pixel)[./]/i.test(path)) &&
              (player.hidden || player.offsetWidth < 2 || player.offsetHeight < 2)) return;
          // Multiple players can declare the same source before the titled one appears.
          var row = urls.get(url);
          if (!row) {
            if (items.length >= limit) return;
            row = { url: url, title: '' };
            urls.set(url, row);
            items.push(row);
          }
          if (!row.title) row.title = playerTitle(player.getAttribute('title'));
        }
        if (window.innerWidth >= 2 && window.innerHeight >= 2) {
          var players = document.querySelectorAll('video,audio');
          for (var i = 0; i < players.length && canRead(); i++) {
            var player = players[i];
            if (player.getAttribute('data-maglev-hid') !== null) continue;
            add(player, player.getAttribute('src'));
            var sources = player.querySelectorAll('source');
            for (var j = 0; j < sources.length && canRead(); j++) add(player, sources[j].getAttribute('src'));
          }
        }
        var snapshot = stringify.call(J, items);
        if (stopDeclarations !== stop || snapshot === previous) return;
        previous = snapshot;
        send({ declarations: grant, items: items });
      }
      function schedule(){
        if (stopDeclarations === stop && !timer) timer = setTimeout(scan, 500);
      }
      function stop(){
        stopDeclarations = null;
        if (timer) clearTimeout(timer);
        if (changes) changes.disconnect();
        window.removeEventListener('resize', schedule);
      }
      stopDeclarations = stop;
      changes = new MutationObserver(schedule);
      changes.observe(document, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['src', 'title', 'hidden', 'data-maglev-hid', 'id', 'class', 'style', 'href'] });
      window.addEventListener('resize', schedule);
      scan();
    }
    function release(){
      if (stopDeclarations) stopDeclarations();
      pending = '';
      owner = '';
      queue = [];
      pendingHeaders = [];
      candidates = [];
      reserved = 0;
      pool = [];
      shapes = {};
      used = {};
      pieces = {};
      shapeCount = unlikely = pieceCount = loads = files = wholes = docs = 0;
      signalled = holding = false;
      held = [];
      pieced = told = locked = false;
      inspect = false;
      active.forEach(function(finish){ finish(); });
      if (observer && observer.disconnect) observer.disconnect();
      observer = null;
      seen = {};
      reported = {};
      played = {};
      lists = [];
      listed = {};
      named = {};
      total = nameReads = mains = dashCount = 0;
      dashes = [];
      single = false;
      reading = false;
      blobSent = false;
      earlyBlob = false;
    }
    h.onmessage = function(event){
      var generation = event.data;
      if (typeof generation !== 'string') return;
      if (generation.indexOf('withdraw:') === 0) {
        if (generation === 'withdraw:' + owner && stopDeclarations) stopDeclarations();
        return;
      }
      if (generation.indexOf('declare:') === 0) {
        var prefix = 'declare:' + owner + ':';
        if (detached || !owner || '$obj' !== '$PAGE_OBJECT' || window === window.top || generation.indexOf(prefix) !== 0) return;
        var grant = generation.slice(prefix.length);
        if (grant.length === 36 && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/i.test(grant)) declare(grant);
        return;
      }
      if (owner && generation === 'suspend:' + owner) {
        inspect = false;
        queue = queue.filter(function(job){ return !job.body; });
        active.forEach(function(finish){ if (finish.body) finish(); });
        reading = false;
        return;
      }
      if (typeof generation === 'string' && generation.indexOf('history:') === 0) {
        // A surviving child cannot observe the parent's change. Do not trust pre-bind evidence.
        if (first && routeStart === null) {
          first = false;
          earlyBlob = false;
        }
        generation = generation.slice(8);
      }
      if (typeof generation === 'string' && generation.indexOf('bind:') === 0) {
        var end = generation.indexOf(':', 5);
        if (window !== window.top || end < 6 || generation.slice(end + 1) !== route(window.location.href)) return;
        var proposed = generation.slice(5, end);
        if (detached || proposed === owner) return;
        // Addresses repeat. Both Android's document and this frame's visit must still match.
        pending = 'confirm:' + proposed + ':' + visit;
        try { post.call(h, pending); } catch (_) { pending = ''; }
        return;
      }
      if (typeof generation === 'string' && generation.indexOf('confirm:') === 0) {
        if (generation !== pending) return;
        generation = pending.split(':')[1];
        pending = '';
      }
      if (typeof generation === 'string' && generation.indexOf('inspect:') === 0) {
        if (owner && (blobSent || signalled) && generation === 'inspect:' + owner) { inspect = true; drain(); read(); }
        return;
      }
      if (detached || typeof generation !== 'string' || !generation || generation === owner) return;
      var pendingBlob = first && earlyBlob;
      if (holding && observer && observer.takeRecords) keep(observer.takeRecords());
      var kept = held;
      release();
      owner = generation;
      var recover = routeStart !== null;
      since = recover ? routeStart : (first ? 0 : performance.now());
      routeStart = null;
      // Resource timing spans SPA routes. Replay the buffer only on the initial binding.
      if (typeof PerformanceObserver === 'function') {
        observer = new PerformanceObserver(function(l){ check(l.getEntries(), generation); });
        observer.observe({ type: 'resource', buffered: first });
      }
      first = false;
      // Only the top frame knows the route boundary. Recover loads completed before the new binding.
      if (recover && window.performance && window.performance.getEntriesByType) {
        var had = {};
        kept.forEach(function(e){ had[e.startTime + ' ' + e.name] = true; });
        kept = kept.concat(window.performance.getEntriesByType('resource').filter(function(e){
          return e.startTime >= since && !had[e.startTime + ' ' + e.name];
        }));
      }
      if (recover) check(kept, generation);
      if (pendingBlob) notifyBlob();
      // A player goes on through an address change. The app forgot it, so this frame says so again.
      if (playing) playing.again();
      if (texts) texts.again();
    };
    window.addEventListener('pagehide', function(event){
      if (!event.isTrusted || detached) return;
      detached = true;
      visit++;
      routeStart = null;
      release();
      send({ gone: true });
    }, true);
    window.addEventListener('pageshow', function(event){
      if (!event.isTrusted || !event.persisted || !detached) return;
      detached = false;
      began = clock();
      arrive();
    }, true);
    arrive();
    function notifyBlob(){
      blobSent = true;
      send({ t: 'b', n: owner });
    }
    function media(ev){
      if (playing) playing.follow(ev);
      var v = ev.target;
      if (detached || blobSent || !v || (v.tagName !== 'VIDEO' && v.tagName !== 'AUDIO')) return;
      if (!/^blob:/i.test(String(v.currentSrc || v.src || ''))) return;
      if (owner) notifyBlob();
      else if (first) earlyBlob = true;
    }
    document.addEventListener('loadedmetadata', media, true);
    document.addEventListener('play', media, true);
    ${playing(obj)}
    /**
     * A page can carry a playlist as text, in a script of its own or in a data: address, and hand it to its player from
     * there. No request names it. So each inline script is read once, when the document is complete or when it is added
     * later, in idle time and two million characters for a document at most. Nothing is asked for and nothing is kept
     * but the addresses. An address change in the page starts a new list, so what the page still holds is told again.
     */
    if ('$obj' !== '$PAGE_OBJECT') texts = (function(){
      var reader = null, read = new WeakMap(), kept = [], said = {}, count = 0, left = 2000000, timer = 0, last = -1000, eyes = null;
      function load(){
        $PLAYLIST_TEXT_JS
        return { inside: inside, names: names, address: address };
      }
      function tell(row){
        if (!owner || detached || count >= 12 || said[row.u]) return;
        said[row.u] = true;
        count++;
        send({ t: 'm', i: 1, u: row.u, m: row.m, w: row.w, h: row.h, n: owner });
      }
      function take(el, text){
        text = text.slice(0, Math.min(1000000, left));
        left -= text.length;
        reader = reader || load();
        var rows = reader.inside(text, document.baseURI);
        if (!rows.length || kept.length >= 12) return;
        kept.push({ el: el, rows: rows });
        rows.forEach(tell);
      }
      function pass(idle){
        timer = 0;
        last = performance.now();
        if (detached) return;
        var els = document.getElementsByTagName('script'), i, src, full = false;
        for (i = 0; i < els.length && i < 512 && left > 0; i++) {
          if (read.has(els[i])) continue;
          // The rest waits for the next idle moment, so a long page never holds up typing or scrolling.
          if (idle && !idle.didTimeout && idle.timeRemaining() < 5) { full = true; break; }
          read.set(els[i], '');
          if (els[i].getAttribute('src') === null) take(els[i], els[i].textContent || '');
        }
        ['video', 'audio', 'source'].forEach(function(tag){
          els = document.getElementsByTagName(tag);
          for (i = 0; i < els.length && i < 64 && left > 0; i++) {
            src = els[i].getAttribute('src');
            if (!src || !/^data:/i.test(src) || read.get(els[i]) === src) continue;
            read.set(els[i], src);
            take(els[i], src);
          }
        });
        if (full) later();
      }
      function later(){
        if (timer) return;
        timer = setTimeout(function(){
          if (typeof requestIdleCallback === 'function') requestIdleCallback(pass, { timeout: 2000 });
          else pass(null);
        }, Math.max(0, 1000 - (performance.now() - last)));
      }
      function start(){
        if (eyes || typeof MutationObserver !== 'function') return;
        eyes = new MutationObserver(function(records){
          if (records.some(function(r){ return r.addedNodes.length; })) later();
        });
        eyes.observe(document, { childList: true, subtree: true });
        later();
      }
      /**
       * A playlist the page's own scripts read, handed over by [PageAnswers]. The page could hand over any text, so this
       * judges it by content, and the app checks each address. One with a web address is reported by that (`i: 2`). Its
       * qualities count only if the page sent something to get it, which the app knows (`o`), and always for a blob:
       * or data: address, which nobody else can open. An answer belongs to the view that asked for it.
       */
      var waiting = [], answers = 0, answered = {};
      function hand(row){
        var key = row.i + row.u;
        if (answers >= 24 || answered[key]) return;
        answered[key] = true;
        answers++;
        send({ t: 'm', i: row.i, u: row.u, m: row.m, w: row.w, h: row.h, o: row.o, n: owner });
      }
      function judge(url, text, whole, at){
        var type = manifest({ text: text, whole: whole }), web = /^https?:/i.test(url), asked, rows, own;
        if (!type || detached) return;
        reader = reader || load();
        rows = reader.names(whole ? text : text.slice(0, text.lastIndexOf('\n')), web ? url : document.baseURI).rows;
        own = web ? reader.address(url, url) : '';
        if (web && !own) return;
        rows = rows.map(function(row){ return { i: 1, u: row.u, m: row.m, w: row.w, h: row.h, o: own || undefined }; });
        if (own) rows.unshift({ i: 2, u: own, m: type });
        try { asked = web ? performance.getEntriesByName(url, 'resource') : []; } catch (e) { asked = []; }
        if (asked.length) at = asked[asked.length - 1].startTime;
        // A URL with several loads cannot identify which one produced this answer.
        var known = asked.length === 1 && typeof asked[0].startTime === 'number';
        if (!owner) {
          if (waiting.length < 8) waiting.push({ at: at, rows: rows, known: known });
        } else if ((!visit || known) && at >= since) rows.forEach(hand);
      }
      document.addEventListener('${PageAnswers.EVENT}', function(event){
        event.stopImmediatePropagation();
        var text = event.detail, end, at = performance.now();
        if (typeof text !== 'string' || text.length > 70000 || (end = text.indexOf('\n')) < 1) return;
        // The browser lists the load a moment after the page has its answer.
        setTimeout(function(){ judge(text.slice(1, end), text.slice(end + 1), text.charAt(0) === '1', at); }, 200);
      }, true);
      // Before that the parser can still be writing the script it is at.
      if (/^(?:interactive|complete)$/.test(document.readyState)) start();
      else document.addEventListener('DOMContentLoaded', start, { once: true });
      return { again: function(){
        said = {};
        count = 0;
        kept.forEach(function(k){ if (k.el.isConnected) k.rows.forEach(tell); });
        if (eyes) later();
        answers = 0;
        answered = {};
        waiting.splice(0).forEach(function(w){ if ((!visit || w.known) && w.at >= since) w.rows.forEach(hand); });
      } };
    })();
  } catch (e) {}
})();
"""

    private val READY = Regex("""\{"ready":true(?:,"began":(\d{1,15})(?:,"at":"([^"\\]{1,2048})")?)?\}""")

    /** A frame's first message. [began]: when its document began, or 0 when it doesn't say. [address]: where it is, if told. */
    data class Ready(val began: Long, val address: String? = null)

    /** Null for any other message. */
    fun ready(data: String?): Ready? = data?.let(READY::matchEntire)?.let {
        Ready(it.groupValues[1].toLongOrNull() ?: 0L, it.groupValues[2].ifEmpty { null })
    }

    /** Validates one message. Null when it is too big, not JSON or holds nothing usable. */
    fun parse(data: String?, documentId: String): SniffMessage? {
        if (data == null || data.length > MAX_MESSAGE_CHARS) return null
        val o = try { JSONObject(data) } catch (_: Exception) { return null }
        if (documentId.isEmpty() || o.opt("n") != documentId) return null
        return when (o.optString("t")) {
            "b" -> SniffMessage(null, null, true, pieces = o.optInt("p") == 1)
            "v", "a" -> {
                val url = o.optString("u", "")
                if (url.length > PageScan.MAX_URL_CHARS || FoundClassifier.normalize(url) == null) return null
                SniffMessage(url, null, false, if (o.optString("t") == "a") "audio" else "video")
            }
            "c" -> {
                val url = o.optString("u", "")
                if (url.length > PageScan.MAX_URL_CHARS || FoundClassifier.normalize(url) == null) return null
                SniffMessage(url, PageScan.PDF_MIME, false, "pdf")
            }
            "p" -> {
                val urls = o.optJSONArray("u") ?: return null
                val streams = o.optJSONArray("s") ?: return null
                if (urls.length() + streams.length() > MAX_PLAYING_URLS) return null
                SniffMessage(null, null, false, playing = Playing(addresses(urls) ?: return null, addresses(streams) ?: return null))
            }
            "l" -> {
                val url = o.optString("u", "")
                val names = o.optJSONArray("l") ?: return null
                if (url.length > PageScan.MAX_URL_CHARS || FoundClassifier.normalize(url) == null || names.length() > MAX_NAMES) return null
                SniffMessage(url, null, false, names = addresses(names) ?: return null)
            }
            "m" -> {
                val url = o.optString("u", "")
                val mime = o.optString("m", "")
                if (url.isEmpty() || url.length > PageScan.MAX_URL_CHARS || mime.isEmpty() || mime.length > 100) return null
                if (FoundClassifier.classifyByMime(url, mime) == null) return null
                if (o.optInt("i") == 2) return SniffMessage(url, mime, false, answered = true)
                if (o.optInt("i") != 1) return SniffMessage(url, mime, false)
                val of = o.optString("o", "").takeIf { it.isNotEmpty() }
                if (of != null && (of.length > PageScan.MAX_URL_CHARS || FoundClassifier.normalize(of) == null)) return null
                SniffMessage(
                    url, mime, false, written = true, of = of,
                    width = o.optInt("w").takeIf { it in 1..MAX_SIDE }, height = o.optInt("h").takeIf { it in 1..MAX_SIDE },
                )
            }
            "d" -> SniffMessage(null, null, false, piece = true, locked = o.optInt("x") == 1)
            "f" -> {
                val url = o.optString("u", "")
                val mime = o.optString("m", "")
                val size = o.optLong("z", -1L)
                if (url.length > PageScan.MAX_URL_CHARS || size < 0 || FoundClassifier.classifyWhole(url, mime) == null) return null
                SniffMessage(url, mime, false, whole = size, complete = o.optInt("c") == 1)
            }
            else -> null
        }
    }

    /** Null when something in [list] is not text. An address no row can have is left out. */
    private fun addresses(list: JSONArray): Set<String>? {
        val out = LinkedHashSet<String>()
        for (i in 0 until list.length()) {
            val raw = list.opt(i) as? String ?: return null
            if (raw.length <= PageScan.MAX_URL_CHARS && FoundClassifier.normalize(raw) != null) out.add(raw)
        }
        return out
    }

    /**
     * The Referer a found playlist is fetched with. When Maglev saw the playlist's own request ([seen] not null) it is
     * exactly what that request carried, and null when it carried none (a no-referrer page): nothing is made up.
     * Otherwise only the origin of the frame that fetched it ([senderOrigin], as the WebView reported it), never the
     * frame's full address: the page's referrer policy is unknown here, and the origin is the least any policy
     * but no-referrer sends. With no usable origin it is the page.
     */
    fun refererFor(seen: SeenHeaders?, senderOrigin: String?, pageUrl: String): String? {
        if (seen != null) return seen.referer
        val origin = senderOrigin?.trim()?.trimEnd('/')?.lowercase()?.takeIf { FoundClassifier.normalize(it) != null }
            ?: return pageUrl
        return "$origin/"
    }
}

/**
 * The one object the page can call. It has ONE method that takes a JSON string and hands it to [sink]; the sink
 * validates it with [PageScan.parse]. Nothing else is exposed.
 */
class PageScanBridge(private val sink: (String) -> Unit) {
    @JavascriptInterface
    fun report(json: String?) {
        if (json == null || json.length > PageScan.MAX_REPORT_CHARS) return
        sink(json)
    }
}
