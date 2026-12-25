package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class MediaHostsTest {
    private val page = "https://www.site.test/watch?v=1"

    @Before fun empty() = MediaHosts.clear()

    @Test fun aPageKeepsTheLatestAddressOfEachHost() {
        MediaHosts.note(page, "https://cdn.other.test/a/1.ts")
        MediaHosts.note("$page#t=10", "https://cdn.other.test/a/2.ts")
        MediaHosts.note(page, "https://keys.third.test/k")
        MediaHosts.note("https://www.site.test/watch?v=2", "https://else.test/1.ts")
        assertEquals(setOf("https://cdn.other.test/a/2.ts", "https://keys.third.test/k"), MediaHosts.seenOn(page).map { it.url }.toSet())
        assertTrue(MediaHosts.seenOn("https://unknown.test/").isEmpty())
        assertTrue(MediaHosts.seenOn(null).isEmpty())
    }

    @Test fun aHostKeepsWhetherItsTabLetOtherSitesKeepCookies() {
        MediaHosts.note(page, "https://cdn.other.test/1.ts", others = true)
        assertEquals(listOf(MediaHosts.Seen("https://cdn.other.test/1.ts", true)), MediaHosts.seenOn(page))
        MediaHosts.note(page, "https://cdn.other.test/2.ts")
        assertEquals(listOf(MediaHosts.Seen("https://cdn.other.test/2.ts", false)), MediaHosts.seenOn(page))
    }

    @Test fun aPrivateSessionKeepsItsOwnListAndForgetsItWhenItCloses() {
        MediaHosts.note(page, "https://cdn.site.test/1.ts")
        MediaHosts.note(page, "https://private.site.test/1.ts", session = "marker-1")
        MediaHosts.note(page, "https://later.site.test/1.ts", session = "marker-10")
        assertEquals(listOf("https://cdn.site.test/1.ts"), MediaHosts.seenOn(page).map { it.url })
        assertEquals(listOf("https://private.site.test/1.ts"), MediaHosts.seenOn(page, "marker-1").map { it.url })
        MediaHosts.forget("marker-1")
        assertTrue(MediaHosts.seenOn(page, "marker-1").isEmpty())
        assertEquals(1, MediaHosts.seenOn(page, "marker-10").size)
        assertEquals(1, MediaHosts.seenOn(page).size)
    }

    @Test fun aLongListForgetsTheHostNotUsedForLongest() {
        for (n in 1..8) MediaHosts.note(page, "https://h$n.test/1.ts")
        MediaHosts.note(page, "https://h1.test/2.ts")
        MediaHosts.note(page, "https://h9.test/1.ts")
        val got = MediaHosts.seenOn(page).map { it.url }
        assertEquals(8, got.size)
        assertTrue("https://h1.test/2.ts" in got && "https://h9.test/1.ts" in got)
        assertFalse("https://h2.test/1.ts" in got)
    }

    @Test fun onlyWhatAPlayerAsksForCounts() {
        assertTrue(MediaHosts.isMedia("https://a.test/seg-1.TS?x=1", false, null))
        assertTrue(MediaHosts.isMedia("https://a.test/keys/1.key", false, null))
        assertTrue(MediaHosts.isMedia("https://a.test/blob", true, null))
        assertTrue(MediaHosts.isMedia("https://a.test/play", false, "video"))
        assertFalse(MediaHosts.isMedia("https://ads.test/pixel.gif", false, "image"))
        assertFalse(MediaHosts.isMedia("https://a.test/app.js?f=1.ts", false, null))
        assertFalse(MediaHosts.isMedia("https://a.test/v1.2/collect", false, null))
    }
}
