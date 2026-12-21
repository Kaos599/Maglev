package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The browser prefs holder: the TypeScript defaults and tolerant reads, one payload, and the
 * site lists written back without losing a field this screen never read.
 */
class BrowserPrefsStateTest {
    @Test
    fun `an empty payload reads as the TS defaults`() {
        for (raw in listOf(null, "", "{}", "not json")) {
            val p = browserPrefsOf(raw)
            assertTrue("adBlock on: $raw", p.adBlock)
            assertTrue(p.hideSmallFiles)
            assertTrue(p.nameFilesAfterPage)
            assertTrue(p.saveHistory)
            assertTrue(p.showFrequentSites)
            assertTrue(p.showBookmarksOnStart)
            assertFalse(p.privateBrowsing)
            assertFalse(p.desktopMode)
            assertEquals("duckduckgo", p.searchEngine)
            assertEquals("ask", p.popupPolicy)
            assertEquals(emptyList<String>(), p.allowAdsHosts)
        }
    }

    @Test
    fun `a saved value wins, and an unknown popup policy reads as ask`() {
        val p = browserPrefsOf("""{"adBlock":false,"privateBrowsing":true,"popupPolicy":"sometimes","searchEngine":"brave"}""")
        assertFalse(p.adBlock)
        assertTrue(p.privateBrowsing)
        assertEquals("ask", p.popupPolicy)
        assertEquals("brave", p.searchEngine)
        assertEquals("block", browserPrefsOf("""{"popupPolicy":"block"}""").popupPolicy)
    }

    @Test
    fun `site lists are normalised like normalizeSiteList`() {
        val p =
            browserPrefsOf(
                """{"allowAdsHosts":["https://www.Example.com/path","example.com"," m.foo.com ",7,"","baz.com:8080"]}""",
            )
        assertEquals(listOf("example.com", "foo.com", "baz.com"), p.allowAdsHosts)
    }

    @Test
    fun `custom engines keep only the usable ones, in order`() {
        val p =
            browserPrefsOf(
                """{"customEngines":[
                  {"id":"a","name":"Mine","template":"https://s.example/?q=%s"},
                  {"id":"a","name":"Mine again","template":"https://s.example/?q=%s"},
                  {"id":"b","name":"No placeholder","template":"https://s.example/"},
                  {"id":"c","name":"Not https","template":"http://s.example/?q=%s"}
                ]}""",
            )
        assertEquals(listOf("a"), p.customEngines.map { it.id })
        assertEquals("https://s.example/?q=%s", p.customEngines[0].template)
    }

    @Test
    fun `a patch keeps every field it does not touch`() {
        val raw = """{"adBlock":true,"futureField":{"x":1},"popupAllowHosts":["a.com"]}"""
        val next = browserPrefsWith(raw, mapOf("adBlock" to false))
        val body = com.maglev.engine.util.Json.parseObject(next)
        assertEquals(false, body["adBlock"])
        assertEquals(1L, com.maglev.engine.util.Json.long((body["futureField"] as Map<*, *>)["x"]))
        assertEquals(listOf("a.com"), body["popupAllowHosts"])
    }

    @Test
    fun `a host matches itself and its subdomains, never a lookalike`() {
        assertTrue(hostAllowed("example.com", listOf("example.com")))
        assertTrue(hostAllowed("m.example.com", listOf("example.com")))
        assertFalse(hostAllowed("notexample.com", listOf("example.com")))
        assertFalse(hostAllowed("", listOf("example.com")))
        // A leading www. or m. on either side is ignored, like normalizeSiteHost.
        assertTrue(hostAllowed("www.example.com", listOf("m.example.com")))
    }

    @Test
    fun `a saved site drops one www or m prefix, as normalizeSiteHost does`() {
        assertEquals("example.com", savedSite("https://www.example.com/x"))
        assertEquals("example.com", savedSite("m.example.com"))
        // Only one prefix: the TS rule removes www or m once, so this keeps the m.
        assertEquals("m.example.com", savedSite("www.m.example.com"))
        assertEquals("example.com", savedSite("..example.com"))
        assertEquals("", savedSite(""))
    }

    @Test
    fun `adding and removing a site matches on the normalised form`() {
        val list = addSiteHost(emptyList(), "https://www.example.com/x")
        assertEquals(listOf("example.com"), list)
        assertEquals(list, addSiteHost(list, "m.example.com"))
        assertEquals(emptyList<String>(), removeSiteHost(list, "www.example.com"))
    }

    @Test
    fun `the store reads the one key and writes one patch back`() {
        var saved: String? = """{"adBlock":true,"keepMe":"yes","allowAdsHosts":["other.com"]}"""
        val written = mutableListOf<Pair<String, String>>()
        val store =
            BrowserPrefsStore(
                read = { key ->
                    assertEquals(BROWSER_PREFS_KEY, key)
                    saved
                },
                write = { key, value ->
                    written += key to value
                    saved = value
                },
            )
        store.reload()
        assertTrue(store.prefs.value.adBlock)

        store.setAdsAllowed("www.example.com", allowed = true)
        assertEquals(BROWSER_PREFS_KEY, written.last().first)
        assertEquals(listOf("other.com", "example.com"), store.prefs.value.allowAdsHosts)
        val body = com.maglev.engine.util.Json.parseObject(saved)
        assertEquals("yes", body["keepMe"])

        // Allowing the site again is a no-op, not a duplicate.
        store.setAdsAllowed("example.com", allowed = true)
        assertEquals(listOf("other.com", "example.com"), store.prefs.value.allowAdsHosts)

        store.setAdsAllowed("example.com", allowed = false)
        assertEquals(listOf("other.com"), store.prefs.value.allowAdsHosts)
    }

    @Test
    fun `a redirect key is the registrable host, shared suffixes apart`() {
        assertEquals("example.com", redirectSiteKey("https://www.example.com/x"))
        assertEquals("bbc.co.uk", redirectSiteKey("https://m.bbc.co.uk/news"))
        assertEquals("alice.github.io", redirectSiteKey("https://alice.github.io/x"))
        assertEquals("192.168.1.4", redirectSiteKey("http://192.168.1.4:8080"))
    }

    @Test
    fun `redirect blocking writes the site key and removes it again`() {
        var saved: String? = """{"keepMe":1}"""
        val store = BrowserPrefsStore(read = { saved }, write = { _, value -> saved = value })
        store.reload()
        store.setRedirectBlocked("https://www.example.com/x", blocked = true)
        assertEquals(listOf("example.com"), store.prefs.value.redirectBlockHosts)
        store.setRedirectBlocked("example.com", blocked = true)
        assertEquals(listOf("example.com"), store.prefs.value.redirectBlockHosts)
        store.setRedirectBlocked("https://m.example.com/", blocked = false)
        assertEquals(emptyList<String>(), store.prefs.value.redirectBlockHosts)
        assertEquals(1L, com.maglev.engine.util.Json.long(com.maglev.engine.util.Json.parseObject(saved)["keepMe"]))
    }

    @Test
    fun `a popup choice moves a site between the two lists`() {
        var saved: String? = """{"popupAllowHosts":["a.com"],"popupBlockHosts":["b.com"]}"""
        val store = BrowserPrefsStore(read = { saved }, write = { _, value -> saved = value })
        store.reload()
        store.setPopupSite("b.com", "allow")
        assertEquals(listOf("a.com", "b.com"), store.prefs.value.popupAllowHosts)
        assertEquals(emptyList<String>(), store.prefs.value.popupBlockHosts)

        store.setPopupSite("a.com", "block")
        assertEquals(listOf("b.com"), store.prefs.value.popupAllowHosts)
        assertEquals(listOf("a.com"), store.prefs.value.popupBlockHosts)
    }
}
