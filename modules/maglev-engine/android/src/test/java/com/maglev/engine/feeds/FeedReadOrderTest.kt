package com.maglev.engine.feeds

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Test

class FeedReadOrderTest {
    @Test fun secondReadCanFinishFirstButThirdWaitsForThePair() = runBlocking {
        val events = mutableListOf<String>()
        val second = CompletableDeferred<Unit>()
        val feeds = listOf("a", "b", "c").map { FeedSource(it, "https://feed.test/$it", it) }
        withTimeout(5000) {
            readFeedPairs(feeds, { feed ->
                events.add("read ${feed.id}")
                if (feed.id == "a") second.await()
                if (feed.id == "b") second.complete(Unit)
                FeedRead(if (feed.id == "b") null else emptyList())
            }) { feed, read ->
                events.add("use ${feed.id} ${read.items?.size}")
            }
        }
        assertEquals(listOf("read a", "read b", "use a 0", "use b null", "read c", "use c 0"), events)
    }
}
