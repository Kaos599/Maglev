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

    @Test fun hostOfDropsWwwAndKeepsThePort() {
        assertEquals("example.com", hostOf("https://www.example.com/feed.xml"))
        assertEquals("example.com", hostOf("https://example.com/feed.xml"))
        assertEquals("192.168.1.5:8080", hostOf("http://192.168.1.5:8080/rss"))
        assertEquals("not a url", hostOf("not a url"))
    }

    // --- what a visit refreshes ------------------------------------------------------------------

    @Test fun aVisitLoadsNewFeedsThenStaleOnes() {
        val loaded = FeedState(FeedStatus.OK, emptyList())
        val states = mapOf(a.id to loaded)
        val (first, stamp) = feedsToRefresh(listOf(a, b), states, 0, 1_000)
        assertEquals(listOf(b), first)
        assertEquals(1_000L, stamp)
        // Right after: only feeds that still never loaded.
        val (soon, same) = feedsToRefresh(listOf(a, b), mapOf(a.id to loaded, b.id to loaded), stamp, 2_000)
        assertEquals(emptyList<Feed>(), soon)
        assertEquals(1_000L, same)
        // Two minutes later: the loaded feeds again.
        val (later, next) = feedsToRefresh(listOf(a, b), mapOf(a.id to loaded, b.id to loaded), stamp, 1_000 + FEEDS_REFRESH_MIN_MS)
        assertEquals(listOf(a, b), later)
        assertEquals(1_000 + FEEDS_REFRESH_MIN_MS, next)
    }

    // --- the background check's config -----------------------------------------------------------

    @Test fun automationConfigCarriesTheFeedsAndPrefs() {
        val prefs = mapOf("enabled" to true, "intervalMins" to 60.0, "rules" to listOf(mapOf("id" to "r1", "name" to "Rule", "feedIds" to listOf(a.id), "episodes" to "new_only")))
        val cfg = feedAutomationConfig(prefs, listOf(a))
        assertEquals(true, cfg["enabled"])
        assertEquals(60, cfg["intervalMins"])
        assertEquals(listOf(mapOf("id" to a.id, "url" to a.url, "name" to a.name)), cfg["feeds"])
        val rule = (cfg["rules"] as List<*>).single() as Map<*, *>
        assertEquals("r1", rule["id"])
        assertEquals(listOf(a.id), rule["feedIds"])
        assertEquals("new_only", rule["episodes"])
        assertEquals(true, rule["enabled"])
    }

    @Test fun automationConfigDisablesARuleWhoseFeedsAreGone() {
        val prefs = mapOf("rules" to listOf(mapOf("id" to "r1", "feedIds" to listOf("feed_gone")), mapOf("id" to "r2", "feedIds" to emptyList<String>())))
        val rules = feedAutomationConfig(prefs, listOf(a))["rules"] as List<*>
        assertEquals(false, (rules[0] as Map<*, *>)["enabled"])
        // A rule with no chosen feeds means all feeds, so it stays on.
        assertEquals(true, (rules[1] as Map<*, *>)["enabled"])
    }

    @Test fun automationConfigDefaultsLikeNormalize() {
        val cfg = feedAutomationConfig(null, emptyList())
        assertEquals(false, cfg["enabled"])
        assertEquals(30, cfg["intervalMins"])
        assertEquals(emptyList<Any?>(), cfg["rules"])
        assertEquals(15, feedAutomationConfig(mapOf("intervalMins" to 15), emptyList())["intervalMins"])
        assertEquals(30, feedAutomationConfig(mapOf("intervalMins" to 45), emptyList())["intervalMins"])
    }

    @Test fun countNewFromStoredUsesSavedIds() {
        val ids = mapOf(a.id to listOf("1", "2"), b.id to listOf("3"))
        assertEquals(3, FeedsSeen.countNewFromStored(listOf(a, b), ids, emptyMap()))
        assertEquals(0, FeedsSeen.countNewFromStored(listOf(a, b), ids, mapOf(a.id to listOf("1", "2"), b.id to listOf("3", "4"))))
    }
}
