package com.maglev.engine.ui.screens.browser

/**
 * Every string the Compose browser slice shows, ported 1:1 from app/browser.tsx and the shared
 * copies it reads: constants/copy.ts (addressCopy, findCopy, pageMenuCopy, siteSheetCopy,
 * browserTabs, banners.browser, empty.browser, historyCopy, notices.browser, RELINK,
 * blockedPageCopy, loadErrorCopy, noWebView), constants/bookmarkCopy.ts and
 * constants/browserSettingsCopy.ts.
 *
 * Field names are the TypeScript ones, so a check can compare each string with its source.
 * scripts/test-compose-browser.js checks each one against the TypeScript file.
 */

internal object AddressCopy {
    const val back = "Back"
    const val clear = "Clear"
}

internal object FindCopy {
    const val menuRow = "Find in page"
    const val placeholder = "Find in page"
    const val noMatches = "No matches"
    fun count(n: Any, total: Any): String = "$n/$total"
    fun matchLabel(n: Any, total: Any): String = "Match $n of $total"
    const val previous = "Previous match"
    const val next = "Next match"
    const val close = "Close find"
}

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

    /** "Reload without blocking": this visit only. */
    const val reloadWithout = "Reload without blocking"
    const val reloadWithoutLine = "For when this page looks broken."
    const val reloadWith = "Reload with blocking"
    const val reloadWithLine = "Blocking is off for this visit."

    /** The note at the bottom of an exempt page. */
    const val visitOff = "Blocking is off for this visit"
    const val visitOn = "Turn it back on"
    fun popupsSummary(mode: String): String = "Pop-ups: $mode"
    fun blockedHere(n: Any): String = "$n blocked here"
}

internal object SiteSheetCopy {
    const val title = "Site settings"
    const val secure = "Secure connection"
    const val notSecure = "Not secure"
    const val adsSection = "Ads and trackers"
    const val adsToggle = "Blocking on this site"
    const val adsOff = "Off. Ads and trackers load here."
    const val popupsSection = "Pop-ups and redirects"
    fun blockedOnPage(n: Any): String = "$n blocked on this page"
    const val ask = "Ask"
    const val allow = "Allow"
    const val block = "Block"
    const val askHint = "A card asks before a pop-up opens."
    const val allowHint = "Pop-ups from this site open in a new tab."
    const val blockHint = "Pop-ups from this site never open."
    const val redirectToggle = "Block automatic redirects"
    const val redirectHint = "Stops this site from moving you to another site by itself."
    const val redirectBlocked = "Redirect blocked"
    const val redirectChoices = "Blocked redirects"
    const val redirectUnavailable = "Opening again is unavailable"
    fun redirectFrom(host: Any): String = "From $host"
    const val redirectOpenOnce = "Open once"
    const val redirectApp = "Another app"
    const val clear = "Clear data for this site"
    const val padlockLabel = "Site settings"
}

internal object BrowserBanners {
    object browser {
        val sslRefused = "Couldn't open this page securely" to "The site's certificate isn't trusted, so Maglev stopped."
        val localRefused = "Blocked a device on your network" to "Pages can't send you there. Type the address yourself if you trust it."
    }
}

internal object BrowserEmpty {
    object browser {
        val start = "Nothing open yet" to "Type an address or search for something above."
        val crashed = "This page stopped working" to "Reload to try it again."
    }
}

internal object BrowserTabsCopy {
    fun tabButtonLabel(count: Any): String = "Tabs, $count open"

    /** Shown in the tab button above 99. */
    const val tabButtonMany = ":D"

    object switcher {
        const val title = "Tabs"
        const val newTab = "New tab"
        const val closeAll = "Close all tabs"
        fun closeTabLabel(title: Any): String = "Close $title"
        const val blankTitle = "New tab"
    }

    object thisPage {
        const val clearSiteTitle = "Clear this site's data?"
        fun clearSiteBody(host: Any): String = "You'll be signed out of $host."
        const val clearSiteAction = "Clear"
    }

    object popup {
        const val windowTitle = "This page wants to open a pop-up"
        const val redirectTitle = "This page wants to take you to another site"
        const val appTitle = "This link wants to open another app"
        fun moreBlocked(n: Any): String = "and $n more blocked"
    }
}

internal object HistoryCopy {
    const val menuTitlePage = "This page"
    const val menuTitleBlank = "Browser"
    const val menuRow = "History"
    const val privateIndicator = "Private browsing is on"
}

internal object BookmarkCopy {
    const val menuRow = "Bookmarks"
    const val savedIndicator = "Bookmarked"
}

internal object NoWebViewCopy {
    const val title = "The browser can't open"
    const val body = "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then come back. If the browser still doesn't open, close Maglev from your recent apps and open it again. Downloads, torrents and video links still work."
    const val openSettings = "Open app settings"
    const val back = "Back"
    const val restartBody = "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then restart Maglev so the browser can use it. Downloads, torrents and video links still work."
    const val restartBusyBody = "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings. Then Maglev has to restart, and it can only do that while nothing is downloading or seeding. Pause your downloads, then come back here."
    const val restart = "Restart Maglev"
    const val restartFailed = "Maglev couldn't restart. Close it from your recent apps and open it again."
}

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

internal object LoadErrorCopy {
    /** kind -> title to body, in the union's order; an unknown kind reads as `other`. */
    val kinds: Map<String, Pair<String, String>> =
        linkedMapOf(
            "notFound" to ("Can't find this site" to "Check the address for typos, then try again."),
            "redirectNotFound" to ("Can't find where this link goes" to "The site sent you to an address that does not exist."),
            "offline" to ("No connection" to "Check your Wi-Fi or mobile data, then try again."),
            "timeout" to ("This site took too long" to "It may be down or slow. Try again in a moment."),
            "refused" to ("Can't connect to this site" to "The site didn't accept the connection. It may be down."),
            "other" to ("Couldn't open this page" to "Something stopped it from loading. Try again."),
        )
    const val tryAgain = "Try again"
    const val goBack = "Go back"
}

internal object PopupCardCopy {
    const val block = "Block"
    const val allowOnce = "Allow once"
    const val alwaysAllowShort = "Always allow"
    fun alwaysAllow(host: String): String = "Always allow on $host"
}

/** Settings › Browser strings the site sheet shares (constants/browserSettingsCopy.ts). */
internal object BrowserSettingsCopy {
    object siteRules {
        const val useDefault = "Use browser default"
        const val useDefaultHint = "Uses the pop-up choice in Browser settings."
        const val allowRedirect = "Always allow"
        fun redirectScope(from: String, to: String): String = "From $from to $to"
    }
}

internal object RelinkCopy {
    const val waitingTitle = "Tap the file you want"
    fun waitingBody(name: String): String = "Maglev will use its link for $name."
}

internal object NoticesBrowser {
    const val popup = "Blocked a pop-up."
    const val scheme = "Blocked a link that opens another app."
    const val permission = "Blocked a request for your camera, mic or location."
    const val drm = "This video is protected. Maglev can't save it."
    const val blob = "This player streams in a way Maglev can't save."
    const val fileBusy = "Getting the file from the page."
    const val fileFailed = "Couldn't save this file from this page."
    const val fileTooBig = "This file is too big to save from a page."
    const val fileNoSpace = "There isn't enough space to save this file."
    const val linkCopied = "Link copied."
    const val linkCopyFailed = "Couldn't copy the link."
    fun adsAllowed(site: Any): String = "Blocking off on $site."
    fun adsBlocked(site: Any): String = "Blocking on for $site."
}
