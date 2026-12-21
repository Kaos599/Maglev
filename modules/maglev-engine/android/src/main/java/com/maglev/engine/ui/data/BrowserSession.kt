package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The browser tabs and the per-tab data the Compose Browse screen draws, as pure state.
 *
 * The shapes follow utils/browser/tabs.ts and utils/browser/tabData.ts, cut down to the fields
 * this screen's first slice shows. Nothing here persists: while the React Native browser still
 * owns the saved tab set (`tabStore`), the Compose session is the one in-memory owner of its own
 * route and is seeded from it by the host; the port of the tab store is a later task.
 */

/** At most this many tabs, as in utils/browser/tabs.ts MAX_TABS. */
internal const val BROWSER_MAX_TABS = 50

internal data class BrowserTab(
    val id: String,
    val url: String = "",
    val title: String = "",
    val opener: String? = null,
    val group: String? = null,
    /** Opened while private browsing was on; fixed when the tab opens. */
    val private: Boolean = false,
)

internal data class BrowserTabsState(val tabs: List<BrowserTab>, val activeId: String)

/** The tab on screen, or null when the active id names none (a tab closed meanwhile). */
internal fun activeTab(state: BrowserTabsState?): BrowserTab? = state?.tabs?.firstOrNull { it.id == state.activeId }

/** A tab with no address yet: it shows the start page. */
internal fun isBlank(tab: BrowserTab?): Boolean = tab == null || tab.url.isBlank()

/** The tabs a swipe moves among: the active tab's group, else the ungrouped tabs (swipeStrip). */
internal fun swipeStrip(state: BrowserTabsState): List<BrowserTab> {
    val group = activeTab(state)?.group
    return if (group != null) state.tabs.filter { it.group == group } else state.tabs.filter { it.group == null }
}

/** The host of an http(s) address, lower case, no port (utils/browserUrl.ts hostOf). */
internal fun browserHost(url: String?): String {
    val m = Regex("^https?://(?:[^/?#@]*@)?(\\[[^\\]]+\\]|[^/?#:]+)", RegexOption.IGNORE_CASE).find((url ?: "").trim())
    return m?.groupValues?.get(1)?.lowercase() ?: ""
}

/** `www.` dropped, so one choice covers a site and its www form (browserUrl.ts siteKey). */
internal fun browserSiteKey(host: String?): String = (host ?: "").lowercase().removePrefix("www.")

/**
 * The key a redirect block is saved under (utils/browser/siteRules.ts redirectSiteKey): the
 * registrable part, except that a name under a shared hosting suffix is its own site. The same
 * rule Kotlin's RegistrableHost.siteOf already keeps.
 */
internal fun redirectSiteKey(address: String): String = com.maglev.engine.browser.RegistrableHost.siteOf(browserSiteHost(address))

/** The in-memory tab session: open, select, close, update. One owner per Compose browser route. */
internal class BrowserSession(
    initial: BrowserTabsState = BrowserTabsState(listOf(BrowserTab("tab-1")), "tab-1"),
    private val newId: () -> String = {
        "tab-${java.util.UUID.randomUUID().toString().take(8)}"
    },
) {
    private val _state = MutableStateFlow(initial)
    val state: StateFlow<BrowserTabsState> = _state.asStateFlow()

    /** Opens a tab (a blank one by default). Null at the 50-tab cap; the caller shows the cap notice. */
    fun open(url: String = "", private: Boolean = false, group: String? = null): BrowserTab? {
        val current = _state.value
        if (current.tabs.size >= BROWSER_MAX_TABS) return null
        val tab = BrowserTab(newId(), url = url, group = group, private = private)
        _state.value = BrowserTabsState(current.tabs + tab, tab.id)
        return tab
    }

    fun select(id: String) {
        val current = _state.value
        if (current.activeId == id || current.tabs.none { it.id == id }) return
        _state.value = current.copy(activeId = id)
    }

    /** Closes a tab and selects a neighbour; the last tab is never removed, it becomes blank. */
    fun close(id: String): BrowserTab? {
        val current = _state.value
        val index = current.tabs.indexOfFirst { it.id == id }
        if (index < 0) return null
        val closed = current.tabs[index]
        if (current.tabs.size == 1) {
            _state.value = current.copy(tabs = listOf(closed.copy(url = "", title = "")))
            return closed
        }
        val remaining = current.tabs.filterNot { it.id == id }
        val active = if (current.activeId == id) remaining[(index - 1).coerceAtLeast(0)].id else current.activeId
        _state.value = BrowserTabsState(remaining, active)
        return closed
    }

    /** Closes every tab but one, blank and active, like closeAll in utils/browser/tabs.ts. */
    fun closeAll() {
        val current = _state.value
        val tab = activeTab(current) ?: current.tabs.first()
        _state.value = BrowserTabsState(listOf(tab.copy(url = "", title = "")), tab.id)
    }

    fun update(id: String, url: String? = null, title: String? = null) {
        val current = _state.value
        val next =
            current.tabs.map {
                if (it.id != id) it else it.copy(url = url ?: it.url, title = title ?: it.title)
            }
        _state.value = current.copy(tabs = next)
    }
}

/** The page a tab's view last reported (utils/browser/tabData.ts `page`). */
internal data class BrowserPageState(
    val url: String = "",
    val title: String = "",
    val secure: Boolean = false,
    val loading: Boolean = false,
    /** 0–100, as the view reports it. */
    val progress: Int = 0,
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
    /** "Reload without blocking" for this visit only. */
    val visitExempt: Boolean = false,
    val userAgent: String = "",
)

/** One file the page offered (FoundItem, only the fields the tray button and hint count). */
internal data class FoundFile(
    val id: String,
    val url: String,
    val name: String,
    val kind: String = "file",
    val size: Long? = null,
    val pageUrl: String = "",
    val pageTitle: String = "",
    val stream: String? = null,
)

/** A redirect the site tried and a block list stopped, kept for the padlock and the site sheet. */
internal data class BlockedRedirect(val url: String, val sourceUrl: String, val canOpenOnce: Boolean = true)

/** A page that never loaded, with the copy kind the error page picks (loadErrorCopy). */
internal data class BrowserLoadError(val url: String, val kind: String = "other")

/** A page a filter list blocked as a whole (BlockedPage). */
internal data class BrowserBlockedPage(val url: String, val reason: String = "list", val list: String? = null)

/**
 * Everything the screen knows about one tab's page. The React Native screen keeps this per tab
 * in utils/browser/tabData.ts; here it is one immutable value the host updates.
 */
internal data class BrowserTabData(
    val page: BrowserPageState = BrowserPageState(),
    val found: List<FoundFile> = emptyList(),
    val dismissed: Set<String> = emptySet(),
    /** Ads and trackers blocked on this page. */
    val blocked: Int = 0,
    /** `ssl` or `local`: the load was refused, and the banner explains it. */
    val refused: String? = null,
    val crashed: Boolean = false,
    val loadError: BrowserLoadError? = null,
    /** Try again is running: the button shows its loading dots. */
    val loadRetrying: Boolean = false,
    val blockedPage: BrowserBlockedPage? = null,
    val blockedRedirects: List<BlockedRedirect> = emptyList(),
    /** `idle`, `shown` or `done`: the one-line found note, once per page (hardening.ts). */
    val hint: String = "idle",
)

/** A bookmark tile on the start page. */
internal data class StartBookmark(val id: String, val url: String, val title: String, val host: String)

/** A frequent site: the host and the address its tile opens. */
internal data class StartFrequent(val host: String, val url: String)

/** A recent page: what History listed. */
internal data class StartRecent(val url: String, val title: String, val host: String)

/**
 * What the start page lists. The host fills it from the saved stores; nothing here opens a
 * second one. Empty lists draw the empty state, as on a fresh install.
 */
internal data class BrowserStartData(
    val bookmarks: List<StartBookmark> = emptyList(),
    val frequent: List<StartFrequent> = emptyList(),
    val recent: List<StartRecent> = emptyList(),
)
