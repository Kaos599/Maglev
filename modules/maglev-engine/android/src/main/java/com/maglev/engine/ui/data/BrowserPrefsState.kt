package com.maglev.engine.ui.data

import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The browser prefs the Compose Browse screen reads, from the one payload
 * `maglev.browser.prefs.v1` keeps (utils/prefs/browser.ts). Only the fields this screen
 * touches are modelled; every other field stays in the payload untouched when one is written.
 *
 * The defaults and tolerant reads are the TypeScript ones: a missing boolean means "on" where
 * `x !== false` is used there, and an unknown pop-up policy reads as ask.
 */
internal data class BrowserPrefs(
    val adBlock: Boolean = true,
    val allowAdsHosts: List<String> = emptyList(),
    val desktopMode: Boolean = false,
    val hideSmallFiles: Boolean = true,
    val nameFilesAfterPage: Boolean = true,
    val searchEngine: String = "duckduckgo",
    val customEngines: List<SearchEngineEntry> = emptyList(),
    val saveHistory: Boolean = true,
    val suggestFromHistory: Boolean = true,
    val popupPolicy: String = "ask",
    val popupAllowHosts: List<String> = emptyList(),
    val popupBlockHosts: List<String> = emptyList(),
    val redirectBlockHosts: List<String> = emptyList(),
    val privateBrowsing: Boolean = false,
    val showFrequentSites: Boolean = true,
    val showBookmarksOnStart: Boolean = true,
)

/** One engine the person added (utils/browserUrl.ts CustomEngine); `id` is stable across renames. */
internal data class SearchEngineEntry(val id: String, val name: String, val template: String)

/** utils/browserUrl.ts SEARCH_TEMPLATES: the four engines that ship with Maglev. */
internal val SEARCH_TEMPLATES: Map<String, String> =
    mapOf(
        "duckduckgo" to "https://html.duckduckgo.com/html/?q=%s",
        "google" to "https://www.google.com/search?q=%s",
        "bing" to "https://www.bing.com/search?q=%s",
        "brave" to "https://search.brave.com/search?q=%s",
    )

/** Every pop-up policy the settings page offers; anything else reads as ask. */
internal val POPUP_POLICIES: Set<String> = setOf("ask", "block", "allow")

/** The template a saved engine id means: a preset, a saved custom engine, or DuckDuckGo. */
internal fun searchTemplate(id: String?, customs: List<SearchEngineEntry> = emptyList()): String {
    if (id != null && SEARCH_TEMPLATES.containsKey(id)) return SEARCH_TEMPLATES.getValue(id)
    if (id != null && id.startsWith("custom:")) {
        val custom = customs.firstOrNull { it.id == id.removePrefix("custom:") }
        if (custom != null) return custom.template
    }
    return SEARCH_TEMPLATES.getValue("duckduckgo")
}

/** Strings only, trimmed and non-empty (utils/prefs/browser.ts `strings`). */
private fun strings(value: Any?): List<String> =
    (value as? List<*>).orEmpty().mapNotNull { (it as? String)?.trim()?.takeIf { s -> s.isNotEmpty() } }

/**
 * The stored form of a site: lower case, no port, no credentials, no leading `www.` or `m.`.
 * Port of hostFrom + normalizeSiteHost in utils/browser/popups.ts.
 */
internal fun browserSiteHost(input: String?): String {
    var s = (input ?: "").trim()
    val scheme = Regex("^[a-z][a-z0-9+.-]*://", RegexOption.IGNORE_CASE).find(s)
    if (scheme != null) {
        s = s.substring(scheme.range.last + 1).substringBefore('/').substringBefore('?').substringBefore('#')
    }
    val at = s.lastIndexOf('@')
    if (at >= 0) s = s.substring(at + 1)
    if (s.startsWith("[")) {
        val end = s.indexOf(']')
        s = if (end >= 0) s.substring(1, end) else s.substring(1)
    } else if (s.indexOf(':') == s.lastIndexOf(':')) {
        s = Regex(":\\d*$").replace(s, "")
    }
    s = s.lowercase().removeSuffix(".")
    return s
}

/**
 * The form a site is stored in: lower case, no port, no leading dots, and one leading `www.` or
 * `m.` removed (normalizeSiteHost in utils/browser/popups.ts removes only one).
 */
internal fun savedSite(input: String?): String {
    var s = browserSiteHost(input).trimStart('.')
    s = if (s.startsWith("www.")) s.substring(4) else if (s.startsWith("m.")) s.substring(2) else s
    return s.trimStart('.')
}

/** A site list in saved form: junk dropped, no duplicates (utils/prefs/browser.ts normalizeSiteList). */
internal fun normalizeSiteList(value: Any?): List<String> = strings(value).map(::savedSite).filter { it.isNotEmpty() }.distinct()

/** Adds a site to a list in normalised form (utils/browser/popups.ts addSiteHost). */
internal fun addSiteHost(list: List<String>, input: String): List<String> {
    val host = savedSite(input)
    if (host.isEmpty()) return list
    return if (list.any { savedSite(it) == host }) list else list + host
}

/** Removes a site from a list, matching on the normalised form (removeSiteHost). */
internal fun removeSiteHost(list: List<String>, input: String): List<String> {
    val host = savedSite(input)
    return list.filter { savedSite(it) != host }
}

/** Suffix match on a label boundary, `www.`/`m.` ignored (hostAllowed). */
internal fun hostAllowed(host: String, allowHosts: List<String>): Boolean {
    val h = savedSite(host)
    if (h.isEmpty()) return false
    return allowHosts.any { raw ->
        val n = savedSite(raw)
        n.isNotEmpty() && (h == n || h.endsWith(".$n"))
    }
}

/** A saved custom engine, kept only when it is usable (normalizeCustomEngines keeps the first eight). */
private fun customEnginesOf(value: Any?): List<SearchEngineEntry> =
    (value as? List<*>).orEmpty().mapNotNull { item ->
        val map = item as? Map<*, *> ?: return@mapNotNull null
        val id = map["id"] as? String ?: return@mapNotNull null
        val name = map["name"] as? String ?: return@mapNotNull null
        val template = map["template"] as? String ?: return@mapNotNull null
        if (!Regex("^[A-Za-z0-9_-]{1,32}$").matches(id) || name.isBlank() || !template.startsWith("https://") || !template.contains("%s")) return@mapNotNull null
        SearchEngineEntry(id, name.trim(), template.trim())
    }.distinctBy { it.id }.take(8)

/** The raw payload as a map, or an empty body when nothing usable is saved. */
private fun prefsBody(raw: String?): Map<String, Any?> {
    if (raw.isNullOrBlank()) return emptyMap()
    val parsed = Json.parseObject(raw)
    return if (parsed["ok"] == false) emptyMap() else parsed
}

/** One saved pref with its TypeScript default (utils/prefs/browser.ts normalizeBrowserPrefs). */
internal fun browserPrefsOf(raw: String?): BrowserPrefs {
    val o = prefsBody(raw)
    val policy = o["popupPolicy"] as? String
    return BrowserPrefs(
        adBlock = o["adBlock"] != false,
        allowAdsHosts = normalizeSiteList(o["allowAdsHosts"]),
        desktopMode = o["desktopMode"] == true,
        hideSmallFiles = o["hideSmallFiles"] != false,
        nameFilesAfterPage = o["nameFilesAfterPage"] != false,
        searchEngine = (o["searchEngine"] as? String) ?: "duckduckgo",
        customEngines = customEnginesOf(o["customEngines"]),
        saveHistory = o["saveHistory"] != false,
        suggestFromHistory = o["suggestFromHistory"] != false,
        popupPolicy = if (policy in POPUP_POLICIES) policy!! else "ask",
        popupAllowHosts = normalizeSiteList(o["popupAllowHosts"]),
        popupBlockHosts = normalizeSiteList(o["popupBlockHosts"]),
        redirectBlockHosts = normalizeSiteList(o["redirectBlockHosts"]),
        privateBrowsing = o["privateBrowsing"] == true,
        showFrequentSites = o["showFrequentSites"] != false,
        showBookmarksOnStart = o["showBookmarksOnStart"] != false,
    )
}

/**
 * The payload with [patch] applied: a read-modify-write that keeps every field this file does
 * not know, like the settings store does. Null values remove nothing (they are written as
 * JSON null), so callers pass real values only.
 */
internal fun browserPrefsWith(raw: String?, patch: Map<String, Any?>): String {
    val body = LinkedHashMap(prefsBody(raw))
    for ((key, value) in patch) body[key] = value
    return Json.toJson(body)
}

/**
 * The one browser prefs holder for the Compose layer. It reads the same kv key the React
 * Native hook reads and writes one field at a time back into the same payload; it never keeps a
 * second schema. Like the settings store, a change made on the JS side is seen after [reload]
 * (the module calls it when the app comes back to the foreground).
 */
internal class BrowserPrefsStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit = { _, _ -> },
) {
    private val _prefs = MutableStateFlow(BrowserPrefs())
    val prefs: StateFlow<BrowserPrefs> = _prefs.asStateFlow()

    /** Re-reads the one payload. Never throws: an unreadable value keeps the defaults. */
    fun reload() {
        _prefs.value = browserPrefsOf(read(BROWSER_PREFS_KEY))
    }

    /** Writes one patch into the saved payload and publishes the result. */
    fun update(patch: Map<String, Any?>) {
        val raw = read(BROWSER_PREFS_KEY)
        val next = browserPrefsWith(raw, patch)
        try {
            write(BROWSER_PREFS_KEY, next)
        } catch (_: Exception) {
            // Kept in memory only, like the React Native hook.
        }
        _prefs.value = browserPrefsOf(next)
    }

    /** "Blocking on this site" off: the host joins Allowed sites (toggleAllowedHost). */
    fun setAdsAllowed(host: String, allowed: Boolean) {
        val current = _prefs.value
        val key = savedSite(host)
        if (key.isEmpty()) return
        val next =
            if (allowed) {
                if (hostAllowed(key, current.allowAdsHosts)) current.allowAdsHosts else current.allowAdsHosts + key
            } else {
                current.allowAdsHosts.filter { !(key == it || key.endsWith(".$it")) }
            }
        update(mapOf("allowAdsHosts" to next))
    }

    /** "Block automatic redirects" on this site (setRedirectBlock in utils/browser/siteRules.ts). */
    fun setRedirectBlocked(host: String, blocked: Boolean) {
        val key = redirectSiteKey(host)
        if (key.isEmpty()) return
        val current = _prefs.value.redirectBlockHosts
        update(mapOf("redirectBlockHosts" to (if (blocked) (current + key).distinct() else current.filter { it != key })))
    }

    /** The site's pop-up choice: a site is in at most one of the two lists. */
    fun setPopupSite(host: String, mode: String) {
        val current = _prefs.value
        val h = savedSite(host)
        if (h.isEmpty()) return
        val elsewhere = { list: List<String> -> list.filter { !hostAllowed(h, listOf(it)) } }
        update(
            mapOf(
                "popupAllowHosts" to if (mode == "allow") addSiteHost(elsewhere(current.popupAllowHosts), h) else elsewhere(current.popupAllowHosts),
                "popupBlockHosts" to if (mode == "block") addSiteHost(elsewhere(current.popupBlockHosts), h) else elsewhere(current.popupBlockHosts),
            ),
        )
    }
}
