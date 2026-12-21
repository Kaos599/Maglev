package com.maglev.engine.platform.navigation

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

/** The destination a path lands on, with the values its [name] segments captured. */
internal data class Match(val destination: Destination, val params: Map<String, String>)

/** An href resolved: the destination id and its params. */
internal data class ResolvedHref(val id: String, val params: Map<String, String>)

/**
 * Matches a path against the generated registry ([DESTINATIONS]) and resolves an href, the
 * Kotlin side of platform/nav.ts (matchRoute and resolveHref).
 *
 * Query and fragment are ignored, a trailing slash does not matter, and a `[name]` segment
 * takes exactly one path segment. The TypeScript facade follows the same rule, so a link
 * resolves to the same screen on both sides.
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

    /**
     * Resolves a string href: its fragment is dropped, its query decoded into params, and its
     * path matched, so "/download/dl_abc?tab=files" becomes "/download/[id]" with
     * { id: dl_abc, tab: files }. A path value wins over a same-named query value.
     */
    fun resolveHref(href: String): ResolvedHref {
        val withoutFragment = href.substringBefore('#')
        val queryAt = withoutFragment.indexOf('?')
        val pathname = if (queryAt == -1) withoutFragment else withoutFragment.substring(0, queryAt)
        val params = if (queryAt == -1) emptyMap() else queryParams(withoutFragment.substring(queryAt + 1))
        return resolve(pathname, params)
    }

    /** Resolves an object href: its [name] slots are filled from [params] first. */
    fun resolveHref(pathname: String, params: Map<String, String>): ResolvedHref {
        var path = pathname
        for ((key, value) in params) path = path.replaceFirst("[$key]", value).replaceFirst("[...$key]", value)
        return resolve(path, params)
    }

    private fun resolve(pathname: String, params: Map<String, String>): ResolvedHref {
        val match = match(pathname) ?: return ResolvedHref(pathname, params)
        // The path's own values win over the query, as expo-router's parseQueryParams skips a
        // name the route already captured.
        return ResolvedHref(match.destination.id, params + match.params)
    }

    /** Decoded query params: the first value per key wins, '+' is a space, a bad escape stays as written. */
    private fun queryParams(query: String): Map<String, String> {
        val params = linkedMapOf<String, String>()
        for (pair in query.split('&')) {
            if (pair.isEmpty()) continue
            val eq = pair.indexOf('=')
            val key = decodeQuery(if (eq == -1) pair else pair.substring(0, eq))
            if (key !in params) params[key] = decodeQuery(if (eq == -1) "" else pair.substring(eq + 1))
        }
        return params
    }

    private fun decodeQuery(value: String): String {
        val spaced = value.replace('+', ' ')
        return try {
            percentDecode(spaced)
        } catch (_: IllegalArgumentException) {
            spaced
        }
    }

    /**
     * decodeURIComponent: every %XX run is one strict UTF-8 sequence; a bad escape throws.
     * Shared with NavigationState's path-segment decoding so both keep malformed input as written.
     */
    internal fun percentDecode(value: String): String {
        val out = StringBuilder(value.length)
        var i = 0
        while (i < value.length) {
            if (value[i] != '%') {
                out.append(value[i])
                i++
                continue
            }
            val bytes = ArrayList<Byte>()
            while (i < value.length && value[i] == '%') {
                if (i + 2 >= value.length) throw IllegalArgumentException("Truncated escape")
                val high = Character.digit(value[i + 1], 16)
                val low = Character.digit(value[i + 2], 16)
                if (high < 0 || low < 0) throw IllegalArgumentException("Bad escape")
                bytes.add(((high shl 4) or low).toByte())
                i += 3
            }
            out.append(utf8(bytes.toByteArray()))
        }
        return out.toString()
    }

    /** Strict UTF-8, as decodeURIComponent is: malformed bytes throw instead of becoming U+FFFD. */
    private fun utf8(bytes: ByteArray): String {
        val decoder = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        try {
            return decoder.decode(ByteBuffer.wrap(bytes)).toString()
        } catch (e: CharacterCodingException) {
            throw IllegalArgumentException(e)
        }
    }
}
