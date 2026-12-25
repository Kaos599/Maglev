package com.maglev.engine.service

import org.junit.Assert.assertEquals
import org.junit.Test

class NotStartedTest {
    private fun row(id: String, queued: Boolean, state: String = "paused", bytes: Long = 0L): Map<String, Any?> =
        mapOf("id" to id, "added_queued" to queued, "state" to state, "session_bytes" to bytes)

    /** Android closed Maglev after the engine saved the rows and before the last marks were on disk. */
    @Test fun aRowTheEngineSavedAsQueuedGetsItsLostMarkBack() {
        val rows = listOf(row("a", true), row("b", true), row("c", false))
        assertEquals(setOf("d:b"), NotStarted.missingMarks(setOf("d:a"), rows))
    }

    @Test fun aRowThatRanGetsNoMark() {
        val rows = listOf(row("a", true, "downloading"), row("b", true, bytes = 1L), row("c", true, "finished"))
        assertEquals(emptySet<String>(), NotStarted.missingMarks(emptySet(), rows))
    }
}
