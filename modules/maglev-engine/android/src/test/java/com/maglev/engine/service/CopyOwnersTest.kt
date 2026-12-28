package com.maglev.engine.service

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class CopyOwnersTest {
    private val owners = CopyOwners()
    private val targets = setOf("file:/downloads")
    private val key = "dl:old"

    @Test fun finishedCleanupWakesEveryWaiterAfterReleasingTheFolder() = releaseTest {
        val cleanup = reserve()
        val first = async(Dispatchers.Unconfined, start = CoroutineStart.UNDISPATCHED) {
            cleanup.awaitRelease()
            owners.startRows(targets) { true }
        }
        val second = async(start = CoroutineStart.UNDISPATCHED) { cleanup.awaitRelease() }
        assertFalse(first.isCompleted)
        assertFalse(second.isCompleted)

        owners.finishCleanup(cleanup)
        assertEquals(true, first.await())
        second.await()
        cleanup.awaitRelease()
    }

    @Test fun cleanupThatFinishesFirstStillWaitsForItsWorker() = releaseTest {
        val work = startWorker()
        val cleanup = reserve(work)
        owners.retire(key, true) {}
        val waiter = async(Dispatchers.Unconfined, start = CoroutineStart.UNDISPATCHED) { cleanup.awaitRelease() }

        owners.finishCleanup(cleanup)
        assertNull(owners.startRows(targets) { true })
        assertFalse(waiter.isCompleted)
        owners.finish(work)
        waiter.await()
        assertEquals(true, owners.startRows(targets) { true })
    }

    @Test fun workerThatFinishesFirstStillWaitsForCleanup() = releaseTest {
        val work = startWorker()
        val cleanup = reserve(work)
        val waiter = async(Dispatchers.Unconfined, start = CoroutineStart.UNDISPATCHED) { cleanup.awaitRelease() }

        owners.finish(work)
        assertNull(owners.startRows(targets) { true })
        assertFalse(waiter.isCompleted)
        owners.finishCleanup(cleanup)
        waiter.await()
        assertEquals(true, owners.startRows(targets) { true })
    }

    @Test fun cancellingAWaitLeavesTheReservationForTheNextCaller() = releaseTest {
        val work = startWorker()
        val cleanup = reserve(work)
        val abandoned = async(start = CoroutineStart.UNDISPATCHED) { cleanup.awaitRelease() }
        abandoned.cancelAndJoin()
        val next = async(Dispatchers.Unconfined, start = CoroutineStart.UNDISPATCHED) { cleanup.awaitRelease() }

        assertFalse(next.isCompleted)
        assertNull(owners.reserveCleanup(null, targets, awaitWork = key))
        owners.cancelCleanup(cleanup)
        next.await()
        // The lease is gone, but the copy worker's own reservation still protects its files.
        assertNull(owners.reserveCleanup(null, targets))
        owners.cancelCleanup(reserve(work))
        owners.finish(work)
    }

    @Test fun releaseNeverResumesAnUnconfinedWaiterOnALockHolder() = releaseTest {
        val hostLock = Any()
        suspend fun checkRelease(cleanup: CopyOwners.Cleanup, release: () -> Unit) {
            val waiter = async(Dispatchers.Unconfined, start = CoroutineStart.UNDISPATCHED) {
                cleanup.awaitRelease()
                Thread.holdsLock(owners) || Thread.holdsLock(hostLock)
            }
            synchronized(hostLock) {
                owners.changeRows(release)
            }
            assertFalse(waiter.await())
        }

        val cancelled = reserve()
        checkRelease(cancelled) { owners.cancelCleanup(cancelled) }
        val finished = reserve()
        checkRelease(finished) { owners.finishCleanup(finished) }
        val work = startWorker()
        val waitingForWorker = reserve(work)
        owners.finishCleanup(waitingForWorker)
        checkRelease(waitingForWorker) { owners.finish(work) }
    }

    private fun startWorker(): CopyOwners.Work = checkNotNull(owners.start(owners.snapshot(), key, null, targets))

    private fun reserve(work: CopyOwners.Work? = null): CopyOwners.Cleanup =
        checkNotNull(owners.reserveCleanup(null, targets, awaitWork = work?.key))

    private fun releaseTest(block: suspend CoroutineScope.() -> Unit) =
        runBlocking { withTimeout(5_000, block) }
}
