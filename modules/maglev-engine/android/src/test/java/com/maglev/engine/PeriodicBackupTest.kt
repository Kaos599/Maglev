package com.maglev.engine

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class PeriodicBackupTest {
    @Test fun deletedCandidateCanBeAcknowledgedBesideTheLastGoodCopy() {
        val ids = PeriodicBackup.folderIds(1, false, false) { "verified" }
        assertFalse("candidate" in ids)
        assertTrue("verified" in ids)
        assertTrue(PeriodicBackup.folderIds(0, false, false) { error("no rows") }.isEmpty())
    }

    @Test fun anExistingEmptyFileIsNotAFreshCandidate() {
        val ids = listOf("other", "empty")
        val before = PeriodicBackup.folderIds(ids.size, false, false) { ids[it] }
        assertTrue("empty" in before)
        assertFalse("new" in before)
    }

    @Test fun anUnreliableListingStopsCleanup() {
        for ((loading, failed) in listOf(true to false, false to true)) {
            assertThrows(IllegalStateException::class.java) {
                PeriodicBackup.folderIds(0, loading, failed) { null }
            }
        }
        assertThrows(IllegalStateException::class.java) {
            PeriodicBackup.folderIds(2, false, false) { if (it == 0) "verified" else null }
        }
        assertThrows(SecurityException::class.java) {
            PeriodicBackup.folderIds(1, false, false) { throw SecurityException() }
        }
    }

    @Test fun lateRollbackCannotDisableANewerConfiguration() {
        val state = JSONObject().put("revision", 2L).put("enabled", true)
        val rollback = JSONObject().put("expectedRevision", 1L).put("enabled", false)
        assertThrows(IllegalStateException::class.java) { PeriodicBackup.configure(state, rollback) }
        assertTrue(state.getBoolean("enabled"))
        assertEquals(2L, state.getLong("revision"))
        PeriodicBackup.configure(state, rollback.put("expectedRevision", 2L))
        assertFalse(state.getBoolean("enabled"))
        assertEquals(3L, state.getLong("revision"))
    }

    @Test fun editingOrDisablingInvalidatesOnlyTheActiveAttempt() {
        for (enabled in listOf(false, true)) {
            for (priorFailure in listOf(false, true)) {
                val state = JSONObject().put("revision", 1L).put("enabled", true).put("failed", priorFailure)
                    .put("attempt", true)
                PeriodicBackup.configure(state, JSONObject().put("enabled", enabled))
                assertFalse(state.has("attempt"))
                assertEquals(priorFailure, state.optBoolean("failed"))
                assertFalse(PeriodicBackup.finishAttempt(state, false, 1L))
                assertEquals(priorFailure, state.optBoolean("failed"))
            }
        }
    }

    @Test fun failedOrInterruptedAttemptStillWarnsUntilASuccessfulRetry() {
        val state = JSONObject().put("revision", 1L).put("enabled", true).put("attempt", true)
        assertTrue(PeriodicBackup.finishAttempt(state, false, 1L))
        assertTrue(state.getBoolean("failed"))
        assertFalse(state.has("attempt"))
        state.put("attempt", true)
        assertTrue(PeriodicBackup.finishAttempt(state, true, 1L))
        assertFalse(state.getBoolean("failed"))
    }

    private fun copy(id: String) = JSONObject().put("id", id).put("fingerprint", "digest-$id").put("verifiedAt", 1L)

    private fun publish(state: JSONObject, id: String, seed: Boolean = false) {
        state.put("pending", copy(id))
        val args = JSONObject().put("copy", copy(id)).put("old", state.optJSONObject("current"))
            .put("safeguard", state.optJSONObject("safeguard")).put("seedCurrent", seed)
        PeriodicBackup.publish(state, args) { a, b -> a.substringAfterLast('/') == b.substringAfterLast('/') }
    }

    @Test fun safeguardSurvivesReloadFolderChangeAndRotation() {
        val first = JSONObject()
        publish(first, "old/first")
        val state = JSONObject(first.toString())
        PeriodicBackup.configure(state, JSONObject().put("enabled", true).put("name", "other")
            .put("folder", "other").put("options", JSONObject()))
        publish(state, "other/second")
        assertFalse(state.has("cleanup"))
        assertThrows(IllegalStateException::class.java) { publish(state, "other/first") }
        publish(state, "other/third")
        assertEquals("old/first", state.getJSONObject("safeguard").getString("id"))
        assertEquals("other/second", state.getJSONObject("cleanup").getString("id"))
        assertEquals("other/third", state.getJSONObject("current").getString("id"))
    }

    @Test fun legacyCopyNeverBecomesCleanupDuringMigration() {
        for (seed in listOf(true, false)) {
            val state = JSONObject().put("current", copy("old"))
            publish(state, "new", seed)
            assertFalse(state.has("cleanup"))
            assertEquals(if (seed) "old" else "new", state.getJSONObject("safeguard").getString("id"))
        }
    }
}
