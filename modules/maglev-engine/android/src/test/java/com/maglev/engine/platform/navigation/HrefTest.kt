package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Href resolution against the TypeScript facade's resolveHref (nav.ts): a string is a path
 * plus its decoded query, an object fills its slots, the path wins a shared name and the first
 * repeated query value wins.
 */
class HrefTest {
    @Test
    fun `a string href keeps its query as decoded params`() {
        val resolved = resolveHref(Href.Path("/add-torrent?source=x%20y&from=share"))
        assertEquals("/add-torrent", resolved.id)
        assertEquals(mapOf("source" to "x y", "from" to "share"), resolved.params)
    }

    @Test
    fun `a path resolves to its route pattern`() {
        val resolved = resolveHref(Href.Path("/download/dl_abc"))
        assertEquals("/download/[id]", resolved.id)
        assertEquals(mapOf("id" to "dl_abc"), resolved.params)
    }

    @Test
    fun `path and query params merge`() {
        assertEquals("files", resolveHref(Href.Path("/download/dl_abc?tab=files")).params["tab"])
    }

    @Test
    fun `the path wins over a same-named query`() {
        assertEquals("dl_abc", resolveHref(Href.Path("/download/dl_abc?id=zzz")).params["id"])
    }

    @Test
    fun `a repeated query key keeps the first value`() {
        assertEquals(mapOf("a" to "1"), resolveHref(Href.Path("/settings?a=1&a=2")).params)
    }

    @Test
    fun `a named href fills its slots`() {
        val resolved = resolveHref(Href.Named("/torrent/[id]", mapOf("id" to "abc")))
        assertEquals("/torrent/[id]", resolved.id)
        assertEquals(mapOf("id" to "abc"), resolved.params)
    }

    @Test
    fun `a named href keeps a param the path does not name`() {
        val resolved = resolveHref(Href.Named("/settings/tips", mapOf("topic" to "network")))
        assertEquals("/settings/tips", resolved.id)
        assertEquals(mapOf("topic" to "network"), resolved.params)
    }

    @Test
    fun `a named href's path value wins over its param`() {
        val resolved = resolveHref(Href.Named("/download/dl_abc", mapOf("id" to "zzz")))
        assertEquals("/download/[id]", resolved.id)
        assertEquals("dl_abc", resolved.params["id"])
    }

    @Test
    fun `an unmatched path is kept as written`() {
        val resolved = resolveHref(Href.Path("/no/such/screen?x=1"))
        assertEquals("/no/such/screen", resolved.id)
        assertEquals(mapOf("x" to "1"), resolved.params)
    }

    @Test
    fun `the fragment is not part of the path or the query`() {
        val resolved = resolveHref(Href.Path("/settings#top"))
        assertEquals("/settings", resolved.id)
        assertEquals(emptyMap<String, String>(), resolved.params)
    }

    @Test
    fun `a plus is a space in a query and a bad escape stays`() {
        assertEquals("a b", resolveHref(Href.Path("/settings?q=a+b")).params["q"])
        assertEquals("%zz", resolveHref(Href.Path("/settings?q=%zz")).params["q"])
    }
}
