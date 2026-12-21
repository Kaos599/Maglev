package com.maglev.engine.ui.screens.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The chrome's words and page-state decisions against app/browser.tsx and its components. */
internal class BrowserLogicTest {
    @Test
    fun `the idle address is the host, never the whole address`() {
        assertEquals("example.com", idleAddressText("https://example.com/a/b?c"))
        assertEquals("", idleAddressText(""))
        assertEquals("Address, example.com", addressLabel("example.com"))
        assertEquals("Address, search or type an address", addressLabel(""))
    }

    @Test
    fun `the tab count shows the face above 99`() {
        assertEquals("1", tabButtonText(1))
        assertEquals("99", tabButtonText(99))
        assertEquals(":D", tabButtonText(100))
        assertEquals("Tabs, 3 open", BrowserTabsCopy.tabButtonLabel(3))
    }

    @Test
    fun `the padlock label joins what it is, the connection and a blocked redirect`() {
        assertEquals("Site settings, Secure connection", padlockLabel("https://x.com", true, false))
        assertEquals("Site settings, Not secure", padlockLabel("http://x.com", false, false))
        assertEquals("Site settings, Redirect blocked", padlockLabel(null, false, true))
        assertEquals("Site settings, Not secure, Redirect blocked", padlockLabel("http://x.com", false, true))
        assertEquals("lock", padlockIcon("https://x.com", true))
        assertEquals("warning", padlockIcon("http://x.com", false))
        assertEquals("shield", padlockIcon(null, false))
        assertTrue(padlockWarns("http://x.com", false))
        assertFalse(padlockWarns("https://x.com", true))
        assertFalse(padlockWarns(null, false))
    }

    @Test
    fun `find shows a count only once there is an answer`() {
        assertEquals("", findText("", FindResult(0, 3, true)))
        assertEquals("", findText("q", null))
        assertEquals("3/10", findText("q", FindResult(2, 10, true)))
        assertEquals("", findText("q", FindResult(0, 0, false)))
        assertEquals("No matches", findText("q", FindResult(0, 0, true)))
        assertEquals("Match 3 of 10", findLabel("q", FindResult(2, 10, true)))
        assertEquals("No matches", findLabel("q", FindResult(0, 0, true)))
        assertTrue(findHasMatches(FindResult(0, 1, true)))
        assertFalse(findHasMatches(FindResult(0, 0, true)))
        assertFalse(findHasMatches(null))
    }

    @Test
    fun `the popup mode is the site's, and the page follows the policy when the site asks`() {
        assertEquals(PopupSiteMode.BLOCK, popupSiteMode(blockedAtSite = true, allowedHere = true))
        assertEquals(PopupSiteMode.ALLOW, popupSiteMode(blockedAtSite = false, allowedHere = true))
        assertEquals(PopupSiteMode.ASK, popupSiteMode(blockedAtSite = false, allowedHere = false))
        assertEquals("block", effectivePopupMode(PopupSiteMode.ASK, "block"))
        assertEquals("allow", effectivePopupMode(PopupSiteMode.ALLOW, "block"))
        assertEquals("ask", effectivePopupMode(PopupSiteMode.ASK, "nonsense"))
        assertEquals("Ask", popupShort("ask"))
        assertEquals("Allow", popupShort("allow"))
        assertEquals("Block", popupShort("block"))
    }

    @Test
    fun `the site summary reads blocking, pop-ups and what was blocked here`() {
        assertEquals(
            "Blocking on · Pop-ups: Ask · 3 blocked here",
            siteSummary(adBlock = true, adsAllowed = false, visitExempt = false, effectivePopupMode = "ask", blockedHereTotal = 3),
        )
        assertEquals(
            "Blocking off · Pop-ups: Allow",
            siteSummary(adBlock = true, adsAllowed = true, visitExempt = false, effectivePopupMode = "allow", blockedHereTotal = 0),
        )
        assertEquals(
            "Pop-ups: Block",
            siteSummary(adBlock = false, adsAllowed = false, visitExempt = false, effectivePopupMode = "block", blockedHereTotal = 0),
        )
        assertEquals(
            "Blocking off",
            siteSummary(adBlock = true, adsAllowed = false, visitExempt = true, effectivePopupMode = "ask", blockedHereTotal = 0).substringBefore(" · "),
        )
    }

    @Test
    fun `the popup card names the target and its kind`() {
        assertEquals("a.com", popupTarget(PopupKind.WINDOW, "https://a.com/page"))
        // popups.hostFrom: no www, no port, as the card's own source reads it.
        assertEquals("example.com", popupTarget(PopupKind.WINDOW, "https://www.Example.com:8080/page"))
        assertEquals("intent:", popupTarget(PopupKind.APP, "intent://scan#Intent;scheme=zxing;end"))
        assertEquals("weird", popupTarget(PopupKind.REDIRECT, "weird"))
        assertEquals("This page wants to open a pop-up", popupTitle(PopupKind.WINDOW))
        assertEquals("This page wants to take you to another site", popupTitle(PopupKind.REDIRECT))
        assertEquals("This link wants to open another app", popupTitle(PopupKind.APP))
        assertEquals("example.com", popupSourceHost("https://www.example.com/x"))
    }

    @Test
    fun `a blocked page says what kind of list stopped it`() {
        assertEquals(BlockedBodyKind.TRACKER, blockedBodyKind("easyprivacy"))
        assertEquals(BlockedBodyKind.TRACKER, blockedBodyKind("ubo-privacy"))
        assertEquals(BlockedBodyKind.SCAM, blockedBodyKind("ubo-badware"))
        assertEquals(BlockedBodyKind.AD, blockedBodyKind("hagezi-pro"))
        assertEquals(BlockedBodyKind.UNKNOWN, blockedBodyKind(null))
        assertEquals("Maglev stopped this link", blockedPageTitle("easyprivacy"))
        assertEquals("Maglev stopped this site", blockedPageTitle("ubo-badware"))
        assertEquals(
            "This link goes through a.com, which is on EasyPrivacy, a list of sites that track you.",
            blockedPageBody("easyprivacy", "EasyPrivacy", "a.com"),
        )
        assertEquals("a.com is on one of your filter lists.", blockedPageBody(null, null, "a.com"))
        // A list the catalog can't name says only what is known, as the RN page does.
        assertEquals("a.com is on one of your filter lists.", blockedPageBody("hagezi-pro", null, "a.com"))
        assertEquals("a.com", blockedHost("https://a.com/x"))
        assertEquals("not a url", blockedHost("not a url"))
    }

    @Test
    fun `a load error and a page note have their words, and an unknown one falls back`() {
        assertEquals("No connection" to "Check your Wi-Fi or mobile data, then try again.", loadErrorText("offline"))
        assertEquals(LoadErrorCopy.kinds.getValue("other"), loadErrorText("what"))
        assertEquals(NoticesBrowser.drm, pageNoteMessage("drm"))
        assertEquals(NoticesBrowser.blob, pageNoteMessage("what"))
        assertEquals(NoticesBrowser.popup, quietNotice("popup"))
        assertNull(quietNotice("ssl"))
    }

    @Test
    fun `the found hint is due once per page`() {
        assertFalse(foundHintDue(0, FoundHintState.IDLE, trayOpen = false))
        assertTrue(foundHintDue(2, FoundHintState.IDLE, trayOpen = false))
        assertFalse(foundHintDue(2, FoundHintState.SHOWN, trayOpen = false))
        assertFalse(foundHintDue(2, FoundHintState.IDLE, trayOpen = true))
        assertFalse(foundHintDue(2, FoundHintState.IDLE, trayOpen = false, loading = true))
        assertEquals("Maglev found 1 file on this page", foundHintText(1))
        assertEquals("Maglev found 3 files on this page", foundHintText(3))
    }

    @Test
    fun `blocked redirect rows tell repeats apart`() {
        val one = BlockedRedirect("https://x.com/a?q=1", "https://s.com", true)
        val two = BlockedRedirect("https://x.com/a?q=1", "https://s.com", true)
        val other = BlockedRedirect("https://y.org/b", "https://t.org", false)
        val rows = redirectRows(listOf(one, other), "Another app")
        assertEquals("x.com", rows[0].title)
        // The same host appears twice only when two attempts share it; here x.com is once.
        assertNull(rows[0].detail)
        assertEquals("y.org", rows[1].title)
        assertNull(rows[1].source)
        val repeated = redirectRows(listOf(one, two), "Another app")
        assertEquals("/a?q=1", repeated[0].detail)
        assertEquals("s.com", repeated[0].source)
        // One attempt is kept once: the same key does not add a row.
        assertEquals(listOf(one), appendBlockedRedirect(listOf(one), two))
        val many = (1..25).map { BlockedRedirect("https://x.com/$it", "https://s.com", true) }
        val kept = many.fold(emptyList<BlockedRedirect>()) { acc, a -> appendBlockedRedirect(acc, a) }
        assertEquals(MAX_BLOCKED_REDIRECTS, kept.size)
        assertEquals("https://x.com/6", kept.first().url)
    }
}
