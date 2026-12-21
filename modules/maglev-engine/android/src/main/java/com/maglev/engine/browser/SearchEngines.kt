package com.maglev.engine.browser

/**
 * The search engine rules of utils/browserUrl.ts the Browser settings hub reads: the name a
 * selection shows, and the normalisation that decides whether a saved custom engine is still
 * valid. Ported 1:1; the error strings of the add/edit sheet are not needed here.
 */

/** An engine the user added. `id` is stable so renaming or re-addressing it keeps it selected. */
internal data class CustomEngine(val id: String, val name: String, val template: String)

/** utils/browserUrl.ts SEARCH_ENGINES with the names constants/browserSettingsCopy.ts shows. */
internal val SEARCH_ENGINE_NAMES: Map<String, String> =
    linkedMapOf("duckduckgo" to "DuckDuckGo", "google" to "Google", "bing" to "Bing", "brave" to "Brave")

internal const val MAX_CUSTOM_ENGINES = 8
internal const val MAX_ENGINE_NAME = 40
private const val MAX_ENGINE_TEMPLATE = 2000
private const val CUSTOM_PREFIX = "custom:"

/** The name shown for the selected engine: a preset's, or the saved name of a custom one. */
internal fun engineName(id: String, customs: List<CustomEngine>): String {
    val custom = customs.firstOrNull { CUSTOM_PREFIX + it.id == id }
    if (custom != null) return custom.name
    return SEARCH_ENGINE_NAMES[id] ?: SEARCH_ENGINE_NAMES.getValue("duckduckgo")
}

/** A name for the list: trimmed, single spaces, not empty, not long. Null when it can't be used. */
internal fun validateEngineName(text: String): String? {
    val n = text.trim().replace(Regex("\\s+"), " ")
    return if (n.isEmpty() || n.length > MAX_ENGINE_NAME) null else n
}

private val hostPattern = Regex("^https?://(?:[^/?#@]*@)?(\\[[^\\]]+\\]|[^/?#:]+)", RegexOption.IGNORE_CASE)

private fun hostOf(url: String): String = hostPattern.find(url.trim())?.groupValues?.get(1)?.lowercase() ?: ""

/** browserUrl.ts isHttpsUrl: an https link with a host. */
private fun isHttpsUrl(text: String): Boolean {
    val t = text.trim()
    return Regex("^https://[^\\s/?#]+\\S*$", RegexOption.IGNORE_CASE).containsMatchIn(t) && hostOf(t).isNotEmpty()
}

/**
 * Checks a search address: https, holding `%s`, and a real host once a sample query is filled in.
 * Returns the trimmed address, or null. Port of validateSearchTemplate.
 */
internal fun validateSearchTemplate(text: String): String? {
    val t = text.trim()
    if (t.isEmpty() || t.length > MAX_ENGINE_TEMPLATE) return null
    if (!t.contains("%s")) return null
    if (!Regex("^https://", RegexOption.IGNORE_CASE).containsMatchIn(t)) return null
    val sample = t.replace("%s", "test")
    val host = hostOf(sample)
    val hostPart = Regex("^https://([^/?#]*)", RegexOption.IGNORE_CASE).find(t)?.groupValues?.get(1) ?: ""
    if (Regex("\\s").containsMatchIn(t) || !isHttpsUrl(sample) || host.isEmpty() || hostPart.contains("%s")) return null
    if (!Regex("^[a-z0-9.-]+$", RegexOption.IGNORE_CASE).matches(host.replace(Regex("^\\[.*\\]$"), "x"))) return null
    return t
}

private val customIdPattern = Regex("^[A-Za-z0-9_-]{1,32}$")

/**
 * The saved list as read from storage: entries that are not `{ id, name, template }`, have a bad
 * address or repeat an id are dropped, and only the first eight are kept. Port of normalizeCustomEngines.
 */
internal fun normalizeCustomEngines(value: Any?): List<CustomEngine> {
    val rows = value as? List<*> ?: return emptyList()
    val out = ArrayList<CustomEngine>()
    val seen = HashSet<String>()
    for (row in rows) {
        if (out.size >= MAX_CUSTOM_ENGINES) break
        val e = row as? Map<*, *> ?: continue
        val id = e["id"] as? String ?: continue
        if (!customIdPattern.matches(id) || id in seen) continue
        val name = e["name"] as? String ?: continue
        val template = e["template"] as? String ?: continue
        val n = validateEngineName(name) ?: continue
        val t = validateSearchTemplate(template) ?: continue
        seen += id
        out += CustomEngine(id, n, t)
    }
    return out
}

/** True when [id] names a preset or an engine in [customs]. Port of isKnownEngine. */
internal fun isKnownEngine(id: Any?, customs: List<CustomEngine>): Boolean {
    if (id !is String) return false
    if (SEARCH_ENGINE_NAMES.containsKey(id)) return true
    return id.startsWith(CUSTOM_PREFIX) && customs.any { it.id == id.removePrefix(CUSTOM_PREFIX) }
}
