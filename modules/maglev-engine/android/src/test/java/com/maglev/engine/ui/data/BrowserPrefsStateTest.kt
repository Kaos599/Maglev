package com.maglev.engine.ui.data

import com.maglev.engine.util.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The browser prefs parse and write against utils/prefs/browser.ts. */
internal class BrowserPrefsStateTest {
    @Test
    fun `nothing saved reads as every default`() {
        assertEquals(BrowserUiPrefs(), browserPrefsOf(emptyMap()))
        assertEquals(BrowserUiPrefs(), browserPrefsOf(mapOf("ok" to false)))
        assertTrue(BrowserUiPrefs().adBlock)
        assertTrue(BrowserUiPrefs().httpsFirst)
        assertEquals("ask", BrowserUiPrefs().popupPolicy)
    }

    @Test
    fun `each saved field is read with the TypeScript fallback`() {
        val raw =
            mapOf(
                "adBlock" to false,
                "allowAdsHosts" to listOf("WWW.Example.com", " example.com ", 3, ""),
                "desktopMode" to true,
                "popupPolicy" to "allow",
                "popupAllowHosts" to listOf("https://www.Example.com/x"),
                "popupBlockHosts" to listOf("m.spam.com", "spam.com"),
                "redirectBlockHosts" to listOf("https://alice.github.io/a"),
                "privateBrowsing" to true,
                "searchEngine" to "google",
                "httpsFirst" to false,
                "openLinksInGroup" to true,
            )
        val prefs = browserPrefsOf(raw)
        assertFalse(prefs.adBlock)
        // Allowed sites are only lower-cased, exactly as the RN store keeps them.
        assertEquals(listOf("www.example.com", "example.com"), prefs.allowAdsHosts)
        assertTrue(prefs.desktopMode)
        assertEquals("allow", prefs.popupPolicy)
        assertEquals(listOf("example.com"), prefs.popupAllowHosts)
        assertEquals(listOf("spam.com"), prefs.popupBlockHosts)
        assertEquals(listOf("alice.github.io"), prefs.redirectBlockHosts)
        assertTrue(prefs.privateBrowsing)
        assertEquals("google", prefs.searchEngine)
        assertFalse(prefs.httpsFirst)
        assertTrue(prefs.openLinksInGroup)
    }

    @Test
    fun `an unknown popup policy or search engine falls back`() {
        assertEquals("ask", browserPrefsOf(mapOf("popupPolicy" to "nonsense")).popupPolicy)
        assertEquals("duckduckgo", browserPrefsOf(mapOf("searchEngine" to "removed")).searchEngine)
        val custom = listOf(mapOf("id" to "k", "name" to "Kagi", "template" to "https://kagi.com/s?q=%s"))
        val prefs = browserPrefsOf(mapOf("searchEngine" to "custom:k", "customEngines" to custom))
        assertEquals("custom:k", prefs.searchEngine)
        assertEquals(listOf(CustomEngine("k", "Kagi", "https://kagi.com/s?q=%s")), prefs.customEngines)
    }

    @Test
    fun `a write keeps the fields this model does not know`() {
        val raw = Json.toJson(mapOf("filterLists" to listOf("easyprivacy"), "adBlock" to true, "browserTextZoom" to 115))
        val next = browserPrefsOf(browserPrefsBody(raw)).copy(adBlock = false, popupPolicy = "block")
        val body = browserPrefsBody(browserPrefsJson(raw, next))
        assertEquals(listOf("easyprivacy"), body["filterLists"])
        assertEquals(115, body["browserTextZoom"])
        assertEquals(false, body["adBlock"])
        assertEquals("block", body["popupPolicy"])
    }

    @Test
    fun `the store reads once and writes a change into the same payload`() {
        var saved: String? = null
        val store = BrowserPrefsStore({ saved }, { saved = it })
        assertEquals(BrowserUiPrefs(), store.prefs.value)
        store.update { it.copy(privateBrowsing = true) }
        assertTrue(store.prefs.value.privateBrowsing)
        assertTrue(saved != null)
        assertTrue(browserPrefsOf(browserPrefsBody(saved)).privateBrowsing)
        // A no-op change writes nothing.
        val before = saved
        store.update { it }
        assertEquals(before, saved)
    }
}
