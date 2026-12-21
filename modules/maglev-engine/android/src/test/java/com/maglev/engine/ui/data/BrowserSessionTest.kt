package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The in-memory tab session: the same open/select/close rules as utils/browser/tabs.ts. */
class BrowserSessionTest {
    @Test
    fun `a fresh session is one blank active tab`() {
        val state = BrowserSession().state.value
        assertEquals(1, state.tabs.size)
        assertEquals(state.tabs[0].id, state.activeId)
        assertTrue(isBlank(activeTab(state)))
    }

    @Test
    fun `opening selects the new tab and closing picks a neighbour`() {
        var n = 0
        val session = BrowserSession(newId = { "t${n++}" })
        val a = session.open("https://a.example/")!!
        val b = session.open("https://b.example/")!!
        assertEquals("t0", a.id)
        assertEquals(b.id, session.state.value.activeId)
        assertEquals("https://b.example/", activeTab(session.state.value)?.url)

        session.close(b.id)
        assertEquals(a.id, session.state.value.activeId)
        assertNull(session.close("gone"))
    }

    @Test
    fun `the last tab is never removed, it becomes blank`() {
        val session = BrowserSession(newId = { "only" })
        session.update("only", url = "https://x.example/", title = "X")
        session.close("only")
        val state = session.state.value
        assertEquals(1, state.tabs.size)
        assertEquals("", state.tabs[0].url)
        assertEquals("", state.tabs[0].title)
    }

    @Test
    fun `close all leaves one blank active tab`() {
        val session = BrowserSession(newId = { "t${System.nanoTime()}" })
        session.open("https://a.example/")
        session.open("https://b.example/")
        assertEquals(3, session.state.value.tabs.size)
        session.closeAll()
        val state = session.state.value
        assertEquals(1, state.tabs.size)
        assertEquals("", state.tabs[0].url)
        assertEquals(state.tabs[0].id, state.activeId)
    }

    @Test
    fun `the cap is 50 tabs`() {
        var n = 0
        val session = BrowserSession(newId = { "t${n++}" })
        repeat(49) { session.open() }
        assertEquals(BROWSER_MAX_TABS, session.state.value.tabs.size)
        assertNull(session.open())
        assertEquals(BROWSER_MAX_TABS, session.state.value.tabs.size)
    }

    @Test
    fun `select ignores an unknown id and keeps the current tab`() {
        val session = BrowserSession(newId = { "t${System.nanoTime()}" })
        val first = session.state.value.activeId
        session.select("nope")
        assertEquals(first, session.state.value.activeId)
    }

    @Test
    fun `a title falls back to the host, then to New tab`() {
        assertEquals("New tab", tabTitle(BrowserTab("a")))
        assertEquals("example.com", tabTitle(BrowserTab("a", url = "https://example.com/x")))
        assertEquals("Given", tabTitle(BrowserTab("a", url = "https://example.com/x", title = "Given")))
    }

    @Test
    fun `a swipe moves among the active tab's group, or the ungrouped tabs`() {
        val state =
            BrowserTabsState(
                tabs =
                    listOf(
                        BrowserTab("a"),
                        BrowserTab("b", group = "g"),
                        BrowserTab("c", group = "g"),
                        BrowserTab("d"),
                    ),
                activeId = "b",
            )
        assertEquals(listOf("b", "c"), swipeStrip(state).map { it.id })
        assertEquals(listOf("a", "d"), swipeStrip(state.copy(activeId = "d")).map { it.id })
    }

    @Test
    fun `hostOf takes the host without a port or credentials`() {
        assertEquals("example.com", browserHost("https://example.com:8443/x"))
        assertEquals("example.com", browserHost("http://user:pw@example.com/x"))
        assertEquals("", browserHost(""))
        assertEquals("", browserHost("not a url"))
        assertEquals("example.com", browserSiteKey("www.Example.com"))
    }
}
