package com.maglev.engine.service

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test

class RemovalQueueTest {
    private val owners = CopyOwners()
    private val shared = setOf("file:/shared")
    private val other = setOf("file:/other")
    private val removed = mutableListOf<String>()

    private suspend fun remove(key: String, paths: Set<String>, wait: Long = 5_000) =
        owners.removeWhenAvailable(key, wait) { request ->
            owners.changeRows {
                val cleanup = owners.reserveRemoval(request, paths, key) ?: return@changeRows false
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

    @Test fun aBlockedProviderOnlyDelaysOverlappingPaths() = runBlocking {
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
