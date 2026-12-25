package com.maglev.engine.browser

/**
 * Requests of one page whose address says nothing and that the page itself may not know of: a web worker's, or one the
 * site's service worker made. Some players fetch their playlist that way. A player frame is handed only what its own
 * site asked for, and its script tells by the first bytes what it is ([StreamSniff]). Nothing here makes a row.
 * Thread-safe.
 */
class HiddenRequests {
    /** [from] is the site in the request's Referer. A worker made from a blob sends none. */
    private class Held(val url: String, val run: String, val from: String?)

    private val held = LinkedHashMap<String, Held>()
    private val known = HashSet<String>()
    private val runs = HashMap<String, HashSet<String>>()
    private var handed = 0

    /** True when the request is kept. A player's pieces count on in their path, so the third of a run drops the run. */
    @Synchronized
    fun put(url: String, referer: String?, accept: String?): Boolean {
        if (handed >= MAX_HANDED || known.size >= MAX_KNOWN || !mayBePlaylist(url, accept)) return false
        val key = FoundClassifier.normalize(url) ?: return false
        if (!known.add(key)) return false
        val path = key.substringBefore('?')
        val start = path.indexOf('/', "https://".length)
        val run = path.substring(0, start) + digits.replace(path.substring(start), "#")
        val paths = runs.getOrPut(run) { HashSet() }
        if (paths.size < PIECES) paths.add(path)
        if (paths.size >= PIECES) {
            held.values.removeAll { it.run == run }
            return false
        }
        held[key] = Held(url, run, siteOf(referer))
        if (held.size > MAX_HELD) held.remove(held.keys.first())
        return true
    }

    /**
     * What a frame of [site] may look at, oldest first, each address once. One that came with no Referer can be any
     * frame's: it is given out only when the page never held a frame of another site ([alone]), or a site could learn
     * what another one asked for.
     */
    @Synchronized
    fun take(site: String, alone: Boolean): List<String> {
        val fit = held.filterValues { if (it.from == null) alone else it.from == site }
        held.keys.removeAll(fit.keys)
        handed += fit.size
        return fit.values.map { it.url }
    }

    @Synchronized
    fun clear() {
        held.clear()
        known.clear()
        runs.clear()
        handed = 0
    }

    companion object {
        const val MAX_HELD = 64
        /** Addresses one page can have looked up in all, most of them the page's own and skipped by its script. */
        const val MAX_HANDED = 256
        private const val MAX_KNOWN = 1000
        private const val PIECES = 3
        private val digits = Regex("\\d+")
        // Kinds that are never a playlist, whatever they hold. A playlist does hide behind a picture's or a page's ending.
        private val never = setOf(
            "js", "mjs", "css", "json", "map", "wasm", "woff", "woff2", "ttf", "otf", "eot", "ico", "svg", "avif", "key", "vtt", "srt",
            "ts", "m4s", "cmfv", "cmfa", "mp4", "m4v", "webm", "mkv", "mov", "avi", "mp3", "m4a", "aac", "flac", "ogg", "opus", "wav",
        )

        /** Whether a script could have asked for a playlist here. Only HTTPS: nothing else is ever looked at. */
        fun mayBePlaylist(url: String, accept: String?): Boolean {
            if (!url.startsWith("https://", ignoreCase = true) || url.length > PageScan.MAX_URL_CHARS) return false
            if (FoundClassifier.extensionOf(url) in never) return false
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
