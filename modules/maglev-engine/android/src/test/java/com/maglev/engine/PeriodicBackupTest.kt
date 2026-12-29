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
}
