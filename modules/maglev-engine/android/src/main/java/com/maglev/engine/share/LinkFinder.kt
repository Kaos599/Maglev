package com.maglev.engine.share

import java.net.URLDecoder

/**
 * Pure JVM twin of the finder in `utils/linkBatch.ts`: which links a block of text holds. Same pattern, same trimming,
 * same keys, same order, same kinds. `LinkFinderTest` runs both against `utils/linkBatch.fixture.json`.
 * "Two or more links" in a share always means two or more distinct keys. No android.* imports.
 *
 * The classification asks the caller three questions (is this a video page, a playlist, an own-network host) because
 * their answers depend on the video-host list and the phone's storage, which a pure parser cannot read.
 */
object LinkFinder {
    private val I = setOf(RegexOption.IGNORE_CASE)
    private val FINDER = Regex("magnet:\\?[^\\s\"'<>]+|(?:https?|ftp|file|content)://[^\\s\"'<>]+|intent:[^\\s\"'<>]+", I)
    private val HEX_HASH = Regex("^[0-9a-f]{40}$", I)
    private val BASE32_HASH = Regex("^[a-z2-7]{32}$", I)
    private val HTTP_URL = Regex("^(https?)://([^\\s/?#]+)([^\\s?#]*)(\\?[^\\s#]*)?(#\\S*)?$", I)
    private val KEY_PARTS = Regex("^https?://([^/?#]+)([^?#]*)(\\?[^#]*)?", I)
    private val BTIH = Regex("urn:btih:([a-z0-9]+)", I)
    private val SHARE_HOSTS = Regex("^(?:(?:www|m|mobile)\\.)?(?:youtube\\.com|music\\.youtube\\.com|youtu\\.be|x\\.com|twitter\\.com|instagram\\.com|reddit\\.com|facebook\\.com|tiktok\\.com|soundcloud\\.com)$", I)
    private val SHARE_PARAMS = Regex("^(?:s|si|t|feature|ref|ref_src|ref_url|pp)$", I)
    private val ANY_TRACKING = Regex("^(?:utm_.*|fbclid|igsh|igshid)$", I)
    private const val BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

    /** Text over this is refused before it is read. About 20,000 links (linkBatch.ts MAX_TEXT_BYTES). */
    const val MAX_TEXT_BYTES = 2 * 1024 * 1024

    /** Links one add takes (linkBatch.ts MAX_LINKS). */
    const val MAX_LINKS = 500

    /** What a found link is, in the TypeScript order and names (`FoundKind`). */
    enum class FoundKind(val wire: String) {
        TORRENT("torrent"),
        HASH("hash"),
        TORRENT_FILE("torrent_file"),
        VIDEO("video"),
        STREAM("stream"),
        FILE("file"),
        LINK("link"),
        PLAYLIST("playlist"),
        OWN_NETWORK("own_network"),
        UNSUPPORTED("unsupported"),
    }

    /**
     * One link in the text: the link as written, its page key, its kind, the name it carries, how many times it showed
     * and whether the first look ticks it (`FoundLink` in linkBatch.ts).
     */
    data class FoundLink(
        val url: String,
        val key: String,
        val kind: FoundKind,
        val name: String?,
        val times: Int,
        val ticked: Boolean,
    )

    private fun base32ToHex(s: String): String? {
        val bits = StringBuilder()
        for (ch in s.uppercase()) {
            val v = BASE32.indexOf(ch)
            if (v < 0) return null
            bits.append(v.toString(2).padStart(5, '0'))
        }
        val hex = StringBuilder()
        var i = 0
        while (i + 8 <= bits.length) {
            hex.append(bits.substring(i, i + 8).toInt(2).toString(16).padStart(2, '0'))
            i += 8
        }
        return if (hex.length == 40) hex.toString() else null
    }

    private fun hashOf(raw: String, bare: Boolean = false): String? = when {
        HEX_HASH.matches(raw) -> raw.lowercase()
        BASE32_HASH.matches(raw) && (!bare || raw.any { it in '2'..'7' }) -> base32ToHex(raw)
        else -> null
    }

    /** Counts once and trims by index, so a link followed by thousands of `)` stays linear. */
    private fun trimLink(raw: String): String {
        var opens = 0
        var closes = 0
        for (ch in raw) {
            if (ch == '(') opens++ else if (ch == ')') closes++
        }
        var end = raw.length
        while (end > 0) {
            val last = raw[end - 1]
            if (last in ".,;:!?'\"]}") {
                end--
            } else if (last == ')' && closes > opens) {
                closes--
                end--
            } else {
                break
            }
        }
        return raw.substring(0, end)
    }

    /**
     * Twin of `batchKey` in linkBatch.ts: the share-tracking parameters and the www/m/mobile prefix go only on the video
     * and social hosts. Elsewhere m.example.com may be another server with other files.
     */
    internal fun batchKey(url: String): String {
        val m = KEY_PARTS.find(url.trim()) ?: return ""
        val shareHost = SHARE_HOSTS.matches(m.groupValues[1])
        var host = m.groupValues[1].lowercase()
        if (shareHost) host = host.replace(Regex("^(www|m|mobile)\\."), "")
        var path = if (m.groupValues[2] == "/") "" else m.groupValues[2].trimEnd('/')
        val params = m.groupValues[3].removePrefix("?").split('&').filter { it.isNotEmpty() }.toMutableList()
        if (host == "twitter.com") host = "x.com"
        if (host == "youtu.be") {
            params.add(0, "v=" + path.removePrefix("/"))
            host = "youtube.com"
            path = "/watch"
        }
        val kept = params.filter { p ->
            val name = p.substringBefore('=')
            !ANY_TRACKING.matches(name) && !(shareHost && SHARE_PARAMS.matches(name))
        }.sortedBy { it.substringBefore('=') } // stable: repeated names keep their order, a server may read the first
        return host + path + (if (kept.isEmpty()) "" else "?" + kept.joinToString("&"))
    }

    /** The host of a link, lowercased, without a user or port; "" for anything that isn't a link. Twin of `hostOf`. */
    fun hostOf(url: String?): String =
        Regex("^[a-z]+://(?:[^/?#@]*@)?([^/?#:]+)", I).find(url?.trim() ?: "")?.groupValues?.get(1)?.lowercase()?.removePrefix("www.") ?: ""

    /** The first `xt` holding a btih, read after decoding, so `xt=urn%3Abtih%3A...` counts as the add screen counts it. */
    private fun magnetHash(magnet: String): String? {
        for (part in magnet.substring(magnet.indexOf('?') + 1).split('&')) {
            val eq = part.indexOf('=')
            if (eq < 0 || !part.substring(0, eq).equals("xt", ignoreCase = true)) continue
            val value = try {
                URLDecoder.decode(part.substring(eq + 1), "UTF-8")
            } catch (_: IllegalArgumentException) {
                part.substring(eq + 1)
            }
            val hash = BTIH.matchEntire(value)?.groupValues?.get(1)?.let { hashOf(it) }
            if (hash != null) return hash
        }
        return null
    }

    /** The magnet's `dn=` name, decoded and trimmed; null when it carries none. */
    private fun magnetName(magnet: String): String? {
        for (part in magnet.substring(magnet.indexOf('?') + 1).split('&')) {
            val eq = part.indexOf('=')
            if (eq < 0 || !part.substring(0, eq).equals("dn", ignoreCase = true)) continue
            val v = try {
                URLDecoder.decode(part.substring(eq + 1).replace("+", "%20"), "UTF-8")
            } catch (_: IllegalArgumentException) {
                part.substring(eq + 1)
            }.trim()
            return v.ifEmpty { null }
        }
        return null
    }

    private fun keyOf(raw: String): String? {
        val url = trimLink(raw)
        if (url.startsWith("magnet:", ignoreCase = true)) {
            return magnetHash(url)?.let { "btih:$it" }
        }
        if (Regex("^(?:ftp|file|content|intent):", I).containsMatchIn(url)) return url.lowercase()
        val m = HTTP_URL.find(url) ?: return null
        val authority = m.groupValues[2]
        val host = if (authority.contains('@')) authority.substring(authority.lastIndexOf('@') + 1) else authority
        if (host.isEmpty() || host.startsWith(":")) return null
        return batchKey(url)
    }

    private fun lastSegment(url: String): String {
        val path = url.replace(Regex("^[a-z]+://[^/?#]*", I), "").split(Regex("[?#]"))[0]
        val last = path.substring(path.lastIndexOf('/') + 1)
        return try {
            URLDecoder.decode(last, "UTF-8")
        } catch (_: IllegalArgumentException) {
            last
        }
    }

    /** One entry for a piece of text, or null when it isn't a link Maglev lists (`describe`). */
    private fun describe(
        raw: String,
        isVideo: (String) -> Boolean,
        isPlaylist: (String) -> Boolean,
        isOwnNetwork: (String) -> Boolean,
    ): FoundLink? {
        val url = trimLink(raw)
        if (url.startsWith("magnet:", ignoreCase = true)) {
            val hash = magnetHash(url) ?: return null
            return FoundLink(url, "btih:$hash", FoundKind.TORRENT, magnetName(url), 1, ticked = true)
        }
        if (Regex("^(?:ftp|file|content|intent):", I).containsMatchIn(url)) {
            return FoundLink(url, url.lowercase(), FoundKind.UNSUPPORTED, null, 1, ticked = false)
        }
        val key = keyOf(url) ?: return null
        val path = url.replace(Regex("^https?://[^/?#]*", I), "").split(Regex("[?#]"))[0]
        val file = lastSegment(url)
        if (isPlaylist(url)) return FoundLink(url, key, FoundKind.PLAYLIST, null, 1, ticked = false)
        if (isOwnNetwork(url)) return FoundLink(url, key, FoundKind.OWN_NETWORK, null, 1, ticked = false)
        if (Regex("\\.torrent$", I).containsMatchIn(path)) {
            return FoundLink(url, key, FoundKind.TORRENT_FILE, file.replace(Regex("\\.torrent$", I), "").ifEmpty { null }, 1, ticked = true)
        }
        if (isVideo(url)) return FoundLink(url, key, FoundKind.VIDEO, null, 1, ticked = true)
        if (Regex("\\.(?:m3u8|mpd)$", I).containsMatchIn(path)) return FoundLink(url, key, FoundKind.STREAM, file.ifEmpty { null }, 1, ticked = true)
        if (Regex("\\.[a-z0-9]{1,6}$", I).containsMatchIn(file)) return FoundLink(url, key, FoundKind.FILE, file, 1, ticked = true)
        return FoundLink(url, key, FoundKind.LINK, null, 1, ticked = true)
    }

    /**
     * Every link in [text], in the order it appears, the same link once (with its count). A bare info hash counts only
     * when it is alone on its line. [isVideo], [isPlaylist] and [isOwnNetwork] answer only what a pure parser cannot:
     * the host lists. They never change a key.
     */
    fun find(
        text: String?,
        isVideo: (String) -> Boolean = { false },
        isPlaylist: (String) -> Boolean = { false },
        isOwnNetwork: (String) -> Boolean = { false },
    ): List<FoundLink> {
        val out = ArrayList<FoundLink>()
        val at = HashMap<String, Int>()
        fun add(d: FoundLink?) {
            if (d == null) return
            val seen = at[d.key]
            if (seen != null) {
                out[seen] = out[seen].copy(times = out[seen].times + 1)
                return
            }
            at[d.key] = out.size
            out.add(d)
        }
        for (line in (text ?: "").split(Regex("\r\n|\r|\n"))) {
            val bare = hashOf(line.trim(), true)
            if (bare != null) {
                add(FoundLink(line.trim(), "btih:$bare", FoundKind.HASH, null, 1, ticked = false))
                continue
            }
            for (m in FINDER.findAll(line)) add(describe(m.value, isVideo, isPlaylist, isOwnNetwork))
        }
        return out
    }

    /** The keys of every link in [text], in order, each key once. The fixture compares the two parsers on this. */
    fun keys(text: String?): List<String> = find(text).map { it.key }

    /** How many different links [text] holds. */
    fun countLinks(text: String?): Int = keys(text).size
}
