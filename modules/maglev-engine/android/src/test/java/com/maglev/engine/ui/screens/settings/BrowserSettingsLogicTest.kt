package com.maglev.engine.ui.screens.settings

import com.maglev.engine.ui.data.BrowserPrefsData
import com.maglev.engine.ui.screens.settings.browser.BrowserRowAction
import com.maglev.engine.ui.screens.settings.browser.BrowserSettingsCopy
import com.maglev.engine.ui.screens.settings.browser.browserSections
import com.maglev.engine.ui.screens.settings.browser.browserSummaries
import com.maglev.engine.ui.screens.settings.browser.importMessage
import com.maglev.engine.ui.screens.settings.browser.popupShort
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Browser settings hub's rows and summary lines: the same order, the same words as
 * app/settings/browser.tsx and constants/browserSettingsCopy.ts hubSummaries.
 */
class BrowserSettingsLogicTest {
    @Test
    fun `every section and row, in the RN order`() {
        val sections = browserSections(BrowserPrefsData(), hasBookmarks = false)
        assertEquals(listOf("Browsing", "Privacy and safety", "Your pages", "More"), sections.map { it.title })
        assertEquals(listOf(2, 2, 4, 1), sections.map { it.rows.size })
        assertEquals(
            listOf("General", "Start page", "Privacy and site data", "Ads and pop-ups", "Bookmarks", "Import bookmarks", "Export bookmarks", "History", "Found files and security"),
            sections.flatMap { it.rows }.map { it.title },
        )
        assertEquals(
            listOf("settings", "grid", "lock", "shield", "bookmark", "download", "upload", "clock", "interface"),
            sections.flatMap { it.rows }.map { it.icon },
        )
    }

    @Test
    fun `the navigation rows keep their routes`() {
        val rows = browserSections(BrowserPrefsData(), hasBookmarks = true).flatMap { it.rows }
        assertEquals(
            listOf(
                "/settings/browser-general",
                "/settings/browser-start",
                "/settings/browser-privacy",
                "/settings/browser-blocking",
                "/browser-bookmarks",
                null,
                null,
                "/browser-history",
                "/settings/browser-more",
            ),
            rows.map { (it.action as? BrowserRowAction.Open)?.route },
        )
        assertEquals(BrowserRowAction.ImportBookmarks, rows[5].action)
        assertEquals(BrowserRowAction.ExportBookmarks, rows[6].action)
    }

    @Test
    fun `export is disabled until one bookmark is saved`() {
        val export = { has: Boolean -> browserSections(BrowserPrefsData(), has).flatMap { it.rows }[6] }
        assertFalse(export(false).enabled)
        assertTrue(export(true).enabled)
        // Every other row stays enabled.
        assertTrue(browserSections(BrowserPrefsData(), false).flatMap { it.rows }.filterIndexed { i, _ -> i != 6 }.all { it.enabled })
    }

    @Test
    fun `the subtitles are the RN rows' subtitles`() {
        val rows = browserSections(BrowserPrefsData(), hasBookmarks = false).flatMap { it.rows }
        assertEquals("From an HTML file or Safari's ZIP.", rows[5].subtitle)
        assertEquals("Save them as an HTML file.", rows[6].subtitle)
        assertNull(rows[4].subtitle)
        assertNull(rows[7].subtitle)
    }

    @Test
    fun `the default summaries are the RN hub lines`() {
        val s = browserSummaries(BrowserPrefsData())
        assertEquals("DuckDuckGo · Text 100% · Dark pages on", s.general)
        assertEquals("Often visited sites · Bookmarks", s.startPage)
        assertEquals("Private browsing off · History saved", s.privacy)
        assertEquals("Ads blocked · Pop-ups: Ask", s.blocking)
        assertEquals("Hide small files · Https when possible", s.more)
    }

    @Test
    fun `a changed pref changes its one line`() {
        val s =
            browserSummaries(
                BrowserPrefsData(
                    adBlock = false,
                    searchEngine = "google",
                    browserTextZoom = 115,
                    darkPages = false,
                    showFrequentSites = false,
                    showBookmarksOnStart = false,
                    privateBrowsing = true,
                    popupPolicy = "block",
                    hideSmallFiles = false,
                    httpsFirst = false,
                ),
            )
        assertEquals("Google · Text 115% · Dark pages off", s.general)
        assertEquals("Nothing shown", s.startPage)
        assertEquals("Private browsing on · History not saved", s.privacy)
        assertEquals("Ads allowed · Pop-ups: Block", s.blocking)
        assertEquals("Show small files · Addresses as typed", s.more)
    }

    @Test
    fun `history not saved also with private browsing off`() {
        assertEquals("Private browsing off · History not saved", browserSummaries(BrowserPrefsData(saveHistory = false)).privacy)
    }

    @Test
    fun `the pop-up word`() {
        assertEquals("Ask", popupShort("ask"))
        assertEquals("Block", popupShort("block"))
        assertEquals("Allow", popupShort("allow"))
        assertEquals("Ask", popupShort("anything"))
    }

    @Test
    fun `the import line covers the added, duplicate, cap and file-limit cases`() {
        assertEquals("Added 312 bookmarks. 18 were already there.", importMessage(312, 18, 0))
        assertEquals("Added 1 bookmark.", importMessage(1, 0, 0))
        assertEquals("Added 2 bookmarks. 1 was already there.", importMessage(2, 1, 0))
        assertEquals("All 18 bookmarks were already there.", importMessage(0, 18, 0))
        assertEquals("That bookmark was already there.", importMessage(0, 1, 0))
        assertEquals("Added 4,982 bookmarks. The rest didn't fit: Maglev keeps up to 5,000.", importMessage(4982, 0, 30))
        assertEquals("Bookmarks are full. Maglev keeps up to 5,000.", importMessage(0, 0, 30))
        assertEquals("Added 1 bookmark. Only the first 50,000 links in the file were read.", importMessage(1, 0, 0, truncated = true))
        assertEquals("All 2 bookmarks were already there. Only the first 50,000 links in the file were read.", importMessage(0, 2, 0, truncated = true))
    }

    @Test
    fun `the saved file line counts one or many`() {
        assertEquals("Saved 1 bookmark.", BrowserSettingsCopy.savedMessage(1))
        assertEquals("Saved 4,982 bookmarks.", BrowserSettingsCopy.savedMessage(4982))
    }
}
