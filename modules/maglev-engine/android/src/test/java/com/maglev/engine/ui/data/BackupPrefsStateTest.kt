package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Backup screen's two saved preferences: the same kv keys and the same tolerant reads as
 * utils/backup/statsOption.ts and utils/backup/io.ts.
 */
class BackupPrefsStateTest {
    @Test
    fun `include stats is off unless the stored value is 1`() {
        assertTrue(includeStatsOf("1"))
        assertFalse(includeStatsOf("0"))
        assertFalse(includeStatsOf("true"))
        assertFalse(includeStatsOf(null))
        assertEquals("1", includeStatsValue(true))
        assertEquals("0", includeStatsValue(false))
    }

    @Test
    fun `the last backup time is a positive number or nothing`() {
        assertEquals(1_700_000_000_000L, lastBackupAtOf("1700000000000"))
        assertEquals(12L, lastBackupAtOf("12.9"))
        assertEquals(0L, lastBackupAtOf(null))
        assertEquals(0L, lastBackupAtOf(""))
        assertEquals(0L, lastBackupAtOf("0"))
        assertEquals(0L, lastBackupAtOf("-5"))
        assertEquals(0L, lastBackupAtOf("not a number"))
        assertEquals(0L, lastBackupAtOf("NaN"))
    }

    @Test
    fun `the store reads both keys, keeps a write, and reloads a change made elsewhere`() {
        val saved = mutableMapOf<String, String>(LAST_BACKUP_KEY to "1000")
        val store = BackupPrefsStore(read = { saved[it] }, write = { k, v -> saved[k] = v })
        assertFalse(store.prefs.value.includeStats)
        assertEquals(1000L, store.prefs.value.lastAt)

        store.setIncludeStats(true)
        assertTrue(store.prefs.value.includeStats)
        assertEquals("1", saved[INCLUDE_STATS_KEY])

        // The React Native screen (or a finished export) writes the keys: reload sees them.
        saved[INCLUDE_STATS_KEY] = "0"
        saved[LAST_BACKUP_KEY] = "2000"
        store.reload()
        assertFalse(store.prefs.value.includeStats)
        assertEquals(2000L, store.prefs.value.lastAt)
    }

    @Test
    fun `a failing read gives the defaults and a failing write keeps the value in memory`() {
        val store =
            BackupPrefsStore(
                read = { throw IllegalStateException("no kv") },
                write = { _, _ -> throw IllegalStateException("no kv") },
            )
        assertEquals(BackupPrefs(), store.prefs.value)
        store.setIncludeStats(true)
        assertTrue(store.prefs.value.includeStats)
    }
}
