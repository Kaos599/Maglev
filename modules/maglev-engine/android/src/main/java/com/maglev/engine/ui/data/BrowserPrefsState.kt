package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The browser preferences the Compose browser reads, from the one saved payload
 * `maglev.browser.prefs.v1` that utils/prefs/browser.ts writes. The defaults and the tolerant
 * fallbacks are that file's; a field this screen does not use is left in the payload untouched.
 *
 * UI only: the engine never sees these values. The native view gets what it needs through the
 * host's governance call, exactly as the React Native screen passes its prefs as props.
 */
internal data class BrowserUiPrefs(
    val adBlock: Boolean = true,
    /** Allowed sites: blocking is off on these (and their subdomains) without `www.`. */
    val allowAdsHosts: List<String> = emptyList(),
    val desktopMode: Boolean = false,
    /** What to do with pop-ups and redirects the user didn't tap for: ask, block or allow. */
    val popupPolicy: String = POPUP_ASK,
    val popupAllowHosts: List<String> = emptyList(),
    val popupBlockHosts: List<String> = emptyList(),
    /** Sites blocked from sending automatic redirects, matched by [redirectSiteKey]. */
    val redirectBlockHosts: List<String> = emptyList(),
    /** Private browsing: no history, tabs in memory only, cookies wiped when the browser is left. */
    val privateBrowsing: Boolean = false,
    val searchEngine: String = "duckduckgo",
    val customEngines: List<CustomEngine> = emptyList(),
    /** Try the https address of an http page first. */
    val httpsFirst: Boolean = true,
    /** A new tab opened by a tab in a group joins that group. */
    val openLinksInGroup: Boolean = false,
)

internal const val BROWSER_PREFS_KEY = "maglev.browser.prefs.v1"

internal const val POPUP_ASK = "ask"
internal const val POPUP_BLOCK = "block"
internal const val POPUP_ALLOW = "allow"

internal val POPUP_POLICIES: List<String> = listOf(POPUP_ASK, POPUP_BLOCK, POPUP_ALLOW)

private fun strings(value: Any?): List<String> =
    (value as? List<*>)?.filterIsInstance<String>()?.map { it.trim() }?.filter { it.isNotEmpty() } ?: emptyList()

/** The form a site is kept in, step for step as normalizeSiteHost: no leading dots, then one www./m. */
internal fun normalizeSiteHost(input: String): String {
    var h = hostFrom(input)
    h = h.trimStart('.')
    h = h.replaceFirst(Regex("^(www|m)\\."), "")
    return h.trimStart('.')
}

private fun normalizeSiteList(value: Any?): List<String> = strings(value).map(::normalizeSiteHost).filter { it.isNotEmpty() }.distinct()

/** Tolerant parse of the one payload: unknown or missing fields fall back to the defaults. */
internal fun browserPrefsOf(raw: Map<String, Any?>): BrowserUiPrefs {
    if (raw["ok"] == false) return BrowserUiPrefs()
    val customEngines = normalizeCustomEngines(raw["customEngines"])
    val policy = raw["popupPolicy"] as? String
    return BrowserUiPrefs(
        adBlock = raw["adBlock"] != false,
        // Allowed sites saved before 1.4 are the same list, matched the same way: lower case, no normalisation.
        allowAdsHosts = strings(raw["allowAdsHosts"]).map { it.lowercase() }.distinct(),
        desktopMode = raw["desktopMode"] == true,
        popupPolicy = if (policy in POPUP_POLICIES) policy!! else POPUP_ASK,
        popupAllowHosts = normalizeSiteList(raw["popupAllowHosts"]),
        popupBlockHosts = normalizeSiteList(raw["popupBlockHosts"]),
        redirectBlockHosts = strings(raw["redirectBlockHosts"]).map(::redirectSiteKey).filter { it.isNotEmpty() }.distinct(),
        privateBrowsing = raw["privateBrowsing"] == true,
        searchEngine = (raw["searchEngine"] as? String)?.takeIf { isKnownEngine(it, customEngines) } ?: "duckduckgo",
        customEngines = customEngines,
        httpsFirst = raw["httpsFirst"] != false,
        openLinksInGroup = raw["openLinksInGroup"] == true,
    )
}

/** The payload body, or an empty one when it is unreadable. */
internal fun browserPrefsBody(raw: String?): Map<String, Any?> {
    if (raw.isNullOrBlank()) return emptyMap()
    val parsed = Json.parseObject(raw)
    return if (parsed["ok"] == false) emptyMap() else parsed
}

/**
 * The stored payload with [prefs] written into it. It is a read-modify-write of the one payload:
 * every field this model does not know (the filter lists, the video choices, the text size) and
 * the payload's shape stay exactly as they were, so the Compose browser never drops a setting
 * the React Native store still owns.
 */
internal fun browserPrefsJson(raw: String?, prefs: BrowserUiPrefs): String {
    val body = LinkedHashMap(browserPrefsBody(raw))
    body["adBlock"] = prefs.adBlock
    body["allowAdsHosts"] = prefs.allowAdsHosts
    body["desktopMode"] = prefs.desktopMode
    body["popupPolicy"] = prefs.popupPolicy
    body["popupAllowHosts"] = prefs.popupAllowHosts
    body["popupBlockHosts"] = prefs.popupBlockHosts
    body["redirectBlockHosts"] = prefs.redirectBlockHosts
    body["privateBrowsing"] = prefs.privateBrowsing
    body["searchEngine"] = prefs.searchEngine
    body["customEngines"] = prefs.customEngines.map { linkedMapOf("id" to it.id, "name" to it.name, "template" to it.template) }
    body["httpsFirst"] = prefs.httpsFirst
    body["openLinksInGroup"] = prefs.openLinksInGroup
    return Json.toJson(body)
}

/**
 * The saved browser prefs, read once and kept as a flow. A read that fails gives the defaults for
 * this session; a write that fails keeps the new value in memory, as the React Native store does.
 */
internal class BrowserPrefsStore(
    private val read: () -> String?,
    private val write: (String) -> Unit,
) {
    private val _prefs = MutableStateFlow(load())
    val prefs: StateFlow<BrowserUiPrefs> = _prefs.asStateFlow()

    private fun load(): BrowserUiPrefs =
        try {
            browserPrefsOf(browserPrefsBody(read()))
        } catch (_: Exception) {
            BrowserUiPrefs()
        }

    /** Re-reads the payload: the React Native screens may have changed it. */
    fun reload() {
        _prefs.value = load()
    }

    fun update(transform: (BrowserUiPrefs) -> BrowserUiPrefs): BrowserUiPrefs {
        val current = _prefs.value
        val next = transform(current)
        if (next == current) return current
        _prefs.value = next
        try {
            write(browserPrefsJson(read(), next))
        } catch (_: Exception) {
            // Kept in memory only.
        }
        return next
    }

    companion object {
        fun open(context: Context): BrowserPrefsStore {
            val app = context.applicationContext
            return BrowserPrefsStore({ KvStore.get(app, BROWSER_PREFS_KEY) }, { value -> KvStore.set(app, BROWSER_PREFS_KEY, value) })
        }
    }
}
