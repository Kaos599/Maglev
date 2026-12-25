package com.maglev.engine.browser

/**
 * Requests of one page whose address says nothing and that a web worker, or the site's service worker, may have made.
 * Some players fetch their playlist that way, and no list of the page names it. The app can't tell them from the page's
 * own requests, and asking a second time can use up a link or upset a session. So an address is handed out only once a
 * player has clearly used the answer (media pieces from below it were asked for after it), it is old enough that no
 * request is open any more, and nothing marks it as a poll. The frame then tells by the first bytes what it is
 * ([StreamSniff]). Nothing here makes a row. Times are in milliseconds of one steady clock. Thread-safe.
 */
class HiddenRequests {
    /** [from] is the site in the request's Referer. A worker made from a blob sends none. */
    private class Held(val url: String, val path: String, val run: String, val from: String?, val at: Long) {
        val folder = path.substring(0, path.lastIndexOf('/') + 1)
        // A playlist right below the host would own every piece on it.
        val deep = folder.indexOf('/', HTTPS.length) < folder.length - 1
        val pieces = HashMap<String, HashSet<String>>()
        var used = false
    }

    private val held = LinkedHashMap<String, Held>()
    private val known = HashSet<String>()
    private val runs = HashMap<String, HashSet<String>>()

    /**
     * Notes a GET. True when it shows that a held address was a playlist, so there is something to hand out in time.
     * A path asked for a second time, with whatever query, is a poll or a live list and is out for good.
     */
    @Synchronized
    fun put(url: String, referer: String?, accept: String?, hasRange: Boolean, now: Long): Boolean {
        if (known.size >= MAX_KNOWN) return false
        if (isPiece(url)) return notePiece(url, siteOf(referer))
        if (!mayBePlaylist(url, accept)) return false
        val path = (FoundClassifier.normalize(url) ?: return false).substringBefore('?')
        if (!known.add(path)) {
            held.remove(path)
            return false
        }
        if (hasRange) return false
        val run = runOf(path)
        val paths = runs.getOrPut(run) { HashSet() }
        if (paths.size < PIECES) paths.add(path)
        // Pieces with no ending count on in their path. They must not push the playlist out.
        if (paths.size >= PIECES) {
            held.values.removeAll { it.run == run }
            return false
        }
        held[path] = Held(url, path, run, siteOf(referer), now)
        if (held.size > MAX_HELD) held.remove(held.keys.first())
        return false
    }

    private fun notePiece(url: String, from: String?): Boolean {
        val path = (FoundClassifier.normalize(url) ?: return false).substringBefore('?')
        var told = false
        for (h in held.values) {
            // With no Referer it is handed out on a page of one frame only, so every piece is that frame's.
            if (h.used || !h.deep || (h.from != null && h.from != from) || !path.startsWith(h.folder)) continue
            val run = runOf(path)
            if (run !in h.pieces && h.pieces.size >= MAX_RUNS) continue
            val seen = h.pieces.getOrPut(run) { HashSet() }
            seen.add(path)
            if (seen.size < PIECES) continue
            h.used = true
            h.pieces.clear()
            told = true
        }
        return told
    }

    /**
     * What the frame of [site] may look at, oldest first, each address once. The caller knows it for the only frame its
     * site ever had here. A request with no Referer can be any frame's, so it needs a page that only had this one
     * ([alone]).
     */
    @Synchronized
    fun take(site: String, alone: Boolean, now: Long): List<String> {
        val fit = held.filterValues { it.used && now - it.at >= MIN_AGE_MS && (if (it.from == null) alone else it.from == site) }
        held.keys.removeAll(fit.keys)
        return fit.values.map { it.url }
    }

    /** How long until the next one is old enough, or null when none waits. [later] leaves out those that are already. */
    @Synchronized
    fun nextIn(now: Long, later: Boolean): Long? =
        held.values.filter { it.used }.map { it.at + MIN_AGE_MS - now }.filter { !later || it > 0 }.minOrNull()?.coerceAtLeast(0)

    @Synchronized
    fun clear() {
        held.clear()
        known.clear()
        runs.clear()
    }

    companion object {
        const val MAX_HELD = 64
        /** Chat libraries keep a request open for about 25 seconds and then ask again, which marks it as a poll here. */
        const val MIN_AGE_MS = 30_000L
        private const val MAX_KNOWN = 1000
        private const val MAX_RUNS = 8
        private const val PIECES = 3
        private const val HTTPS = "https://"
        private val digits = Regex("\\d+")
        private val pieceEndings = setOf("ts", "m4s", "cmfv", "cmfa", "mp4", "m4v", "m4a", "aac", "webm")
        // Kinds that are never a playlist, whatever they hold. A playlist does hide behind a picture's or a page's ending.
        private val never = pieceEndings + setOf(
            "js", "mjs", "css", "json", "map", "wasm", "woff", "woff2", "ttf", "otf", "eot", "ico", "svg", "avif", "key", "vtt", "srt",
            "mkv", "mov", "avi", "mp3", "flac", "ogg", "opus", "wav",
        )

        /** The address with every number in its path blanked: the pieces of one stream share it. */
        private fun runOf(path: String): String {
            val start = path.indexOf('/', HTTPS.length)
            return path.substring(0, start) + digits.replace(path.substring(start), "#")
        }

        private fun askable(url: String) = url.startsWith(HTTPS, ignoreCase = true) && url.length <= PageScan.MAX_URL_CHARS

        /** A numbered media file, the way a player asks for one part after the other. */
        fun isPiece(url: String): Boolean =
            askable(url) && FoundClassifier.extensionOf(url) in pieceEndings &&
                url.substringBefore('?').substringAfterLast('/').substringBeforeLast('.').any { it in '0'..'9' }

        /** Whether a script could have asked for a playlist here. Only HTTPS: nothing else is ever looked at. */
        fun mayBePlaylist(url: String, accept: String?): Boolean {
            if (!askable(url) || FoundClassifier.extensionOf(url) in never) return false
            val a = accept?.trim()?.lowercase().orEmpty()
            if (a == StreamSniff.INSPECTION_ACCEPT.lowercase()) return false
            return a.isEmpty() || a.startsWith("*/*") || a.contains("mpegurl") || a.contains("dash+xml")
        }

        /** The scheme, host and port of [url], or null when it is no web address. */
        fun siteOf(url: String?): String? {
            val (scheme, rest) = (FoundClassifier.normalize(url) ?: return null).split("://", limit = 2)
            return scheme + "://" + rest.substringBefore('/').substringAfterLast('@')
        }
    }
}

/**
 * The sites whose frames a page has held, each with whether it had more than one. A frame that left still counts: it may
 * have made a request the app holds. In doubt every answer is the careful one. Main thread only.
 */
class FrameSites {
    private val frames = HashMap<String, Int>()
    // A frame that hides its site (a sandboxed one) can be of any.
    private var hiding = false
    private var full = false

    fun add(site: String?) {
        if (site == null) hiding = true
        else if (site in frames || frames.size < MAX) frames[site] = (frames[site] ?: 0) + 1
        else full = true
    }

    /** One frame of [site], and no other that could be. Only then does that frame's own list cover the site. */
    fun only(site: String) = !hiding && !full && frames[site] == 1

    /** The page has held this one frame and no other. */
    fun alone(site: String) = only(site) && frames.size == 1

    /** Whether the page has held a frame of [site], or too many to tell. */
    fun holds(site: String) = full || site in frames

    fun clear() {
        frames.clear()
        hiding = false
        full = false
    }

    companion object {
        const val MAX = 256
    }
}
