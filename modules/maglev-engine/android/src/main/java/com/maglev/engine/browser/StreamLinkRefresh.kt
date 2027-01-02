package com.maglev.engine.browser

import com.maglev.engine.EngineHost
import com.maglev.engine.util.Json
import com.maglev.engine.util.OwnNetwork
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

/**
 * Re-reads the page a found stream came from and checks for its selected playlist address.
 *
 * Some hosts sign the playlist link when they serve the player page and tie the signature to the User-Agent that
 * asked for the page. When none of the WebView's UAs gets the link accepted, the app reads the page once itself with
 * one known UA and uses the link that page hands out, together with that same UA. No host is named here: the link is
 * accepted only with the same selection and a unique refresh. Taking the page-read-and-unpack idea from a contributor's host-specific version.
 */
object StreamLinkRefresh {
    private const val CONNECT_MS = 10_000
    /** The page is often slow to build its player script, so the read gets longer than a probe. */
    const val MIN_READ_MS = 10_000
    private const val MAX_BYTES = 2 * 1024 * 1024
    private const val MAX_REDIRECTS = 3
    private const val MAX_IFRAMES = 3

    private const val MAX_ENCODED_URL = 16 * 1024

    private val literalCall = Regex("""(?<![\w$.])(atob|decodeURIComponent)\((['"])""")
    private val urlRe = Regex("""https?://[^\s"'<>\\()]+""", RegexOption.IGNORE_CASE)

    /**
     * Reads [frameUrl] with [userAgent] and returns the selected address, or a failure envelope.
     * [cookie] belongs to [frameUrl]'s host. [referer] is the tab's page when [frameUrl] is a frame inside it.
     */
    fun resolve(frameUrl: String, foundUrl: String, userAgent: String, cookie: String?, referer: String?, timeoutMs: Long): Map<String, Any?> {
        val readMs = maxOf(timeoutMs, MIN_READ_MS.toLong()).toInt()
        // A cross-site playlist request carries only the player's origin as Referer (the browsers' default referrer
        // policy). That root address is the site's home page, not the player, so read the tab's page instead and look
        // for the player among its iframes.
        val outer = referer?.takeIf { it.isNotBlank() && originOnly(frameUrl) }
        val page = outer ?: frameUrl
        val sites = listOfNotNull(hostOf(frameUrl), hostOf(page))
        // The page the user has open: the tab's page when [frameUrl] is a frame in it, else [frameUrl] itself. When that
        // page is on the own network (a media server at home, a Tailscale address), it is the user's own choice, so its
        // refresh may read there too, as the rule for feeds and torrent links allows a start at home.
        val homeStart = startsAtHome(referer?.takeIf { it.isNotBlank() } ?: frameUrl)
        val document = try {
            fetch(page, userAgent, cookie, frameUrl, if (outer != null) null else referer, readMs, homeStart)
        } catch (e: IllegalArgumentException) {
            return Json.failure("INVALID_SOURCE", "That page address isn't one Maglev can read.")
        } catch (e: java.net.SocketTimeoutException) {
            return Json.failure("NETWORK", "The page took too long to answer.")
        } catch (e: Exception) {
            return Json.failure("NETWORK", "Couldn't read the page.")
        }
        findInFrames(foundUrl, document, sites) { src, parent ->
            fetch(src, userAgent, cookie, frameUrl, parent, readMs, homeStart)
        }?.let { match ->
            val reply = linkedMapOf<String, Any?>("ok" to true, "url" to match.url, "userAgent" to userAgent)
            match.referer(frameUrl)?.let { reply["referer"] = it }
            return reply
        }
        return Json.failure("NOT_FOUND", "The page doesn't hold a new link for this stream.")
    }

    internal class Page(val url: String, val html: String)
    internal class Match(val url: String, val page: String) {
        /** A redirect or sibling site cannot introduce a new header origin. */
        fun referer(frameUrl: String): String? {
            val source = try { URI(page) } catch (_: Exception) { return null }
            if (source.scheme != "https" || source.host == null || source.rawUserInfo != null) return null
            val target = try { URL(url) } catch (_: Exception) { return null }
            if (target.protocol != "https") return null
            val frame = try { URI(frameUrl) } catch (_: Exception) { return null }
            if (!source.rawAuthority.equals(target.authority, true) &&
                !(frame.scheme == "https" && source.rawAuthority.equals(frame.rawAuthority, true))) return null
            return referrerFor(page, target)
        }
    }

    /** Breadth first, with the same site allowlist and request budget across the entire frame tree. */
    internal fun findInFrames(found: String, page: Page, sites: List<String>, load: (String, String) -> Page): Match? {
        val selection = Selection(found)
        selection.scan(page)?.let { return it }
        val pending = ArrayDeque<Pair<String, String>>()
        val seen = mutableSetOf(page.url.substringBefore('#'))
        fun enqueue(parent: String, body: String) {
            for (url in iframeSources(body, parent, sites, found)) {
                if (seen.size > MAX_IFRAMES) break
                val src = url.substringBefore('#')
                if (seen.add(src)) pending.addLast(src to parent)
            }
        }
        enqueue(page.url, page.html)
        while (pending.isNotEmpty()) {
            val (src, parent) = pending.removeFirst()
            val inner = try { load(src, parent) } catch (_: Exception) { continue }
            selection.scan(inner)?.let { return it }
            if (seen.size <= MAX_IFRAMES) enqueue(inner.url, inner.html)
        }
        return selection.result()
    }

    /**
     * Absolute http(s) addresses of the iframes in [html] whose site is one of [sites] (default: [base]'s), ordered
     * by [sites] so the player's own site comes first.
     */
    fun iframeSources(html: CharSequence, base: String, sites: List<String> = emptyList(), selected: String? = null): List<String> {
        val baseUrl = try { URL(base) } catch (_: Exception) { return emptyList() }
        val media = try { selected?.let { URI(it) } } catch (_: Exception) { null }
        val wanted = sites.ifEmpty { listOf(baseUrl.host) }
        return srcValues(html).mapNotNull { src ->
            try {
                val u = URL(baseUrl, unescape(src).trim())
                if (u.userInfo != null) return@mapNotNull null
                val observed = media != null && media.scheme == "https" && u.protocol == "https" &&
                    u.host.equals(media.host, true) && u.port == media.port
                val rank = if (observed) 0 else wanted.indexOfFirst { RegistrableHost.sameSite(u.host, it) }
                if ((u.protocol == "http" || u.protocol == "https") && rank >= 0) rank to u.toString() else null
            } catch (_: Exception) { null }
        }.sortedBy { it.first }.map { it.second }.distinct()
    }

    /**
     * The `src` values of the iframes written in [html], as `<iframe[^>]+?src\s*=\s*["']([^"']+)["']` finds them. Read by
     * hand: that regex searches on from every `<iframe`, so a page full of unfinished ones is read over and over.
     */
    private fun srcValues(html: CharSequence): List<String> {
        val out = ArrayList<String>()
        var from = 0
        while (true) {
            val start = html.indexOf("<iframe", from, ignoreCase = true)
            if (start < 0) break
            // At least one character stands between the tag name and `src`, and none of them is `>`.
            var at = start + "<iframe".length + 1
            var value: IntRange? = null
            while (at < html.length && html[at - 1] != '>') {
                value = srcAt(html, at)
                if (value != null) break
                at++
            }
            // Where nothing was found, a tag starting before [at] would only try the same places again.
            if (value == null) {
                from = at
            } else {
                out.add(html.substring(value.first, value.last + 1))
                from = value.last + 2
            }
        }
        return out
    }

    /** Where the value stands when `src = "value"`, in either kind of quote, starts at [at]; else null. */
    private fun srcAt(s: CharSequence, at: Int): IntRange? {
        if (!s.startsWith("src", at, ignoreCase = true)) return null
        var i = at + "src".length
        fun skipSpaces() {
            while (i < s.length && s[i].isWhitespace()) i++
        }
        fun isQuote(c: Char) = c == '"' || c == '\''
        skipSpaces()
        if (i >= s.length || s[i] != '=') return null
        i++
        skipSpaces()
        if (i >= s.length || !isQuote(s[i])) return null
        val start = ++i
        while (i < s.length && !isQuote(s[i])) i++
        return if (i > start && i < s.length) start until i else null
    }

    /** True for an address with no path beyond "/" and no query, such as a Referer cut down to its origin. */
    fun originOnly(url: String): Boolean = try {
        val u = URI(url)
        u.host != null && (u.rawPath.isNullOrEmpty() || u.rawPath == "/") && u.rawQuery == null
    } catch (_: Exception) { false }

    // Keep every selection byte intact, including query order. A later expiry and a changed,
    // explicitly labelled signature are both required. An opaque path alone never identifies a film.
    private val signedPath = Regex("""/(?:token|signature)/([A-Za-z0-9_~-]{16,512})/""")
    private val expiry = Regex("""(?:exp|expires)=([0-9]{10})""", RegexOption.IGNORE_CASE)
    private val signature = Regex("""(?:signature|sig|token)=([A-Za-z0-9_~-]{16,512}={0,2})""", RegexOption.IGNORE_CASE)
    private val manifest = Regex("""/(?:[A-Za-z0-9_-]++/)++[A-Za-z0-9_.-]+\.(?:m3u8|mpd)""", RegexOption.IGNORE_CASE)
    private val encoded = Regex("""["'](aHR0cHM6Ly[A-Za-z0-9+/=]{4,2730}|https%3[Aa]%2[Ff]%2[Ff][^"'\s]{1,6144})["']""")

    private data class Signed(val identity: String, val expires: Long, val token: String)

    private fun signed(address: String): Signed? {
        val u = try { URI(address) } catch (_: Exception) { return null }
        if (address.length > 2048 || u.scheme != "https" || u.host == null || u.rawUserInfo != null || !manifest.matches(u.rawPath)) return null
        var token: String? = null
        var expires: Long? = null
        val part = signedPath.find(u.rawPath)?.groups?.get(1)
        val path = if (part == null) u.rawPath else {
            // The token and its label cannot be the only path components identifying the asset.
            if (!manifest.matches(u.rawPath.substring(part.range.last + 1))) return null
            token = part.value
            u.rawPath.replaceRange(part.range, "<signature>")
        }
        val query = u.rawQuery?.split('&') ?: return null
        val fields = ArrayList<String>()
        for (field in query) {
            val exp = expiry.matchEntire(field)
            val sig = signature.matchEntire(field)
            when {
                exp != null -> {
                    if (expires != null) return null
                    expires = exp.groupValues[1].toLong()
                }
                sig != null -> {
                    if (token != null) return null
                    token = sig.groupValues[1]
                }
                else -> { fields.add(field); continue }
            }
            fields.add(field.substringBefore('=') + "=<value>")
        }
        return Signed(u.rawAuthority + path + "?" + fields.joinToString("&"), expires ?: return null, token ?: return null)
    }

    private class Selection(private val found: String) {
        private val selected = found.substringBefore('#')
        private val initial = signed(selected)
        private var newer: Match? = null
        private var ambiguous = false
        private var exact: Match? = null
        private var remaining = 256
        fun result(): Match? = if (ambiguous) null else newer ?: exact

        fun scan(page: Page): Match? {
            if (hostOf(selected) == null || originOnly(selected)) return null
            for (text in listOf(page.html) + PackedScript.unpackAll(page.html)) {
                val plain = unescape(text)
                val links = urlRe.findAll(plain).map { it.value }
                // Decoder calls are checked separately so incomplete expressions cannot count as literals.
                val decoded = encoded.findAll(plain).filter { plain.getOrNull(it.range.first - 1) != '(' }.take(16).mapNotNull {
                    val value = it.groupValues[1]
                    try {
                        if (value.startsWith("https%")) java.net.URLDecoder.decode(value.replace("+", "%2B"), "UTF-8")
                        else kotlin.io.encoding.Base64.decode(value).decodeToString()
                    } catch (_: IllegalArgumentException) { null }
                }
                for (url in links + decoded + decodedCalls(text)) {
                    val bare = url.substringBefore('#')
                    if (bare == selected) {
                        if (exact == null) exact = Match(found, page.url)
                        if (initial == null) return exact
                        continue
                    }
                    if (initial == null || bare.length > 2048) continue
                    if (--remaining < 0) { ambiguous = true; return null }
                    val other = signed(bare) ?: continue
                    if (other.identity != initial.identity || other.expires <= initial.expires || other.token == initial.token) continue
                    if (newer == null) newer = Match(bare, page.url)
                    else if (newer?.url != bare) ambiguous = true
                }
            }
            return null
        }
    }

    fun findFresh(foundUrl: String, page: String): String? {
        val selection = Selection(foundUrl)
        return (selection.scan(Page("", page)) ?: selection.result())?.url
    }

    /** Complete decoder calls contribute to the same renewal and ambiguity checks as plain URLs. */
    @OptIn(ExperimentalEncodingApi::class)
    private fun decodedCalls(text: String): Sequence<String> = sequence {
        for (call in literalCall.findAll(text)) {
            val quote = text[call.range.last]
            val start = call.range.last + 1
            val limit = start + minOf(MAX_ENCODED_URL, text.length - start)
            var end = start
            // The bounded literal must end before any escape or line break.
            while (end < limit && text[end] != quote && text[end] != '\\' && text[end] != '\n' && text[end] != '\r') end++
            if (text.getOrNull(end) != quote || text.getOrNull(end + 1) != ')') continue
            val literal = text.substring(start, end)
            val decoded = try {
                if (call.groupValues[1] == "atob") {
                    val padded = if ('=' in literal) literal else literal.padEnd((literal.length + 3) / 4 * 4, '=')
                    Base64.decode(padded).toString(Charsets.ISO_8859_1)
                } else {
                    decodeUriLiteral(literal)
                }
            } catch (_: IllegalArgumentException) {
                continue
            } catch (_: java.nio.charset.CharacterCodingException) {
                continue
            }
            if (decoded != null && (decoded.startsWith("https://", true) || decoded.startsWith("http://", true))) yield(decoded)
        }
    }

    /** Percent decoding with strict UTF-8, leaving literal plus signs as JavaScript does. */
    private fun decodeUriLiteral(literal: String): String? {
        val decoded = StringBuilder(literal.length)
        val bytes = ByteArray(literal.length / 3)
        var i = 0
        while (i < literal.length) {
            if (literal[i] != '%') {
                decoded.append(literal[i++])
                continue
            }
            var size = 0
            while (i < literal.length && literal[i] == '%') {
                if (i + 2 >= literal.length) return null
                val high = literal[i + 1]
                val low = literal[i + 2]
                if (high.code >= 128 || low.code >= 128) return null
                val upper = high.digitToIntOrNull(16) ?: return null
                val lower = low.digitToIntOrNull(16) ?: return null
                bytes[size++] = (upper * 16 + lower).toByte()
                i += 3
            }
            decoded.append(bytes.decodeToString(endIndex = size, throwOnInvalidSequence = true))
        }
        return decoded.toString()
    }

    private fun unescape(s: String): String =
        s.replace("\\/", "/").replace("\\u002F", "/", ignoreCase = true).replace("\\u0026", "&", ignoreCase = true)
            .replace("&amp;", "&")

    private fun hostOf(url: String): String? = try { URI(url).host?.lowercase() } catch (_: Exception) { null }

    /**
     * True when [page]'s host is written as an own-network address: a private or loopback literal, a Tailscale 100.64/10
     * address or a local name. A public name is never a home start, even if it answers with a home address now: that is
     * how an outside page would send the re-read inside, and fetch() judges its answer on every hop.
     */
    internal fun startsAtHome(page: String): Boolean = try {
        OwnNetwork.isOwn(OwnNetwork.hostOf(URL(page)), resolve = false)
    } catch (_: Exception) {
        false
    }

    /**
     * Asked on every hop. The header may hold cookies of [owner]'s host alone, and two hosts under one name (customers of
     * one CDN) can belong to different people, so no other host receives it. Neither does a plain http address when the
     * page is https, where anyone on the network could read it.
     */
    internal fun cookieGoesTo(owner: URL?, to: URL): Boolean =
        owner != null && to.host.equals(owner.host, ignoreCase = true) && (to.protocol == "https" || owner.protocol == "http")

    internal fun referrerFor(from: String?, to: URL): String? {
        val source = try { URI(from ?: return null) } catch (_: Exception) { return null }
        if (source.host == null || source.rawUserInfo != null || source.scheme !in setOf("http", "https")) return null
        if (source.scheme == "https" && to.protocol != "https") return null
        if (source.scheme == to.protocol && source.host.equals(to.host, true) && source.port == to.port) return from.substringBefore('#')
        return "${source.scheme}://${source.rawAuthority}/"
    }

    /**
     * Reads [start], following redirects. [cookie] is the one the browser holds for [cookieUrl]. [homeStart] lets the first
     * address be on the own network; after that, as in OwnNetwork.open, no outside hop may lead there.
     */
    private fun fetch(start: String, ua: String, cookie: String?, cookieUrl: String, referer: String?, readMs: Int, homeStart: Boolean): Page {
        var url = start
        var own = homeStart
        // An address that isn't a web page's owns no cookie; the page itself can still be read.
        val owner = try { URL(cookieUrl) } catch (_: Exception) { null }
        for (hop in 0..MAX_REDIRECTS) {
            val u = URL(url)
            require(u.protocol == "http" || u.protocol == "https")
            // An outside page never leads to the local network or this phone, whether an address says so or a public-looking
            // name answers with such an address. Asked again on every hop, so a redirect cannot lead there either. An
            // address two URL parsers could read as different hosts is refused: the host judged must be the one reached.
            val host = try {
                OwnNetwork.hostOf(u)
            } catch (e: java.net.MalformedURLException) {
                throw IllegalArgumentException("unclear host", e)
            }
            // A written local address is conclusive even when the proxy settings are unavailable.
            val hopOwn = OwnNetwork.isOwn(host, resolve = false) ||
                (EngineHost.pageProxy() == null && OwnNetwork.isOwn(host, resolve = true))
            require(own || !hopOwn)
            own = hopOwn
            val conn = EngineHost.openPage(u, allowOwn = hopOwn)
            try {
                conn.connectTimeout = CONNECT_MS
                conn.readTimeout = readMs
                conn.instanceFollowRedirects = false
                conn.setRequestProperty("User-Agent", ua)
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,*/*;q=0.8")
                referrerFor(referer, u)?.let { conn.setRequestProperty("Referer", it) }
                if (cookieGoesTo(owner, u) && !cookie.isNullOrBlank()) conn.setRequestProperty("Cookie", cookie)
                val code = conn.responseCode
                if (code in 300..399) {
                    val loc = conn.getHeaderField("Location") ?: throw IllegalStateException("redirect without target")
                    url = URL(u, loc).toString()
                    continue
                }
                if (code !in 200..299) throw IllegalStateException("status $code")
                val out = ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                conn.inputStream.use { input ->
                    while (out.size() < MAX_BYTES) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                    }
                }
                return Page(url.substringBefore('#'), out.toString(Charsets.UTF_8.name()))
            } finally {
                conn.disconnect()
            }
        }
        throw IllegalStateException("too many redirects")
    }
}

/**
 * Unpacks scripts made by the common Dean Edwards packer: `eval(function(p,a,c,k,e,d){...}('payload',base,count,'w|o|r|d|s'.split('|'),0,{}))`.
 * The payload is the real script with every word swapped for its index in the word list, written in base [a].
 */
object PackedScript {
    // Read by hand, not with a regex. One over the quoted payload recurses once per character in java.util.regex and
    // overflows the stack on a real player script (tens of KB); a search for the arguments runs on to the end of the page
    // for every script that has none; and on Android each new match takes the whole text again.
    /** Characters all scripts of one page may unpack to. A few long words used often grow without end; a player script is far smaller. */
    private const val MAX_UNPACKED = 4_000_000

    /** The packed scripts found in [text], unpacked, up to [MAX_UNPACKED] characters in all. Each part of [text] is read a fixed number of times. Never throws. */
    fun unpackAll(text: CharSequence): List<String> {
        val out = ArrayList<String>()
        var left = MAX_UNPACKED
        var from = 0
        while (out.size < 8) {
            val start = text.indexOf("}(", from)
            if (start < 0) break
            val payloadQuote = start + 2
            from = payloadQuote
            if (payloadQuote >= text.length) break
            val quote = text[payloadQuote]
            if (!isQuote(quote)) continue
            val payloadEnd = quoteEnd(text, payloadQuote + 1, quote)
            if (payloadEnd == text.length) continue
            val (base, count, dictionaryQuote) = argsAt(text, payloadEnd + 1) ?: continue
            if (base !in 2..95 || count !in 0..200_000) continue
            val wordsStart = dictionaryQuote + 1
            val wordsEnd = quoteEnd(text, wordsStart, text[dictionaryQuote])
            if (wordsEnd == text.length || !hasPipeSplit(text, wordsEnd + 1)) continue
            val words = unescapeJs(text.substring(wordsStart, wordsEnd)).split('|')
            // Past the limit the rest of the page's scripts are left packed too, so many such scripts cost no more than one.
            val script = unpack(unescapeJs(text.substring(payloadQuote + 1, payloadEnd)), base, count, words, left) ?: break
            left -= script.length
            out.add(script)
            from = wordsEnd + 1
        }
        return out
    }

    private fun isQuote(c: Char): Boolean = c == '\'' || c == '"'

    // Every candidate starts at an unescaped quote. A search ends at or before any later candidate with the same
    // quote, so each character can only be scanned once per quote type for payloads and once for dictionaries.
    private fun quoteEnd(s: CharSequence, from: Int, quote: Char): Int {
        var i = from
        while (i < s.length) {
            val c = s[i]
            if (c == quote) return i
            i += if (c == '\\') 2 else 1
        }
        return s.length
    }

    private fun hasPipeSplit(s: CharSequence, from: Int): Boolean {
        if (!s.startsWith(".split(", from)) return false
        val opening = from + ".split(".length
        if (opening >= s.length) return false
        val quote = s[opening]
        if (!isQuote(quote)) return false
        val body = opening + 1
        val end = body + when {
            s.startsWith("|", body) -> 1
            s.startsWith("\\|", body) -> 2
            s.startsWith("\\x7c", body) || s.startsWith("\\x7C", body) -> 4
            s.startsWith("\\u007c", body) || s.startsWith("\\u007C", body) -> 6
            else -> return false
        }
        return end + 1 < s.length && s[end] == quote && s[end + 1] == ')'
    }

    /** The base, count, and opening quote of the word list after the payload. */
    private fun argsAt(s: CharSequence, from: Int): Triple<Int, Int, Int>? {
        var i = from
        fun skipSpaces() {
            while (i < s.length && s[i].isWhitespace()) i++
        }
        fun take(c: Char): Boolean {
            skipSpaces()
            if (i >= s.length || s[i] != c) return false
            i++
            return true
        }
        fun number(): Int? {
            skipSpaces()
            val start = i
            while (i < s.length && s[i] in '0'..'9') i++
            return s.substring(start, i).toIntOrNull()
        }
        if (!take(',')) return null
        val base = number() ?: return null
        if (!take(',')) return null
        val count = number() ?: return null
        if (!take(',')) return null
        skipSpaces()
        if (i >= s.length || !isQuote(s[i])) return null
        return Triple(base, count, i)
    }

    private fun isWordChar(c: Char): Boolean = c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c == '_'

    /** Index in the packer's alphabet: digits, then lowercase, then (from 36 up) the characters from code 65 on. */
    private fun encode(n: Int, base: Int): String {
        val head = if (n < base) "" else encode(n / base, base)
        val c = n % base
        return head + if (c > 35) (c + 29).toChar().toString() else c.toString(36)
    }

    /** The script [payload] stands for, or null when it is longer than [max]. Measured as it grows, before the memory is used. */
    private fun unpack(payload: String, base: Int, count: Int, words: List<String>, max: Int): String? {
        val dict = HashMap<String, String>(count * 2)
        for (i in 0 until minOf(count, words.size)) {
            val w = words[i]
            dict[encode(i, base)] = if (w.isEmpty()) encode(i, base) else w
        }
        val out = StringBuilder()
        var i = 0
        while (i < payload.length) {
            val start = i
            val inWord = isWordChar(payload[i])
            while (i < payload.length && isWordChar(payload[i]) == inWord) i++
            val run = payload.substring(start, i)
            val piece = if (inWord) dict[run] ?: run else run
            if (out.length + piece.length > max) return null
            out.append(piece)
        }
        return out.toString()
    }

    private fun unescapeJs(s: String): String {
        if (!s.contains('\\')) return s
        val sb = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val ch = s[i]
            if (ch == '\\' && i + 1 < s.length) {
                val n = s[i + 1]
                sb.append(when (n) { 'n' -> '\n'; 't' -> '\t'; 'r' -> '\r'; else -> n })
                i += 2
            } else {
                sb.append(ch)
                i++
            }
        }
        return sb.toString()
    }
}
