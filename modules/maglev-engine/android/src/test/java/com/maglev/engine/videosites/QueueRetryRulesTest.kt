package com.maglev.engine.videosites

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class QueueRetryRulesTest {
    @Test fun fullRetryRunsEveryEligibleRemainingEntry() {
        for (result in listOf("no_space", "stopped", "listStopped", "failed", "timeout", "waiting")) {
            assertTrue(result, QueueRetryRules.full(result, blocked = false))
        }
    }

    @Test fun fullRetryKeepsAddedAndDuplicateAndDoesNotRetryBlockedEntries() {
        for (result in listOf("added", "duplicate")) assertFalse(result, QueueRetryRules.full(result, blocked = false))
        for (result in listOf("failed", "no_space")) assertFalse(result, QueueRetryRules.full(result, blocked = true))
    }
}
