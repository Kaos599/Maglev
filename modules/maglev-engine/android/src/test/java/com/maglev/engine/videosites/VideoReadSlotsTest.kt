package com.maglev.engine.videosites

import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoReadSlotsTest {
    @Test fun releaseWakesTheWaiterBeforeItsPeriodicRecheck() {
        val slots = ReadSlots()
        slots.countRunning("current")
        val waiting = FutureTask { slots.awaitAvailable("next", 1, waitMs = 10_000) }
        val thread = Thread(waiting).apply { start() }
        try {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2)
            while (thread.state != Thread.State.TIMED_WAITING && System.nanoTime() < deadline) Thread.yield()
            assertTrue(thread.state == Thread.State.TIMED_WAITING)
            slots.release("current")
            assertFalse(waiting.get(2, TimeUnit.SECONDS))
            assertTrue(slots.awaitAvailable("next", 1))
            assertFalse(slots.awaitAvailable("other", 1, waitMs = 1))
        } finally {
            thread.interrupt()
            thread.join(2000)
        }
    }
}
