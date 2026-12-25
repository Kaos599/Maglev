package com.maglev.engine.news

import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

class NewsReceiptTest {
    private val start = NewsTime(1_800_000_000_000, 1000, 1, 8, true)
    private val first = NewsRelease("1.0", 100, false, true, emptyList())
    private val store = mutableMapOf("state" to NewsPolicy().apply {
        count = 4
        setSwitch(true)
        decide(false, false, first, start, "setup")
    }.encode())

    /** Model the commit boundary with a copy, running the same receipt + policy operation as SQLite. */
    private fun consume(key: String, live: Boolean, commit: Boolean = true): String? = synchronized(store) {
        val rows = store.toMutableMap()
        val decision = consumeNewsReceipt(key, rows::get, { k, v -> check(rows.put(k, v) == null) },
            { v -> rows["state"] = v }) { s, fresh -> s.decide(fresh, live, null, start, "reservation") }
        if (!commit) error("commit failed")
        store.putAll(rows)
        decision
    }

    @Test fun failedCommitAndRestoredReceipt() {
        assertTrue(runCatching { consume("first", true, false) }.isFailure)
        assertEquals(4L, NewsPolicy(store["state"]).count)
        assertNull(consume("first", false))
        assertNull(consume("first", true))
        val restart = NewsPolicy(store["state"])
        assertEquals(5L, restart.count)
        assertNull(restart.token)
    }

    @Test fun interruptedBeforeAcknowledgement() {
        assertEquals("community", consume("link", true))
        assertNull(consume("link", true))
        val after = NewsPolicy(store["state"])
        assertEquals(5L, after.count)
        assertEquals("reservation", after.token)
        assertFalse(after.cooled(start))
    }

    @Test fun distinctKeysCompeteOnce() {
        val barrier = CountDownLatch(1)
        val posts = AtomicInteger()
        val threads = listOf("torrent", "link", "link").map { key ->
            thread {
                barrier.await()
                if (consume(key, true) != null) posts.incrementAndGet()
            }
        }
        barrier.countDown()
        threads.forEach { it.join() }
        assertEquals(1, posts.get())
        assertEquals(6L, NewsPolicy(store["state"]).count)
    }
}
