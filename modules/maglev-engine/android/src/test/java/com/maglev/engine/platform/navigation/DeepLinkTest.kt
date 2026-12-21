package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Deep links against the route registry: what a link resolves to and every value it carries. */
class DeepLinkTest {
    @Test
    fun `a plain path resolves`() {
        val link = DeepLinks.resolve("/settings/about")!!
        assertEquals("/settings/about", link.destination.id)
        assertEquals(emptyMap<String, String>(), link.params)
    }

    @Test
    fun `a dynamic segment is captured`() {
        val link = DeepLinks.resolve("/torrent/abc123")!!
        assertEquals("/torrent/[id]", link.destination.id)
        assertEquals(mapOf("id" to "abc123"), link.params)
    }

    @Test
    fun `a maglev url is its path`() {
        assertEquals("/torrent/abc", DeepLinks.pathOf("maglev://torrent/abc"))
        assertEquals("/settings/about", DeepLinks.pathOf("maglev:///settings/about"))
        assertEquals("/settings/about", DeepLinks.pathOf("/settings/about"))
        assertEquals("/settings/about", DeepLinks.pathOf("settings/about"))
        assertEquals("/", DeepLinks.pathOf("maglev://"))
    }

    @Test
    fun `query values are params and are decoded`() {
        val link = DeepLinks.resolve("/add-torrent?source=maglev%3A%2F%2Fabc&from=share")!!
        assertEquals("/add-torrent", link.destination.id)
        assertEquals("maglev://abc", link.params["source"])
        assertEquals("share", link.params["from"])
    }

    @Test
    fun `a query value wins over a captured one`() {
        val link = DeepLinks.resolve("/torrent/abc?id=xyz")!!
        assertEquals("xyz", link.params["id"])
    }

    @Test
    fun `a repeated query key keeps the last value`() {
        assertEquals(mapOf("a" to "2"), DeepLinks.queryOf("?a=1&a=2"))
    }

    @Test
    fun `a malformed escape is kept as written`() {
        assertEquals("%zz", DeepLinks.queryOf("?q=%zz")["q"])
    }

    @Test
    fun `fragment and empty pairs are ignored`() {
        assertEquals(mapOf("x" to "1"), DeepLinks.queryOf("/a?x=1#top"))
        assertEquals(emptyMap<String, String>(), DeepLinks.queryOf("/a?&"))
    }

    @Test
    fun `a non-router scheme is not a link`() {
        assertNull(DeepLinks.pathOf("https://example.com/torrent/1"))
        assertNull(DeepLinks.pathOf("magnet:?xt=urn:btih:abc"))
        assertNull(DeepLinks.pathOf("content://media/1"))
    }

    @Test
    fun `an unknown path resolves to nothing`() {
        assertNull(DeepLinks.resolve("/no/such/screen"))
        assertNull(DeepLinks.resolve("maglev://from/tile"))
        assertNull(DeepLinks.resolve(""))
    }
}
