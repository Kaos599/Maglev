package com.maglev.engine.ui.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedsStoreTest {
    private val saved = HashMap<String, String>()
    private val fetchCalls = ArrayList<String>()
    private val changedFeeds = ArrayList<List<Feed>>()
    private var answer: (String) -> FeedFetch = { FeedFetch.Loaded("Feed", emptyList()) }

    private fun store(now: Long = 1_700_000_000_000L) = FeedsStore(
        read = { saved[it] },
        write = { key, value -> saved[key] = value },
        fetch = { url ->
            fetchCalls.add(url)
            answer(url)
        },
        now = { now },
        onFeedsChanged = { changedFeeds.add(it) },
    )

    private fun item(id: String, size: Long? = null) = FeedItem(id, "", "Item $id", "magnet:?xt=urn:btih:$id", sizeBytes = size)

    @Test fun planRefreshKeepsItsClockAcrossCalls() {
        saved[FEEDS_LIST_KEY] = FeedsJson.feedsValue(listOf(Feed("f1", "One", "https://one.test/rss")))
        val s = store()
        s.reload()
        assertEquals(listOf(Feed("f1", "One", "https://one.test/rss")), s.planRefresh(5_000))
        // The feed never loaded, so it is asked again at once; a loaded one would wait two minutes.
        assertEquals(listOf(Feed("f1", "One", "https://one.test/rss")), s.planRefresh(6_000))
    }

    @Test fun reloadReadsTheSavedListAndSeenIds() {
        saved[FEEDS_LIST_KEY] = FeedsJson.feedsValue(listOf(Feed("f1", "One", "https://one.test/rss")))
        saved[FEEDS_SEEN_KEY] = FeedsJson.seenValue(mapOf("f1" to listOf("a")))
        val s = store()
        s.reload()
        assertEquals(listOf(Feed("f1", "One", "https://one.test/rss")), s.feeds.value)
        assertEquals(mapOf("f1" to listOf("a")), s.seen.value)
    }

    @Test fun firstLoadSeedsSeenAndKeepsItems() = runBlocking {
        answer = { FeedFetch.Loaded("One", listOf(item("a"), item("b"))) }
        val s = store()
        s.load(Feed("f1", "One", "https://one.test/rss"))
        assertEquals(FeedStatus.OK, s.states.value.getValue("f1").status)
        assertEquals(listOf("a", "b"), s.states.value.getValue("f1").items.map { it.id })
        // Every item is marked seen on the first load, so a new feed does not report everything as new.
        assertEquals(mapOf("f1" to listOf("a", "b")), s.seen.value)
        assertEquals(FeedsJson.seenValue(mapOf("f1" to listOf("a", "b"))), saved[FEEDS_SEEN_KEY])
    }

    @Test fun theFirstLoadOfAnEmptyFeedStillSeedsIt() = runBlocking {
        answer = { FeedFetch.Loaded("One", emptyList()) }
        val s = store()
        s.load(Feed("f1", "One", "https://one.test/rss"))
        assertEquals(mapOf("f1" to emptyList<String>()), s.seen.value)
    }

    @Test fun aSecondLoadDoesNotReseedSeen() = runBlocking {
        answer = { FeedFetch.Loaded("One", listOf(item("a"))) }
        val s = store()
        val feed = Feed("f1", "One", "https://one.test/rss")
        s.load(feed)
        s.markSeen(emptyList())
        answer = { FeedFetch.Loaded("One", listOf(item("a"), item("b"))) }
        s.load(feed)
        assertEquals(listOf("a"), s.seen.value.getValue("f1"))
    }

    @Test fun failedLoadKeepsTheLastItemsAndSaysWhy() = runBlocking {
        answer = { FeedFetch.Loaded("One", listOf(item("a"))) }
        val s = store()
        val feed = Feed("f1", "One", "https://one.test/rss")
        s.load(feed)
        answer = { FeedFetch.Failed("Could not reach the feed. Check your connection.") }
        s.load(feed)
        val state = s.states.value.getValue("f1")
        assertEquals(FeedStatus.ERROR, state.status)
        assertEquals(listOf("a"), state.items.map { it.id })
        assertEquals("Could not reach the feed. Check your connection.", state.error)
    }

    @Test fun addSavesTheFeedWithItsTitleAndSeenItems() = runBlocking {
        answer = { FeedFetch.Loaded("  My Feed  ", listOf(item("a"), item("b"))) }
        val s = store(now = 1000L)
        assertEquals(AddFeedResult.Added, s.add("https://one.test/rss"))
        val feed = s.feeds.value.single()
        assertEquals("feed_" + 1000L.toString(36), feed.id)
        assertEquals("My Feed", feed.name)
        assertEquals("https://one.test/rss", feed.url)
        assertEquals(FeedsJson.feedsValue(listOf(feed)), saved[FEEDS_LIST_KEY])
        assertEquals(mapOf(feed.id to listOf("a", "b")), s.seen.value)
        assertEquals(listOf(listOf(feed)), changedFeeds)
    }

    @Test fun addUsesTheHostWhenTheFeedHasNoTitle() = runBlocking {
        answer = { FeedFetch.Loaded("", emptyList()) }
        val s = store()
        s.add("https://www.one.test/rss")
        assertEquals("one.test", s.feeds.value.single().name)
    }

    @Test fun addRefusesADuplicateWithoutFetching() = runBlocking {
        saved[FEEDS_LIST_KEY] = FeedsJson.feedsValue(listOf(Feed("f1", "One", "https://one.test/rss")))
        val s = store()
        s.reload()
        assertEquals(AddFeedResult.Duplicate, s.add("https://one.test/rss"))
        assertTrue(fetchCalls.isEmpty())
    }

    @Test fun addKeepsTheError() = runBlocking {
        answer = { FeedFetch.Failed("The feed server answered 404.") }
        val s = store()
        assertEquals(AddFeedResult.Failed("The feed server answered 404."), s.add("https://one.test/rss"))
        assertTrue(s.feeds.value.isEmpty())
        assertNull(saved[FEEDS_LIST_KEY])
    }

    @Test fun removeForgetsTheFeedItsItemsAndItsSeenIds() = runBlocking {
        answer = { FeedFetch.Loaded("One", listOf(item("a"))) }
        val s = store()
        s.add("https://one.test/rss")
        val feed = s.feeds.value.single()
        s.remove(feed)
        assertTrue(s.feeds.value.isEmpty())
        assertTrue(s.states.value.isEmpty())
        assertTrue(s.seen.value.isEmpty())
        assertEquals("[]", saved[FEEDS_LIST_KEY])
        assertEquals(2, changedFeeds.size)
        assertEquals(emptyList<Feed>(), changedFeeds.last())
    }

    @Test fun publishItemIdsWritesTheIdsAndCountsNewOnes() = runBlocking {
        answer = { FeedFetch.Loaded("One", listOf(item("a"), item("b"))) }
        val s = store()
        s.add("https://one.test/rss")
        // Seen was seeded with both on add, so nothing is new yet.
        assertEquals(0, s.publishItemIds())
        assertEquals(FeedsJson.idsValue(mapOf(s.feeds.value.single().id to listOf("a", "b"))), saved[FEEDS_IDS_KEY])
        // A new item arrives on the next load: the stored ids now hold it and the count sees it.
        answer = { FeedFetch.Loaded("One", listOf(item("a"), item("b"), item("c"))) }
        s.load(s.feeds.value.single())
        assertEquals(1, s.publishItemIds())
        assertEquals(listOf("a", "b", "c"), FeedsJson.ids(saved[FEEDS_IDS_KEY]).getValue(s.feeds.value.single().id))
    }
}
