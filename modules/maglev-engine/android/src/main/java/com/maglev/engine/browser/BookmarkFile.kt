package com.maglev.engine.browser

/**
 * Bookmarks as a file: reads the Netscape bookmark HTML that Chrome, Firefox, Edge, Brave,
 * Vivaldi, Opera, DuckDuckGo and Safari export, and writes the same format back (bookmarksToHtml
 * in Bookmarks.kt). Port of utils/browser/bookmarkFile.ts, kept pure and linear in the file size
 * however broken the file is: folders are flattened and links keep file order.
 */

/** Most links read from one file. Anything after it is ignored. */
internal const val FILE_LINK_LIMIT = 50000

/** An <a> tag longer than this is skipped: Chrome and Firefox can embed a favicon as a data address, up to tens of KB. */
private const val TAG_MAX = 262144

/** Real bookmarks fit well inside this; a longer address is junk. */
private const val URL_MAX = 2048

private const val FILE_TITLE_MAX = 400

/** Control, bidi override and isolate characters: a title or address with these can mislead or break a row. */
private val HIDDEN_CHARS = Regex("[\\u0000-\\u001f\\u007f-\\u009f\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]")

/** An address with any whitespace, control or bidi character isn't a plain link. */
private val BAD_URL_CHARS = Regex("[\\s\\u0000-\\u001f\\u007f-\\u009f\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]")

private val BASIC: Map<String, String> = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'")

/** Latin-1 entities in code point order from 0xA0 (symbols), then from 0xC0 (letters). Bookmark tools write these. */
private val LATIN1_SYMBOLS =
    "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest".split(" ")

private val LATIN1_LETTERS =
    "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ")

/** Names are case-sensitive here: Eacute and eacute are different letters. */
private val NAMED: Map<String, String> =
    buildMap {
        putAll(BASIC)
        put("mdash", "\u2014")
        put("ndash", "\u2013")
        put("hellip", "\u2026")
        put("lsquo", "\u2018")
        put("rsquo", "\u2019")
        put("ldquo", "\u201c")
        put("rdquo", "\u201d")
        put("bull", "\u2022")
        put("trade", "\u2122")
        put("euro", "\u20ac")
        LATIN1_SYMBOLS.forEachIndexed { i, n -> put(n, (0xA0 + i).toChar().toString()) }
        LATIN1_LETTERS.forEachIndexed { i, n -> put(n, (0xC0 + i).toChar().toString()) }
        // The two names that are not their Latin-1 character in a row.
        put("nbsp", " ")
        put("shy", "")
    }

private val ENTITY = Regex("&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});", RegexOption.IGNORE_CASE)

/**
 * Decodes the entities a bookmark file uses, in one pass so `&amp;lt;` stays `&lt;`. A name nobody
 * knows (`&foo;`) becomes a space when [unknownIsSpace] (titles), so no raw markup shows in a row;
 * false leaves it as written (addresses).
 */
internal fun decodeEntities(s: String, unknownIsSpace: Boolean = true): String {
    if (!s.contains('&')) return s
    return ENTITY.replace(s) { m ->
        val body = m.groupValues[1]
        if (body.startsWith("#")) {
            val cp = if (body.getOrNull(1) == 'x' || body.getOrNull(1) == 'X') body.substring(2).toIntOrNull(16) else body.substring(1).toIntOrNull(10)
            if (cp == null || cp <= 0 || cp > 0x10ffff || (cp in 0xd800..0xdfff)) "" else String(Character.toChars(cp))
        } else {
            NAMED[body] ?: BASIC[body.lowercase()] ?: if (unknownIsSpace) " " else m.value
        }
    }
}

private const val MIN_DATE_MS = 631152000000L // Date.UTC(1990, 0, 1)

/**
 * ADD_DATE is seconds in Chrome, Firefox and Safari exports, but some tools write milliseconds
 * or microseconds. The size of the number tells which. A missing, zero or implausible date gives null.
 */
internal fun parseAddDate(raw: String?, now: Long): Long? {
    if (raw.isNullOrEmpty() || !Regex("^\\d{1,17}$").matches(raw)) return null
    val n = raw.toLong()
    if (n <= 0) return null
    val ms: Double = when {
        n >= 1_000_000_000_000_000L -> n / 1000.0
        n >= 100_000_000_000L -> n.toDouble()
        else -> n * 1000.0
    }
    return if (ms >= MIN_DATE_MS && ms <= now + 86_400_000L) Math.floor(ms).toLong() else null
}

/** The character code at [i], or -1 past the end (JavaScript's NaN compares like this). */
private fun code(s: String, i: Int): Int = if (i in s.indices) s[i].code else -1

/**
 * Reads one tag's attributes from [s] starting just after "<a". Returns the index after ">", -1
 * when the tag has no end inside the limit, or `~i` (a value below -1) when an unclosed quote
 * ended at index i, where scanning should resume.
 */
private fun readTag(s: String, from: Int, attrs: MutableMap<String, String>): Int {
    val end = minOf(s.length, from + TAG_MAX)
    var i = from
    while (i < end) {
        val c = code(s, i)
        if (c == 62) return i + 1 // >
        if (c <= 32 || c == 47) {
            i++
            continue
        }
        val nameStart = i
        while (i < end) {
            val d = code(s, i)
            if (d <= 32 || d == 61 || d == 62 || d == 47) break
            i++
        }
        val name = s.substring(nameStart, i).lowercase()
        while (i < end && code(s, i) <= 32) i++
        if (code(s, i) != 61) {
            if (i == nameStart) i++
            continue
        }
        i++
        while (i < end && code(s, i) <= 32) i++
        val q = if (i < s.length) s[i] else '\u0000'
        val value: String
        if (q == '"' || q == '\'') {
            // A quote that never closes must not swallow the next link: the value stops at a line
            // break or "<", and the caller resumes scanning there.
            var close = i + 1
            while (close < end) {
                val d = code(s, close)
                val stop = if (d == 34 || d == 39) s[close] == q else d == 10 || d == 13 || d == 60
                if (stop) break
                close++
            }
            if (close >= end) return -1
            if (s[close] != q) return close.inv()
            value = s.substring(i + 1, close)
            i = close + 1
        } else {
            val vs = i
            while (i < end && code(s, i) > 32 && code(s, i) != 62) i++
            value = s.substring(vs, i)
        }
        if (name == "href" || name == "add_date") attrs[name] = value
    }
    return -1
}

/** Only these reach the list. javascript:, place:, file:, chrome:, data: and the like are skipped. */
private fun isWebUrl(u: String): Boolean = Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(u)

/** What a bookmark file gave: its links, or that it isn't a bookmark file at all. */
internal sealed interface ParsedBookmarkFile {
    data class Links(val links: List<FileLink>, val skipped: Int, val truncated: Boolean) : ParsedBookmarkFile

    data object NotBookmarks : ParsedBookmarkFile
}

private val LINK_OR_FOLDER = Regex("<(a\\s|h3[\\s>]|dl[\\s>]|/dl[\\s>])", RegexOption.IGNORE_CASE)
private val READING_LIST = Regex("\\sid\\s*=\\s*[\"']?com\\.apple\\.readinglist", RegexOption.IGNORE_CASE)
private val DT_TAG = Regex("<dt[\\s>]", RegexOption.IGNORE_CASE)
private val SPACE_RUN = Regex("\\s+")

/**
 * Reads links from bookmark HTML. A file that isn't one (no Netscape header and no <dt> with a
 * link, such as JSON or a web page) gives [ParsedBookmarkFile.NotBookmarks]; a real one with
 * nothing usable gives an empty link list.
 */
internal fun parseBookmarkFile(html: String, now: Long = System.currentTimeMillis()): ParsedBookmarkFile {
    val text = if (html.startsWith("\uFEFF")) html.substring(1) else html
    val head = text.take(4096).lowercase()
    val marked = head.contains("netscape-bookmark-file")
    val links = ArrayList<FileLink>()
    var skipped = 0
    var sawLink = false
    var truncated = false
    // Links, and the folder markers needed to skip Safari's Reading List (a pile of saved pages, not bookmarks).
    var pos = 0
    var depth = 0
    var skipDepth = -1
    var readingListNext = false
    while (true) {
        val m = LINK_OR_FOLDER.find(text, pos) ?: break
        val at = m.range.first
        val kind = m.groupValues[1][0].lowercaseChar()
        if (kind == 'h') {
            // The ">" is looked for inside a 512-character window only, so junk with no ">" can't make the scan quadratic.
            val win = text.substring(at, minOf(text.length, at + 512))
            val gt = win.indexOf('>')
            readingListNext = READING_LIST.containsMatchIn(if (gt < 0) win else win.substring(0, gt))
            pos = if (gt >= 0) at + gt + 1 else m.range.last + 1
            continue
        }
        if (kind == 'd') {
            depth++
            if (readingListNext) skipDepth = depth
            readingListNext = false
            pos = m.range.last + 1
            continue
        }
        if (kind == '/') {
            if (depth == skipDepth) skipDepth = -1
            if (depth > 0) depth--
            pos = m.range.last + 1
            continue
        }
        val attrs = HashMap<String, String>()
        val tagEnd = readTag(text, at + 2, attrs)
        if (tagEnd < -1) {
            pos = tagEnd.inv()
            skipped++
            continue
        }
        if (tagEnd < 0) {
            // No end inside the limit: skip the whole stretch so repeated junk can't make the scan quadratic.
            pos = minOf(text.length, at + 2 + TAG_MAX)
            skipped++
            continue
        }
        pos = tagEnd
        sawLink = true
        if (skipDepth >= 0) continue
        val href = decodeEntities((attrs["href"] ?: "").trim(), unknownIsSpace = false)
        if (href.isEmpty() || href.length > URL_MAX || !isWebUrl(href) || BAD_URL_CHARS.containsMatchIn(href) || normalizeBookmarkUrl(href).isEmpty()) {
            skipped++
            continue
        }
        if (links.size >= FILE_LINK_LIMIT) {
            truncated = true
            break
        }
        val close = text.indexOf('<', tagEnd)
        val rawTitle = text.substring(tagEnd, if (close < 0) minOf(text.length, tagEnd + FILE_TITLE_MAX * 4) else minOf(close, tagEnd + FILE_TITLE_MAX * 4))
        val title = decodeEntities(rawTitle).replace(SPACE_RUN, " ").replace(HIDDEN_CHARS, "").trim().take(FILE_TITLE_MAX)
        links += FileLink(href, title, parseAddDate(attrs["add_date"], now))
    }
    if (!marked && !(sawLink && DT_TAG.containsMatchIn(text))) return ParsedBookmarkFile.NotBookmarks
    return ParsedBookmarkFile.Links(links, skipped, truncated)
}
