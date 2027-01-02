package com.maglev.engine.share

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.Calendar
import java.util.TimeZone

/**
 * Pure JVM twin of `modules/maglev-engine/src/linkText.ts`, which explains the rule: when a raw space is part of a link.
 * `LinkTextTest` runs both against `linkText.fixture.json`. No android.* imports.
 */
object LinkText {
    private val I = setOf(RegexOption.IGNORE_CASE)

    val NAME_ENDINGS = listOf(
        "zip", "7z", "rar", "tar", "gz", "tgz", "xz", "bz2", "iso", "img", "dmg", "exe", "msi", "apk", "deb",
        "mp4", "mkv", "webm", "avi", "mov", "m4v", "mp3", "flac", "wav", "ogg", "opus", "m4a", "aac",
        "pdf", "epub", "cbz", "cbr", "torrent", "xapk", "apks", "apkm", "jar", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
        "txt", "srt", "vtt", "jpg", "jpeg", "png", "gif", "webp", "csv", "json", "bin", "m3u8", "mpd",
    )

    private val ANY_LINK = Regex("https?://", I) // i18n-ok: URL scheme pattern
    private val MAGNET = Regex("magnet:", I)
    /** Every kind of space, as `\s` has it in JavaScript. Here `\s` means less in a unit test than on a phone. */
    private const val SPACES = "\\t-\\r \\x{a0}\\x{1680}\\x{2000}-\\x{200a}\\x{2028}\\x{2029}\\x{202f}\\x{205f}\\x{3000}\\x{feff}" // i18n-ok: whitespace character class
    private val SPACE = Regex("[$SPACES]")
    private val WORD = Regex("[^$SPACES]+")
    /** What a link can go on after. More spaces than this in a row are a gap in the text. */
    private val GAP = Regex(" {1,8}")
    private val LINK_START = Regex("https?://[^/?#\"'<>]", I) // i18n-ok: URL start pattern
    private val INSIDE = Regex("[a-z0-9_=&?/%]", I)
    private val BARE_HASH = Regex("^(?:[0-9a-f]{40}|[a-z2-7]{32})$", I)
    private val NO_SCHEME_LINK = Regex("^[a-z0-9-]+(?:\\.[a-z0-9-]+){1,20}(?::\\d+)?/", I)
    /** A site's name that has ended: only what comes after it can grow. */
    private val SITE_DONE = Regex("^https?://[^\\s/?#\"'<>]+[/?]", I) // i18n-ok: URL prefix pattern
    /** A `?` before the `&` is another link's query. */
    private val NEXT_VALUE = Regex("^[^?]*?&[a-z0-9_.*\\[\\]%-]+=", I)
    private val FIRST_VALUE = Regex("[^?]\\?[a-z0-9_.*\\[\\]%-]+=", I)
    private val DISPOSITION = Regex("[?&][^?&=\"<>]*=(?:attachment|inline)(?:;|%3B)", I) // i18n-ok: Content-Disposition parameter pattern
    private val QUOTED = Regex("\"[^\"]*\"?")
    private val STARTS_NAME = Regex("^filename\\*?(?:=|%3D)", I) // i18n-ok: Content-Disposition filename parameter pattern
    private val OPEN_NAME = Regex("filename\\*?(?:=|%3D)[^\"]*$", I) // i18n-ok: Content-Disposition filename parameter pattern
    private val HAS_PATH = Regex("^https?://[^/?#]+/[^?#]", I) // i18n-ok: URL path pattern
    /** The space before the name is already escaped, so whoever wrote the link escaped the name too: a raw space after it ends the link. */
    private val ESCAPED_NAME = Regex("(?:;|%3B)(?:%20|\\+)+filename\\*?(?:=|%3D)[^&]*$", I) // i18n-ok: Content-Disposition filename parameter pattern
    private val FILE_END = Regex("\\.(?:" + NAME_ENDINGS.joinToString("|") + ")$", I)
    private val ENDS_LINK = Regex("[\"<>]")
    private val ENDS_PART = Regex("(?:;|%3B)$", I)
    private val LONG_NAME = Regex("\\*(?:=|%3D)[a-z0-9-]{1,20}$", I)
    private const val MAX_WORDS = 12
    private const val MAX_LINK = 8192
    private const val MAX_JOINS = 64

    /** The text without punctuation and closing brackets at its end. By index: a pattern is slow on a long run of them. */
    internal fun trimEnding(s: String): String = s.trimEnd { it in ".,;:!?)]}" }

    private fun escape(s: String) = s.toByteArray(Charsets.UTF_8).joinToString("") { "%%%02X".format(it) }
    private fun escapeQuotes(s: String) = s.replace("\"", "%22").replace("'", "%27").replace("<", "%3C").replace(">", "%3E")
    private fun escapeLongName(s: String): String {
        val at = s.indexOfFirst { it in "\"'<>" }
        if (at < 0 || !s.startsWith("''", at)) return s
        val head = s.substring(0, at)
        return if (head.contains('?') && LONG_NAME.containsMatchIn(head)) head + "%27%27" + s.substring(at + 2) else s
    }

    private fun endsLikeFile(s: String) = FILE_END.containsMatchIn(trimEnding(s))

    private fun linkStart(word: String): Int {
        if (MAGNET.containsMatchIn(word)) return -1
        var at = -1
        for (m in LINK_START.findAll(word)) {
            val i = m.range.first
            if (i == 0 || !INSIDE.matches(word[i - 1].toString())) at = i
        }
        return at
    }

    /** [written] is the link before anything was joined. */
    private fun goesOnWithName(link: String, written: String, words: List<String>): Int {
        if (ESCAPED_NAME.containsMatchIn(written)) return 0
        val start = DISPOSITION.findAll(link).lastOrNull()?.range?.first ?: return 0
        if (words.isEmpty() || link.contains('#') || !link.substring(0, start + 1).contains('?') || ENDS_LINK.containsMatchIn(link.substring(0, start))) return 0
        val value = link.substring(start + 1)
        // Another value has begun, or a bracket ended the link. An `&` inside a quoted name is part of the name.
        if (QUOTED.replace(value, "").any { it in "&<>" }) return 0
        if (value.count { it == '"' } % 2 == 1) return words.indexOfFirst { it.contains('"') } + 1
        if (ENDS_PART.containsMatchIn(value)) return if (STARTS_NAME.containsMatchIn(words[0])) 1 else 0
        if (!OPEN_NAME.containsMatchIn(value) || endsLikeFile(link)) return 0
        val end = words.indexOfFirst { it.contains('?') || NEXT_VALUE.containsMatchIn(it) || endsLikeFile(it) }
        return if (end >= 0 && !words[end].contains('?')) end + 1 else 0
    }

    private fun goesOnWithQuery(link: String, words: List<String>): Boolean {
        if (words.isEmpty() || link.contains('#') || ENDS_LINK.containsMatchIn(link) || endsLikeFile(link)) return false
        if (words.any { it.isNotEmpty() && it[0] in "([{?&" } || words.dropLast(1).any { it.contains('?') }) return false
        return if (link.contains('?')) NEXT_VALUE.containsMatchIn(words.last()) else FIRST_VALUE.containsMatchIn(words.last()) && HAS_PATH.containsMatchIn(link)
    }

    private fun endsLink(word: String) =
        word.length > MAX_LINK || linkStart(word) >= 0 || MAGNET.containsMatchIn(word) || BARE_HASH.matches(word) || NO_SCHEME_LINK.containsMatchIn(word)

    /** The same text with each link that holds raw spaces written as one plain link. */
    @JvmStatic
    fun join(text: String?): String {
        val src = text ?: ""
        if (!ANY_LINK.containsMatchIn(src)) return src
        val words = ArrayList<String>()
        val gaps = ArrayList<String>()
        var at = 0
        for (m in WORD.findAll(src)) {
            gaps.add(src.substring(at, m.range.first))
            words.add(m.value)
            at = m.range.last + 1
        }
        val out = StringBuilder()
        var i = 0
        while (i < words.size) {
            val start = linkStart(words[i])
            if (start < 0) {
                out.append(gaps[i]).append(words[i])
                i++
                continue
            }
            val before = words[i].substring(0, start)
            val closer = when (before.lastOrNull()) {
                '<' -> ">"
                '"' -> "\""
                '\'' -> "'"
                else -> ""
            }
            fun cut(w: String) = if (closer.isEmpty()) w else w.substringBefore(closer)
            val first = words[i].substring(start)
            var link = cut(first)
            var rest = first.substring(link.length)
            var closed = rest.isNotEmpty()
            var last = i
            var n = 0
            while (n++ < MAX_JOINS && !closed && SITE_DONE.containsMatchIn(link) && last + 1 < words.size && link.length < MAX_LINK) {
                val ahead = ArrayList<String>()
                var shut = false
                var k = last + 1
                while (!shut && ahead.size < MAX_WORDS && k < words.size && GAP.matches(gaps[k]) && !endsLink(words[k])) {
                    ahead.add(cut(words[k]))
                    shut = cut(words[k]) != words[k]
                    k++
                }
                var take = goesOnWithName(link, cut(first), ahead)
                if (take == 0 && shut && closer != ">" && goesOnWithQuery(link, ahead)) take = ahead.size
                if (take == 0) break
                for (j in last + 1..last + take) {
                    val w = cut(words[j])
                    link += "%20".repeat(gaps[j].length) + w
                    rest = words[j].substring(w.length)
                    closed = rest.isNotEmpty()
                }
                last += take
            }
            out.append(gaps[i]).append(before).append(if (last > i) escapeQuotes(link) else escapeLongName(link)).append(rest)
            i = last + 1
        }
        return out.append(src, at, src.length).toString()
    }

    private val WEB_LINK = Regex("^https?://[^$SPACES/?#\"'<>]+([/?#])?", I) // i18n-ok: URL authority pattern

    /** Twin of `linkFromApp`: a link another app handed over as a link. All of it is the link, each kind of space escaped as itself. Null when it is no web link. */
    @JvmStatic
    fun fromApp(raw: String?): String? {
        val t = (raw ?: "").trim { SPACE.matches(it.toString()) }
        val m = WEB_LINK.find(t) ?: return null
        // What follows a bare site is words: there is no path or query they could be in.
        if (m.groupValues[1].isEmpty()) return m.value.trimEnd { it in ".,;:!?" }
        return escapeQuotes(t.replace(Regex("[\\t\\r\\n]+"), "").replace(SPACE) { escape(it.value) })
    }

    private fun hexAt(s: String, i: Int): Int {
        if (i + 1 >= s.length) return -1
        val high = Character.digit(s[i], 16)
        val low = Character.digit(s[i + 1], 16)
        return if (high < 0 || low < 0 || s[i].code > 127 || s[i + 1].code > 127) -1 else high * 16 + low
    }

    /**
     * What decodeURIComponent gives, or null where it throws: a broken escape, or bytes that are not UTF-8. URLDecoder
     * would put a replacement character there instead, and the card and the app would name the same file differently.
     */
    internal fun decodeOrNull(s: String): String? {
        if (!s.contains('%')) return s
        val bytes = ByteArrayOutputStream(s.length)
        var i = 0
        while (i < s.length) {
            if (s[i] == '%') {
                val b = hexAt(s, i + 1)
                if (b < 0) return null
                bytes.write(b)
                i += 3
            } else {
                val end = s.indexOf('%', i).let { if (it < 0) s.length else it }
                val plain = s.substring(i, end).toByteArray(Charsets.UTF_8)
                bytes.write(plain, 0, plain.size)
                i = end
            }
        }
        return try {
            Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString()
        } catch (_: CharacterCodingException) {
            null
        }
    }

    private val ASCII_ESCAPE = Regex("%([0-7][0-9a-f])", I)

    /** Percent-decoding that keeps `+`. In a value that is not UTF-8 only the plain ASCII escapes are read, the rest stay as written. */
    private fun decode(s: String): String =
        decodeOrNull(s) ?: ASCII_ESCAPE.replace(s) { it.groupValues[1].toInt(16).toChar().toString() }

    private fun queryValue(url: String, name: String): String? {
        val q = url.indexOf('?')
        if (q < 0) return null
        for (part in url.substring(q + 1).substringBefore('#').split('&')) {
            val eq = part.indexOf('=')
            if (eq > 0 && decode(part.substring(0, eq)).lowercase() == name) return part.substring(eq + 1)
        }
        return null
    }

    /** What a signed link says about its own answer. [name] is null when it names no file. */
    data class Attachment(val name: String?)

    private val ATTACHMENT = Regex("^attachment(?:\\s*;|$)", I) // i18n-ok: Content-Disposition attachment pattern
    private val LONG_FILE_NAME = Regex(";\\s*filename\\*\\s*=\\s*[a-z0-9-]*'[^']*'([^;]+)", I) // i18n-ok: Content-Disposition encoded filename pattern
    private val FILE_NAME = Regex(";\\s*filename\\s*=\\s*(?:\"([^\"]*)\"|([^;]+))", I) // i18n-ok: Content-Disposition filename pattern

    /** Twin of `linkAttachment`: the file a storage service was told to send, read from the link itself. Null when it says no such thing. */
    fun attachment(url: String): Attachment? {
        var file = false
        for (key in listOf("response-content-disposition", "rscd")) {
            val value = decode((queryValue(url, key) ?: "").replace('+', ' ')).trim()
            if (!ATTACHMENT.containsMatchIn(value)) continue
            file = true
            val long = LONG_FILE_NAME.find(value)?.groupValues?.get(1)
            val plain = FILE_NAME.find(value)?.groupValues
            val found = if (long != null) decode(long.trim()) else plain?.let { it[1].ifEmpty { it[2] } } ?: ""
            val name = found.split('/', '\\').last().trim()
            if (name.isNotEmpty()) return Attachment(name)
        }
        return if (file) Attachment(null) else null
    }

    private val STAMP = Regex("^(\\d{4})-?(\\d\\d)-?(\\d\\d)(?:T(\\d\\d):?(\\d\\d)(?::?(\\d\\d))?(?:\\.\\d+)?Z?)?$", I)
    private val LIFE = Regex("^\\d{1,9}$")
    private val SECONDS = Regex("^\\d{9,11}$")
    private val TOKEN = Regex("^[^.]+\\.([a-z0-9_-]+)\\.", I)
    private val TOKEN_END = Regex("\"exp\"\\s*:\\s*(\\d{9,11})(?!\\d)") // i18n-ok: JSON token expiry field pattern

    private fun utc(stamp: String): Long? {
        val v = STAMP.find(stamp)?.groupValues?.drop(1)?.map { it.toIntOrNull() ?: 0 } ?: return null
        return Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            clear()
            set(v[0], v[1] - 1, v[2], v[3], v[4], v[5])
        }.timeInMillis
    }

    /** Base64url by hand: java.util.Base64 needs Android 8. */
    private fun base64Url(s: String): String {
        val out = StringBuilder()
        var bits = 0
        var held = 0
        for (c in s) {
            val v = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(c) // i18n-ok: base64url alphabet
            if (v < 0) break
            held = ((held shl 6) or v) and 0xFFFF
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out.append(((held shr bits) and 0xFF).toChar())
            }
        }
        return out.toString()
    }

    private fun linkEnd(url: String): Long? {
        fun has(name: String) = queryValue(url, name) != null
        fun text(name: String) = decode(queryValue(url, name) ?: "")
        if (has("se") && has("sig")) return utc(text("se"))
        for (kind in listOf("x-amz", "x-goog")) {
            val from = utc(text("$kind-date")) // i18n-ok: URL query parameter name
            val life = text("$kind-expires") // i18n-ok: URL query parameter name
            if (from != null && LIFE.matches(life)) return from + life.toLong() * 1000
        }
        if (SECONDS.matches(text("expires")) && listOf("signature", "key-pair-id", "awsaccesskeyid", "googleaccessid").any { has(it) }) {
            return text("expires").toLong() * 1000
        }
        val body = TOKEN.find(text("jwt"))?.groupValues?.get(1) ?: return null
        return TOKEN_END.find(base64Url(body))?.groupValues?.get(1)?.let { it.toLong() * 1000 }
    }

    /** Twin of `isExpiredLink`. Only a reason for a refusal the server already gave: the phone's clock may be wrong. */
    fun expired(url: String?, now: Long): Boolean {
        val end = linkEnd(url ?: "") ?: return false
        return end <= now
    }
}
