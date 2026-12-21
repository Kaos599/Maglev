package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The address helpers against vectors taken from utils/browserUrl.ts and utils/browser/popups.ts. */
internal class BrowserUrlTest {
    @Test
    fun `what was typed becomes an address, a magnet or a search`() {
        assertEquals(BrowserTarget.Empty, toBrowserUrl("   "))
        assertEquals(BrowserTarget.Magnet("magnet:?xt=urn:btih:abc"), toBrowserUrl("magnet:?xt=urn:btih:abc"))
        assertEquals(BrowserTarget.Url("https://example.com/a?b=1"), toBrowserUrl("https://example.com/a?b=1"))
        assertEquals(BrowserTarget.Url("http://example.com"), toBrowserUrl("http://example.com"))
        // A bare host gets https, or http when https first is on so the view can try and fall back.
        assertEquals(BrowserTarget.Url("https://example.com"), toBrowserUrl("example.com"))
        assertEquals(BrowserTarget.Url("http://example.com"), toBrowserUrl("example.com", httpsFirst = true))
        // A port is never tried as https first.
        assertEquals(BrowserTarget.Url("https://example.com:8080"), toBrowserUrl("example.com:8080", httpsFirst = true))
        // localhost and IP literals stay http.
        assertEquals(BrowserTarget.Url("http://localhost:3000"), toBrowserUrl("localhost:3000"))
        assertEquals(BrowserTarget.Url("http://127.0.0.1/x"), toBrowserUrl("127.0.0.1/x"))
        // Anything else is a search, other schemes included.
        assertEquals(BrowserTarget.Url("https://html.duckduckgo.com/html/?q=hello%20world"), toBrowserUrl("hello world"))
        assertEquals(BrowserTarget.Url("https://html.duckduckgo.com/html/?q=javascript%3Aalert(1)"), toBrowserUrl("javascript:alert(1)"))
        assertEquals(
            BrowserTarget.Url("https://www.google.com/search?q=maglev"),
            toBrowserUrl("maglev", engine = "google"),
        )
    }

    @Test
    fun `a custom engine is used when it is the saved one`() {
        val custom = CustomEngine("k", "Kagi", "https://kagi.com/search?q=%s")
        assertEquals(BrowserTarget.Url("https://kagi.com/search?q=a%20b"), toBrowserUrl("a b", engine = "custom:k", customs = listOf(custom)))
    }

    @Test
    fun `encodeUriComponent matches the JavaScript escapes`() {
        assertEquals("a%20b", encodeUriComponent("a b"))
        assertEquals("a-b_c.d!e~f*g'h(i)", encodeUriComponent("a-b_c.d!e~f*g'h(i)"))
        assertEquals("a%26b%3Dc%2Fd%3F", encodeUriComponent("a&b=c/d?"))
        assertEquals("%C3%A9", encodeUriComponent("é"))
        assertEquals("%F0%9F%9A%80", encodeUriComponent("\uD83D\uDE80"))
    }

    @Test
    fun `the host is read without credentials or a port`() {
        assertEquals("example.com", hostOf("https://user:pass@Example.COM:8080/x"))
        assertEquals("[::1]", hostOf("http://[::1]:8080/"))
        assertEquals("", hostOf(""))
        assertEquals("", hostOf(null))
    }

    @Test
    fun `the site key drops www and the allow list matches subdomains`() {
        assertEquals("example.com", siteKey("www.Example.com"))
        assertTrue(isAllowedHost(listOf("example.com"), "m.example.com"))
        assertTrue(isAllowedHost(listOf("example.com"), "example.com"))
        assertFalse(isAllowedHost(listOf("example.com"), "notexample.com"))
        assertFalse(isAllowedHost(listOf("example.com"), ""))
        assertEquals(listOf("example.com"), toggleAllowedHost(emptyList(), "www.Example.com"))
        assertEquals(emptyList<String>(), toggleAllowedHost(listOf("example.com"), "m.example.com"))
    }

    @Test
    fun `a notice is at most one per gap`() {
        assertTrue(noticeAllowed(0, 100))
        assertFalse(noticeAllowed(100, 200))
        assertTrue(noticeAllowed(100, 6000))
    }

    @Test
    fun `the redirect site key is the registrable part, but one label more under a hosting provider`() {
        assertEquals("example.com", redirectSiteKey("https://a.example.com/x"))
        assertEquals("example.co.uk", redirectSiteKey("https://x.example.co.uk/"))
        assertEquals("alice.github.io", redirectSiteKey("https://alice.github.io/page"))
        assertEquals("github.io", redirectSiteKey("https://github.io/"))
        assertEquals(listOf("a.com"), setRedirectBlock(emptyList(), "a.com", true))
        assertEquals(emptyList<String>(), setRedirectBlock(listOf("a.com"), "a.com", false))
    }

    @Test
    fun `a search address is https with one placeholder in the query`() {
        assertEquals(Checked.Ok("https://x.com/search?q=%s"), validateSearchTemplate("https://x.com/search?q=%s"))
        assertEquals(Checked.Failed(EngineErrors.NOT_HTTPS), validateSearchTemplate("http://x.com/?q=%s"))
        assertEquals(Checked.Failed(EngineErrors.NO_PLACEHOLDER), validateSearchTemplate("https://x.com/?q="))
        assertEquals(Checked.Failed(EngineErrors.ADDRESS_EMPTY), validateSearchTemplate("  "))
        assertEquals(Checked.Failed(EngineErrors.INVALID), validateSearchTemplate("https://%s.com/?q=%s"))
        assertEquals(Checked.Ok("My Engine"), validateEngineName("  My   Engine "))
        assertEquals(Checked.Failed(EngineErrors.NAME_EMPTY), validateEngineName(" "))
    }

    @Test
    fun `the saved engines are cleaned and a broken selection falls back`() {
        val saved =
            listOf(
                mapOf("id" to "abc", "name" to " Kagi ", "template" to "https://kagi.com/s?q=%s"),
                mapOf("id" to "bad id", "name" to "X", "template" to "https://x.com/?q=%s"),
                mapOf("id" to "abc", "name" to "Repeat", "template" to "https://x.com/?q=%s"),
                "junk",
            )
        val engines = normalizeCustomEngines(saved)
        assertEquals(listOf(CustomEngine("abc", "Kagi", "https://kagi.com/s?q=%s")), engines)
        assertTrue(isKnownEngine("custom:abc", engines))
        assertFalse(isKnownEngine("custom:zzz", engines))
        assertEquals("https://kagi.com/s?q=%s", resolveEngine("custom:abc", engines).template)
        assertEquals("https://html.duckduckgo.com/html/?q=%s", resolveEngine("gone", engines).template)
        assertEquals("https://html.duckduckgo.com/html/?q=%s", resolveEngine(null).template)
    }
}
