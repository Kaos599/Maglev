package com.maglev.engine

import org.junit.Assert.assertEquals
import org.junit.Test

class MoveOnTurnsTest {
    private var now = 1_000_000L
    private val turns = MoveOnTurns { now }

    @Test fun `a torrent that always says later doesn't keep the others from their turn`() {
        val ids = listOf("stuck", "second", "third")
        val order = (1..3).map {
            val id = turns.next(ids).first()
            turns.begin(id)
            turns.later(id)
            // The rest after each try is as long as the shortest wait, so "stuck" is ready again by now.
            now += MoveOnTurns.AGAIN_MS
            id
        }
        assertEquals(ids, order)
        assertEquals("round again", "stuck", turns.next(ids).first())
    }

    @Test fun `two that are stuck don't share all the turns between them`() {
        val ids = listOf("a", "b", "c")
        for (id in listOf("a", "b")) repeat(8) {
            turns.begin(id)
            turns.later(id)
        }
        now += MoveOnTurns.LONGEST_MS
        assertEquals("the one never tried comes first", listOf("c", "a", "b"), turns.next(ids))
    }

    @Test fun `each later waits longer, up to an hour`() {
        val minutes = (1..9).map {
            turns.begin("a")
            turns.later("a")
            val from = now
            while (turns.next(listOf("a")).isEmpty()) now += 60_000L
            (now - from) / 60_000L
        }
        assertEquals(listOf(1L, 2L, 4L, 8L, 16L, 32L, 60L, 60L, 60L), minutes)
    }

    @Test fun `another answer, or a torrent that left, starts the waits anew`() {
        fun wait(): Long {
            val from = now
            while (turns.next(listOf("a")).isEmpty()) now += 60_000L
            return (now - from) / 60_000L
        }
        repeat(4) {
            turns.begin("a")
            turns.later("a")
        }
        turns.begin("a")
        turns.refused("a")
        assertEquals(10L, wait())
        turns.begin("a")
        turns.later("a")
        assertEquals(1L, wait())
        turns.begin("a")
        turns.later("a")
        turns.next(emptyList())
        assertEquals(listOf("a"), turns.next(listOf("a")))
    }

    @Test fun `one that can't be tried for a moment keeps its place`() {
        val all = listOf("a", "b")
        turns.begin("a")
        turns.later("a")
        assertEquals(listOf("b"), turns.next(listOf("b"), all))
        now += MoveOnTurns.AGAIN_MS
        assertEquals(listOf("b", "a"), turns.next(all, all))
    }

    @Test fun `one that is being tried is not tried again at once`() {
        turns.begin("a")
        assertEquals(listOf("b"), turns.next(listOf("a", "b")))
    }
}
