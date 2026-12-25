package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which open tabs decide what a service worker may load. */
class WorkerJudgeTest {
    private val normal = WorkerJudge.DEFAULT_PROFILE
    private val hidden = "private-1-abc-1"
    private val site = "www.shop.example"

    private fun tab(
        profile: String = normal,
        host: String? = site,
        exempt: String? = null,
        privatePage: Boolean = profile != WorkerJudge.DEFAULT_PROFILE,
        privateTab: Boolean = privatePage,
        on: Boolean = true,
        allowed: List<String> = emptyList(),
    ) = WorkerTab(profile, PageState(host = host, exemptSite = exempt, privatePage = privatePage), privateTab, BlockSwitches(on, allowed))

    private fun filters(tabs: List<WorkerTab>, profile: String = normal, page: String? = site): Boolean =
        WorkerJudge.judge(tabs, profile, page).filtersOn

    @Test fun aPrivateTabsExemptionLeavesANormalWorkerBlocked() {
        val tabs = listOf(tab(), tab(hidden, exempt = "shop.example"))
        assertTrue(filters(tabs))
        assertFalse(filters(tabs, hidden))
    }

    @Test fun aNormalTabsExemptionLeavesAPrivateWorkerBlocked() {
        val tabs = listOf(tab(exempt = "shop.example"), tab(hidden))
        assertFalse(filters(tabs))
        assertTrue(filters(tabs, hidden))
    }

    @Test fun oneTabOfTheProfileThatLetsTheSiteThroughIsEnough() {
        assertFalse(filters(listOf(tab(), tab(exempt = "shop.example"))))
        assertTrue(filters(listOf(tab(), tab(host = "other.example", exempt = "other.example"))))
    }

    @Test fun aWorkerThatNamesNoPageIsJudgedByThePagesItsTabsShow() {
        assertTrue(filters(listOf(tab(), tab(host = "news.example")), page = null))
        assertFalse(filters(listOf(tab(), tab(host = "news.example", exempt = "news.example")), page = null))
        assertFalse(filters(listOf(tab(allowed = listOf("shop.example"))), page = null))
        // A private tab's page is not one of them.
        assertTrue(filters(listOf(tab(), tab(hidden, exempt = "shop.example")), page = null))
    }

    // Only private tabs are open, and a worker a normal page left behind still runs.
    @Test fun aWorkerWithoutATabOfItsProfileFollowsTheAppsSwitchesAndNoExemption() {
        val exempt = listOf(tab(hidden, exempt = "shop.example"))
        assertTrue(filters(exempt))
        assertTrue(filters(exempt, page = null))
        assertFalse(filters(listOf(tab(hidden, allowed = listOf("shop.example")))))
        assertFalse(filters(listOf(tab(hidden, on = false))))
    }

    @Test fun withNoTabOpenOnlyTheMinerListIsLeft() {
        assertEquals(WorkerJudge.Verdict(filtersOn = false, hidden = true), WorkerJudge.judge(emptyList(), normal, site))
    }

    // A WebView without profiles keeps every tab in one, private ones too.
    @Test fun withoutProfilesEveryTabCounts() {
        val tabs = listOf(tab(), tab(normal, exempt = "shop.example", privatePage = true))
        assertEquals(WorkerJudge.Verdict(filtersOn = false, hidden = true), WorkerJudge.judge(tabs, normal, site))
    }

    @Test fun nothingOfAPrivateWorkerReachesTheLog() {
        assertFalse(WorkerJudge.judge(listOf(tab(), tab(hidden)), normal, site).hidden)
        assertTrue(WorkerJudge.judge(listOf(tab(), tab(hidden)), hidden, site).hidden)
        // The page outlives the setting, and the setting comes before its page.
        assertTrue(WorkerJudge.judge(listOf(tab(privatePage = true, privateTab = false)), normal, site).hidden)
        assertTrue(WorkerJudge.judge(listOf(tab(privatePage = false, privateTab = true)), normal, site).hidden)
        // No tab is left to say what the worker was.
        assertTrue(WorkerJudge.judge(listOf(tab(hidden)), normal, site).hidden)
    }

    // The name setProfile took is known without asking the WebView, which can fail.
    @Test fun aTabIsFiledUnderTheProfileItWasGiven() {
        assertEquals(hidden, WorkerJudge.profileOf(hidden))
        assertEquals("Default", WorkerJudge.profileOf(null))
    }

    @Test fun theSwitchesCoverASiteAndItsSubdomains() {
        val s = BlockSwitches(true, listOf("shop.example"))
        assertFalse(s.blocks("shop.example", null))
        assertFalse(s.blocks("WWW.Shop.example", null))
        assertTrue(s.blocks("myshop.example", null))
        assertTrue(s.blocks(null, null))
        assertFalse(BlockSwitches(false, emptyList()).blocks("a.example", null))
    }

    @Test fun anExemptVisitCoversItsSiteOnly() {
        val s = BlockSwitches(true, emptyList())
        assertFalse(s.blocks("pay.shop.example", "shop.example"))
        assertTrue(s.blocks("other.example", "shop.example"))
    }
}
