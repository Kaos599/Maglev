package com.maglev.engine.storage

import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SafStatusProbeTest {
    // Binder may keep the provider call alive even if its caller stops waiting.
    private class Provider {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val returned = CountDownLatch(1)

        fun read(): String {
            entered.countDown()
            while (true) {
                try {
                    release.await()
                    returned.countDown()
                    return "late"
                } catch (_: InterruptedException) {
                    // Deliberately ignore interruption.
                }
            }
        }
    }

    @Test fun timeoutCannotPublishLateOrConsumeTheOtherTreesSlot() {
        val probe = SafStatusProbe(150)
        val a = Provider()
        val b = Provider()
        try {
            for ((tree, provider) in listOf("A" to a, "B" to b)) {
                val call = FutureTask { probe.read(tree, provider::read) }
                thread(isDaemon = true) { call.run() }
                assertTrue(provider.entered.await(1, TimeUnit.SECONDS))
                assertNull(call.get(1, TimeUnit.SECONDS))
                assertNull(probe.read(tree) { "duplicate" })
            }
            assertNull(probe.read("C") { "overflow" })
            a.release.countDown()
            assertTrue(a.returned.await(1, TimeUnit.SECONDS))
            // The worker can still be unwinding its finally block.
            val until = System.nanoTime() + TimeUnit.SECONDS.toNanos(1)
            var result: String?
            do {
                result = probe.read("A") { "fresh" }
                if (result == null) Thread.sleep(5)
            } while (result == null && System.nanoTime() < until)
            assertEquals("fresh", result)
            assertEquals("another", probe.read("C") { "another" })
        } finally {
            a.release.countDown()
            b.release.countDown()
        }
    }

    @Test fun slowListingDoesNotClaimLostAccessAndCannotPublishLate() {
        val probe = SafStatusProbe(150)
        val provider = Provider()
        var unknown = 0
        fun check(tree: String, grant: Boolean) = probe.folders<String>(
            tree, null, { grant }, { true }, { provider.read() }, onUnknown = { unknown++ },
        )
        try {
            assertNull(check("slow", true))
            assertEquals(1, unknown)
            assertNull(check("slow", true))
            assertEquals(2, unknown)
            assertNull(check("denied", false))
            assertEquals(2, unknown)
        } finally {
            provider.release.countDown()
        }
    }

    @Test fun interruptedCallerLeavesWithoutFreeingTheOccupiedSlot() {
        val probe = SafStatusProbe(2000)
        val provider = Provider()
        val call = FutureTask {
            val result = probe.read("A", provider::read)
            result to Thread.currentThread().isInterrupted
        }
        val caller = thread(isDaemon = true) { call.run() }
        try {
            assertTrue(provider.entered.await(1, TimeUnit.SECONDS))
            caller.interrupt()
            assertEquals(null to true, call.get(1, TimeUnit.SECONDS))
            assertNull(probe.read("A") { "duplicate" })
            assertEquals("other", probe.read("B") { "other" })
        } finally {
            provider.release.countDown()
        }
    }

    @Test fun cachedFoldersStillRequirePermissionAndAWritableRoot() {
        val probe = SafStatusProbe(500)
        var checks = 0
        var listings = 0
        fun status(grant: Boolean, writable: Boolean, cached: String?) = probe.folders(
            tree = "A", cached = cached,
            hasGrant = { grant },
            rootWritable = { checks++; writable },
            list = { listings++; "fresh" },
        )
        assertNull(status(false, true, "cached"))
        assertEquals(0, checks)
        assertNull(status(true, false, "cached"))
        assertEquals("cached", status(true, true, "cached"))
        assertEquals(0, listings)
        assertEquals("fresh", status(true, true, null))
        assertEquals(2, checks)
        assertEquals(1, listings)
    }

    @Test fun missingGrantExceptionAndSuccessAreIndependent() {
        val probe = SafStatusProbe(500)
        assertNull(probe.read<Boolean>("A") { null })
        assertNull(probe.read<Boolean>("A") { throw SecurityException("revoked") })
        assertEquals(false, probe.read("A") { false })
        assertEquals(true, probe.read("A") { true })
    }

    @Test fun pickerNameUsesLocalFallbackWhileTheProviderIsStuck() {
        val probe = SafStatusProbe(150)
        val provider = Provider()
        try {
            val call = FutureTask { probe.pickerName("A", "local", provider::read) }
            thread(isDaemon = true) { call.run() }
            assertTrue(provider.entered.await(1, TimeUnit.SECONDS))
            assertEquals("local", call.get(1, TimeUnit.SECONDS))
            assertNull(probe.read("A") { "another call" })
            assertEquals("working", probe.pickerName("B", null) { "working" })
            assertEquals("Selected folder", probe.pickerName("B", null) { throw SecurityException() })
        } finally {
            provider.release.countDown()
        }
    }
}
