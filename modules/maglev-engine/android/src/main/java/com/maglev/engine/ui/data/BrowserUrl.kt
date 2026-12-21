package com.maglev.engine.ui.data

import com.maglev.engine.browser.RegistrableHost

/**
 * The pure address helpers every browser screen shares: what the address bar typed, the host of a
 * page, the site keys the ad and redirect lists keep, and the search engines. Port of
 * utils/browserUrl.ts (and the host part of utils/browser/popups.ts and siteRules.ts), which is
 * the source: when the two disagree, the TypeScript file is right and this one has a bug.
 *
 * No Android type is used here, so the whole file runs under plain JUnit.
 */

/** The search engines Maglev ships with. */
internal val SEARCH_ENGINES: List<String> = listOf("duckduckgo", "google", "bing", "brave")

/** Every engine is a template: `%s` is where the search words go. */
internal val SEARCH_TEMPLATES: Map<String, String> =
    mapOf(
        "duckduckgo" to "https://html.duckduckgo.com/html/?q=%s",
        "google" to "https://www.google.com/search?q=%s",
        "bing" to "https://www.bing.com/search?q=%s",
        "brave" to "https://search.brave.com/search?q=%s",
    )

/** An engine a person added. [id] is stable, so renaming or re-addressing it keeps it selected. */
internal data class CustomEngine(val id: String, val name: String, val template: String)

internal const val MAX_CUSTOM_ENGINES = 8
internal const val MAX_ENGINE_NAME = 40
private const val MAX_TEMPLATE = 2000
private const val CUSTOM_PREFIX = "custom:"
private const val SAMPLE_QUERY = "test"

/** The reasons the search-address fields give, word for word from browserUrl.ts. */
internal object EngineErrors {
    const val NAME_EMPTY = "Give the search engine a name."
    val NAME_LONG = "Use $MAX_ENGINE_NAME letters or fewer."
    const val ADDRESS_EMPTY = "Enter the search address."
    const val NO_PLACEHOLDER = "Add %s where the search words go, like https://example.com/search?q=%s"
    const val NOT_HTTPS = "The address must start with https://"
    const val INVALID = "That is not a web address that works. Check it and try again."
    const val TOO_LONG = "That address is too long."
}

/** A checked value: the cleaned text, or the plain-English reason it was refused. */
internal sealed interface Checked<out T> {
    data class Ok<T>(val value: T) : Checked<T>

    data class Failed(val error: String) : Checked<Nothing>
}

/**
 * Checks a search address: https, holds `%s`, and with a sample query filled in it is a web
 * address with a real host that does not hold `%s` itself.
 */
internal fun validateSearchTemplate(text: String): Checked<String> {
    val t = text.trim()
    if (t.isEmpty()) return Checked.Failed(EngineErrors.ADDRESS_EMPTY)
    if (t.length > MAX_TEMPLATE) return Checked.Failed(EngineErrors.TOO_LONG)
    if (!t.contains("%s")) return Checked.Failed(EngineErrors.NO_PLACEHOLDER)
    if (!t.startsWith("https://", ignoreCase = true)) return Checked.Failed(EngineErrors.NOT_HTTPS)
    val sample = t.split("%s").joinToString(SAMPLE_QUERY)
    val host = hostOf(sample)
    val hostPart = Regex("^https://([^/?#]*)", RegexOption.IGNORE_CASE).find(t)?.groupValues?.get(1) ?: ""
    if (t.any { it.isWhitespace() } || !isHttpsUrl(sample) || host.isEmpty() || hostPart.contains("%s") ||
        !Regex("^[a-z0-9.-]+$", RegexOption.IGNORE_CASE).matches(host.replace(Regex("^\\[.*]$"), "x"))
    ) {
        return Checked.Failed(EngineErrors.INVALID)
    }
    return Checked.Ok(t)
}

/** A name for the list: trimmed, not empty, not long. */
internal fun validateEngineName(text: String): Checked<String> {
    val n = text.trim().replace(Regex("\\s+"), " ")
    if (n.isEmpty()) return Checked.Failed(EngineErrors.NAME_EMPTY)
    if (n.length > MAX_ENGINE_NAME) return Checked.Failed(EngineErrors.NAME_LONG)
    return Checked.Ok(n)
}

/** The selection id for a saved engine. */
internal fun customEngineId(id: String): String = "$CUSTOM_PREFIX$id"

/**
 * The saved list as read from storage: entries that are not `{ id, name, template }`, have a bad
 * address or repeat an id are dropped, and only the first eight are kept.
 */
internal fun normalizeCustomEngines(value: Any?): List<CustomEngine> {
    val list = value as? List<*> ?: return emptyList()
    val out = mutableListOf<CustomEngine>()
    val seen = mutableSetOf<String>()
    for (entry in list) {
        if (out.size >= MAX_CUSTOM_ENGINES) break
        val row = entry as? Map<*, *> ?: continue
        val id = row["id"] as? String ?: continue
        val name = row["name"] as? String ?: continue
        val template = row["template"] as? String ?: continue
        if (!Regex("^[A-Za-z0-9_-]{1,32}$").matches(id) || id in seen) continue
        val n = validateEngineName(name)
        val t = validateSearchTemplate(template)
        if (n !is Checked.Ok || t !is Checked.Ok) continue
        seen += id
        out += CustomEngine(id, n.value, t.value)
    }
    return out
}

/** True when [id] names a preset or an engine in [customs]. */
internal fun isKnownEngine(id: Any?, customs: List<CustomEngine>): Boolean {
    if (id !is String) return false
    if (id in SEARCH_ENGINES) return true
    return id.startsWith(CUSTOM_PREFIX) && customs.any { it.id == id.removePrefix(CUSTOM_PREFIX) }
}

/** The engine a selection means. A removed or broken selection is DuckDuckGo. */
internal fun resolveEngine(id: String?, customs: List<CustomEngine> = emptyList()): CustomEngine {
    if (id != null && id in SEARCH_ENGINES) {
        return CustomEngine(id, id, SEARCH_TEMPLATES.getValue(id))
    }
    if (id != null && id.startsWith(CUSTOM_PREFIX)) {
        customs.firstOrNull { it.id == id.removePrefix(CUSTOM_PREFIX) }?.let { return it }
    }
    return CustomEngine("duckduckgo", "duckduckgo", SEARCH_TEMPLATES.getValue("duckduckgo"))
}

/** The search address for [query]: every `%s` becomes the escaped words. */
internal fun searchUrlFor(template: String, query: String): String = template.split("%s").joinToString(encodeUriComponent(query))

/** What the address bar text means: nothing, an address to load, or a magnet to add as a torrent. */
internal sealed interface BrowserTarget {
    data object Empty : BrowserTarget

    data class Url(val url: String) : BrowserTarget

    data class Magnet(val uri: String) : BrowserTarget
}

private val HOST_LIKE =
    Regex(
        "^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}|\\d{1,3}(?:\\.\\d{1,3}){3})(?::\\d{1,5})?(?:[/?#]\\S*)?$",
        RegexOption.IGNORE_CASE,
    )
private val LOCAL_LIKE = Regex("^(?:localhost|\\d{1,3}(?:\\.\\d{1,3}){3})(?::|/|\\?|#|$)", RegexOption.IGNORE_CASE)

/**
 * What the user typed in the address bar. A web link loads as is, a magnet link goes to Add
 * torrent, a bare host gets a scheme, and anything else becomes a search on the chosen engine.
 * Only http and https load. Other schemes (javascript:, file:, intent:) turn into a search.
 *
 * [httpsFirst] is "Use https when possible": a bare host gets `http://` so the view can try
 * https first and fall back, except when the host has a port, which keeps `https://`.
 */
internal fun toBrowserUrl(
    text: String,
    engine: String = "duckduckgo",
    customs: List<CustomEngine> = emptyList(),
    httpsFirst: Boolean = false,
): BrowserTarget {
    val t = text.trim()
    if (t.isEmpty()) return BrowserTarget.Empty
    if (t.startsWith("magnet:", ignoreCase = true)) return BrowserTarget.Magnet(t)
    if (Regex("^https?://[^\\s/?#]+\\S*$", RegexOption.IGNORE_CASE).matches(t)) return BrowserTarget.Url(t)
    if (!t.any { it.isWhitespace() } && HOST_LIKE.matches(t)) {
        // A port other than the default is never tried as https first, so such an address keeps `https://`.
        val tryFirst = httpsFirst && !Regex("^[^/?#]*:\\d").containsMatchIn(t)
        val scheme = if (LOCAL_LIKE.containsMatchIn(t) || tryFirst) "http" else "https"
        return BrowserTarget.Url("$scheme://$t")
    }
    return BrowserTarget.Url(searchUrlFor(resolveEngine(engine, customs).template, t))
}

/** The host of an http(s) link without a port or credentials, lower case, or "" when there is none. */
internal fun hostOf(url: String?): String {
    val m = Regex("^https?://(?:[^/?#@]*@)?(\\[[^\\]]+]|[^/?#:]+)", RegexOption.IGNORE_CASE).find((url ?: "").trim())
    return m?.groupValues?.get(1)?.lowercase() ?: ""
}

/** True for an https link with a host: the only kind a block list address may be. */
internal fun isHttpsUrl(text: String): Boolean {
    val t = text.trim()
    return Regex("^https://[^\\s/?#]+\\S*$", RegexOption.IGNORE_CASE).matches(t) && hostOf(t).isNotEmpty()
}

/** `www.` dropped, so one choice covers the site and its www form. */
internal fun siteKey(host: String): String = host.lowercase().removePrefix("www.")

/** True when [host] is one of [allowed] or a subdomain of one. */
internal fun isAllowedHost(allowed: Collection<String>, host: String): Boolean {
    val h = siteKey(host)
    if (h.isEmpty()) return false
    return allowed.any { a -> h == a || h.endsWith(".$a") }
}

/** Adds or removes the site of [host] from the allow list. Returns a new list. */
internal fun toggleAllowedHost(allowed: List<String>, host: String): List<String> {
    val key = siteKey(host)
    if (key.isEmpty()) return allowed.toList()
    if (isAllowedHost(allowed, key)) return allowed.filter { !(key == it || key.endsWith(".$it")) }
    return allowed + key
}

/** At most one notice per [gapMs]. Returns whether to show now. */
internal fun noticeAllowed(lastAt: Long, now: Long, gapMs: Long = 5000L): Boolean = lastAt <= 0L || now - lastAt >= gapMs

/**
 * Host of an address, or the input itself when it already is a host: lower case, no port, and
 * (unless [keepWww]) no `www.`. Port of `hostFrom` in utils/browser/popups.ts.
 */
internal fun hostFrom(input: String?, keepWww: Boolean = false): String {
    var s = (input ?: "").trim()
    Regex("^[a-z][a-z0-9+.-]*://([^/?#]*)", RegexOption.IGNORE_CASE).find(s)?.let { s = it.groupValues[1] }
    val at = s.lastIndexOf('@')
    if (at >= 0) s = s.substring(at + 1)
    if (s.startsWith("[")) {
        val end = s.indexOf(']')
        s = if (end >= 0) s.substring(1, end) else s.substring(1)
    } else if (s.indexOf(':') == s.lastIndexOf(':')) {
        s = s.replace(Regex(":\\d*$"), "")
    }
    s = s.lowercase().removeSuffix(".")
    return if (keepWww) s else s.removePrefix("www.")
}

/**
 * The site key of a redirect's source: the registrable part, or one more label for a hosting
 * provider whose customers are separate sites. Port of `redirectSiteKey` in
 * utils/browser/siteRules.ts; the registrable part itself is RegistrableHost, the one Kotlin copy.
 */
internal fun redirectSiteKey(address: String): String {
    val host = hostFrom(address, keepWww = true)
    val base = RegistrableHost.of(host)
    if (base.isEmpty()) return base
    val site = RegistrableHost.siteOf(host)
    return if (site != base) site else base
}

/** The redirect block list after one site is blocked or unblocked. Port of `setRedirectBlock`. */
internal fun setRedirectBlock(sites: List<String>, key: String, blocked: Boolean): List<String> {
    if (key.isEmpty()) return sites
    return if (blocked) (sites + key).distinct() else sites.filter { it != key }
}

/**
 * JavaScript's `encodeURIComponent`: the unreserved marks stay, everything else is its UTF-8
 * bytes as %XX. Written out because java.net.URLEncoder escapes a space as `+` and leaves other
 * characters alone, so it is not the same string.
 */
internal fun encodeUriComponent(text: String): String {
    val keep = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
    val out = StringBuilder()
    var i = 0
    while (i < text.length) {
        val ch = text[i]
        val code: Int
        if (ch.isHighSurrogate() && i + 1 < text.length && text[i + 1].isLowSurrogate()) {
            // A pair is one code point, so it becomes its 4-byte UTF-8 form, not two 3-byte halves.
            code = 0x10000 + ((ch.code - 0xD800) shl 10) + (text[i + 1].code - 0xDC00)
            i += 2
        } else {
            code = ch.code
            i += 1
        }
        if (code < 0x80 && code.toChar() in keep) {
            out.append(code.toChar())
            continue
        }
        val bytes =
            when {
                code < 0x80 -> byteArrayOf(code.toByte())
                code < 0x800 ->
                    byteArrayOf(
                        (0xC0 or (code shr 6)).toByte(),
                        (0x80 or (code and 0x3F)).toByte(),
                    )
                code < 0x10000 ->
                    byteArrayOf(
                        (0xE0 or (code shr 12)).toByte(),
                        (0x80 or ((code shr 6) and 0x3F)).toByte(),
                        (0x80 or (code and 0x3F)).toByte(),
                    )
                else ->
                    byteArrayOf(
                        (0xF0 or (code shr 18)).toByte(),
                        (0x80 or ((code shr 12) and 0x3F)).toByte(),
                        (0x80 or ((code shr 6) and 0x3F)).toByte(),
                        (0x80 or (code and 0x3F)).toByte(),
                    )
            }
        for (b in bytes) out.append('%').append(HEX[(b.toInt() shr 4) and 0xF]).append(HEX[b.toInt() and 0xF])
    }
    return out.toString()
}

private const val HEX = "0123456789ABCDEF"
