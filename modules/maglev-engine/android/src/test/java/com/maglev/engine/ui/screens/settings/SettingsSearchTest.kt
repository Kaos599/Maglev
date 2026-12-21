package com.maglev.engine.ui.screens.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Kotlin search against the TypeScript one (utils/settingsIndex.ts), query by query: the
 * expected ids below are what searchSettings returns on the RN side for the same index.
 * Plus the focus match (components/settings/settingsFocusMatch.ts).
 */
class SettingsSearchTest {
    @Test
    fun `norm drops punctuation and case`() {
        assertEquals("wifi", norm("Wi-Fi"))
        assertEquals("18", norm("18+"))
        assertEquals("realdebrid", norm("Real-Debrid"))
    }

    @Test
    fun `stem turns a family of words into one`() {
        assertEquals("shar", stem("share"))
        assertEquals("shar", stem("shared"))
        assertEquals("shar", stem("sharing"))
        assertEquals("plug", stem("plugged"))
        assertEquals("pass", stem("passes"))
        assertEquals("call", stem("calls"))
        assertEquals("wifi", stem("wifi"))
    }

    @Test
    fun `edit distance allows a swap as one edit`() {
        assertEquals(3, editDistance("kitten", "sitting"))
        assertEquals(1, editDistance("wfi", "wifi"))
        assertEquals(1, editDistance("wifi", "wiif"))
        assertEquals(0, editDistance("dark", "dark"))
    }

    @Test
    fun `an empty or junk query finds nothing`() {
        assertEquals(emptyList<SettingEntry>(), searchSettings(""))
        assertEquals(emptyList<SettingEntry>(), searchSettings("   "))
        assertEquals(emptyList<SettingEntry>(), searchSettings("zzzz"))
    }

    @Test
    fun `wifi finds the network rows, in the RN order`() {
        assertEquals(
            listOf("network-wifi-only", "speed-boost", "watch-mobile-data", "network-share-mobile", "network-lsd", "updates-mode"),
            searchSettings("wifi").map { it.id },
        )
    }

    @Test
    fun `wifi, Wi-Fi and wi fi are the same query`() {
        val expected = searchSettings("wifi").map { it.id }
        assertEquals(expected, searchSettings("Wi-Fi").map { it.id })
        assertEquals(expected, searchSettings("wi fi").map { it.id })
    }

    @Test
    fun `dark finds the appearance mode and the browser page`() {
        assertEquals(
            listOf("browser-dark-pages", "appearance-mode", "browser-hub-general", "appearance-accent", "appearance-app-icon", "updates-highlights"),
            searchSettings("dark").map { it.id },
        )
    }

    @Test
    fun `battery finds the power rows through its synonym group`() {
        assertEquals(
            listOf("power-pause-below", "power-charging-only", "downloads-close-when-done", "speed-boost-charging"),
            searchSettings("battery").map { it.id },
        )
    }

    @Test
    fun `a pinned entry leads for its whole query`() {
        assertEquals("storage-folder", searchSettings("folder").first().id)
    }

    @Test
    fun `stop finds the Stop Maglev row on this hub`() {
        val first = searchSettings("stop").first()
        assertEquals("settings-stop-maglev", first.id)
        assertEquals("/settings", first.route)
    }

    @Test
    fun `a typo still finds the row`() {
        assertTrue(searchSettings("wifu").any { it.id == "network-wifi-only" })
    }

    @Test
    fun `at most 30 results`() {
        assertTrue(searchSettings("the").size <= MAX_RESULTS)
    }

    @Test
    fun `focus anchors are row first, then section`() {
        val keys = listOf(rowKey("Max active downloads"), sectionKey("Adding downloads"), rowKey("Other"))
        assertEquals(rowKey("Max active downloads"), pickAnchor(FocusTarget("Max active downloads", "Adding downloads"), keys))
        assertEquals(rowKey("Max active downloads"), pickAnchor(FocusTarget("  max ACTIVE  downloads "), keys))
        assertEquals(sectionKey("Adding downloads"), pickAnchor(FocusTarget("Missing", "Adding downloads"), keys))
        assertNull(pickAnchor(FocusTarget("Missing", "Nope"), keys))
        assertNull(pickAnchor(FocusTarget("Missing"), keys))
        assertNull(pickAnchor(null, keys))
    }

    @Test
    fun `a focus id becomes the row title and section to look for`() {
        val target = focusTargetOf("settings-stop-maglev")
        assertNotNull(target)
        assertEquals("Stop Maglev", target!!.title)
        assertNull(focusTargetOf("no-such-setting"))
        assertNull(focusTargetOf(null))
    }
}
