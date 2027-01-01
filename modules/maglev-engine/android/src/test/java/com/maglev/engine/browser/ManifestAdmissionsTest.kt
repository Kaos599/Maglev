package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ManifestAdmissionsTest {
    private fun admissions(perHost: Int = 8) = ManifestAdmissions(StreamSniffGate(perHost))

    @Test fun directAndSniffShareOneChargeInEitherOrder() {
        for (sources in listOf(listOf("network", "stream-sniff"), listOf("stream-sniff", "network"))) {
            val admissions = admissions()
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
        val admissions = admissions()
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

    @Test fun aLivePlayerThatAddsTheTimeDoesNotFillTheServer() {
        val admissions = ManifestAdmissions()
        val out = mutableListOf<String>()
        val rows = (1..60).count { admissions.admit("https://media.invalid/live.m3u8?channel=1&_=$it", drop = { id -> out.add(id) }) }
        assertEquals(StreamSniffGate.MAX_PER_GROUP, rows)
        assertTrue("and the rows stand still", out.isEmpty())
    }

    @Test fun requestBytesStayDistinctButFragmentsDoNotSpendAgain() {
        val admissions = admissions()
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
        val admissions = admissions()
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
        val admissions = admissions()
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
        val admissions = admissions()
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
        val admissions = admissions()
        val main = id("https://media.invalid/p0/master.m3u8")
        val parts = (0..ManifestAdmissions.MAX_PARTS).map { "https://media.invalid/p0/$it.m3u8" }
        val out = mutableListOf<String>()
        for (p in parts) assertTrue(admissions.admit(p, main = main, keep = { it == id(parts[0]) }, drop = { out.add(it) }))
        assertEquals(listOf(id(parts[1])), out)
    }

    private class Feed(perHost: Int) {
        val admissions = ManifestAdmissions(StreamSniffGate(perHost))
        val tracker = FoundTracker()
        val type = FoundClassifier.classifyByMime("https://media.invalid/a", "application/vnd.apple.mpegurl")!!
        var playing = emptySet<String>()

        fun url(video: Int, name: String) = "https://media.invalid/feed/$video/$name.m3u8"
        fun id(url: String) = FoundClassifier.idOf(FoundClassifier.requestAddress(url)!!)
        private val keep: (String) -> Boolean = { it in tracker.withMains(playing) }

        fun ask(video: Int, name: String) {
            val url = url(video, name)
            if (admissions.admit(url, tracker.mainRow(url), keep) { tracker.drop(setOf(it)) }) {
                tracker.add(FoundClassifier.item(url, type, "network", "https://page.invalid/", "")!!)
            }
        }

        fun read(video: Int) {
            val main = url(video, "master")
            val parts = listOf("video", "audio").map { url(video, it) }
            tracker.names(main, parts)
            admissions.names(id(main), parts, keep, { tracker.restore(it) }) { tracker.drop(setOf(it)) }
        }

        /** The rows of the list: what a listed main playlist names is folded into it. */
        fun rows(): Set<String> {
            val ids = tracker.snapshot().map { it.id }.toSet()
            return tracker.snapshot().filter { tracker.mainRow(it.url) !in ids }.map { it.url }.toSet()
        }
    }

    @Test fun aFeedListsEveryVideoOnceItsMainPlaylistsAreRead() {
        for (order in listOf(listOf("master", "video", "audio"), listOf("video", "audio", "master"))) {
            for (perHost in listOf(10, StreamSniffGate.MAX_PER_HOST)) for (late in listOf(true, false)) for (backwards in listOf(true, false)) {
                val feed = Feed(perHost)
                feed.ask(1, "master")
                feed.playing = setOf(feed.id(feed.url(1, "master")))
                for (v in 1..10) {
                    for (name in order) feed.ask(v, name)
                    if (!late) feed.read(v)
                }
                if (late) for (v in if (backwards) 10 downTo 1 else 1..10) feed.read(v)
                assertEquals("$order $perHost late=$late", (1..10).map { feed.url(it, "master") }.toSet(), feed.rows())
            }
        }
    }

    @Test fun aFeedNobodyCanReadStillListsEveryVideo() {
        val feed = Feed(StreamSniffGate.MAX_PER_HOST)
        for (v in 1..10) for (name in listOf("master", "video", "audio")) feed.ask(v, name)
        assertTrue(feed.rows().containsAll((1..10).map { feed.url(it, "master") }))
    }

    @Test fun aPlaceThatComesFreeGoesToTheNewestThatWaits() {
        val feed = Feed(3)
        for (v in 1..4) feed.ask(v, "master")
        feed.ask(4, "video")
        assertEquals(setOf(3, 4).map { feed.url(it, "master") }.toSet() + feed.url(4, "video"), feed.rows())
        feed.tracker.drain()
        feed.tracker.drainRemoved()
        feed.read(4)
        assertEquals((2..4).map { feed.url(it, "master") }.toSet(), feed.rows())
        assertTrue("the list hears of the row again", feed.tracker.drain().any { it.url == feed.url(2, "master") })
        feed.read(4)
        assertEquals("nothing else returns", 3, feed.rows().size)
    }
}
