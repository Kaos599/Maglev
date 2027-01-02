package com.maglev.engine.browser

import org.junit.Assert.*
import org.junit.Test

class LegacyPlaylistsTest {
    private val declarations = LegacyPlaylists<Int>()
    private fun report(grant: String, vararg paths: String) =
        """{"declarations":"$grant","items":[${paths.joinToString { """{"url":"https://example.org/$it","title":"  Episode 2 "}""" }}]}"""

    @Test fun watchEndpointNeedsAFullPathMatchAndAGrant() {
        val grant = declarations.grant(1)
        val data = report(grant, "watch/m3u8?x=2", "abc/WATCH/M3U8/", "watch/m3u8/fake", "d?next=/watch/m3u8")
        assertNull(declarations.read(2, data))
        assertEquals(2, declarations.read(1, data)!!.size)
    }

    @Test fun acceptsOnlyExplicitPlaylistsForCurrentGrant() {
        val grant = declarations.grant(1)
        val data = report(grant, "a.m3u8?x=2", "b.MPD", "c.mp4", "d?name=.mpd")
        assertNull(declarations.read(2, data))
        val rows = declarations.read(1, data)!!
        assertEquals(2, rows.size)
        assertEquals("Episode 2", rows.first().playerTitle)
        assertEquals(rows, declarations.read(1, data))
        assertTrue(declarations.read(1, report(grant))!!.isEmpty())
        declarations.revoke(1)
        declarations.grant(1)
        assertNull(declarations.read(1, data))
    }

    @Test fun rejectsNonWebAddressesAndEmbeddedCredentials() {
        val grant = declarations.grant(1)
        val report = report(grant, "index.m3u8")
        for (prefix in listOf("ftp://", "file://", "https://name@", "content://")) {
            assertTrue(declarations.read(1, report.replace("https://", prefix))!!.isEmpty())
        }
        assertEquals(1, declarations.read(1, report.replace("https://", "http://"))!!.size)
    }

    @Test fun rescanAndFrameReplacementCannotRefillThePageAllowance() {
        for (frame in 1..4) {
            val grant = declarations.grant(frame)
            val paths = Array(8) { "$frame-$it.mpd" }
            assertEquals(8, declarations.read(frame, report(grant, *paths))!!.size)
            val next = declarations.grant(frame)
            assertNull(declarations.read(frame, report(grant, *paths)))
            assertEquals(8, declarations.read(frame, report(next, *paths))!!.size)
            assertTrue(declarations.read(frame, report(next, "more.mpd"))!!.isEmpty())
            declarations.revoke(frame)
        }
        val extra = declarations.grant(5)
        assertTrue(declarations.read(5, report(extra, "extra.mpd"))!!.isEmpty())
        declarations.clear()
        assertNull(declarations.read(5, report(extra, "extra.mpd")))
        assertEquals(1, declarations.read(5, report(declarations.grant(5), "extra.mpd"))!!.size)
    }
}
