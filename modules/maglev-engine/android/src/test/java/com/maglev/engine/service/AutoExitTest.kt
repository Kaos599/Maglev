package com.maglev.engine.service

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AutoExitTest {
    private val policy = AutoExit()
    private fun poll(state: String, blocked: Boolean = false, id: String = "a") =
        policy.observe(emptyList(), listOf(mapOf("id" to id, "state" to state)), { false }) { blocked }

    @Test fun linksWaitForDeliveryAndExitOnce() {
        assertFalse(poll("finished"))
        assertFalse(poll("downloading"))
        assertFalse(poll("finished", blocked = true))
        assertTrue(poll("finished"))
        assertFalse(poll("finished"))
    }

    @Test fun removalAndRestartForgetActivity() {
        assertFalse(poll("resolving"))
        assertFalse(poll("finished", id = "b"))
        assertFalse(poll("finished"))
        assertFalse(poll("verifying"))
        policy.reset()
        assertFalse(poll("finished"))
    }

    @Test fun unfinishedLinksBlockCompletedTorrent() {
        fun mixed(state: String, done: Boolean) = policy.observe(
            listOf(mapOf("id" to "a", "state" to if (done) "SEEDING" else "DOWNLOADING")),
            listOf(mapOf("id" to "b", "state" to state)), { done }
        ) { false }
        assertFalse(mixed("queued", false))
        for (state in listOf("paused", "queued", "error", "needs_link")) assertFalse(mixed(state, true))
        assertTrue(mixed("finished", true))
    }
}
