package com.maglev.engine.videosites

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.*
import org.junit.Test

class CheckWaitTest {
    @Test fun launchFailureReturnsFailureAndCanRetry() {
        val launches = AtomicInteger()
        val work = AtomicInteger()
        val gate = CheckWait<String> { task ->
            if (launches.getAndIncrement() == 0) throw IllegalStateException("launch refused")
            Thread(task).start()
        }
        assertNull(gate.await(1000) { work.incrementAndGet(); "bogus success" })
        assertEquals(0, work.get())
        assertEquals("retried", gate.await(1000) { work.incrementAndGet(); "retried" })
        assertEquals(1, work.get())
        assertEquals(2, launches.get())
    }

    @Test fun interruptLeavesTheSharedWorkerRunningAndKeepsTheInterrupt() {
        val gate = CheckWait<String>()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val ended = CountDownLatch(1)
        val returned = CountDownLatch(1)
        val interrupted = AtomicBoolean()
        val starts = AtomicInteger()
        val caller = Thread {
            try {
                assertNull(gate.await(3000) {
                    starts.incrementAndGet()
                    entered.countDown()
                    try { release.await(); "late" } finally { ended.countDown() }
                })
                interrupted.set(Thread.currentThread().isInterrupted)
            } finally { returned.countDown() }
        }
        val pool = Executors.newSingleThreadExecutor()
        try {
            caller.start()
            assertTrue(entered.await(2, TimeUnit.SECONDS))
            caller.interrupt()
            assertTrue(returned.await(2, TimeUnit.SECONDS))
            assertTrue(interrupted.get())
            val joiner = pool.submit<String?> { gate.await(30) { starts.incrementAndGet(); "duplicate" } }
            assertNull(joiner.get(2, TimeUnit.SECONDS))
            release.countDown()
            assertTrue(ended.await(2, TimeUnit.SECONDS))
            assertEquals(1, starts.get())
        } finally {
            release.countDown()
            pool.shutdownNow()
            caller.join(3000)
        }
    }

    @Test fun timedOutCallerStaysFailedAfterLateSuccess() {
        val gate = CheckWait<String>()
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val ended = CountDownLatch(1)
        try {
            val answer = gate.await(30) {
                started.countDown()
                try { release.await(); "late success" } finally { ended.countDown() }
            }
            assertNull(answer)
            assertTrue(started.await(2, TimeUnit.SECONDS))
            release.countDown()
            assertTrue(ended.await(2, TimeUnit.SECONDS))
            assertNull(answer)
        } finally { release.countDown() }
    }

    @Test fun interruptedLaunchPreservesInterruptAndFails() {
        val pool = Executors.newSingleThreadExecutor()
        try {
            val result = pool.submit<Boolean> {
                val gate = CheckWait<String> { throw InterruptedException("launch") }
                gate.await(1000) { "success" } == null && Thread.currentThread().isInterrupted
            }
            assertTrue(result.get(2, TimeUnit.SECONDS))
        } finally { pool.shutdownNow() }
    }
}
