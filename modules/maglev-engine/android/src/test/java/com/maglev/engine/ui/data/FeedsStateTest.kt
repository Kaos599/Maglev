package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedsStateTest {
    private val a = Feed("feed_a", "A", "https://a.test/x")
    private val b = Feed("feed_b", "B", "https://b.test/y")

    // --- the saved payloads ---------------------------------------------------------------------

    @Test fun feedsRoundTrip() {
        val value = FeedsJson.feedsValue(listOf(a, b))
        assertEquals(listOf(a, b), FeedsJson.feeds(value))
    }

    @Test fun feedsReadIsTolerant() {
        assertEquals(emptyList<Feed>(), FeedsJson.feeds(null))
        assertEquals(emptyList<Feed>(), FeedsJson.feeds("not json"))
        // An entry missing a field is dropped, one with all three is kept.
        assertEquals(
            listOf(a),
            FeedsJson.feeds("""[{"id":"feed_a","name":"A","url":"https://a.test/x"},{"id":"x"},{"name":"no url"}]"""),
        )
    }

    @Test fun seenAndIdsRoundTrip() {
        val seen = mapOf("feed_a" to listOf("1", "2"), "feed_b" to emptyList<String>())
        assertEquals(seen, FeedsJson.seen(FeedsJson.seenValue(seen)))
        assertEquals(seen, FeedsJson.ids(FeedsJson.idsValue(seen)))
        assertEquals(emptyMap<String, List<String>>(), FeedsJson.seen("{}"))
        assertEquals(emptyMap<String, List<String>>(), FeedsJson.seen("[1,2]"))
    }

    @Test fun seenValueKeepsTheNewestThreeHundred() {
        val long = (1..305).map { it.toString() }
        val saved = FeedsJson.seen(FeedsJson.seenValue(mapOf("feed_a" to long)))
        assertEquals(300, saved.getValue("feed_a").size)
        assertEquals("305", saved.getValue("feed_a").last())
        assertEquals("6", saved.getValue("feed_a").first())
    }

    // --- new and seen ---------------------------------------------------------------------------

    @Test fun newCountCountsUnseenItems() {
        val states = mapOf(
            a.id to FeedState(FeedStatus.OK, listOf(FeedItem("1", a.id, "T", null), FeedItem("2", a.id, "T", null))),
            b.id to FeedState(FeedStatus.OK, listOf(FeedItem("9", b.id, "T", null))),
        )
        assertEquals(3, FeedsSeen.newCount(listOf(a, b), states, emptyMap()))
        assertEquals(1, FeedsSeen.newCount(listOf(a, b), states, mapOf(a.id to listOf("1"), b.id to listOf("9"))))
    }

    @Test fun markSeenAddsOncePerId() {
        val item = FeedItem("1", a.id, "T", null)
        val once = FeedsSeen.markSeen(emptyMap(), listOf(item))
        assertEquals(mapOf(a.id to listOf("1")), once)
        assertEquals(once, FeedsSeen.markSeen(once, listOf(item)))
        assertTrue(FeedsSeen.isNew(once, item.copy(id = "2")))
        assertFalse(FeedsSeen.isNew(once, item))
    }

    @Test fun storedItemIdsPrefersLiveItems() {
        val stored = mapOf(a.id to listOf("old"), b.id to listOf("kept"))
        val states = mapOf(
            a.id to FeedState(FeedStatus.OK, listOf(FeedItem("live", a.id, "T", null))),
            b.id to FeedState(FeedStatus.ERROR, emptyList(), "boom"),
        )
        val ids = FeedsSeen.storedItemIds(listOf(a, b), states, stored)
        assertEquals(listOf("live"), ids[a.id])
        // A failed feed with no items keeps what was saved last time.
        assertEquals(listOf("kept"), ids[b.id])
        // A feed in the list with no entry at all still gets its stored ids.
        assertEquals(mapOf(a.id to listOf("old")), FeedsSeen.storedItemIds(listOf(a), emptyMap(), stored))
    }

    @Test fun countNewFromStoredUsesSavedIds() {
        val ids = mapOf(a.id to listOf("1", "2"), b.id to listOf("3"))
        assertEquals(3, FeedsSeen.countNewFromStored(listOf(a, b), ids, emptyMap()))
        assertEquals(0, FeedsSeen.countNewFromStored(listOf(a, b), ids, mapOf(a.id to listOf("1", "2"), b.id to listOf("3", "4"))))
    }
}
