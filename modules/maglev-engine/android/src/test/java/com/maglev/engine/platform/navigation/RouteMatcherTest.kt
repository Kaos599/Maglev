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
}
