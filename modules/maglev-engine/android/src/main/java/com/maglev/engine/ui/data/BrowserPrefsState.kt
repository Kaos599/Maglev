package com.maglev.engine.ui.data

import com.maglev.engine.browser.CustomEngine
import com.maglev.engine.browser.isKnownEngine
import com.maglev.engine.browser.normalizeCustomEngines

/**
 * The browser prefs the Settings › Browser hub shows, read from the same
 * `maglev.browser.prefs.v1` payload the React Native hook normalizes
 * (utils/prefs/browser.ts `normalizeBrowserPrefs`). Only the fields this screen's summaries
 * read are kept; every default is the one the hook gives a missing field.
 */
internal data class BrowserPrefsData(
    val adBlock: Boolean = true,
    val searchEngine: String = "duckduckgo",
    val customEngines: List<CustomEngine> = emptyList(),
    val browserTextZoom: Int = TEXT_ZOOM_DEFAULT,
    val darkPages: Boolean = true,
    val showFrequentSites: Boolean = true,
    val showBookmarksOnStart: Boolean = true,
    val privateBrowsing: Boolean = false,
    val saveHistory: Boolean = true,
    val popupPolicy: String = "ask",
    val hideSmallFiles: Boolean = true,
    val httpsFirst: Boolean = true,
)

/** utils/prefs/browser.ts TEXT_ZOOM_MIN / MAX / DEFAULT. */
internal const val TEXT_ZOOM_MIN = 50

internal const val TEXT_ZOOM_MAX = 200

internal const val TEXT_ZOOM_DEFAULT = 100

/** Every pop-up policy the browser knows; anything else reads as Ask. */
internal val POPUP_POLICIES: Set<String> = setOf("ask", "block", "allow")

/**
 * Not a number: 100. Otherwise clamped to 50..200 and rounded to the nearest 5. Port of
 * normalizeTextZoom: the Settings chips include 115 and 175, so a step of 5 keeps them exact.
 */
internal fun normalizeTextZoom(value: Any?): Int {
    val n = value as? Number ?: return TEXT_ZOOM_DEFAULT
    val d = n.toDouble()
    if (!d.isFinite()) return TEXT_ZOOM_DEFAULT
    return (Math.round(minOf(TEXT_ZOOM_MAX.toDouble(), maxOf(TEXT_ZOOM_MIN.toDouble(), d)) / 5.0) * 5).toInt()
}

/**
 * The saved browser prefs, normalized with the same tolerant rules as the React Native hook:
 * `!== false` switches default to on, only a known search engine is kept, and an unknown pop-up
 * policy reads as Ask. An unreadable payload is every default.
 */
internal fun browserPrefsOf(raw: String?): BrowserPrefsData {
    val o = prefsObject(raw) ?: return BrowserPrefsData()
    val customs = normalizeCustomEngines(o["customEngines"])
    val savedEngine = (o["searchEngine"] as? String)?.takeIf { isKnownEngine(it, customs) } ?: "duckduckgo"
    val policy = (o["popupPolicy"] as? String)?.takeIf { it in POPUP_POLICIES } ?: "ask"
    return BrowserPrefsData(
        adBlock = o["adBlock"] != false,
        searchEngine = savedEngine,
        customEngines = customs,
        browserTextZoom = normalizeTextZoom(o["browserTextZoom"]),
        darkPages = o["darkPages"] != false,
        showFrequentSites = o["showFrequentSites"] != false,
        showBookmarksOnStart = o["showBookmarksOnStart"] != false,
        privateBrowsing = o["privateBrowsing"] == true,
        saveHistory = o["saveHistory"] != false,
        popupPolicy = policy,
        hideSmallFiles = o["hideSmallFiles"] != false,
        httpsFirst = o["httpsFirst"] != false,
    )
}
