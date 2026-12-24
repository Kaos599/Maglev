package com.maglev.engine.videosites

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProbeStartTest {
    @Test fun rejectedWorkerDoesNotPreventLibraryStartup() {
        var calls = 0
        startOptionalProbe({ throw SecurityException() }) { calls++ }
        startOptionalProbe({ throw OutOfMemoryError("no thread") }) { calls++ }
        assertEquals(0, calls)
    }

    @Test fun onlyTheWorkerProbesAndFailureIsContained() {
        var task: Runnable? = null
        var calls = 0
        startOptionalProbe({ task = it }) {
            calls++
            error("engine absent")
        }
        assertEquals(0, calls)
        task!!.run()
        assertEquals(1, calls)
    }

    @Test fun aSlowEarlyCheckDoesNotDecideForTheNextRead() {
        val answer = EngineAnswer()
        assertFalse(answer.get(early = true) { false })
        assertTrue(answer.get(early = false) { true })
        assertTrue(answer.get(early = false) { error("already known") })
    }

    @Test fun aWorkingEarlyCheckIsKept() {
        val answer = EngineAnswer()
        assertTrue(answer.get(early = true) { true })
        assertTrue(answer.get(early = false) { error("already known") })
    }

    @Test fun aFailedCheckForAReadIsKept() {
        val answer = EngineAnswer()
        assertFalse(answer.get(early = false) { false })
        assertFalse(answer.get(early = false) { error("already known") })
    }
}
