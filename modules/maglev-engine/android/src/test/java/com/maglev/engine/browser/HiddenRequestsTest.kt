package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HiddenRequestsTest {
    private val site = "https://site.test"
    private val other = "https://player.test"
    private val age = HiddenRequests.MIN_AGE_MS

    private fun HiddenRequests.ask(url: String, at: Long = 0, referer: String? = "$site/", hasRange: Boolean = false) =
        put(url, referer, "*/*", hasRange, at)

    /** What a player does once it has read a playlist. */
    private fun HiddenRequests.pieces(folder: String, at: Long = 1, referer: String? = "$site/") {
        for (i in 1..3) ask("$folder/s$i.m4s", at, referer)
    }

    @Test fun aFrameGetsOnlyWhatItsOwnSiteAskedFor() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/a/play?w=1", referer = "$site/watch/7")
        h.ask("https://cdn.test/b/other", referer = "$other/")
        h.pieces("https://cdn.test/a")
        h.pieces("https://cdn.test/b", referer = "$other/")
        assertEquals(listOf("https://cdn.test/a/play?w=1"), h.take(site, alone = true, now = age))
        assertTrue("each address once", h.take(site, alone = true, now = age).isEmpty())
        assertEquals(listOf("https://cdn.test/b/other"), h.take(other, alone = false, now = age))
    }

    @Test fun aRequestWithNoRefererWaitsForAPageOfOneFrame() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/a/play", referer = null)
        h.pieces("https://cdn.test/a", referer = null)
        assertTrue(h.take(site, alone = false, now = age).isEmpty())
        assertEquals(listOf("https://cdn.test/a/play"), h.take(site, alone = true, now = age))
        // A worker can fetch the list for a page that fetches the pieces itself.
        h.ask("https://cdn.test/b/play", referer = null)
        h.pieces("https://cdn.test/b")
        assertEquals(listOf("https://cdn.test/b/play"), h.take(site, alone = true, now = age))
    }

    @Test fun aRequestsOwnAgeDecides() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/a/first", 0)
        h.pieces("https://cdn.test/a", 1)
        h.ask("https://cdn.test/b/late", age - 100)
        h.pieces("https://cdn.test/b", age - 50)
        assertEquals(1L, h.nextIn(age - 1, later = false))
        assertTrue(h.take(site, alone = true, now = age - 1).isEmpty())
        assertEquals(listOf("https://cdn.test/a/first"), h.take(site, alone = true, now = age))
        assertEquals("the other one waits for its own time", age - 100, h.nextIn(age, later = true))
        assertEquals(listOf("https://cdn.test/b/late"), h.take(site, alone = true, now = 2 * age - 100))
        assertNull(h.nextIn(2 * age, later = false))
    }

    @Test fun whatNoPlayerUsedIsNeverHandedOut() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/api/next")
        h.ask("https://cdn.test/v/one/list")
        h.ask("https://cdn.test/list")
        h.pieces("https://cdn.test/v/two")
        h.pieces("https://cdn.test/v/one", referer = "$other/")
        for (i in 1..3) h.ask("https://cdn.test/api/item/$i")
        assertTrue(h.take(site, alone = true, now = 9 * age).isEmpty())
        assertNull(h.nextIn(0, later = false))
    }

    @Test fun piecesFromBeforeSayNothing() {
        val h = HiddenRequests()
        h.pieces("https://cdn.test/a", 0)
        h.ask("https://cdn.test/a/wait", 5)
        assertTrue(h.take(site, alone = true, now = 9 * age).isEmpty())
        assertFalse(h.ask("https://cdn.test/a/s4.m4s", 6))
        assertFalse(h.ask("https://cdn.test/a/s5.m4s", 6))
        assertTrue("the third one tells", h.ask("https://cdn.test/a/s6.m4s", 6))
        assertEquals(1, h.take(site, alone = true, now = 9 * age).size)
    }

    @Test fun aPollIsNeverHandedOut() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/a/poll?t=1")
        h.pieces("https://cdn.test/a")
        h.ask("https://cdn.test/a/poll?t=2", 2)
        h.ask("https://cdn.test/a/poll?t=3", 3)
        h.ask("https://cdn.test/a/live", 4)
        h.pieces("https://cdn.test/a/x", 5)
        h.ask("https://cdn.test/a/live?_HLS_msn=4", 6)
        assertTrue(h.take(site, alone = true, now = 9 * age).isEmpty())
    }

    @Test fun aRunOfPiecesIsLeftOut() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/f7/list")
        for (i in 1..4) h.ask("https://cdn.test/f7/$i")
        h.pieces("https://cdn.test/f7")
        assertEquals(listOf("https://cdn.test/f7/list"), h.take(site, alone = true, now = age))
    }

    @Test fun aRequestForAPartIsAPieceAndNoPlaylist() {
        val h = HiddenRequests()
        h.ask("https://cdn.test/a/list")
        h.ask("https://cdn.test/a/part", hasRange = true)
        for (i in 1..3) h.ask("https://cdn.test/a/s$i.mp4", 1, hasRange = true)
        assertEquals(listOf("https://cdn.test/a/list"), h.take(site, alone = true, now = age))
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
        assertTrue(HiddenRequests.isPiece("https://cdn.test/seg1.m4s?t=1"))
        assertFalse("no number", HiddenRequests.isPiece("https://cdn.test/init.mp4"))
        assertFalse(HiddenRequests.isPiece("https://cdn.test/item/7"))
    }

    @Test fun aPageKeepsALimitedNumber() {
        val h = HiddenRequests()
        fun name(i: Int) = i.toString(26).map { 'a' + it.digitToInt(26) }.joinToString("")
        for (i in 0 until 100) h.ask("https://cdn.test/a/" + name(i))
        h.pieces("https://cdn.test/a")
        val first = h.take(site, alone = true, now = age)
        assertEquals(HiddenRequests.MAX_HELD, first.size)
        assertEquals("the oldest gave way", "https://cdn.test/a/" + name(36), first.first())
        for (i in 100 until 2000) h.ask("https://cdn.test/a/" + name(i))
        h.pieces("https://cdn.test/a/b", 2)
        assertTrue("past the limit nothing is kept", h.take(site, alone = true, now = 9 * age).isEmpty())
        h.clear()
        h.ask("https://cdn.test/a/b")
        h.pieces("https://cdn.test/a")
        assertEquals("another page starts again", 1, h.take(site, alone = true, now = age).size)
    }

    @Test fun aSiteIsItsSchemeHostAndPort() {
        assertEquals("https://a.test", HiddenRequests.siteOf("https://A.test/x/y?z#q"))
        assertEquals("https://a.test:8443", HiddenRequests.siteOf("https://a.test:8443"))
        assertEquals("https://a.test", HiddenRequests.siteOf("https://me@a.test/"))
        assertNull(HiddenRequests.siteOf("null"))
        assertNull(HiddenRequests.siteOf(null))
    }

    @Test fun onlyTheOneFrameASiteEverHadIsAskedAboutIt() {
        val f = FrameSites()
        f.add(site)
        assertTrue(f.only(site) && f.alone(site) && f.holds(site))
        f.add(other)
        assertTrue(f.only(site) && f.only(other))
        assertFalse(f.alone(site))
        f.add(site)
        assertFalse("its other frame may have asked", f.only(site))
        assertTrue(f.only(other) && f.holds(site))
        f.add(null)
        assertFalse("a frame that hides its site can be any", f.only(other))
        f.clear()
        assertFalse(f.holds(site) || f.only(site))
    }

    @Test fun pastTheLimitAFrameCouldBeOfAnySite() {
        val f = FrameSites()
        f.add(site)
        for (i in 1..FrameSites.MAX) f.add("https://s$i.test")
        assertFalse(f.only(site))
        assertTrue("so a request for a site this page did not note is no other tab's either", f.holds("https://elsewhere.test"))
    }
}
