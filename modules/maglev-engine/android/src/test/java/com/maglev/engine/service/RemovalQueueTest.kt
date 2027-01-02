package com.maglev.engine.service

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test

class RemovalQueueTest {
    @Test fun fullCopySlotsKeepUnstartedRowsAvailableToRemove() {
        val copies = CopyOwners(maxActive = 2)
        val poll = copies.snapshot()
        val torrent = checkNotNull(copies.start(poll, "torrent", null))
        val download = checkNotNull(copies.start(poll, "download:link", null))
        assertNull(copies.start(poll, "waiting", null))
        assertFalse("no reservation while the slot is full", "waiting" in copies)
        copies.retire("waiting", false) {}
        copies.finish(torrent)
        assertNull("the old observation cannot start a removed row", copies.start(poll, "waiting", null))
        assertNotNull(copies.start(copies.snapshot(), "replacement", null))
        copies.finish(download)
    }

    private val owners = CopyOwners()
    private val shared = setOf("file:/shared")
    private val other = setOf("file:/other")
    private val removed = mutableListOf<String>()

    private suspend fun remove(key: String, paths: Set<String>, wait: Long = 5_000) =
        remove(owners.registerRemoval(key, wait), paths)

    private suspend fun remove(request: RemovalRequest, paths: Set<String>) =
        owners.removeWhenAvailable(request) {
            owners.changeRows {
                val key = request.key
                val cleanup = owners.reserveRemoval(request, paths, key) ?: return@changeRows false
                if (!request.admit(key)) {
                    owners.cancelCleanup(cleanup)
                    return@changeRows false
                }
                removed.add(key)
                owners.retire(key, true) {}
                owners.finishCleanup(cleanup)
                true
            }
        }

    @Test fun oneConfirmationDrainsTwentyOverlappingRemovals() = runBlocking {
        val first = checkNotNull(owners.reserveCleanup(null, shared))
        val pending = (1..19).map { i ->
            async(start = CoroutineStart.UNDISPATCHED) { remove("row$i", shared) }
        }
        assertTrue(removed.isEmpty())
        owners.finishCleanup(first)
        assertTrue(withTimeout(5_000) { pending.awaitAll() }.all { it })
        assertEquals(19, removed.distinct().size)
        assertEquals(19, removed.size)
    }

    @Test fun aReplacementNeverInheritsAnOldConfirmation() = runBlocking {
        val first = checkNotNull(owners.reserveCleanup(null, shared))
        val waiting = async(start = CoroutineStart.UNDISPATCHED) { remove("same-hash", shared) }
        owners.retire("same-hash", false) {}
        owners.finishCleanup(first)
        assertFalse(withTimeout(5_000) { waiting.await() })
        assertTrue(removed.isEmpty())
        assertTrue(remove("same-hash", shared))
    }

    @Test fun retirementBeforeIoStartsInvalidatesTheConfirmation() = runBlocking {
        val queued = owners.registerRemoval("same-hash")
        owners.retire("same-hash", false) {}
        assertFalse(remove(queued, shared))
        assertTrue(removed.isEmpty())
        assertTrue(remove("same-hash", shared))
    }

    @Test fun expirationAfterWakeAndInsideTheHostLockPreventsJni() = runBlocking {
        var now = 0L
        var attempts = 0
        val held = checkNotNull(owners.reserveCleanup(null, shared))
        val request = owners.registerRemoval("row", waitMs = 5_000, nanoTime = { now })
        val removing = async(start = CoroutineStart.UNDISPATCHED) {
            owners.removeWhenAvailable(request) {
                owners.changeRows {
                    attempts++
                    val cleanup = owners.reserveRemoval(request, shared, "row") ?: return@changeRows false
                    try {
                        now += TimeUnit.SECONDS.toNanos(5)
                        request.admit("row")
                    } finally {
                        owners.cancelCleanup(cleanup)
                    }
                }
            }
        }
        assertFalse(removing.isCompleted)
        owners.finishCleanup(held)
        assertFalse(withTimeout(5_000) { removing.await() })
        assertEquals(2, attempts)
    }

    @Test fun cancellationInsideTheHostLockPreventsJni() = runBlocking {
        val request = owners.registerRemoval("row")
        val admitted = CompletableDeferred<Boolean>()
        val removing = async(start = CoroutineStart.UNDISPATCHED) {
            val job = currentCoroutineContext().job
            owners.removeWhenAvailable(request) {
                owners.changeRows {
                    val cleanup = checkNotNull(owners.reserveRemoval(request, shared, "row"))
                    try {
                        job.cancel()
                        admitted.complete(request.admit("row"))
                    } finally {
                        owners.cancelCleanup(cleanup)
                    }
                }
            }
        }
        assertFalse(admitted.await())
        removing.join()
        assertTrue(removing.isCancelled)
    }

    @Test fun aCancelledObserverPreventsAWorkerFromStarting() = runBlocking {
        val request = owners.registerRemoval("row")
        val result = CompletableDeferred<Boolean>()
        val observer = async(start = CoroutineStart.UNDISPATCHED) { request.awaitResult(result) { false } }
        observer.cancel()
        observer.join()
        assertFalse(owners.removeWhenAvailable(request) { request.admit("row") })
    }

    @Test fun readingTheFilesFirstDoesNotUseUpTheWait() = runBlocking {
        val request = owners.registerRemoval("row", waitMs = 700)
        val worker = async(Dispatchers.IO) {
            owners.removeWhenAvailable(request) {
                request.proving { Thread.sleep(1_500) }
                request.admit("row")
            }
        }
        assertTrue(withTimeout(10_000) { request.awaitResult(worker) { false } })
    }

    @Test fun waitingForTheReadRestsWhenNoTimeIsLeft() = runBlocking {
        val looks = AtomicInteger()
        val request = owners.registerRemoval("row", waitMs = 0) { looks.incrementAndGet(); System.nanoTime() }
        val reading = CompletableDeferred<Unit>()
        val worker = async(Dispatchers.IO) {
            request.proving {
                reading.complete(Unit)
                Thread.sleep(500)
            }
            true
        }
        reading.await()
        withTimeout(10_000) { request.awaitResult(worker) { false } }
        assertTrue("looked ${looks.get()} times", looks.get() < 50)
    }

    @Test fun aNativeFailureCannotArmAnotherAttempt() = runBlocking {
        val request = owners.registerRemoval("row")
        val removed = owners.removeWhenAvailable(request) {
            assertTrue(request.admit("row"))
            request.waitFor = { error("Native results cannot wait for another attempt.") }
            false
        }
        assertFalse(removed)
    }

    @Test fun anOverlappingStartWaitsForItsOwnRelease() = runBlocking {
        val entered = CompletableDeferred<Unit>()
        val release = CountDownLatch(1)
        val start = async(Dispatchers.Default) {
            owners.startRows(shared) {
                entered.complete(Unit)
                check(release.await(5, TimeUnit.SECONDS))
                true
            }
        }
        try {
            entered.await()
            val pending = async(start = CoroutineStart.UNDISPATCHED) { remove("row", shared) }
            assertFalse(pending.isCompleted)
            assertTrue(remove("other", other))
            release.countDown()
            assertEquals(true, start.await())
            assertTrue(withTimeout(5_000) { pending.await() })
        } finally {
            release.countDown()
        }
    }

    @Test fun aFileChangeWaitsForItsOwnRelease() = runBlocking {
        val held = checkNotNull(owners.beginFileChange("row"))
        val request = owners.registerRemoval("row")
        val pending = async(start = CoroutineStart.UNDISPATCHED) {
            owners.removeWhenAvailable(request) {
                val change = owners.beginFileChange("row", request) ?: return@removeWhenAvailable false
                try {
                    request.admit("row")
                } finally {
                    owners.endFileChange("row", change)
                }
            }
        }
        assertFalse(pending.isCompleted)
        owners.endFileChange("row", held)
        assertTrue(withTimeout(5_000) { pending.await() })
    }

    @Test fun aStalledOwnerReportsUnconfirmedAndKeepsItsReservations() = runBlocking {
        val request = owners.registerRemoval("old", waitMs = 300, nanoTime = { 0L })
        val entered = CompletableDeferred<Unit>()
        val release = CountDownLatch(1)
        val targets = setOf("opaque:provider", "row:old")
        val worker = async(Dispatchers.IO) {
            val change = checkNotNull(owners.beginFileChange("old", request))
            var cleanup: CopyOwners.Cleanup? = null
            try {
                owners.removeWhenAvailable(request) {
                    cleanup = checkNotNull(owners.reserveRemoval(request, targets, "old"))
                    assertTrue(request.admit("old"))
                    request.nativeRemoved = true
                    owners.retire("old", true) {}
                    entered.complete(Unit)
                    "removed"
                }.also { check(release.await(5, TimeUnit.SECONDS)) }
            } finally {
                cleanup?.let(owners::finishCleanup)
                owners.endFileChange("old", change)
            }
        }
        try {
            entered.await()
            assertEquals("file unconfirmed", withTimeout(5_000) {
                request.awaitResult(worker) { if (request.nativeRemoved) "file unconfirmed" else "row unconfirmed" }
            })
            assertFalse(worker.isCompleted)
            assertNull(owners.beginFileChange("old"))
            assertNull(owners.reserveCleanup(null, shared))
            assertTrue(remove("disjoint", setOf("private:/safe")))
        } finally {
            release.countDown()
        }
        assertEquals("removed", worker.await())
        assertTrue(remove("replacement", shared))
    }

    @Test fun aCleanupOnlyDelaysOverlappingPaths() = runBlocking {
        withTimeout(5_000) {
            val held = checkNotNull(owners.reserveCleanup(null, shared))
            val waiting = async(start = CoroutineStart.UNDISPATCHED) { remove("a", shared, 150) }
            assertTrue(remove("b", other))
            assertFalse(waiting.await())
            assertNull(owners.reserveCleanup(null, shared))
            owners.finishCleanup(held)
            assertEquals(listOf("b"), removed)
        }
    }

    @Test fun anActiveSiblingCanFinishInEitherOrder() = runBlocking {
        for (copyFirst in listOf(true, false)) {
            val work = checkNotNull(owners.start(owners.snapshot(), "b", null, shared))
            if (copyFirst) owners.finish(work)
            val waiting = async(start = CoroutineStart.UNDISPATCHED) { remove("a", shared) }
            if (!copyFirst) owners.finish(work)
            assertTrue(withTimeout(5_000) { waiting.await() })
        }
    }
}
