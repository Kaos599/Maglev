package com.maglev.engine.browser

/**
 * Site-specific browser user script matching and wrapping (issue #593).
 * Pure Kotlin (no Android framework types) so unit tests run directly.
 * Mirrors `utils/browser/userScripts.ts`.
 */
data class UserScriptEntry(val id: String, val sites: List<String>, val code: String)

object UserScriptRules {
    const val MAX_CODE_CHARS = 64 * 1024
    const val MAX_SITES = 20

    private val SCHEME_RE = Regex("^([a-z][a-z0-9+.-]*)://", RegexOption.IGNORE_CASE)
    private val COLON_SCHEME_RE = Regex("^[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE)
    private val PORT_ONLY_RE = Regex("^\\d{1,5}(?:[/?#].*)?$")
    private val PORT_NUM_RE = Regex("^\\d{1,5}$")
    private val DOMAIN_RE = Regex("^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
    private val IPV4_RE = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$")
    private val IPV6_RE = Regex("^[a-f\\d:]*:[a-f\\d:]*:[a-f\\d:.]*$", RegexOption.IGNORE_CASE)
    private val HTTP_URL_RE = Regex("^(https?)://([^/?#]+)", RegexOption.IGNORE_CASE)

    private fun isValidHost(host: String): Boolean {
        if (host.isEmpty() || host.length > 253) return false
        if (host == "localhost") return true
        val v4 = IPV4_RE.matchEntire(host)
        if (v4 != null) {
            return (1..4).all { (v4.groupValues[it].toIntOrNull() ?: 999) <= 255 }
        }
        if (IPV6_RE.matches(host)) return true
        return DOMAIN_RE.matches(host)
    }

    /**
     * Normalizes a site pattern or web URL to a lowercase host without leading `www.` or `*.`.
     * Rejects wildcards (`*`), non-web schemes, bare TLDs, and malformed hosts with `""`.
     */
    fun normalizeSite(raw: String?): String {
        var s = raw?.trim() ?: return ""
        if (s.isEmpty() || s == "*") return ""
        if (s.startsWith("*.")) {
            s = s.substring(2).trim()
            if (s.isEmpty()) return ""
        }
        val schemeMatch = SCHEME_RE.find(s)
        if (schemeMatch != null) {
            val scheme = schemeMatch.groupValues[1].lowercase()
            if (scheme != "http" && scheme != "https") return ""
            s = s.substring(schemeMatch.range.last + 1)
        } else if (COLON_SCHEME_RE.containsMatchIn(s) && !IPV6_RE.matches(s) && !s.startsWith("[")) {
            val colon = s.indexOf(':')
            val after = s.substring(colon + 1)
            if (!PORT_ONLY_RE.matches(after)) return ""
        }
        val authority = s.substringBefore('/').substringBefore('?').substringBefore('#')
        val at = authority.lastIndexOf('@')
        var host = if (at >= 0) authority.substring(at + 1) else authority
        if (host.startsWith("[")) {
            val end = host.indexOf(']')
            if (end < 0) return ""
            val rest = host.substring(end + 1)
            if (rest.isNotEmpty() && !(rest.startsWith(":") && PORT_NUM_RE.matches(rest.substring(1)))) return ""
            host = host.substring(1, end)
        } else {
            val firstColon = host.indexOf(':')
            if (firstColon >= 0 && firstColon == host.lastIndexOf(':')) {
                val port = host.substring(firstColon + 1)
                if (!PORT_NUM_RE.matches(port)) return ""
                host = host.substring(0, firstColon)
            }
        }
        host = host.lowercase().trimEnd('.')
        if (host.startsWith("www.")) host = host.substring(4)
        return if (isValidHost(host)) host else ""
    }

    /** Extracts the normalized host from an http(s) URL, or `""` for non-web or invalid URLs. */
    fun pageHost(url: String?): String {
        val t = url?.trim() ?: return ""
        val m = HTTP_URL_RE.find(t) ?: return ""
        return normalizeSite("${m.groupValues[1].lowercase()}://${m.groupValues[2]}")
    }

    /** True when [url] is an http(s) page whose host matches at least one site in [sites] on a label boundary. */
    fun matches(url: String?, sites: List<String>): Boolean {
        val host = pageHost(url)
        if (host.isEmpty()) return false
        for (raw in sites) {
            val site = normalizeSite(raw)
            if (site.isNotEmpty() && (host == site || host.endsWith(".$site"))) return true
        }
        return false
    }

    /** Returns every script in [scripts] that applies to [url]. */
    fun matching(url: String?, scripts: List<UserScriptEntry>): List<UserScriptEntry> {
        if (scripts.isEmpty() || pageHost(url).isEmpty()) return emptyList()
        return scripts.filter { matches(url, it.sites) }
    }

    /** Wraps user code in an IIFE so scripts stay isolated from each other and trailing comments cannot break syntax. */
    fun wrap(code: String): String = "(function(){\n$code\n})();"

    /** Parses the `userScripts` prop passed from React Native. Drops malformed or empty entries. */
    fun parseProp(raw: List<Map<String, Any?>>): List<UserScriptEntry> {
        val out = ArrayList<UserScriptEntry>()
        for (entry in raw) {
            val id = (entry["id"] as? String)?.trim().orEmpty()
            val code = entry["code"] as? String ?: continue
            if (id.isEmpty() || code.isBlank() || code.length > MAX_CODE_CHARS) continue
            val rawSites = entry["sites"] as? List<*> ?: continue
            val sites = rawSites.mapNotNull { normalizeSite(it as? String) }
                .distinct()
                .take(MAX_SITES)
            if (sites.isEmpty()) continue
            out.add(UserScriptEntry(id, sites, code))
        }
        return out
    }
}
