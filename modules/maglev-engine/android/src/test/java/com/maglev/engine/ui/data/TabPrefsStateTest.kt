package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The tab list against components/tabs/tabPrefs.ts and tabPrefsStore.ts. */
class TabPrefsStateTest {
    @Test
    fun `a new install gets the default bar`() {
        val prefs = defaultTabPrefs()
        assertEquals(listOf(TabId.INDEX, TabId.SEARCH, TabId.BROWSE, TabId.SETTINGS, TabId.ASSISTANT, TabId.FEEDS), prefs.order)
        assertEquals(listOf(TabId.FEEDS), prefs.hidden)
        assertEquals(prefs, normalizeTabPrefs(null))
    }

    @Test
    fun `stored prefs drop unknown ids, append new ones and never hide a locked tab`() {
        val prefs =
            normalizeTabPrefs(
                mapOf(
                    "order" to listOf("feeds", "index", "nope", "settings", "index"),
                    "hidden" to listOf("index", "feeds", "search", "feeds"),
                ),
            )
        assertEquals(listOf(TabId.FEEDS, TabId.INDEX, TabId.SETTINGS, TabId.SEARCH, TabId.ASSISTANT, TabId.BROWSE), prefs.order)
        assertEquals(listOf(TabId.FEEDS, TabId.SEARCH), prefs.hidden)
    }

    @Test
    fun `the browser migration puts a hidden browser after feeds once`() {
        val before = TabPrefs(listOf(TabId.INDEX, TabId.SETTINGS, TabId.FEEDS, TabId.BROWSE, TabId.SEARCH, TabId.ASSISTANT), listOf(TabId.BROWSE))
        val after = migrateTabPrefs(before)
        // Feeds does not come before Settings here, so Browser lands right before Settings.
        assertEquals(TabId.BROWSE, after.order[after.order.indexOf(TabId.SETTINGS) - 1])
        assertFalse(TabId.BROWSE in after.hidden)
        // A browser the person already turned on is left where it is.
        val shown = TabPrefs(listOf(TabId.INDEX, TabId.BROWSE, TabId.SETTINGS), emptyList())
        assertEquals(shown, migrateTabPrefs(shown))
    }

    @Test
    fun `a locked tab cannot be hidden`() {
        val prefs = defaultTabPrefs()
        assertEquals(prefs, setTabShown(prefs, TabId.INDEX, false))
        assertEquals(prefs, setTabShown(prefs, TabId.SETTINGS, false))
        val shown = setTabShown(prefs, TabId.FEEDS, true)
        assertFalse(TabId.FEEDS in shown.hidden)
        assertTrue(TabId.FEEDS in setTabShown(shown, TabId.FEEDS, false).hidden)
    }

    @Test
    fun `a move swaps with the next listed row`() {
        val prefs = defaultTabPrefs()
        val moved = moveTab(prefs, TabId.BROWSE, up = true, listed = prefs.order)
        assertEquals(listOf(TabId.INDEX, TabId.BROWSE, TabId.SEARCH, TabId.SETTINGS, TabId.ASSISTANT, TabId.FEEDS), moved.order)
        // A row that is not listed is stepped over.
        val rows = listOf(TabId.INDEX, TabId.BROWSE, TabId.SETTINGS)
        val stepped = moveTab(prefs, TabId.BROWSE, up = false, listed = rows)
        assertEquals(listOf(TabId.INDEX, TabId.SEARCH, TabId.SETTINGS, TabId.BROWSE, TabId.ASSISTANT, TabId.FEEDS), stepped.order)
        // Nothing above the first row.
        assertEquals(prefs, moveTab(prefs, TabId.INDEX, up = true))
    }

    @Test
    fun `a drag reorders the listed rows and keeps the unlisted slots`() {
        val prefs = TabPrefs(
            listOf(TabId.INDEX, TabId.SEARCH, TabId.FEEDS, TabId.SETTINGS, TabId.ASSISTANT, TabId.BROWSE),
            listOf(TabId.FEEDS),
        )
        val rows = prefs.order.filter { it != TabId.ASSISTANT }
        val moved = reorderTabs(prefs, rows, from = 1, to = 3)
        assertEquals(listOf(TabId.INDEX, TabId.FEEDS, TabId.SETTINGS, TabId.SEARCH, TabId.ASSISTANT, TabId.BROWSE), moved.order)
        assertEquals(listOf(TabId.FEEDS), moved.hidden)
        // Out of range is a no-op.
        assertEquals(prefs, reorderTabs(prefs, rows, from = 9, to = 0))
    }

    @Test
    fun `the visible bar hides, gates the assistant, and keeps the locked tabs`() {
        val prefs = TabPrefs(listOf(TabId.SEARCH, TabId.ASSISTANT, TabId.FEEDS), listOf(TabId.FEEDS))
        assertEquals(listOf(TabId.SEARCH, TabId.INDEX, TabId.SETTINGS), visibleTabs(prefs, assistantEnabled = false))
        assertEquals(listOf(TabId.SEARCH, TabId.ASSISTANT, TabId.INDEX, TabId.SETTINGS), visibleTabs(prefs, assistantEnabled = true))
    }

    @Test
    fun `the host's tab list follows the saved order and visibility`() {
        val all = listOf("transfers", "search", "feeds", "settings", "assistant", "browse")
        fun idOf(item: String): TabId? = if (item == "transfers") TabId.INDEX else TabId.fromWire(item)
        val prefs = TabPrefs(listOf(TabId.SETTINGS, TabId.FEEDS, TabId.SEARCH, TabId.ASSISTANT, TabId.INDEX), listOf(TabId.FEEDS))
        // Feeds is hidden; the locked tabs that are missing from the order are put back at the end.
        assertEquals(listOf("settings", "search", "transfers"), orderedTabs(all, ::idOf, prefs, assistantEnabled = false))
        assertEquals(listOf("settings", "search", "assistant", "transfers"), orderedTabs(all, ::idOf, prefs, assistantEnabled = true))
    }

    @Test
    fun `the store reads, migrates and writes the one payload`() {
        val kv = mutableMapOf<String, String>(TabPrefsStore.PREFS_KEY to """{"order":["index","settings"],"hidden":["browse"]}""")
        val store = TabPrefsStore({ kv[it] }, { key, value -> kv[key] = value })
        // The migration ran: browser is back in the order and the marker is saved.
        assertEquals("1", kv[TabPrefsStore.MIGRATED_KEY])
        assertFalse(TabId.BROWSE in store.prefs.value.hidden)

        store.update { setTabShown(it, TabId.FEEDS, false) }
        assertTrue(kv[TabPrefsStore.PREFS_KEY]!!.contains("feeds"))
        assertTrue(store.prefs.value.hidden.contains(TabId.FEEDS))
    }
}
