package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SiteCookiesTest {
    private var open = false
    private val timers = mutableListOf<() -> Unit>()
    private val cookies = SiteCookies(later = { _, run -> timers += run }, onChange = { open = it })

    private val player = "https://player.example/watch"
    private val other = "https://other.example/"

    private fun show(url: String) {
        cookies.begin(url)
        cookies.shows(url)
        cookies.started()
    }

    @Test fun blockedEverywhereUntilASiteIsOnTheList() {
        show(player)
        assertFalse(open)
    }

    @Test fun allowedBeforeThePageStartsAndBlockedBeforeTheNextOne() {
        cookies.setHosts(listOf("player.example"))
        show(other)
        cookies.begin(player)
        assertTrue(open)
        show(player)
        assertTrue(open)
        cookies.begin(other)
        assertFalse(open)
    }

    @Test fun theSwitchWorksOnThePageAlreadyOpen() {
        show(player)
        cookies.setHosts(listOf("player.example"))
        assertTrue(open)
        cookies.setHosts(emptyList())
        assertFalse(open)
    }

    @Test fun aHostCoversItsSubdomainsAndNothingElse() {
        cookies.setHosts(listOf("Player.example"))
        for (host in listOf("player.example", "www.player.example", "m.player.example")) {
            show("https://$host/")
            assertTrue(host, open)
        }
        for (host in listOf("notplayer.example", "player.example.evil.test", "example")) {
            show("https://$host/")
            assertFalse(host, open)
        }
        show("https://player.example@evil.test/")
        assertFalse(open)
    }

    @Test fun aDownloadLeavesThePageThatStayedItsOwnRule() {
        cookies.setHosts(listOf("player.example"))
        show(player)
        cookies.begin("https://files.example/a.zip")
        assertFalse(open)
        cookies.ended("https://files.example/a.zip", visible = player)
        assertTrue(open)
    }

    @Test fun anotherAddressEndingChangesNothing() {
        cookies.setHosts(listOf("player.example"))
        show(player)
        cookies.begin(other)
        cookies.ended("https://player.example/frame", visible = player)
        assertFalse(open)
    }

    @Test fun aPageStartReportedForADownloadIsTakenBack() {
        cookies.setHosts(listOf("player.example"))
        show(other)
        cookies.begin("https://player.example/a.zip")
        cookies.shows("https://player.example/a.zip")
        cookies.started()
        cookies.downloaded("https://player.example/a.zip", visible = other)
        assertFalse(open)
    }

    @Test fun aPageThatFinishesKeepsItsRule() {
        cookies.setHosts(listOf("player.example"))
        show(player)
        cookies.ended(player, visible = other)
        assertTrue(open)
    }

    @Test fun stopGoesBackToThePageShown() {
        cookies.setHosts(listOf("player.example"))
        show(other)
        cookies.begin(player)
        cookies.stopped(visible = other)
        assertFalse(open)
    }

    @Test fun aLateStartKeepsTheNewerNavigation() {
        cookies.setHosts(listOf("player.example"))
        show(player)
        cookies.begin(other)
        // The other page is there, but its start is still queued when Back begins.
        cookies.begin(player)
        cookies.shows(other)
        assertTrue(open)
        timers.last().invoke()
        assertFalse(open)
    }

    @Test fun aSiteThatNeverAnswersDoesNotKeepABlockedPageOpen() {
        cookies.setHosts(listOf("player.example"))
        show(other)
        cookies.begin(player)
        cookies.begin(player)
        assertEquals("one limit for the site shown", 1, timers.size)
        timers.single().invoke()
        assertFalse(open)
        // The page can't start the time again by navigating again or by reloading itself.
        cookies.begin(player)
        assertFalse(open)
        show(other)
        cookies.begin(player)
        assertFalse(open)
        // When the page does come, its own rule holds.
        cookies.shows(player)
        cookies.started()
        assertTrue(open)
    }

    @Test fun anOldTimerDoesNotTouchTheNextSite() {
        cookies.setHosts(listOf("player.example"))
        show(other)
        cookies.begin(player)
        show(player)
        show("https://third.example/")
        cookies.begin(player)
        timers.first().invoke()
        assertTrue(open)
    }

    @Test fun allowedForEverySiteWhenNothingIsBlocked() {
        cookies.setBlockAll(false)
        show(other)
        assertTrue(open)
        cookies.setBlockAll(true)
        assertFalse(open)
    }

    @Test fun aPageWithNoSiteIsBlocked() {
        cookies.setHosts(listOf("player.example"))
        show(player)
        show("about:blank")
        assertFalse(open)
    }
}
