package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class RouteMatcherTest {
    @Test
    fun rootMatchesTheTransfersTab() {
        val match = RouteMatcher.match("/")
        assertNotNull(match)
        assertEquals("/", match!!.destination.id)
        assertEquals(emptyMap<String, String>(), match.params)
    }

    @Test
    fun exactPathKeepsNoParams() {
        val match = RouteMatcher.match("/settings/about")
        assertEquals("/settings/about", match!!.destination.id)
        assertEquals(emptyMap<String, String>(), match.params)
    }

    @Test
    fun dynamicSegmentIsCaptured() {
        val match = RouteMatcher.match("/torrent/abc123")
        assertEquals("/torrent/[id]", match!!.destination.id)
        assertEquals(mapOf("id" to "abc123"), match.params)
    }

    @Test
    fun queryAndFragmentAreIgnored() {
        val match = RouteMatcher.match("/download/xyz?x=1#top")
        assertEquals("/download/[id]", match!!.destination.id)
        assertEquals(mapOf("id" to "xyz"), match.params)
    }

    @Test
    fun trailingSlashDoesNotMatter() {
        assertEquals("/settings/about", RouteMatcher.match("/settings/about/")!!.destination.id)
    }

    @Test
    fun unknownPathIsNull() {
        assertNull(RouteMatcher.match("/no/such/screen"))
    }

    @Test
    fun wrongArityIsNull() {
        assertNull(RouteMatcher.match("/torrent"))
    }

    @Test
    fun stringHrefKeepsItsDecodedQuery() {
        val href = RouteMatcher.resolveHref("/add-torrent?source=x%20y&from=share")
        assertEquals("/add-torrent", href.id)
        assertEquals(mapOf("source" to "x y", "from" to "share"), href.params)
    }

    @Test
    fun plusIsASpaceAndTheFirstValueWins() {
        assertEquals("a b", RouteMatcher.resolveHref("/settings?q=a+b&q=second").params["q"])
    }

    @Test
    fun aKeyWithoutAValueIsEmpty() {
        assertEquals(mapOf("flag" to ""), RouteMatcher.resolveHref("/settings?flag").params)
    }

    @Test
    fun emptyPairsAreSkipped() {
        assertEquals(mapOf("x" to "1"), RouteMatcher.resolveHref("/settings?&x=1&&").params)
    }

    @Test
    fun aBadEscapeStaysAsWritten() {
        assertEquals("%ZZ", RouteMatcher.resolveHref("/settings?q=%ZZ").params["q"])
        // Invalid UTF-8 is malformed too, as decodeURIComponent says.
        assertEquals("%FF", RouteMatcher.resolveHref("/settings?q=%FF").params["q"])
    }

    @Test
    fun theFragmentIsDropped() {
        val href = RouteMatcher.resolveHref("/settings#about?x=1")
        assertEquals("/settings", href.id)
        assertEquals(emptyMap<String, String>(), href.params)
    }

    @Test
    fun aPathResolvesToItsRoutePattern() {
        val href = RouteMatcher.resolveHref("/download/dl_abc")
        assertEquals("/download/[id]", href.id)
        assertEquals(mapOf("id" to "dl_abc"), href.params)
    }

    @Test
    fun pathAndQueryParamsMerge() {
        assertEquals(mapOf("id" to "dl_abc", "tab" to "files"), RouteMatcher.resolveHref("/download/dl_abc?tab=files").params)
    }

    @Test
    fun thePathWinsOverASameNamedQuery() {
        assertEquals("dl_abc", RouteMatcher.resolveHref("/download/dl_abc?id=zzz").params["id"])
    }

    @Test
    fun anUnknownPathKeepsItsOwnId() {
        val href = RouteMatcher.resolveHref("/no/such?x=1")
        assertEquals("/no/such", href.id)
        assertEquals(mapOf("x" to "1"), href.params)
    }

    @Test
    fun objectHrefFillsItsSlots() {
        val href = RouteMatcher.resolveHref("/download/[id]", mapOf("id" to "dl_abc"))
        assertEquals("/download/[id]", href.id)
        assertEquals(mapOf("id" to "dl_abc"), href.params)
    }
}
