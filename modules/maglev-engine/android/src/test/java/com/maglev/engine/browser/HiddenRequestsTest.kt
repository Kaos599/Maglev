package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HiddenRequestsTest {
    private val site = "https://site.test"
    private val other = "https://player.test"

    @Test fun aFrameGetsOnlyWhatItsOwnSiteAskedFor() {
        val h = HiddenRequests()
        assertTrue(h.put("https://cdn.test/play?w=1", "$site/watch/7", "*/*"))
        assertTrue(h.put("https://cdn.test/other", "$other/", "*/*"))
        assertEquals(listOf("https://cdn.test/play?w=1"), h.take(site, alone = true))
        assertTrue("each address once", h.take(site, alone = true).isEmpty())
        assertEquals(listOf("https://cdn.test/other"), h.take(other, alone = false))
    }

    @Test fun aRequestWithNoRefererWaitsForAPageOfOneSite() {
        val h = HiddenRequests()
        h.put("https://cdn.test/play", null, null)
        assertTrue(h.take(site, alone = false).isEmpty())
        assertEquals(listOf("https://cdn.test/play"), h.take(site, alone = true))
    }

    @Test fun aRunOfPiecesIsLeftOut() {
        val h = HiddenRequests()
        assertTrue(h.put("https://cdn.test/f7/list", "$site/", "*/*"))
        assertTrue(h.put("https://cdn.test/s/1", "$site/", "*/*"))
        assertTrue(h.put("https://cdn.test/s/2", "$site/", "*/*"))
        assertFalse(h.put("https://cdn.test/s/3", "$site/", "*/*"))
        assertFalse(h.put("https://cdn.test/s/4", "$site/", "*/*"))
        assertEquals(listOf("https://cdn.test/f7/list"), h.take(site, alone = true))
    }

    @Test fun qualitiesThatDifferInTheirQueryAreNoRun() {
        val h = HiddenRequests()
        for (q in 1..4) assertTrue(h.put("https://cdn.test/list?q=$q", "$site/", "*/*"))
        assertFalse("a live reload is the same address", h.put("https://cdn.test/list?q=1&_HLS_msn=4", "$site/", "*/*"))
        assertEquals(4, h.take(site, alone = true).size)
    }

    @Test fun onlyWhatCouldBeAPlaylistIsKept() {
        fun may(url: String, accept: String? = "*/*") = HiddenRequests.mayBePlaylist(url, accept)
        assertTrue(may("https://cdn.test/a"))
        assertTrue("a playlist hides behind another ending", may("https://cdn.test/a.jpg"))
        assertTrue("a service worker's own", may("https://cdn.test/a.m3u8"))
        assertTrue(may("https://cdn.test/a", null))
        assertFalse(may("http://cdn.test/a"))
        assertFalse(may("https://cdn.test/app.js?v=2"))
        assertFalse(may("https://cdn.test/seg1.m4s"))
        assertFalse(may("https://cdn.test/a", "image/avif,image/webp,*/*;q=0.8"))
        assertFalse(may("https://cdn.test/a", "text/event-stream"))
        assertFalse("a frame's own look", may("https://cdn.test/a", StreamSniff.INSPECTION_ACCEPT))
        assertFalse(may("https://cdn.test/" + "x".repeat(2048)))
    }

    @Test fun aPageKeepsAndHandsOutALimitedNumber() {
        val h = HiddenRequests()
        fun name(i: Int) = i.toString(26).map { 'a' + it.digitToInt(26) }.joinToString("")
        for (i in 0 until 100) h.put("https://cdn.test/" + name(i), "$site/", "*/*")
        val first = h.take(site, alone = true)
        assertEquals(HiddenRequests.MAX_HELD, first.size)
        assertEquals("the oldest gave way", "https://cdn.test/" + name(36), first.first())
        var total = first.size
        for (i in 100 until 900) {
            h.put("https://cdn.test/" + name(i), "$site/", "*/*")
            if (i % 50 == 0) total += h.take(site, alone = true).size
        }
        assertTrue(total <= HiddenRequests.MAX_HANDED + HiddenRequests.MAX_HELD)
        h.clear()
        assertTrue("another page starts again", h.put("https://cdn.test/a", "$site/", "*/*"))
    }

    @Test fun aSiteIsItsSchemeHostAndPort() {
        assertEquals("https://a.test", HiddenRequests.siteOf("https://A.test/x/y?z#q"))
        assertEquals("https://a.test:8443", HiddenRequests.siteOf("https://a.test:8443"))
        assertEquals("https://a.test", HiddenRequests.siteOf("https://me@a.test/"))
        assertNull(HiddenRequests.siteOf("null"))
        assertNull(HiddenRequests.siteOf(null))
    }
}
