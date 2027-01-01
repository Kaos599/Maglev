package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ManifestAdmissionsTest {
    @Test fun directAndSniffShareOneChargeInEitherOrder() {
        for (sources in listOf(listOf("network", "stream-sniff"), listOf("stream-sniff", "network"))) {
            val admissions = ManifestAdmissions()
            val tracker = FoundTracker()
            val first = "https://media.invalid/manifest.m3u8?channel=one&sig=a%2Fb"
            val type = FoundClassifier.classifyByMime(first, "application/vnd.apple.mpegurl")!!
            for (source in sources) {
                assertTrue(admissions.admit(first))
                tracker.add(FoundClassifier.item(first, type, source, "https://page.invalid/", "", userAgent = source)!!)
            }
            assertEquals(1, tracker.size())
            assertEquals(setOf("network", "stream-sniff"), tracker.drain().single().userAgents.toSet())
            for (n in 2..8) assertTrue(admissions.admit("https://media.invalid/manifest.m3u8?channel=$n"))
            assertTrue("a previously admitted request can still add metadata", admissions.admit(first))
            val made = mutableListOf<String>()
            assertTrue("the newest video is listed", admissions.admit("https://media.invalid/manifest.m3u8?channel=9", drop = { made.add(it) }))
            assertEquals("the oldest one makes room", listOf(FoundClassifier.idOf(FoundClassifier.requestAddress(first)!!)), made)
        }
    }

    @Test fun groupAndPageLimitsSurviveDuplicatesAndResetOnNavigation() {
        val admissions = ManifestAdmissions()
        for (n in 1..4) {
            val u = "https://media.invalid/manifest?channel=one&token=$n"
            assertTrue(admissions.admit(u))
            assertTrue(admissions.admit(u))
        }
        assertFalse(admissions.admit("https://media.invalid/manifest?channel=one&token=5"))
        assertTrue(admissions.admit("https://media.invalid/manifest?channel=two&token=5"))
        admissions.clear()
        for (n in 1..100) assertTrue(admissions.admit("https://h$n.invalid/manifest"))
        var went = 0
        assertTrue(admissions.admit("https://h101.invalid/manifest", drop = { went++ }))
        assertEquals("the page never holds more than its limit", 1, went)
        assertTrue(admissions.admit("https://h2.invalid/manifest"))
        admissions.clear()
        assertTrue(admissions.admit("https://h101.invalid/manifest"))
    }

    @Test fun requestBytesStayDistinctButFragmentsDoNotSpendAgain() {
        val admissions = ManifestAdmissions()
        val first = "https://media.invalid/master.m3u8?sig=a%2Fb&&"
        assertTrue(admissions.admit(first))
        assertTrue(admissions.admit(first + "#player"))
        assertTrue(admissions.admit("https://media.invalid/master.m3u8?sig=a%2fb&&"))
        assertTrue(admissions.admit("https://media.invalid/master.m3u8?sig=a%2Fb&"))
        for (n in 4..8) assertTrue(admissions.admit("https://media.invalid/master.m3u8?channel=$n"))
        assertFalse(admissions.admit("https://media.invalid/master.m3u8?channel=9", keep = { true }))
        assertTrue(admissions.admit(first))
    }

    @Test fun askingForRoomTakesNone() {
        val admissions = ManifestAdmissions()
        for (n in 1..8) {
            val url = "https://media.invalid/v$n/list"
            assertTrue(admissions.hasRoom(url))
            assertTrue("asking took no place", admissions.admit(url))
        }
        assertFalse("no row goes for it", admissions.hasRoom("https://media.invalid/v9/list"))
        assertTrue("one that is listed keeps its place", admissions.hasRoom("https://media.invalid/v1/list"))
        assertTrue(admissions.hasRoom("https://other.invalid/list"))
        assertTrue(admissions.admit("https://media.invalid/v9/list"))
        assertFalse("nor does one that made room come back this way", admissions.hasRoom("https://media.invalid/v1/list"))
    }

    private fun id(url: String) = FoundClassifier.idOf(FoundClassifier.requestAddress(url)!!)

    @Test fun whatPlaysNeverMakesRoomAndARowReturnsOnce() {
        val admissions = ManifestAdmissions()
        val videos = (1..10).map { "https://media.invalid/v$it/master.m3u8" }
        val out = mutableListOf<String>()
        for (v in videos.take(9)) assertTrue(admissions.admit(v, keep = { it == id(videos[0]) }, drop = { out.add(it) }))
        assertEquals(listOf(id(videos[1])), out)
        assertTrue("the page went back to it", admissions.admit(videos[1]))
        for (v in videos.drop(2)) admissions.admit(v)
        for (v in videos.take(1) + videos.drop(2)) admissions.admit(v)
        assertFalse("nine channels asked for in turn do not push each other out for ever",
            (1..20).all { n -> var moved = false; admissions.admit(videos[n % 9], drop = { moved = true }); moved })
    }

    @Test fun whatAMainPlaylistNamesTakesNoPlace() {
        val admissions = ManifestAdmissions()
        val main = "https://media.invalid/p0/master.m3u8"
        val parts = (1..6).map { "https://media.invalid/p0/$it.m3u8" }
        assertTrue(admissions.admit(main))
        for (p in parts.take(3)) assertTrue(admissions.admit(p))
        admissions.names(id(main), parts)
        for (p in parts) assertTrue(admissions.admit(p, main = id(main)))
        val out = mutableListOf<String>()
        for (n in 1..7) assertTrue(admissions.admit("https://media.invalid/p$n/master.m3u8", drop = { out.add(it) }))
        assertTrue("eight videos fit", out.isEmpty())
        assertTrue(admissions.admit("https://media.invalid/p8/master.m3u8", drop = { out.add(it) }))
        assertEquals(listOf(id(main)), out)
        assertFalse("a quality does not outlive its video", admissions.admit(parts[0], main = id(main)))
    }

    @Test fun concurrentObservationsChargeTheSameRequestOnce() {
        val admissions = ManifestAdmissions()
        val pool = Executors.newFixedThreadPool(8)
        val start = CountDownLatch(1)
        try {
            val results = (1..40).map {
                pool.submit<Boolean> { start.await(); admissions.admit("https://media.invalid/master.m3u8?sig=one") }
            }
            start.countDown()
            assertTrue(results.all { it.get(5, TimeUnit.SECONDS) })
            for (n in 2..8) assertTrue(admissions.admit("https://media.invalid/master.m3u8?channel=$n", drop = { throw AssertionError("charged twice") }))
            assertFalse(admissions.admit("https://media.invalid/master.m3u8?channel=9", keep = { true }))
        } finally {
            pool.shutdownNow()
        }
    }

    @Test fun aQualityThatPlaysKeepsItsPlaceAmongHundreds() {
        val admissions = ManifestAdmissions()
        val main = id("https://media.invalid/p0/master.m3u8")
        val parts = (0..ManifestAdmissions.MAX_PARTS).map { "https://media.invalid/p0/$it.m3u8" }
        val out = mutableListOf<String>()
        for (p in parts) assertTrue(admissions.admit(p, main = main, keep = { it == id(parts[0]) }, drop = { out.add(it) }))
        assertEquals(listOf(id(parts[1])), out)
    }
}
