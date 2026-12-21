package com.maglev.engine.ui.screens.feeds

import com.maglev.engine.ui.data.Feed
import com.maglev.engine.ui.data.FeedItem
import com.maglev.engine.ui.data.FeedState
import com.maglev.engine.ui.data.FeedStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedsLogicTest {
    private val now = 1_700_000_000_000L
    private val feed = Feed("feed_1", "My Feed", "https://example.com/feed.xml")
    private val other = Feed("feed_2", "Other", "https://other.test/rss")

    // --- formatBytes: the vectors of scripts/test-format.js -------------------------------------

    @Test fun formatBytesVectors() {
        assertEquals("1 B", FeedsLogic.formatBytes(1))
        assertEquals("412 MB", FeedsLogic.formatBytes(412L * 1024 * 1024))
        assertEquals("1.2 GB", FeedsLogic.formatBytes((1.2 * 1024 * 1024 * 1024).toLong()))
        assertEquals("45.5 MB", FeedsLogic.formatBytes((45.5 * 1024 * 1024).toLong()))
        assertEquals("1.0 GB", FeedsLogic.formatBytes((1023.96 * 1024 * 1024).toLong()))
        assertEquals("0 B", FeedsLogic.formatBytes(0))
        assertEquals("0 B", FeedsLogic.formatBytes(-1))
    }

    // --- relativeTime ---------------------------------------------------------------------------

    @Test fun relativeTimeUnits() {
        val s = 1000L
        assertEquals("", FeedsLogic.relativeTime(null, now))
        assertEquals("just now", FeedsLogic.relativeTime(now - 10 * s, now))
        assertEquals("5 min ago", FeedsLogic.relativeTime(now - 5 * 60 * s, now))
        assertEquals("2 h ago", FeedsLogic.relativeTime(now - 2 * 60 * 60 * s, now))
        assertEquals("3 d ago", FeedsLogic.relativeTime(now - 3 * 24 * 60 * 60 * s, now))
        assertEquals("2 mo ago", FeedsLogic.relativeTime(now - 70L * 24 * 60 * 60 * s, now))
        assertEquals("1 y ago", FeedsLogic.relativeTime(now - 400L * 24 * 60 * 60 * s, now))
        // A date in the future is never negative.
        assertEquals("just now", FeedsLogic.relativeTime(now + 60 * s, now))
    }

    // --- one row's meta line --------------------------------------------------------------------

    @Test fun metaLineJoinsWhatItKnows() {
        val at = now - 2 * 60 * 60 * 1000
        assertEquals("1.0 KB · 2 h ago · My Feed", FeedsLogic.metaLine(1024, at, "My Feed", hasSource = true, now = now))
        assertEquals("2 h ago · My Feed", FeedsLogic.metaLine(null, at, "My Feed", hasSource = true, now = now))
        assertEquals("My Feed", FeedsLogic.metaLine(null, null, "My Feed", hasSource = true, now = now))
        // No torrent link is said last, after the meta; with no meta the separator is still the RN's.
        assertEquals("My Feed · No torrent link", FeedsLogic.metaLine(null, null, "My Feed", hasSource = false, now = now))
    }

    @Test fun summaryCountsFeedsAndNewItems() {
        assertEquals("1 feed · 0 new", FeedsCopy.summary(1, 0))
        assertEquals("3 feeds · 5 new", FeedsCopy.summary(3, 5))
    }

    // --- the list -------------------------------------------------------------------------------

    @Test fun visibleItemsMergeFeedsNewestFirst() {
        val a = FeedItem("a", feed.id, "A", null, publishedAt = 100)
        val b = FeedItem("b", feed.id, "B", null, publishedAt = 300)
        val c = FeedItem("c", other.id, "C", null, publishedAt = 200)
        val states = mapOf(
            feed.id to FeedState(FeedStatus.OK, listOf(a, b)),
            other.id to FeedState(FeedStatus.OK, listOf(c)),
        )
        assertEquals(listOf("b", "c", "a"), FeedsLogic.visibleItems(listOf(feed, other), ALL_FEEDS, states).map { it.id })
        assertEquals(listOf("b", "a"), FeedsLogic.visibleItems(listOf(feed, other), feed.id, states).map { it.id })
        // No date sorts last, not first.
        val undated = FeedItem("z", feed.id, "Z", null, publishedAt = null)
        val withUndated = states + (feed.id to FeedState(FeedStatus.OK, listOf(a, undated)))
        assertEquals(listOf("a", "z"), FeedsLogic.visibleItems(listOf(feed), feed.id, withUndated).map { it.id })
    }

    @Test fun loadingAnyReadsTheVisibleFeeds() {
        val ok = mapOf(feed.id to FeedState(FeedStatus.OK, emptyList()))
        assertTrue(FeedsLogic.loadingAny(listOf(feed), ALL_FEEDS, emptyMap())) // never loaded
        assertTrue(FeedsLogic.loadingAny(listOf(feed), ALL_FEEDS, mapOf(feed.id to FeedState(FeedStatus.LOADING))))
        assertFalse(FeedsLogic.loadingAny(listOf(feed), ALL_FEEDS, ok))
        assertFalse(FeedsLogic.loadingAny(listOf(feed), ALL_FEEDS, mapOf(feed.id to FeedState(FeedStatus.ERROR))))
        // Another feed's loading does not count when one feed is selected.
        assertFalse(FeedsLogic.loadingAny(listOf(feed, other), feed.id, ok + (other.id to FeedState(FeedStatus.LOADING))))
    }

    @Test fun erroredFeedsKeepListOrderAndFollowTheSelection() {
        val states = mapOf(
            other.id to FeedState(FeedStatus.ERROR, emptyList(), "boom"),
            feed.id to FeedState(FeedStatus.ERROR, emptyList(), "boom"),
        )
        assertEquals(listOf(feed, other), FeedsLogic.erroredFeeds(listOf(feed, other), ALL_FEEDS, states))
        // A selected feed shows only its own error, as the RN's visibleFeeds filter does.
        assertEquals(listOf(other), FeedsLogic.erroredFeeds(listOf(feed, other), other.id, states))
    }

    @Test fun isAddedReadsTheSessionAndTheList() {
        val item = FeedItem("i1", feed.id, "T", "magnet:x", infoHash = "abc")
        assertTrue(FeedsLogic.isAdded(setOf("${feed.id}:i1"), emptySet(), item))
        assertTrue(FeedsLogic.isAdded(emptySet(), setOf("abc"), item))
        assertFalse(FeedsLogic.isAdded(emptySet(), setOf("other"), item))
        assertFalse(FeedsLogic.isAdded(emptySet(), emptySet(), item.copy(infoHash = null)))
    }

    // --- adding a feed --------------------------------------------------------------------------

    @Test fun normalizeFeedUrlTakesHttpAddressesOnly() {
        assertEquals("https://example.com/feed.xml", FeedsLogic.normalizeFeedUrl("  https://example.com/feed.xml "))
        assertEquals("https://example.com/", FeedsLogic.normalizeFeedUrl("https://Example.com"))
        assertEquals("http://example.com:8080/a?b=1", FeedsLogic.normalizeFeedUrl("http://example.com:8080/a?b=1"))
        assertNull(FeedsLogic.normalizeFeedUrl("example.com/feed"))
        assertNull(FeedsLogic.normalizeFeedUrl("ftp://example.com/feed"))
        assertNull(FeedsLogic.normalizeFeedUrl("https://"))
        assertNull(FeedsLogic.normalizeFeedUrl(""))
    }

    // --- mobile data ----------------------------------------------------------------------------

    @Test fun mobileDataLineSaysWhatItKnows() {
        assertNull(FeedsLogic.mobileDataLine(onMetered = false, wifiOnly = false, sizeBytes = 1024))
        assertEquals("This waits for Wi-Fi.", FeedsLogic.mobileDataLine(onMetered = true, wifiOnly = true, sizeBytes = 1024))
        assertNull(FeedsLogic.mobileDataLine(onMetered = true, wifiOnly = false, sizeBytes = null))
        assertEquals("You're on mobile data. This is 1.0 KB.", FeedsLogic.mobileDataLine(onMetered = true, wifiOnly = false, sizeBytes = 1024))
    }

    // --- an add's answer ------------------------------------------------------------------------

    @Test fun addOutcomeMapsEveryCode() {
        assertEquals(AddOutcome.Added, FeedsLogic.addOutcome(mapOf("ok" to true, "id" to "x")))
        assertEquals(AddOutcome.Duplicate, FeedsLogic.addOutcome(mapOf("ok" to false, "code" to "DUPLICATE")))
        assertEquals(
            AddOutcome.Failed("That link is not a valid torrent", null),
            FeedsLogic.addOutcome(mapOf("ok" to false, "code" to "INVALID_SOURCE")),
        )
        assertEquals(
            AddOutcome.Failed("The downloader stopped", "It couldn't be started again.", stopped = true),
            FeedsLogic.addOutcome(mapOf("ok" to false, "code" to "NOT_INITIALIZED", "message" to "The engine isn't running")),
        )
        assertEquals(
            AddOutcome.Failed("The downloader stopped", "No space left.", stopped = true),
            FeedsLogic.addOutcome(mapOf("ok" to false, "code" to "NOT_INITIALIZED", "message" to "No space left.")),
        )
        assertEquals(
            AddOutcome.Failed("Could not add the torrent", "Disk full"),
            FeedsLogic.addOutcome(mapOf("ok" to false, "code" to "IO", "message" to "Disk full")),
        )
        assertEquals(
            AddOutcome.Failed("Could not add the torrent", "Try again in a moment."),
            FeedsLogic.addOutcome(mapOf("ok" to false, "code" to "IO")),
        )
    }
}
