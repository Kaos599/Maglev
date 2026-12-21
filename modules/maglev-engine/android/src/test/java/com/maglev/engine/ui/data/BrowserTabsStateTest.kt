package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The tab selectors and Back rule against utils/browser/tabs.ts. */
internal class BrowserTabsStateTest {
    private val a = BrowserTab("a", url = "https://a.com", lastActive = 1)
    private val b = BrowserTab("b", url = "https://b.com", lastActive = 3, group = "g")
    private val c = BrowserTab("c", url = "", lastActive = 2)
    private val group = BrowserTabGroup("g", "Work", "blue")
    private val state = BrowserTabs(listOf(a, b, c), activeId = "b", groups = listOf(group))

    @Test
    fun `the active tab falls back to the first`() {
        assertEquals(b, activeTab(state))
        assertEquals(a, activeTab(state.copy(activeId = "gone")))
        assertNull(activeTab(state.copy(tabs = emptyList())))
    }

    @Test
    fun `live tabs and blank tabs`() {
        assertEquals(listOf(a, b, c), liveTabs(state))
        assertEquals(listOf(a, c), liveTabs(state.copy(tabs = listOf(a, b.copy(state = TabState.ASLEEP), c))))
        assertTrue(isBlank(c))
        assertEquals(false, isBlank(a))
    }

    @Test
    fun `a swipe stays inside the group it is in, or outside every group`() {
        // Active b is in group g: the strip is that group only.
        assertEquals(listOf(b), swipeStrip(state))
        // Active a is in no group: the strip is every ungrouped tab, in creation order.
        assertEquals(listOf(a, c), swipeStrip(state.copy(activeId = "a")))
        assertEquals(group, activeGroup(state))
        assertNull(activeGroup(state.copy(activeId = "a")))
    }

    @Test
    fun `back goes into the page, then closes to an opener, then leaves`() {
        assertEquals(BackTarget.GoBack, backTarget(state, "a", canGoBack = true))
        assertEquals(BackTarget.Leave, backTarget(state, "a", canGoBack = false))
        val child = BrowserTab("child", opener = "a")
        val withChild = state.copy(tabs = state.tabs + child)
        assertEquals(BackTarget.CloseAndSwitchTo("a"), backTarget(withChild, "child", canGoBack = false))
        // The opener is gone: there is nothing to switch to.
        assertEquals(BackTarget.Leave, backTarget(state.copy(tabs = state.tabs + child.copy(opener = "gone")), "child", canGoBack = false))
    }

    @Test
    fun `a private tab only joins a private group`() {
        assertTrue(kindsMatch(a, group))
        assertEquals(false, kindsMatch(a.copy(private = true), group))
        assertTrue(kindsMatch(a.copy(private = true), group.copy(private = true)))
    }

    @Test
    fun `a tab's title is its own, else the host, else the blank name`() {
        assertEquals("A", titleOf(a.copy(title = "A"), "New tab"))
        assertEquals("a.com", titleOf(a, "New tab"))
        assertEquals("New tab", titleOf(c, "New tab"))
    }
}
