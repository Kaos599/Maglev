package com.maglev.engine.share

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.Calendar
import java.util.TimeZone

/**
 * Pure JVM twin of `modules/maglev-engine/src/linkText.ts`, which explains the rule: when a raw space or a line break is
 * part of a link. `LinkTextTest` runs both against `linkText.fixture.json`. No android.* imports.
 */
object LinkText {
    private val I = setOf(RegexOption.IGNORE_CASE)

    val NAME_ENDINGS = listOf(
        "zip", "7z", "rar", "tar", "gz", "tgz", "xz", "bz2", "iso", "img", "dmg", "exe", "msi", "apk", "deb",
        "mp4", "mkv", "webm", "avi", "mov", "m4v", "mp3", "flac", "wav", "ogg", "opus", "m4a", "aac",
        "pdf", "epub", "cbz", "cbr", "torrent", "xapk", "apks", "apkm", "jar", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
        "txt", "srt", "vtt", "jpg", "jpeg", "png", "gif", "webp", "csv", "json", "bin", "m3u8", "mpd",
    )

    private val ANY_LINK = Regex("https?://", I)
    private val MAGNET = Regex("magnet:", I)
    private val WORD = Regex("[^ \\t\\r\\n\\f\\x0B\\xA0]+")
    private val LINK_START = Regex("https?://[^/?#\"'<>]", I)
    private val INSIDE = Regex("[a-z0-9_=&?/%]", I)
    private val BARE_HASH = Regex("^(?:[0-9a-f]{40}|[a-z2-7]{32})$", I)
    private val NO_SCHEME_LINK = Regex("^[a-z0-9-]+(?:\\.[a-z0-9-]+){1,20}(?::\\d+)?/", I)
    /** A site's name that has ended: only what comes after it can grow. */
    private val SITE_DONE = Regex("^https?://[^\\s/?#\"'<>]+[/?]", I)
    /** A `?` before the `&` is another link's query. */
    private val NEXT_VALUE = Regex("^[^?]*?&[a-z0-9_.*\\[\\]%-]+=", I)
    private val FIRST_VALUE = Regex("[^?]\\?[a-z0-9_.*\\[\\]%-]+=", I)
    private val STARTS_QUERY = Regex("^\\?[a-z0-9_.*\\[\\]%-]+=", I)
    private val ANY_VALUE = Regex("^[a-z0-9_*-]+(?:=|%3D)", I)
    private val OPEN_NAME = Regex("^filename\\*?(?:=|%3d)[^&]*$")
    private val HAS_PATH = Regex("^https?://[^/?#]+/[^?#]", I)
    private val KEY_VALUE = Regex("^[a-z0-9_.*\\[\\]%-]+=", I)
    private val FILE_END = Regex("\\.(?:" + NAME_ENDINGS.joinToString("|") + ")$", I)
    private val ENDS_LINK = Regex("[\"<>]")
    private val CUT_ESCAPE = Regex("%([0-9a-f]?)$", I)
    private val STARTS_HEX = Regex("^[0-9a-f]{2}", I)
    private val ENDS_PART = Regex("(?:;|%3B)$", I)
    private val LONG_NAME = Regex("\\*(?:=|%3D)[a-z0-9-]{1,20}$", I)
    private const val MAX_WORDS = 12
    private const val MAX_LINK = 8192
    private const val MAX_JOINS = 64
    private const val MAX_GAP = 8

    /** The text without punctuation and closing brackets at its end. By index: a pattern is slow on a long run of them. */
    internal fun trimEnding(s: String): String = s.trimEnd { it in ".,;:!?)]}" }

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

    private fun goesOnAfterSemicolon(link: String, word: String) = ENDS_PART.containsMatchIn(link) && ANY_VALUE.containsMatchIn(word)

    private fun sameLine(link: String, words: List<String>, whole: Boolean): Int {
        if (words.isEmpty()) return 0
        val query = link.contains('?')
        val quoted = if (query) link.lastIndexOf("=\"") else -1
        if (quoted >= 0 && link.indexOf('"', quoted + 2) < 0) {
            val close = words.indexOfFirst { it.contains('"') }
            if (close >= 0) return close + 1
        }
        if (ENDS_LINK.containsMatchIn(if (quoted >= 0) link.substring(0, link.indexOf("=\"")) else link)) return 0
        if (query && goesOnAfterSemicolon(link, words[0])) return 1
        if (link.contains('#') || endsLikeFile(link)) return 0
        val lower = link.lowercase()
        val name = lower.lastIndexOf("filename")
        if (query && lower.contains("attachment") && name >= 0 && OPEN_NAME.containsMatchIn(lower.substring(name))) {
            val end = words.indexOfFirst { it.contains('?') || NEXT_VALUE.containsMatchIn(it) || endsLikeFile(it) }
            if (end >= 0 && !words[end].contains('?')) return end + 1
        }
        if (!whole || words.any { it.isNotEmpty() && it[0] in "([{?&" } || words.dropLast(1).any { it.contains('?') }) return 0
        val goesOn = (if (query) NEXT_VALUE else FIRST_VALUE).containsMatchIn(words.last())
        return if (goesOn && (query || HAS_PATH.containsMatchIn(link))) words.size else 0
    }

    private fun nextLine(link: String, word: String): Boolean {
        if (ENDS_LINK.containsMatchIn(link)) return false
        if (!link.contains('?')) return STARTS_QUERY.containsMatchIn(word)
        if (NEXT_VALUE.containsMatchIn(word)) return true
        if (link.endsWith("&")) return KEY_VALUE.containsMatchIn(word)
        val cut = CUT_ESCAPE.find(link)
        if (cut != null) return STARTS_HEX.containsMatchIn(cut.groupValues[1] + word) && word.any { it == '=' || it == '&' || it == '%' }
        return goesOnAfterSemicolon(link, word)
    }

    private fun lineBreaks(gap: String) = gap.replace("\r\n", "\n").count { it == '\n' || it == '\r' }
    private fun endsLink(word: String) =
        word.length > MAX_LINK || linkStart(word) >= 0 || MAGNET.containsMatchIn(word) || BARE_HASH.matches(word) || NO_SCHEME_LINK.containsMatchIn(word)

    /** The same text with each link that holds raw spaces or line breaks written as one plain link. */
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
        fun newLine(i: Int) = i >= words.size || lineBreaks(gaps[i]) > 0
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
                val wrapped = newLine(last + 1)
                var take = 0
                if (wrapped) {
                    val w = words[last + 1]
                    if (lineBreaks(gaps[last + 1]) == 1 && !endsLink(w) && nextLine(link, cut(w))) take = 1
                } else {
                    val ahead = ArrayList<String>()
                    var shut = false
                    var k = last + 1
                    while (!shut && ahead.size < MAX_WORDS && !newLine(k) && gaps[k].length <= MAX_GAP && !endsLink(words[k])) {
                        ahead.add(cut(words[k]))
                        shut = cut(words[k]) != words[k]
                        k++
                    }
                    val alone = before.isEmpty() && (i == 0 || newLine(i)) && newLine(k)
                    take = sameLine(link, ahead, shut || alone)
                }
                if (take == 0) break
                for (k in last + 1..last + take) {
                    val w = cut(words[k])
                    link += (if (wrapped) "" else "%20".repeat(gaps[k].length)) + w
                    rest = words[k].substring(w.length)
                    closed = rest.isNotEmpty()
                }
                last += take
            }
            out.append(gaps[i]).append(before).append(if (last > i) escapeQuotes(link) else escapeLongName(link)).append(rest)
            i = last + 1
        }
        return out.append(src, at, src.length).toString()
    }

    private val WEB_LINK = Regex("^https?://[^\\s\\xA0/?#\"'<>]+([/?#])?", I)

    /** Twin of `linkFromApp`: a link another app handed over as a link. All of it is the link. Null when it is no web link. */
    @JvmStatic
    fun fromApp(raw: String?): String? {
        val t = (raw ?: "").trim()
        val m = WEB_LINK.find(t) ?: return null
        // What follows a bare site is words: there is no path or query they could be in.
        if (m.groupValues[1].isEmpty()) return m.value.trimEnd { it in ".,;:!?" }
        return escapeQuotes(t.replace(Regex("[\\t\\r\\n]+"), "").replace(Regex("[\\s\\xA0]"), "%20"))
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

    private val ATTACHMENT = Regex("^attachment(?:\\s*;|$)", I)
    private val LONG_FILE_NAME = Regex(";\\s*filename\\*\\s*=\\s*[a-z0-9-]*'[^']*'([^;]+)", I)
    private val FILE_NAME = Regex(";\\s*filename\\s*=\\s*(?:\"([^\"]*)\"|([^;]+))", I)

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
    private val TOKEN_END = Regex("\"exp\"\\s*:\\s*(\\d{9,11})(?!\\d)")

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
            val v = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(c)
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
            val from = utc(text("$kind-date"))
            val life = text("$kind-expires")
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
