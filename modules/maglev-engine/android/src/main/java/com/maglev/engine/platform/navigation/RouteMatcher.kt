package com.maglev.engine.platform.navigation

/** The destination a path lands on, with the values its [name] segments captured. */
internal data class Match(val destination: Destination, val params: Map<String, String>)

/**
 * Matches a path against the generated registry ([DESTINATIONS]).
 *
 * Query and fragment are ignored, a trailing slash does not matter, and a `[name]` segment
 * takes exactly one path segment. The TypeScript facade (platform/nav.ts, matchRoute) follows
 * the same rule, so a link resolves to the same screen on both sides.
 */
internal object RouteMatcher {
    fun match(path: String): Match? {
        val clean = path.substringBefore('?').substringBefore('#').trimEnd('/').ifEmpty { "/" }
        val parts = if (clean == "/") emptyList() else clean.trim('/').split('/')
        for (destination in DESTINATIONS) {
            if (destination.kind != "screen") continue
            val pattern = if (destination.id == "/") emptyList() else destination.id.trim('/').split('/')
            if (pattern.size != parts.size) continue
            val params = linkedMapOf<String, String>()
            var ok = true
            for (i in pattern.indices) {
                val segment = pattern[i]
                if (segment.startsWith("[") && segment.endsWith("]")) {
                    params[segment.substring(1, segment.length - 1)] = parts[i]
                } else if (segment != parts[i]) {
                    ok = false
                    break
                }
            }
            if (ok) return Match(destination, params)
        }
        return null
    }
}
