package com.maglev.engine.videosites

import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class PlaylistReadsTest {
    @Test fun onlyExplicitMatchingSiteCanHintAtAccountRead() {
        assertNull(QueueRetryRules.accountHint("https://youtu.be/video", null))
        assertNull(QueueRetryRules.accountHint("https://other.example/video", "youtube.com"))
        assertNull(QueueRetryRules.accountHint("https://video.github.io/video", "github.io"))
        assertEquals("youtube.com", QueueRetryRules.accountHint("https://youtu.be/video", "youtube.com"))
    }

    @Test fun competingReadersCannotClaimTheSameSpareSlot() {
        val slots = ReadSlots()
        slots.countRunning("quick")
        assertTrue(slots.acquire("head", 3))
        val workers = Executors.newFixedThreadPool(8)
        val start = CountDownLatch(1)
        try {
            val tries = (1..8).map { n ->
                workers.submit<Boolean> { start.await(); slots.acquire("next-$n", 3) }
            }
            start.countDown()
            val winner = tries.indices.single { tries[it].get(5, TimeUnit.SECONDS) }
            slots.release("next-${winner + 1}")
            assertFalse(slots.acquire("next", 2))
            assertTrue(slots.acquire("head", 1))
            slots.release("quick")
            assertTrue(slots.acquire("next", 2))
            assertFalse(slots.acquire("another", 2))
        } finally {
            workers.shutdownNow()
        }
    }
}
