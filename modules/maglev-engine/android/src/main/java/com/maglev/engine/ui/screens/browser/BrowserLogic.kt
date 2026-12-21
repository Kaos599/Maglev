package com.maglev.engine.ui.screens.browser

import com.maglev.engine.ui.data.BrowserBlockedPage
import com.maglev.engine.ui.data.BrowserLoadError
import com.maglev.engine.ui.data.BrowserPrefs
import com.maglev.engine.ui.data.BrowserStartData
import com.maglev.engine.ui.data.BrowserTab
import com.maglev.engine.ui.data.BrowserTabData
import com.maglev.engine.ui.data.FoundFile
import com.maglev.engine.ui.data.isBlank
import com.maglev.engine.ui.data.SearchEngineEntry
import com.maglev.engine.ui.data.StartBookmark
import com.maglev.engine.ui.data.StartFrequent
import com.maglev.engine.ui.data.StartRecent
import com.maglev.engine.ui.data.browserHost
import com.maglev.engine.ui.data.searchTemplate

/**
 * The pure decisions of the Browse screen: what the address bar says, which page state covers
 * the page, which rows the page menu has, and what the start page lists. No Compose import, so
 * BrowserLogicTest runs it directly; the screen only draws what comes back.
 */

// ---------------------------------------------------------------------------------------------
// The address bar
// ---------------------------------------------------------------------------------------------

/** What the typed address means (utils/browserUrl.ts BrowserTarget). */
internal sealed interface BrowserTarget {
    data object Empty : BrowserTarget

    data class Url(val url: String) : BrowserTarget

    data class Magnet(val uri: String) : BrowserTarget
}

// A bare host: localhost, a dotted name, an IPv4 address, with an optional port and path.
private val HOST_LIKE = Regex("^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}|\\d{1,3}(?:\\.\\d{1,3}){3})(?::\\d{1,5})?(?:[/?#]\\S*)?$", RegexOption.IGNORE_CASE)
private val LOCAL_LIKE = Regex("^(?:localhost|\\d{1,3}(?:\\.\\d{1,3}){3})(?::|/|\\?|#|$)", RegexOption.IGNORE_CASE)

/** encodeURIComponent: the TS browserUrl.ts uses it, and URLEncoder differs on +, !, ', ( and ~. */
internal fun encodeUriComponent(text: String): String =
    java.net.URLEncoder.encode(text, "UTF-8")
        // URLEncoder writes a space as + and escapes five marks encodeURIComponent keeps.
        .replace("+", "%20")
        .replace("%21", "!")
        .replace("%27", "'")
        .replace("%28", "(")
        .replace("%29", ")")
        .replace("%7E", "~")

/** The search address for a query: every %s becomes the escaped words. */
internal fun searchUrlFor(template: String, query: String): String = template.split("%s").joinToString(encodeUriComponent(query))

/**
 * What the address bar's text opens: a web link as is, a magnet to Add torrent, a bare host
 * with a scheme, anything else a search. Port of toBrowserUrl.
 */
internal fun browserTarget(text: String, engine: String, customs: List<SearchEngineEntry> = emptyList(), httpsFirst: Boolean = false): BrowserTarget {
    val t = text.trim()
    if (t.isEmpty()) return BrowserTarget.Empty
    if (Regex("^magnet:", RegexOption.IGNORE_CASE).containsMatchIn(t)) return BrowserTarget.Magnet(t)
    if (Regex("^https?://[^\\s/?#]+\\S*$", RegexOption.IGNORE_CASE).matches(t)) return BrowserTarget.Url(t)
    if (!t.any { it.isWhitespace() } && HOST_LIKE.matches(t)) {
        // A port other than the default is never tried as https first, so it keeps its https://.
        val tryFirst = httpsFirst && !Regex("^[^/?#]*:\\d").containsMatchIn(t)
        val scheme = if (LOCAL_LIKE.containsMatchIn(t) || tryFirst) "http" else "https"
        return BrowserTarget.Url("$scheme://$t")
    }
    return BrowserTarget.Url(searchUrlFor(searchTemplate(engine, customs), t))
}

/** The idle bar's text: the host of the page or tab, or '' for the placeholder (browser.tsx idleText). */
internal fun idleAddressText(pageUrl: String, tabUrl: String): String {
    val url = pageUrl.ifEmpty { tabUrl }
    return if (url.isNotEmpty()) browserHost(url) else ""
}

/** The tab button's number: above 99 a face (browserTabs.tabButtonMany). */
internal fun tabCountText(count: Int): String = if (count > 99) BrowserTabsCopy.tabButtonMany else count.toString()

/** The padlock's icon: a shield with no page, a warning on an insecure page, a lock on a secure one. */
internal fun padlockIcon(hasUrl: Boolean, secure: Boolean): String = if (!hasUrl) "shield" else if (secure) "lock" else "warning"

/** True when the padlock warns: an insecure http page (the theme's warning colour). */
internal fun padlockWarns(hasUrl: Boolean, secure: Boolean): Boolean = hasUrl && !secure

/**
 * What the padlock says: "Site settings", then secure or not, then a blocked redirect. The
 * visible label is the blocked-redirect line, the one thing the icon cannot show.
 */
internal fun padlockLabel(hasUrl: Boolean, secure: Boolean, hasBlockedRedirect: Boolean): String =
    listOfNotNull(
        SiteSheetCopy.padlockLabel,
        if (hasUrl) (if (secure) SiteSheetCopy.secure else SiteSheetCopy.notSecure) else null,
        if (hasBlockedRedirect) SiteSheetCopy.redirectBlocked else null,
    ).joinToString(", ")

// ---------------------------------------------------------------------------------------------
// The page and its states
// ---------------------------------------------------------------------------------------------

/** The page host the bar and site sheet act on: the page's, else the tab's. */
internal fun pageHostOf(pageUrl: String, tabUrl: String): String = browserHost(pageUrl.ifEmpty { tabUrl })

/** The tab's name in the switcher (TabSwitcher `titleOf`): its title, else the host, else New tab. */
internal fun tabTitle(tab: BrowserTab): String =
    tab.title.ifBlank {
        if (isBlank(tab)) BrowserTabsCopy.Switcher.blankTitle else browserHost(tab.url).ifBlank { tab.url }
    }

/** The progress bar's fill, 0–1; a page with no progress is indeterminate. */
internal fun progressFraction(progress: Int): Float = (progress.coerceIn(0, 100)) / 100f

internal fun progressIndeterminate(progress: Int): Boolean = progress <= 0

/** What covers the page, in the RN order: blocked page, load error, then the rest. */
internal enum class PageCover { NONE, BLOCKED, LOAD_ERROR }

internal fun pageCover(data: BrowserTabData, hasPage: Boolean): PageCover =
    when {
        !hasPage -> PageCover.NONE
        data.blockedPage != null -> PageCover.BLOCKED
        data.loadError != null -> PageCover.LOAD_ERROR
        else -> PageCover.NONE
    }

/** The load error shown, or null while a blocked page is over it (browser.tsx `loadError`). */
internal fun shownLoadError(data: BrowserTabData): BrowserLoadError? = if (data.blockedPage != null) null else data.loadError

/** A refused load's banner: certificate or local network; anything else has no banner. */
internal fun refusedBanner(refused: String?): EmptyCopy? =
    when (refused) {
        "ssl" -> BannersCopy.sslRefused
        "local" -> BannersCopy.localRefused
        else -> null
    }

/** The blocked page's one-sentence body (BlockedPage.tsx). */
internal fun blockedPageBody(page: BrowserBlockedPage, listName: String?): String {
    val host = browserHost(page.url).ifEmpty { page.url }
    if (listName == null) return BlockedPageCopy.unknownBody(host)
    val tracker = page.list in setOf("easyprivacy", "ubo-privacy")
    val scam = page.list == "ubo-badware"
    return when {
        tracker -> BlockedPageCopy.trackerBody(host, listName)
        scam -> BlockedPageCopy.scamBody(host, listName)
        else -> BlockedPageCopy.adBody(host, listName)
    }
}

/** The blocked page's title: a tracker link is a link, a scammed site is a site. */
internal fun blockedPageTitle(page: BrowserBlockedPage): String =
    if (page.list in setOf("easyprivacy", "ubo-privacy")) BlockedPageCopy.linkTitle else BlockedPageCopy.siteTitle

// ---------------------------------------------------------------------------------------------
// The page menu
// ---------------------------------------------------------------------------------------------

/** One row of the page menu. [key] names the action; [toggle] is set for a switch row. */
internal data class BrowserMenuRow(
    val key: String,
    val icon: String,
    val title: String,
    val subtitle: String? = null,
    val enabled: Boolean = true,
    val active: Boolean = false,
    val toggle: Boolean? = null,
)

/** What the menu reads from the screen. */
internal data class BrowserMenuInput(
    val hasPage: Boolean = false,
    val isWebPage: Boolean = false,
    val loading: Boolean = false,
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
    val savedHere: Boolean = false,
    val desktop: Boolean = false,
    val pageHost: String = "",
    val adBlock: Boolean = true,
    val adsAllowedHere: Boolean = false,
    val visitExempt: Boolean = false,
    val popupMode: String = "ask",
    val blockedHere: Int = 0,
    val inTab: Boolean = false,
)

/** The five icon actions, in the RN order: back, bookmark, reload/stop, share, forward. */
internal fun browserMenuActions(input: BrowserMenuInput): List<BrowserMenuRow> =
    listOf(
        BrowserMenuRow("back", "back", PageMenuCopy.back, enabled = input.canGoBack),
        BrowserMenuRow("bookmark", "bookmark", PageMenuCopy.bookmark, enabled = input.isWebPage, active = input.savedHere),
        BrowserMenuRow("reload", if (input.loading) "stop" else "retry", if (input.loading) PageMenuCopy.stop else PageMenuCopy.reload, enabled = input.hasPage),
        BrowserMenuRow("share", "share", PageMenuCopy.share, enabled = input.isWebPage),
        BrowserMenuRow("forward", "forward", PageMenuCopy.forward, enabled = input.canGoForward),
    )

/**
 * The rows under the actions, in the RN order: find, desktop, reload without blocking, site
 * settings (with its live summary), then Bookmarks, History, Browser settings and, when the
 * browser is not inside the tab bar, Close browser.
 */
internal fun browserMenuRows(input: BrowserMenuInput): List<BrowserMenuRow> =
    buildList {
        if (input.hasPage) {
            add(BrowserMenuRow("find", "search", FindCopy.menuRow))
            add(BrowserMenuRow("desktop", "interface", PageMenuCopy.desktopSite, toggle = input.desktop))
            if (input.pageHost.isNotEmpty() && input.isWebPage && input.adBlock && !input.adsAllowedHere) {
                add(
                    BrowserMenuRow(
                        "visitExempt",
                        "shield",
                        if (input.visitExempt) PageMenuCopy.reloadWith else PageMenuCopy.reloadWithout,
                        subtitle = if (input.visitExempt) PageMenuCopy.reloadWithLine else PageMenuCopy.reloadWithoutLine,
                    ),
                )
            }
            if (input.pageHost.isNotEmpty()) {
                add(BrowserMenuRow("site", "lock", PageMenuCopy.siteSettings, subtitle = siteSummary(input)))
            }
        }
        add(BrowserMenuRow("bookmarks", "bookmark", BookmarkCopy.menuRow))
        add(BrowserMenuRow("history", "clock", HistoryCopy.menuRow))
        add(BrowserMenuRow("settings", "settings", PageMenuCopy.browserSettings))
        if (!input.inTab) add(BrowserMenuRow("closeBrowser", "close", PageMenuCopy.closeBrowser))
    }

/** What a pop-up does here: the site's own choice, or the browser's policy when the site has none. */
internal fun effectivePopupMode(siteMode: String, policy: String): String = if (siteMode == "ask") policy else siteMode

/** "Blocking on · Pop-ups: Ask · 3 blocked here": the site row's live summary (browser.tsx). */
internal fun siteSummary(input: BrowserMenuInput): String =
    listOfNotNull(
        if (input.adBlock) (if (input.adsAllowedHere || input.visitExempt) PageMenuCopy.adsAllowed else PageMenuCopy.adsBlocked) else null,
        PageMenuCopy.popupsSummary(
            when (input.popupMode) {
                "allow" -> "Allow"
                "block" -> "Block"
                else -> "Ask"
            },
        ),
        if (input.blockedHere > 0) PageMenuCopy.blockedHere(input.blockedHere) else null,
    ).joinToString(" · ")

/** The menu's title: the page's name or the browser's (historyCopy.menuTitlePage/Blank). */
internal fun browserMenuTitle(hasPage: Boolean): String = if (hasPage) HistoryCopy.menuTitlePage else HistoryCopy.menuTitleBlank

// ---------------------------------------------------------------------------------------------
// Find in page
// ---------------------------------------------------------------------------------------------

/** Typing runs the search this long after the last key (FindBar.tsx FIND_DEBOUNCE_MS). */
internal const val FIND_DEBOUNCE_MS = 150L

/** The match the find bar reports: the active index (0-based) and how many there are. */
internal data class FindResult(val active: Int, val total: Int, val done: Boolean = false)

/** The short count ("2/5"), or '' while there is no query, no answer, or no match still searching. */
internal fun findCountText(query: String, result: FindResult?): String {
    if (query.isEmpty() || result == null) return ""
    if (result.total > 0) return FindCopy.count(result.active + 1, result.total)
    return if (result.done) FindCopy.noMatches else ""
}

/** What a screen reader hears for the count: the match sentence when there are matches. */
internal fun findCountLabel(query: String, result: FindResult?): String {
    val text = findCountText(query, result)
    return if (result != null && result.total > 0) FindCopy.matchLabel(result.active + 1, result.total) else text
}

// ---------------------------------------------------------------------------------------------
// The start page
// ---------------------------------------------------------------------------------------------

/** The start page's sections after the prefs: what shows, what is empty. */
internal data class StartSections(
    val showBookmarks: Boolean,
    val bookmarks: List<StartBookmark>,
    val frequent: List<StartFrequent>,
    val recent: List<StartRecent>,
    /** Nothing at all is listed: one empty block instead of the sections. */
    val nothing: Boolean,
    /** The empty block's copy: no bookmarks yet, or every section hidden. */
    val empty: EmptyCopy,
)

internal const val START_RECENT_LIMIT = 6
internal const val START_FREQUENT_LIMIT = 8
internal const val START_BOOKMARK_LIMIT = 8

/** Port of StartPage.tsx's section selection. */
internal fun startSections(data: BrowserStartData, prefs: BrowserPrefs): StartSections {
    val readHistory = prefs.saveHistory && !prefs.privateBrowsing
    val recent = if (readHistory) data.recent.take(START_RECENT_LIMIT) else emptyList()
    val frequent =
        when {
            prefs.privateBrowsing -> emptyList()
            !prefs.showFrequentSites -> emptyList()
            else -> data.frequent.take(START_FREQUENT_LIMIT)
        }
    val showBookmarks = prefs.showBookmarksOnStart
    val nothing = (!showBookmarks || data.bookmarks.isEmpty()) && frequent.isEmpty() && recent.isEmpty()
    return StartSections(
        showBookmarks = showBookmarks,
        bookmarks = data.bookmarks,
        frequent = frequent,
        recent = recent,
        nothing = nothing,
        // Bookmarks switched off in Settings: say so, rather than asking for a bookmark the page will not show.
        empty = if (showBookmarks) BookmarkCopy.empty else BookmarkCopy.allHidden,
    )
}

/** The first letter or digit of a host, upper case; '?' when there is none (StartPage.tsx siteInitial). */
internal fun siteInitial(host: String): String {
    val h = host.replaceFirst(Regex("^www\\.", RegexOption.IGNORE_CASE), "")
    return (h.firstOrNull { it.isLetterOrDigit() } ?: '?').uppercase()
}

/** An address without its scheme and trailing slash, as a row shows it. */
internal fun shownAddress(url: String): String = url.replaceFirst(Regex("^https?://", RegexOption.IGNORE_CASE), "").removeSuffix("/")

/**
 * The key a bookmark is known by (utils/browser/bookmarks.ts normalizeUrl): scheme and host in
 * lower case, a bare "/" path dropped, the query kept, the fragment gone. '' for anything that
 * is not an http(s) address with a host.
 */
internal fun normalizeBookmarkUrl(url: String): String {
    val t = (url ?: "").trim()
    val m = Regex("^(https?)://([^/?#]+)([^?#]*)(\\?[^#]*)?", RegexOption.IGNORE_CASE).find(t) ?: return ""
    if (browserHost(t).isEmpty()) return ""
    val path = if (m.groupValues[3] == "/") "" else m.groupValues[3]
    return "${m.groupValues[1].lowercase()}://${m.groupValues[2].lowercase()}$path${m.groupValues[4]}"
}

/** Whether a bookmarked page is this one, by the same key the bookmark store uses. */
internal fun isBookmarked(urls: List<String>, url: String): Boolean {
    val key = normalizeBookmarkUrl(url)
    return key.isNotEmpty() && urls.any { normalizeBookmarkUrl(it) == key }
}

// ---------------------------------------------------------------------------------------------
// No WebView
// ---------------------------------------------------------------------------------------------

/** The no-WebView screen's body and actions for the restart state (`ready`, `busy`, `none`) and a failed restart. */
internal data class NoWebViewView(
    val body: String,
    /** Restart is the main action (a WebView part broke for this process). */
    val canRestart: Boolean,
    /** The system settings page is the main action instead. */
    val settingsPrimary: Boolean,
    val showBack: Boolean,
)

internal fun noWebViewView(restart: String, failed: Boolean, canGoBack: Boolean): NoWebViewView {
    val ready = restart == "ready"
    return NoWebViewView(
        body = when {
            ready -> if (failed) NoWebViewCopy.restartFailed else NoWebViewCopy.restartBody
            restart == "busy" -> NoWebViewCopy.restartBusyBody
            else -> NoWebViewCopy.body
        },
        canRestart = ready && !failed,
        settingsPrimary = !(ready && !failed),
        showBack = !(ready && !failed) && canGoBack,
    )
}

// ---------------------------------------------------------------------------------------------
// The found files
// ---------------------------------------------------------------------------------------------

/** What the Files list shows by default: found files minus the dismissed ones (foundDismiss.visibleFound). */
internal fun visibleFound(found: List<FoundFile>, dismissed: Set<String>): List<FoundFile> = found.filter { it.id !in dismissed }

/** How long the one-line found note stays (hardening.ts FOUND_HINT_MS). */
internal const val FOUND_HINT_MS = 6000L

/** Video and audio under 1 MB and images under 50 KB are hidden by "Hide small files". */
private const val SMALL_MEDIA_BYTES = 1024L * 1024L
private const val SMALL_IMAGE_BYTES = 50L * 1024L

/**
 * Splits out files too small to be what the person wants (foundFilter.ts splitSmall). Only the
 * item's own size is known in this slice; a size the rows looked up later and the "this is a web
 * page" answer are not ported with them.
 */
internal fun splitSmall(items: List<FoundFile>): Pair<List<FoundFile>, List<FoundFile>> {
    val shown = mutableListOf<FoundFile>()
    val hidden = mutableListOf<FoundFile>()
    for (item in items) {
        val size = item.size
        val known = size != null && size > 0
        val limit = if (item.kind == "image") SMALL_IMAGE_BYTES else if (item.kind == "video" || item.kind == "audio") SMALL_MEDIA_BYTES else 0L
        if (item.stream == null && known && size!! < limit) hidden += item else shown += item
    }
    return shown to hidden
}

/** What the Files button counts, the list's default (listedFound with the sizes it has). */
internal fun listedCount(items: List<FoundFile>, hideSmall: Boolean): Int = if (hideSmall) splitSmall(items).first.size else items.size

/** The hint is due once per page: files found, the tray not opened, not shown yet, and the page done loading. */
internal fun foundHintDue(count: Int, hint: String, trayOpen: Boolean, loading: Boolean): Boolean =
    count > 0 && hint == "idle" && !trayOpen && !loading

/** The hint is on screen: this tab showed it and the tray has not opened since. */
internal fun foundHintShown(hint: String, count: Int, trayOpen: Boolean): Boolean = hint == "shown" && count > 0 && !trayOpen
