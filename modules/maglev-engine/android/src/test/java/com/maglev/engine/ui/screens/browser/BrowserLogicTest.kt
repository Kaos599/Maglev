package com.maglev.engine.ui.screens.browser

import com.maglev.engine.ui.data.BrowserBlockedPage
import com.maglev.engine.ui.data.BrowserLoadError
import com.maglev.engine.ui.data.BrowserPrefs
import com.maglev.engine.ui.data.BrowserStartData
import com.maglev.engine.ui.data.BrowserTab
import com.maglev.engine.ui.data.BrowserTabData
import com.maglev.engine.ui.data.FoundFile
import com.maglev.engine.ui.data.SearchEngineEntry
import com.maglev.engine.ui.data.StartBookmark
import com.maglev.engine.ui.data.StartFrequent
import com.maglev.engine.ui.data.StartRecent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Browse screen's pure decisions: address parsing, the bar's labels, the page states, the
 * menu's rows and order, the start page's sections, find, and the found-files count. The same
 * cases are what the React Native screen does, read from app/browser.tsx and its parts.
 */
class BrowserLogicTest {
    // --- the address --------------------------------------------------------------------------

    @Test
    fun `an empty address opens nothing`() {
        assertEquals(BrowserTarget.Empty, browserTarget("   ", "duckduckgo"))
    }

    @Test
    fun `a magnet goes to Add torrent, a web link loads as is`() {
        assertEquals(BrowserTarget.Magnet("magnet:?xt=urn:btih:abc"), browserTarget("magnet:?xt=urn:btih:abc", "duckduckgo"))
        assertEquals(BrowserTarget.Url("https://example.com/a?b=1"), browserTarget("https://example.com/a?b=1", "duckduckgo"))
        assertEquals(BrowserTarget.Url("http://example.com"), browserTarget("http://example.com", "duckduckgo"))
    }

    @Test
    fun `a bare host gets https, a local one or https-first gets http`() {
        assertEquals(BrowserTarget.Url("https://example.com"), browserTarget("example.com", "duckduckgo"))
        assertEquals(BrowserTarget.Url("https://example.com:8080/x"), browserTarget("example.com:8080/x", "duckduckgo"))
        assertEquals(BrowserTarget.Url("http://localhost:3000"), browserTarget("localhost:3000", "duckduckgo"))
        assertEquals(BrowserTarget.Url("http://192.168.1.4"), browserTarget("192.168.1.4", "duckduckgo"))
        // Try https first: a bare host is http, and the view upgrades it. A port keeps https.
        assertEquals(BrowserTarget.Url("http://example.com"), browserTarget("example.com", "duckduckgo", httpsFirst = true))
        assertEquals(BrowserTarget.Url("https://example.com:8443"), browserTarget("example.com:8443", "duckduckgo", httpsFirst = true))
    }

    @Test
    fun `anything else is a search on the chosen engine`() {
        assertEquals(BrowserTarget.Url("https://html.duckduckgo.com/html/?q=hello%20world"), browserTarget("hello world", "duckduckgo"))
        assertEquals(BrowserTarget.Url("https://www.google.com/search?q=cats"), browserTarget("cats", "google"))
        val custom = listOf(SearchEngineEntry("mine", "Mine", "https://s.example/?q=%s"))
        assertEquals(BrowserTarget.Url("https://s.example/?q=a%26b"), browserTarget("a&b", "custom:mine", custom))
        // An unknown selection falls back to DuckDuckGo.
        assertEquals(BrowserTarget.Url("https://html.duckduckgo.com/html/?q=x"), browserTarget("x", "custom:gone", custom))
    }

    @Test
    fun `encodeURIComponent keeps the TS escapes`() {
        assertEquals("a%20b", encodeUriComponent("a b"))
        assertEquals("a%26b%3Dc", encodeUriComponent("a&b=c"))
        assertEquals("!'()~", encodeUriComponent("!'()~"))
        assertEquals("%C3%A9", encodeUriComponent("é"))
    }

    @Test
    fun `the idle bar shows the host, or nothing for the placeholder`() {
        assertEquals("example.com", idleAddressText("https://example.com/x", ""))
        assertEquals("example.com", idleAddressText("", "https://example.com/x"))
        assertEquals("", idleAddressText("", ""))
    }

    @Test
    fun `the tab count caps at 99 with a face`() {
        assertEquals("1", tabCountText(1))
        assertEquals("99", tabCountText(99))
        assertEquals(":D", tabCountText(100))
        assertEquals("Tabs, 3 open", BrowserTabsCopy.tabButtonLabel(3))
    }

    @Test
    fun `the padlock says what the page is, and warns when it is not secure`() {
        assertEquals("shield", padlockIcon(hasUrl = false, secure = false))
        assertEquals("lock", padlockIcon(hasUrl = true, secure = true))
        assertEquals("warning", padlockIcon(hasUrl = true, secure = false))
        assertFalse(padlockWarns(true, true))
        assertTrue(padlockWarns(true, false))
        assertFalse(padlockWarns(false, false))
        assertEquals("Site settings, Secure connection", padlockLabel(true, true, false))
        assertEquals("Site settings, Not secure, Redirect blocked", padlockLabel(true, false, true))
        assertEquals("Site settings", padlockLabel(false, false, false))
    }

    // --- the page states ----------------------------------------------------------------------

    @Test
    fun `the progress line is indeterminate until the page reports a number`() {
        assertEquals(0f, progressFraction(0))
        assertEquals(0.5f, progressFraction(50))
        assertEquals(1f, progressFraction(140))
        assertTrue(progressIndeterminate(0))
        assertFalse(progressIndeterminate(1))
    }

    @Test
    fun `the page cover is blocked first, then the load error`() {
        assertEquals(PageCover.NONE, pageCover(BrowserTabData(), hasPage = false))
        assertEquals(PageCover.NONE, pageCover(BrowserTabData(), hasPage = true))
        assertEquals(PageCover.LOAD_ERROR, pageCover(BrowserTabData(loadError = BrowserLoadError("https://x", "offline")), hasPage = true))
        assertEquals(
            PageCover.BLOCKED,
            pageCover(
                BrowserTabData(
                    loadError = BrowserLoadError("https://x", "offline"),
                    blockedPage = BrowserBlockedPage("https://x"),
                ),
                hasPage = true,
            ),
        )
        assertNull(shownLoadError(BrowserTabData(loadError = BrowserLoadError("https://x", "offline"), blockedPage = BrowserBlockedPage("https://x"))))
    }

    @Test
    fun `a refused load has a banner only for ssl and local`() {
        assertEquals(BannersCopy.sslRefused, refusedBanner("ssl"))
        assertEquals(BannersCopy.localRefused, refusedBanner("local"))
        assertNull(refusedBanner(null))
        assertNull(refusedBanner("other"))
    }

    @Test
    fun `the blocked page names the list in one plain sentence`() {
        assertEquals(BlockedPageCopy.linkTitle, blockedPageTitle(BrowserBlockedPage("https://t.example", list = "easyprivacy")))
        assertEquals(BlockedPageCopy.siteTitle, blockedPageTitle(BrowserBlockedPage("https://s.example", list = "ubo-badware")))
        assertEquals(
            "This link goes through t.example, which is on Privacy, a list of sites that track you.",
            blockedPageBody(BrowserBlockedPage("https://t.example", list = "easyprivacy"), "Privacy"),
        )
        assertEquals(
            "s.example is on Badware, a list of sites known for scams and malware.",
            blockedPageBody(BrowserBlockedPage("https://s.example", list = "ubo-badware"), "Badware"),
        )
        assertEquals(
            "a.example is on Ads, a list of ad and tracker addresses.",
            blockedPageBody(BrowserBlockedPage("https://a.example", list = "ublock-filters"), "Ads"),
        )
        assertEquals("x.example is on one of your filter lists.", blockedPageBody(BrowserBlockedPage("https://x.example"), null))
    }

    @Test
    fun `the load error copy covers every kind, and an unknown one reads as other`() {
        assertEquals("No connection", LoadErrorCopy.of("offline").title)
        assertEquals("Can't find this site", LoadErrorCopy.of("notFound").title)
        assertEquals("Couldn't open this page", LoadErrorCopy.of("something-new").title)
    }

    // --- the menu -----------------------------------------------------------------------------

    @Test
    fun `the five actions are in the RN order with their states`() {
        val rows = browserMenuActions(BrowserMenuInput(hasPage = true, isWebPage = true, loading = true, canGoBack = true, savedHere = true))
        assertEquals(listOf("back", "bookmark", "reload", "share", "forward"), rows.map { it.key })
        assertEquals(listOf("back", "bookmark", "stop", "share", "forward"), rows.map { it.icon })
        assertTrue(rows[0].enabled)
        assertTrue(rows[1].active)
        assertTrue(rows[2].enabled)
        assertFalse(rows[4].enabled)
        // A blank tab: reload is disabled, bookmark and share need a web page.
        val blank = browserMenuActions(BrowserMenuInput())
        assertEquals("retry", blank[2].icon)
        assertFalse(blank[2].enabled)
        assertFalse(blank[1].enabled)
        assertFalse(blank[3].enabled)
    }

    @Test
    fun `the rows appear in the RN order and only when they apply`() {
        val full =
            BrowserMenuInput(
                hasPage = true,
                isWebPage = true,
                pageHost = "example.com",
                adBlock = true,
                adsAllowedHere = false,
                popupMode = "block",
                blockedHere = 3,
            )
        assertEquals(
            listOf("find", "desktop", "visitExempt", "site", "bookmarks", "history", "settings", "closeBrowser"),
            browserMenuRows(full).map { it.key },
        )
        assertEquals(
            "Blocking on · Pop-ups: Block · 3 blocked here",
            browserMenuRows(full).first { it.key == "site" }.subtitle,
        )
        // In the tab bar there is no Close browser row.
        assertFalse(browserMenuRows(full.copy(inTab = true)).any { it.key == "closeBrowser" })
        // No page: only the rows that leave the browser.
        assertEquals(listOf("bookmarks", "history", "settings", "closeBrowser"), browserMenuRows(BrowserMenuInput()).map { it.key })
        // Blocking already off for this site: no reload-without-blocking row.
        assertFalse(browserMenuRows(full.copy(adsAllowedHere = true)).any { it.key == "visitExempt" })
        assertFalse(browserMenuRows(full.copy(adBlock = false)).any { it.key == "visitExempt" })
        assertEquals("Reload with blocking", browserMenuRows(full.copy(visitExempt = true)).first { it.key == "visitExempt" }.title)
    }

    @Test
    fun `the summary says what is on, and the menu title names the page`() {
        val input = BrowserMenuInput(adBlock = true, adsAllowedHere = true, popupMode = "allow", blockedHere = 0)
        assertEquals("Blocking off · Pop-ups: Allow", siteSummary(input))
        assertEquals("Blocking on · Pop-ups: Ask", siteSummary(input.copy(adsAllowedHere = false, popupMode = "ask")))
        assertEquals("This page", browserMenuTitle(true))
        assertEquals("Browser", browserMenuTitle(false))
    }

    @Test
    fun `a site with no pop-up choice follows the browser policy`() {
        assertEquals("block", effectivePopupMode("ask", "block"))
        assertEquals("allow", effectivePopupMode("ask", "allow"))
        assertEquals("allow", effectivePopupMode("allow", "block"))
        assertEquals("block", effectivePopupMode("block", "allow"))
    }

    // --- find ---------------------------------------------------------------------------------

    @Test
    fun `the find count is the match pair, no matches once done, or nothing`() {
        assertEquals("", findCountText("", FindResult(0, 0)))
        assertEquals("", findCountText("cat", null))
        assertEquals("2/5", findCountText("cat", FindResult(1, 5)))
        assertEquals("", findCountText("cat", FindResult(0, 0, done = false)))
        assertEquals("No matches", findCountText("cat", FindResult(0, 0, done = true)))
        assertEquals("Match 2 of 5", findCountLabel("cat", FindResult(1, 5)))
    }

    // --- the start page -----------------------------------------------------------------------

    private val bookmarks = listOf(StartBookmark("b1", "https://a.example/", "A", "a.example"))
    private val frequent = (1..10).map { StartFrequent("f$it.example", "https://f$it.example/") }
    private val recent = (1..8).map { StartRecent("https://r$it.example/", "R$it", "r$it.example") }

    @Test
    fun `the start page lists the sections, with the RN limits`() {
        val s = startSections(BrowserStartData(bookmarks, frequent, recent), BrowserPrefs())
        assertTrue(s.showBookmarks)
        assertEquals(bookmarks, s.bookmarks)
        assertEquals(8, s.frequent.size)
        assertEquals(6, s.recent.size)
        assertFalse(s.nothing)
    }

    @Test
    fun `private browsing hides history and frequent sites, bookmarks stay`() {
        val s = startSections(BrowserStartData(bookmarks, frequent, recent), BrowserPrefs(privateBrowsing = true))
        assertEquals(bookmarks, s.bookmarks)
        assertEquals(emptyList<StartFrequent>(), s.frequent)
        assertEquals(emptyList<StartRecent>(), s.recent)
    }

    @Test
    fun `history off or frequent sites off hides those sections`() {
        assertEquals(emptyList<StartRecent>(), startSections(BrowserStartData(recent = recent), BrowserPrefs(saveHistory = false)).recent)
        assertEquals(emptyList<StartFrequent>(), startSections(BrowserStartData(frequent = frequent), BrowserPrefs(showFrequentSites = false)).frequent)
    }

    @Test
    fun `nothing at all is one empty block, with the copy for what is hidden`() {
        val fresh = startSections(BrowserStartData(), BrowserPrefs())
        assertTrue(fresh.nothing)
        assertEquals(BookmarkCopy.empty, fresh.empty)

        // Bookmarks switched off in Settings: the empty block says where to turn a section back on.
        val hidden = startSections(BrowserStartData(), BrowserPrefs(showBookmarksOnStart = false))
        assertTrue(hidden.nothing)
        assertEquals("Start page is empty", hidden.empty.title)
        assertEquals("Turn a section back on under Start page in Browser settings.", hidden.empty.body)

        // A bookmark alone is enough to draw the page.
        assertFalse(startSections(BrowserStartData(bookmarks = bookmarks), BrowserPrefs()).nothing)
    }

    @Test
    fun `a tab title falls back to the host, then to New tab`() {
        assertEquals("New tab", tabTitle(BrowserTab("a")))
        assertEquals("example.com", tabTitle(BrowserTab("a", url = "https://example.com/x")))
        assertEquals("Given", tabTitle(BrowserTab("a", url = "https://example.com/x", title = "Given")))
    }

    @Test
    fun `a tile glyph is the first letter or digit of the host`() {
        assertEquals("E", siteInitial("example.com"))
        assertEquals("E", siteInitial("www.example.com"))
        assertEquals("1", siteInitial("192.168.1.1"))
        assertEquals("?", siteInitial(""))
    }

    @Test
    fun `an address is shown without its scheme or trailing slash`() {
        assertEquals("example.com/x", shownAddress("https://example.com/x/"))
        assertEquals("example.com", shownAddress("http://example.com/"))
    }

    @Test
    fun `a bookmark matches by the store's own url key`() {
        assertEquals("https://example.com/a/?b=1", normalizeBookmarkUrl("HTTPS://Example.com/a/?b=1#top"))
        assertEquals("https://example.com", normalizeBookmarkUrl("https://example.com/"))
        assertEquals("", normalizeBookmarkUrl("about:blank"))
        assertTrue(isBookmarked(listOf("https://example.com/x"), "https://EXAMPLE.com/x#frag"))
        assertFalse(isBookmarked(listOf("https://example.com/x"), "https://example.com/y"))
        assertFalse(isBookmarked(listOf("https://example.com/x"), "about:blank"))
    }

    // --- no WebView ---------------------------------------------------------------------------

    @Test
    fun `no WebView shows settings unless a restart is possible`() {
        val first = noWebViewView("none", failed = false, canGoBack = true)
        assertEquals(NoWebViewCopy.body, first.body)
        assertTrue(first.settingsPrimary)
        assertTrue(first.showBack)

        val ready = noWebViewView("ready", failed = false, canGoBack = true)
        assertEquals(NoWebViewCopy.restartBody, ready.body)
        assertTrue(ready.canRestart)
        assertFalse(ready.showBack)

        val busy = noWebViewView("busy", failed = false, canGoBack = false)
        assertEquals(NoWebViewCopy.restartBusyBody, busy.body)
        assertFalse(busy.canRestart)

        val failed = noWebViewView("ready", failed = true, canGoBack = true)
        assertEquals(NoWebViewCopy.restartFailed, failed.body)
        assertFalse(failed.canRestart)
        assertTrue(failed.showBack)
    }

    // --- found files --------------------------------------------------------------------------

    @Test
    fun `hide small files keeps streams, documents and unknown sizes`() {
        val items =
            listOf(
                FoundFile("1", "https://x/a.mp4", "a.mp4", kind = "video", size = 500_000),
                FoundFile("2", "https://x/b.mp4", "b.mp4", kind = "video", size = 2_000_000),
                FoundFile("3", "https://x/c.png", "c.png", kind = "image", size = 20_000),
                FoundFile("4", "https://x/d.pdf", "d.pdf", kind = "file", size = 10),
                FoundFile("5", "https://x/e", "e", kind = "video", size = null),
                FoundFile("6", "https://x/f.m3u8", "f.m3u8", kind = "video", size = 10, stream = "hls"),
            )
        val (shown, hidden) = splitSmall(items)
        assertEquals(listOf("2", "4", "5", "6"), shown.map { it.id })
        assertEquals(listOf("1", "3"), hidden.map { it.id })
        assertEquals(4, listedCount(items, hideSmall = true))
        assertEquals(6, listedCount(items, hideSmall = false))
    }

    @Test
    fun `the found hint is due once per page, and stays out of the tray`() {
        assertTrue(foundHintDue(2, "idle", trayOpen = false, loading = false))
        assertFalse(foundHintDue(2, "shown", trayOpen = false, loading = false))
        assertFalse(foundHintDue(2, "done", trayOpen = false, loading = false))
        assertFalse(foundHintDue(2, "idle", trayOpen = true, loading = false))
        assertFalse(foundHintDue(2, "idle", trayOpen = false, loading = true))
        assertFalse(foundHintDue(0, "idle", trayOpen = false, loading = false))
        assertTrue(foundHintShown("shown", 2, trayOpen = false))
        assertFalse(foundHintShown("shown", 2, trayOpen = true))
    }

    @Test
    fun `dismissed files are not listed`() {
        val found = listOf(FoundFile("a", "u", "a"), FoundFile("b", "u", "b"))
        assertEquals(listOf("a"), visibleFound(found, setOf("b")).map { it.id })
    }
}
