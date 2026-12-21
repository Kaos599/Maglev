package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The Browser settings hub's read of `maglev.browser.prefs.v1`: the same tolerant normalization
 * as utils/prefs/browser.ts (`normalizeBrowserPrefs`) for the fields its summaries show.
 */
class BrowserPrefsStateTest {
    @Test
    fun `a missing payload is every default`() {
        val p = browserPrefsOf(null)
        assertEquals(BrowserPrefsData(), p)
        assertEquals(true, p.adBlock)
        assertEquals("duckduckgo", p.searchEngine)
        assertEquals(100, p.browserTextZoom)
        assertEquals("ask", p.popupPolicy)
        assertEquals(true, p.httpsFirst)
    }

    @Test
    fun `the switch rules are the hook's (_ne_false means on)`() {
        val p = browserPrefsOf(
            """{"adBlock":false,"darkPages":false,"showFrequentSites":false,"showBookmarksOnStart":false,
                "privateBrowsing":true,"saveHistory":false,"hideSmallFiles":false,"httpsFirst":false}""",
        )
        assertEquals(false, p.adBlock)
        assertEquals(false, p.darkPages)
        assertEquals(false, p.showFrequentSites)
        assertEquals(false, p.showBookmarksOnStart)
        assertEquals(true, p.privateBrowsing)
        assertEquals(false, p.saveHistory)
        assertEquals(false, p.hideSmallFiles)
        assertEquals(false, p.httpsFirst)
    }

    @Test
    fun `text zoom is clamped to 50 to 200 and rounded to five`() {
        assertEquals(115, browserPrefsOf("""{"browserTextZoom":117}""").browserTextZoom)
        assertEquals(200, browserPrefsOf("""{"browserTextZoom":500}""").browserTextZoom)
        assertEquals(50, browserPrefsOf("""{"browserTextZoom":-5}""").browserTextZoom)
        assertEquals(100, browserPrefsOf("""{"browserTextZoom":"large"}""").browserTextZoom)
    }

    @Test
    fun `an unknown pop-up policy reads as ask`() {
        assertEquals("allow", browserPrefsOf("""{"popupPolicy":"allow"}""").popupPolicy)
        assertEquals("block", browserPrefsOf("""{"popupPolicy":"block"}""").popupPolicy)
        assertEquals("ask", browserPrefsOf("""{"popupPolicy":"later"}""").popupPolicy)
    }

    @Test
    fun `a known custom engine keeps its selection`() {
        val raw =
            """{"customEngines":[{"id":"sx","name":"SearXNG","template":"https://searx.example/search?q=%s"}],
                "searchEngine":"custom:sx"}"""
        val p = browserPrefsOf(raw)
        assertEquals("custom:sx", p.searchEngine)
        assertEquals("SearXNG", p.customEngines.single().name)
    }

    @Test
    fun `an unknown or broken engine falls back to DuckDuckGo`() {
        assertEquals("duckduckgo", browserPrefsOf("""{"searchEngine":"custom:gone"}""").searchEngine)
        // A template without a real host is dropped by normalizeCustomEngines, so the selection is unknown too.
        val broken =
            """{"customEngines":[{"id":"bad","name":"Bad","template":"not a search address"}],
                "searchEngine":"custom:bad"}"""
        assertEquals("duckduckgo", browserPrefsOf(broken).searchEngine)
        assertEquals(emptyList<Any>(), browserPrefsOf(broken).customEngines)
    }
}
