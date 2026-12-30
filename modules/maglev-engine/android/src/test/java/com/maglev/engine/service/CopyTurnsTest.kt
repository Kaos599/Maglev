package com.maglev.engine.service

import com.maglev.engine.storage.CopyFailures
import org.junit.Assert.*
import org.junit.Test

class CopyTurnsTest {
    private val owners = CopyOwners(maxActive = 2)
    private val failures = CopyFailures()
    private var now = 0L

    private fun poll(keys: List<String>): List<CopyOwners.Work> {
        val epoch = owners.snapshot()
        val ready = keys.filterTo(linkedSetOf()) { it !in owners && !failures.waiting(it, now) }
        return owners.turns(epoch, ready).mapNotNull { owners.start(epoch, it, null, setOf(it)) }
    }

    @Test fun twoSlowCopiesKeepTheThirdPending() {
        val keys = listOf("a", "dl:b", "dl:c")
        val first = poll(keys)
        assertEquals(keys.take(2), first.map { it.key })
        now += 46_000
        assertTrue(poll(keys).isEmpty())
        assertFalse(failures.showFailure(keys.last(), false))
        owners.finish(first.first())
        assertEquals("dl:c", poll(keys).single().key)
    }

    @Test fun slowRetriesCannotPassAWaitingFile() = checkRetries(listOf("a", "b", "c", "d", "dl:e"))

    @Test fun slowRetriesCannotPassAWaitingTorrent() = checkRetries(listOf("dl:a", "dl:b", "dl:c", "dl:d", "e"))

    private fun checkRetries(keys: List<String>) {
        for (pair in keys.take(4).chunked(2)) {
            val active = poll(keys)
            assertEquals(pair, active.map { it.key })
            now += 65_000
            active.forEach {
                failures.note(it.key, now + 60_000, null)
                owners.finish(it)
            }
        }
        assertEquals(listOf(keys.last(), keys.first()), poll(keys).map { it.key })
    }

    @Test fun retiredWorkersReleaseOnlyTheirOwnSlotsAndAbsentRowsLosePriority() {
        val first = poll(listOf("a", "dl:b", "c", "dl:d", "e"))
        for (work in first) {
            owners.retire(work.key, true) {}
            assertFalse(owners.commit(work) { fail("retired worker committed") })
        }
        assertTrue(poll(listOf("a", "dl:b", "e")).isEmpty())
        first.forEach(owners::finish)
        val next = poll(listOf("c", "dl:d", "a", "dl:b", "e"))
        assertEquals(listOf("e", "c"), next.map { it.key })
    }

    @Test fun cleanupAllowsOtherTargetsAndRetirementDropsTheOldTurn() {
        val lease = owners.reserveCleanup(null, setOf("dl:c"))!!
        val active = poll(listOf("dl:c", "b", "d", "e", "f"))
        assertEquals(listOf("b", "d"), active.map { it.key })
        val stale = owners.snapshot()
        owners.retire("e", true) {}
        assertTrue(owners.turns(stale, setOf("e")).isEmpty())
        active.forEach(owners::finish)
        owners.finishCleanup(lease)
        assertEquals(listOf("dl:c", "f"), poll(listOf("e", "f", "dl:c")).map { it.key })
    }
}
