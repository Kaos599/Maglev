package com.maglev.engine.ui.screens.browser

/**
 * Every word the Compose Browse screen shows, copied from the React Native sources in the same
 * order and grouping: constants/copy.ts (addressCopy, browserTabs, pageMenuCopy, siteSheetCopy,
 * findCopy, loadErrorCopy, blockedPageCopy, banners, empty, noWebView),
 * constants/bookmarkCopy.ts and constants/browserSettingsCopy.ts.
 *
 * A string is added here only when the screen shows it, and the parity check
 * (scripts/test-compose-browser.js) reads it back against the RN source, so a reworded string
 * fails there rather than drifting.
 */

/** addressCopy + the address bar's own labels (app/browser.tsx). */
internal object AddressCopy {
    const val back = "Back"
    const val clear = "Clear"
    const val placeholder = "Search or type an address"
    const val fieldLabel = "Address"
    const val more = "More"

    /** The idle label is the address itself: TalkBack reads no value on a button. */
    fun idleLabel(address: String): String = if (address.isNotEmpty()) "Address, $address" else "Address, search or type an address"

    const val idleHint = "Double tap to type an address"
}

/** browserTabs (constants/copy.ts), the fields this screen shows. */
internal object BrowserTabsCopy {
    fun tabButtonLabel(count: Number): String = "Tabs, $count open"

    /** Above 99 the button shows a face instead of a number. */
    const val tabButtonMany = ":D"

    object Switcher {
        const val title = "Tabs"
        const val newTab = "New tab"
        const val closeAll = "Close all tabs"
        const val blankTitle = "New tab"

        fun closeTabLabel(title: String): String = "Close $title"
    }

    object ThisPage {
        const val clearSiteTitle = "Clear this site's data?"
        fun clearSiteBody(host: String): String = "You'll be signed out of $host."
        const val clearSiteAction = "Clear"
        const val cancel = "Cancel"
    }
}

/** historyCopy, only what the chrome and the menu read. */
internal object HistoryCopy {
    const val menuTitlePage = "This page"
    const val menuTitleBlank = "Browser"
    const val menuRow = "History"
    const val privateIndicator = "Private browsing is on"
}

/** bookmarkCopy (constants/bookmarkCopy.ts), the start page and the menu. */
internal object BookmarkCopy {
    const val section = "Bookmarks"
    const val sectionLabel = "Bookmarks"
    const val frequent = "Frequent sites"
    const val frequentLabel = "Frequent sites"
    const val recent = "Recent"
    const val recentLabel = "Recent pages"
    const val seeAll = "See all"
    const val menuRow = "Bookmarks"
    const val savedIndicator = "Bookmarked"
    val empty = EmptyCopy("No bookmarks yet", "Open a page, then choose Bookmark from the page menu.")

    /** Bookmarks switched off in Settings: say so, rather than asking for a bookmark the page will not show. */
    val allHidden = EmptyCopy("Start page is empty", "Turn a section back on under Start page in Browser settings.")
}

/** One empty state: what is empty, and how to fill it. */
internal data class EmptyCopy(val title: String, val body: String)

/** empty (constants/copy.ts), the browser entry this screen shows, and its Reload. */
internal object EmptyBrowserCopy {
    val crashed = EmptyCopy("This page stopped working", "Reload to try it again.")
    const val reload = "Reload"
}

/** banners.browser (constants/copy.ts). */
internal object BannersCopy {
    val sslRefused = EmptyCopy("Couldn't open this page securely", "The site's certificate isn't trusted, so Maglev stopped.")
    val localRefused = EmptyCopy("Blocked a device on your network", "Pages can't send you there. Type the address yourself if you trust it.")
}

/** noWebView (constants/copy.ts). */
internal object NoWebViewCopy {
    const val title = "The browser can't open"
    const val body =
        "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then come back. If the browser still doesn't open, close Maglev from your recent apps and open it again. Downloads, torrents and video links still work."
    const val openSettings = "Open app settings"
    const val back = "Back"
    const val restartBody =
        "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then restart Maglev so the browser can use it. Downloads, torrents and video links still work."
    const val restartBusyBody =
        "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings. Then Maglev has to restart, and it can only do that while nothing is downloading or seeding. Pause your downloads, then come back here."
    const val restart = "Restart Maglev"
    const val restartFailed = "Maglev couldn't restart. Close it from your recent apps and open it again."
}

/** pageMenuCopy (constants/copy.ts). */
internal object PageMenuCopy {
    const val back = "Back"
    const val forward = "Forward"
    const val reload = "Reload"
    const val stop = "Stop"
    const val bookmark = "Bookmark"
    const val share = "Share"
    const val desktopSite = "Desktop site"
    const val siteSettings = "Site settings"
    const val browserSettings = "Browser settings"
    const val closeBrowser = "Close browser"
    const val adsBlocked = "Blocking on"
    const val adsAllowed = "Blocking off"
    const val reloadWithout = "Reload without blocking"
    const val reloadWithoutLine = "For when this page looks broken."
    const val reloadWith = "Reload with blocking"
    const val reloadWithLine = "Blocking is off for this visit."
    const val visitOff = "Blocking is off for this visit"
    const val visitOn = "Turn it back on"

    fun popupsSummary(mode: String): String = "Pop-ups: $mode"

    fun blockedHere(n: Number): String = "$n blocked here"
}

/** siteSheetCopy (constants/copy.ts) and the site rules copy it reads. */
internal object SiteSheetCopy {
    const val title = "Site settings"
    const val secure = "Secure connection"
    const val notSecure = "Not secure"
    const val adsSection = "Ads and trackers"
    const val adsToggle = "Blocking on this site"
    const val adsOff = "Off. Ads and trackers load here."
    const val popupsSection = "Pop-ups and redirects"

    fun blockedOnPage(n: Number): String = "$n blocked on this page"

    const val allow = "Allow"
    const val block = "Block"
    const val allowHint = "Pop-ups from this site open in a new tab."
    const val blockHint = "Pop-ups from this site never open."
    const val useDefault = "Use browser default"
    const val useDefaultHint = "Uses the pop-up choice in Browser settings."
    const val redirectToggle = "Block automatic redirects"
    const val redirectHint = "Stops this site from moving you to another site by itself."
    const val redirectBlocked = "Redirect blocked"
    const val clear = "Clear data for this site"
    const val padlockLabel = "Site settings"
}

/** findCopy (constants/copy.ts). */
internal object FindCopy {
    const val menuRow = "Find in page"
    const val placeholder = "Find in page"
    const val noMatches = "No matches"

    fun count(n: Number, total: Number): String = "$n/$total"

    fun matchLabel(n: Number, total: Number): String = "Match $n of $total"

    const val previous = "Previous match"
    const val next = "Next match"
    const val close = "Close find"
}

/** loadErrorCopy (constants/copy.ts). */
internal object LoadErrorCopy {
    private val kinds =
        mapOf(
            "notFound" to EmptyCopy("Can't find this site", "Check the address for typos, then try again."),
            "redirectNotFound" to EmptyCopy("Can't find where this link goes", "The site sent you to an address that does not exist."),
            "offline" to EmptyCopy("No connection", "Check your Wi-Fi or mobile data, then try again."),
            "timeout" to EmptyCopy("This site took too long", "It may be down or slow. Try again in a moment."),
            "refused" to EmptyCopy("Can't connect to this site", "The site didn't accept the connection. It may be down."),
            "other" to EmptyCopy("Couldn't open this page", "Something stopped it from loading. Try again."),
        )

    /** The copy for a kind; an unknown kind reads as other. */
    fun of(kind: String): EmptyCopy = kinds[kind] ?: kinds.getValue("other")

    const val tryAgain = "Try again"
    const val goBack = "Go back"
}

/** blockedPageCopy (constants/copy.ts) and the page's choices. */
internal object BlockedPageCopy {
    const val siteTitle = "Maglev stopped this site"
    const val linkTitle = "Maglev stopped this link"

    fun trackerBody(host: String, list: String): String = "This link goes through $host, which is on $list, a list of sites that track you."

    fun scamBody(host: String, list: String): String = "$host is on $list, a list of sites known for scams and malware."

    fun adBody(host: String, list: String): String = "$host is on $list, a list of ad and tracker addresses."

    fun unknownBody(host: String): String = "$host is on one of your filter lists."

    const val openOnce = "If you know it's safe, you can open it this once."
    const val goBack = "Go back"
    const val openAnyway = "Open anyway"
    const val couldntStartTitle = "Blocking couldn't start"
    const val couldntStartBody = "Maglev couldn't get ad blocking ready, so it didn't open this page without it."
    const val tryAgain = "Try again"
}

/** The files button over the page and its one-line note (app/browser.tsx, utils/browser/hardening.ts). */
internal object FilesCopy {
    fun button(count: Number): String = "Files · $count"

    fun buttonLabel(count: Number): String = "Files, $count found"

    fun hint(count: Number): String {
        val noun = if (count.toInt() == 1) "file" else "files"
        return "Maglev found $count $noun on this page"
    }
}
