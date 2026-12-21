package com.maglev.engine.platform.navigation

import java.net.URLDecoder

/**
 * A link from outside the app, resolved to the screen it names and every value it carries:
 * the path's `[name]` values plus the query values, with the path winning a shared name.
 */
internal data class DeepLink(
    val destination: Destination,
    val params: Map<String, String>,
)

/**
 * Turns a link into the router path expo-router would see, then into a destination.
 *
 * The app hands the router a path, not a raw intent: app/+native-intent.tsx rewrites shares,
 * magnets and maglev:// links before navigation. This keeps the same boundary. A plain path or a
 * maglev:// URL resolves; every other scheme (http, content, magnet) belongs to the share and
 * native-intent policy, not here, and returns null.
 */
internal object DeepLinks {
    private const val SCHEME = "maglev://"

    /** The router path inside [link], or null when the link is not a router link. */
    fun pathOf(link: String): String? {
        val raw = link.trim().substringBefore('#')
        if (raw.isEmpty()) return null
        val hasScheme = Regex("^[A-Za-z][A-Za-z0-9+.-]*:").containsMatchIn(raw)
        return when {
            !hasScheme -> if (raw.startsWith("/")) raw else "/$raw"
            raw.startsWith(SCHEME, ignoreCase = true) -> {
                val rest = raw.substring(SCHEME.length)
                val slash = rest.indexOf('/')
                val host = if (slash < 0) rest else rest.substring(0, slash)
                val tail = if (slash < 0) "" else rest.substring(slash)
                "/" + listOf(host, tail.trim('/')).filter { it.isNotEmpty() }.joinToString("/")
            }
            else -> null
        }
    }

    /**
     * The screen [link] names with its params: the values its `[name]` segments captured plus
     * the query values, and the path wins when both name the same key, as resolveHref does.
     * Null when no screen matches.
     */
    fun resolve(link: String): DeepLink? {
        val path = pathOf(link) ?: return null
        val match = RouteMatcher.match(path) ?: return null
        val captured = LinkedHashMap<String, String>()
        for ((key, value) in match.params) captured[key] = decodePath(value)
        for ((key, value) in queryOf(path)) if (key !in captured) captured[key] = value
        return DeepLink(match.destination, captured)
    }

    /**
     * The query values of [path], decoded. The fragment is not part of the query, and a
     * repeated key keeps its first value, as URLSearchParams.get reads it.
     */
    fun queryOf(path: String): Map<String, String> {
        val query = path.substringBefore('#').substringAfter('?', "")
        if (query.isEmpty()) return emptyMap()
        val out = LinkedHashMap<String, String>()
        for (pair in query.split('&')) {
            if (pair.isEmpty()) continue
            val key = decodeQuery(pair.substringBefore('='))
            if (key !in out) out[key] = decodeQuery(pair.substringAfter('=', ""))
        }
        return out
    }

    /**
     * A query value is form-encoded, so '+' is a space, as expo-linking's URLSearchParams
     * decoded it. A malformed escape stays as it was instead of throwing.
     */
    private fun decodeQuery(value: String): String = decode(value, plusIsSpace = true)

    /** A path segment keeps a literal '+'; only its percent escapes are decoded. */
    private fun decodePath(value: String): String = decode(value, plusIsSpace = false)

    private fun decode(value: String, plusIsSpace: Boolean): String =
        try {
            URLDecoder.decode(if (plusIsSpace) value else value.replace("+", "%2B"), "UTF-8")
        } catch (_: IllegalArgumentException) {
            value
        }
}
