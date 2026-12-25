package com.maglev.engine.debrid

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DebridWaitTest {
    private val roundEnd = 1_000_000L

    private fun midStep(vararg jobs: Map<String, Any?>) = DebridWait.midStep(jobs.toList(), roundEnd)

    private fun job(phase: String, retryAt: Any?) = mapOf("id" to "j", "phase" to phase, "retry_at_ms" to retryAt)

    @Test fun aJobThatWaitsPastTheRoundDoesNotKeepThePhoneAwake() {
        for (phase in DebridWait.MID_STEP) assertFalse(phase, midStep(job(phase, roundEnd + 1)))
        assertFalse(midStep(job("adding", roundEnd + 900_000.0)))
        assertFalse(midStep(job("cloud", null), job("ask", null)))
    }

    @Test fun aJobWithAStepLeftInTheRoundKeepsItGoing() {
        for (phase in DebridWait.MID_STEP) assertTrue(phase, midStep(job(phase, null)))
        assertTrue(midStep(job("adding", roundEnd)))
        assertTrue(midStep(job("adding", roundEnd + 900_000), job("ready", null)))
    }
}
