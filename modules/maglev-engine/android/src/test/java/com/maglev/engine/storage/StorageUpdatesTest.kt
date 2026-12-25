package com.maglev.engine.storage

import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StorageUpdatesTest {
    @Test fun blockedGalleryDoesNotHoldTheCommandOrAccumulateWork() {
        val gallery = GalleryMaintenance()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val resumed = CountDownLatch(1)
        val calls = AtomicInteger()
        val update = {
            if (calls.incrementAndGet() == 1) {
                entered.countDown()
                release.await()
            } else resumed.countDown()
        }
        thread(isDaemon = true) { gallery.request(update) }
        try {
            assertTrue(entered.await(1, TimeUnit.SECONDS))
            val command = FutureTask { repeat(50) { gallery.request(update) }; true }
            thread(isDaemon = true) { command.run() }
            assertTrue(command.get(500, TimeUnit.MILLISECONDS))
            assertEquals(1, calls.get())
        } finally {
            release.countDown()
        }
        assertTrue(resumed.await(1, TimeUnit.SECONDS))
        assertEquals(2, calls.get())
    }

    @Test fun oldProbeCannotReplaceNewCacheOrEmitEvenAfterReselectingA() {
        for (again in listOf(false, true)) {
            val status = DestinationStatus<String>()
            val events = mutableListOf<String>()
            var cache = ""
            val old = status.begin()
            status.change {}
            if (again) status.change {}
            val current = if (again) "new A" else "B"
            status.publish(status.begin(), current) { cache = current; events.add(current) }
            val returned = status.publish(old, "lost A") { cache = "lost A"; events.add(cache) }
            assertEquals(current, returned)
            assertEquals(current, cache)
            assertEquals(listOf(current), events)
        }
    }

    @Test fun changingToDefaultInvalidatesEvenBeforeTheNewProbeFinishes() {
        val status = DestinationStatus<String>()
        val a = status.begin()
        status.publish(a, "A") {}
        status.change {}
        assertNull(status.publish(a, "lost A") { error("published old tree") })
    }

    @Test fun delayedSuccessCannotOverwriteRevocationOnTheSameTree() {
        val status = DestinationStatus<String>()
        val old = status.begin()
        val newer = status.begin()
        val events = mutableListOf<String>()
        status.publish(newer, "lost") { events.add("lost") }
        assertEquals("lost", status.publish(old, "usable") { events.add("usable") })
        assertEquals(listOf("lost"), events)
    }

    @Test fun aPendingRefreshDoesNotSuppressTheFirstAvailableResult() {
        val status = DestinationStatus<String>()
        val first = status.begin()
        val next = status.begin()
        val events = mutableListOf<String>()
        assertEquals("lost", status.publish(first, "lost") { events.add("lost") })
        assertEquals("usable", status.publish(next, "usable") { events.add("usable") })
        assertEquals(listOf("lost", "usable"), events)
    }
}
