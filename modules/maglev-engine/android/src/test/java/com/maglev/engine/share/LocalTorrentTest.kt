package com.maglev.engine.share

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalTorrentTest {
    @Test fun aLinkSeenDuringAStartOutlivesItsLimitButTheNextOneDoesNot() {
        val hold = HandoffHold()
        val seen = HandoffEntry("magnet:one", 1000L, null, 60000L)
        assertFalse(hold.covers(seen))
        hold.keep(seen, 5000L)
        assertTrue(hold.covers(seen))
        val taken = HandoffWriteGuard().take(seen.copy(kept = hold.covers(seen))) { true }!!
        assertTrue("a slow start must not drop the link", taken.isFresh(900000L))
        assertTrue("a clock set back during the start must not either", taken.isFresh(0L))
        // The same link shared again later is a new entry.
        assertFalse(hold.covers(seen.copy(at = 2000L)))
        assertFalse(hold.covers(HandoffEntry("magnet:two", 1000L, null, 60000L)))
        hold.forget()
        assertFalse(hold.covers(seen))
    }

    @Test fun aLinkTheAppNeverSawInTimeIsNotRevived() {
        val hold = HandoffHold()
        val old = HandoffEntry("magnet:old", 1000L, null, 60000L)
        hold.keep(old, 61001L)
        assertFalse(hold.covers(old))
        hold.keep(old.copy(link = ""), 1000L)
        assertFalse(hold.covers(old.copy(link = "")))
    }

    @Test fun aKeptLinkIsStillTakenOnlyOnceAcrossAFailedRemoval() {
        val guard = HandoffWriteGuard()
        val kept = HandoffEntry("magnet:one", 1000L, null, 60000L, kept = true)
        assertNull(guard.take(kept) { false })
        assertTrue(guard.take(null) { true }!!.isFresh(900000L))
        assertNull(guard.take(null) { true })
    }

    @Test fun warmRetryKeepsTheOriginalColdStartDeadline() {
        val guard = HandoffWriteGuard()
        val cold = HandoffEntry("original", 1000L, null, 600000L)
        assertNull(guard.take(cold) { false })
        val resumed = guard.take(null) { true }!!
        assertTrue(resumed.isFresh(91000L))
        assertFalse(resumed.isFresh(601001L))
        assertFalse(HandoffEntry("warm", 1000L, null, 60000L).isFresh(91000L))
        assertNull(guard.take(null) { true })
    }

    @Test fun failedTakeRetriesSameEntryWithoutRestartAndStillExpires() {
        val guard = HandoffWriteGuard()
        val original = HandoffEntry("magnet:one", 1000L, "https://trusted.example", 60000L)
        assertNull(guard.take(original) { false })
        assertTrue(guard.hasPendingTake())
        assertNull(guard.take(null) { false })
        assertEquals(original, guard.take(null) { true })
        assertFalse(guard.hasPendingTake())
        assertFalse(original.isFresh(61001L))
        assertNull(guard.take(null) { error("nothing left to clear") })
    }

    @Test fun replacementOrDropForgetsFailedTakeWithoutAdmittingFailedWrite() {
        val guard = HandoffWriteGuard()
        assertNull(guard.take(HandoffEntry("old", 1L, null, 60000L)) { false })
        assertFalse(guard.replace({ false }, { error("must not replace") }))
        assertFalse(guard.hasPendingTake())
        assertFalse(guard.canTake())
        assertNull(guard.take(null) { error("replacement failed") })
        guard.record(true)
        assertNull(guard.take(HandoffEntry("old", 1L, null, 60000L)) { false })
        guard.forgetPendingTake()
        assertFalse(guard.hasPendingTake())
        assertFalse(guard.canTake())
        assertNull(guard.take(null) { error("replacement failed") })
    }
    @Test fun restartAfterFailedInvalidationCanOnlyTakeLastDurableEntryOnce() {
        var disk: String? = "previous"
        val first = HandoffWriteGuard()
        assertFalse(first.replace({ false }) { error("replacement was never accepted") })
        assertFalse(first.canTake())
        fun restartAndTake(writable: Boolean): String? {
            val entry = disk ?: return null
            val restarted = HandoffWriteGuard()
            val removed = restarted.confirmTake {
                if (writable) disk = null
                writable
            }
            return if (removed) entry else null
        }
        assertNull(restartAndTake(false))
        assertEquals("previous", restartAndTake(true))
        assertNull(restartAndTake(true))
    }

    @Test fun retryAfterFailedClearForcesAnotherChangedPreferencesWrite() {
        var memoryStamp = 42L
        var diskEntry: String? = "old"
        val guard = HandoffWriteGuard()
        fun clear(succeeds: Boolean): Boolean {
            val next = nextHandoffClearStamp(memoryStamp)
            assertTrue(next != memoryStamp)
            memoryStamp = next // SharedPreferences mutates memory even when commit fails
            if (succeeds) diskEntry = null
            return succeeds
        }
        assertFalse(guard.replace({ clear(false) }, { error("replacement must not run") }))
        assertEquals("old", diskEntry)
        assertFalse(guard.replace({ clear(true) }, { false }))
        assertNull(diskEntry)
        assertEquals(-1L, memoryStamp)
    }
    @Test fun handoffInvalidatesBeforeReplacingAndTakeRequiresConfirmedRemoval() {
        var disk: String? = "old"
        val guard = HandoffWriteGuard()
        var writes = 0
        assertFalse(guard.replace({ false }, { writes++; disk = "new"; true }))
        assertEquals(0, writes)
        assertEquals("old", disk) // restart can still see the old durable entry
        assertFalse(guard.canTake())
        assertFalse(guard.replace({ disk = null; true }, { writes++; false }))
        assertNull(disk) // restart cannot see old after confirmed invalidation
        assertFalse(guard.canTake())
        assertTrue(guard.replace({ disk = null; true }, { disk = "new"; true }))
        assertFalse(guard.confirmTake { false })
        assertEquals("new", disk)
        assertFalse(guard.canTake())
        val restarted = HandoffWriteGuard()
        assertTrue(restarted.confirmTake { disk = null; true })
        assertNull(disk)
    }
    @Test fun failedHandoffCannotBeTakenUntilAnotherWriteSucceeds() {
        val guard = HandoffWriteGuard()
        assertTrue(guard.canTake())
        guard.record(false)
        assertFalse(guard.canTake())
        guard.record(false)
        assertFalse(guard.canTake())
        guard.record(true)
        assertTrue(guard.canTake())
    }
    @Test fun quickAddRepicksOnlyUnreadableLocalFiles() {
        assertTrue(needsTorrentRepick("file:///missing.torrent", null) { false })
        assertTrue(needsTorrentRepick("file:///removed.torrent", "/removed.torrent") { false })
        assertTrue(needsTorrentRepick("content://provider/removed", "/removed.torrent") { true })
        assertTrue(needsTorrentRepick("content://provider/missing", null) { false })
        assertFalse(needsTorrentRepick("file:///malformed.torrent", null) { true })
        assertFalse(needsTorrentRepick("content://provider/malformed", null) { true })
        val copy = File.createTempFile("valid-copy", ".torrent")
        try {
            assertFalse(needsTorrentRepick("content://provider/valid", copy.path) { error("already copied") })
        } finally {
            copy.delete()
        }
        assertFalse(needsTorrentRepick("https://example.com/test.torrent", null) { error("remote") })
    }
    @Test fun missingDirectoryAndRelativePathsStayOutOfTheParser() {
        assertNull(readableTorrentPath(null))
        assertNull(readableTorrentPath("sample.torrent"))
        assertNull(readableTorrentPath(File(".").absolutePath))
        assertNull(readableTorrentPath(File.createTempFile("missing", ".torrent").apply { delete() }.path))
    }

    @Test fun readableFilesStillGoToTheParserEvenWhenMalformed() {
        val file = File.createTempFile("test path", ".torrent")
        try {
            file.writeText("invalid")
            assertEquals(file.absolutePath, readableTorrentPath(file.absolutePath))
        } finally {
            file.delete()
        }
    }
}
