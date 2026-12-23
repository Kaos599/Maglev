package com.maglev.engine.videosites

import org.junit.Assert.assertEquals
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
}
