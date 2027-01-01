package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AllFilesAccessTest {
    @Test fun foregroundRetriesAStagedCardWithoutRepeatingTheGrantOrProbingCloudStorage() {
        val on = AllFilesAccess.ON
        val off = AllFilesAccess.OFF
        fun unexpected(): Boolean = error("no need to check the selected tree")
        assertTrue(StorageManager.refreshOnAccessRead(off, on, ::unexpected))
        assertTrue(StorageManager.refreshOnAccessRead(null, on, ::unexpected))
        assertFalse(StorageManager.refreshOnAccessRead(on, off, ::unexpected))
        assertFalse(StorageManager.refreshOnAccessRead(off, off, ::unexpected))
        assertFalse(StorageManager.refreshOnAccessRead(on, AllFilesAccess.UNAVAILABLE, ::unexpected))
        assertFalse("cloud or direct folder", StorageManager.refreshOnAccessRead(on, on) { false })
        assertTrue("staged card remounted while service was stopped", StorageManager.refreshOnAccessRead(on, on) { true })
    }

    @Test fun aFailedPermissionReadCannotOpenTheGate() {
        assertEquals("unavailable", AllFilesAccess.state(29, { error("too old") }, { true }))
        assertEquals("unavailable", AllFilesAccess.state(30, { false }, { error("not declared") }))
        assertEquals("off", AllFilesAccess.state(30, { error("package service unavailable") }, { true }))
        assertEquals("off", AllFilesAccess.state(30, { true }, { error("access check failed") }))
        assertEquals("on", AllFilesAccess.state(30, { true }, { true }))
    }

    @Test fun grantingAccessDoesNotRecreateAnOldFolder() {
        val parent = java.nio.file.Files.createTempDirectory("storage-adoption").toFile()
        try {
            val missing = java.io.File(parent, "renamed")
            assertFalse(StorageManager.probeExisting(missing))
            assertFalse(missing.exists())
            assertTrue(StorageManager.probeExisting(parent))
            assertTrue(parent.listFiles()!!.isEmpty())
        } finally {
            parent.deleteRecursively()
        }
    }

    @Test fun onlyFoldersAndroidClosesNeedTheAccess() {
        val cases = mapOf(
            "/storage/emulated/0/Download/Maglev" to false,
            "/storage/emulated/0/Documents" to false,
            "/storage/emulated/0/Android/data/com.maglev/files/Download/Staging" to false,
            "/storage/emulated/0/Torrents" to true,
            "/storage/emulated/0/Movies/Films" to true,
            "/storage/emulated/0" to true,
            "/storage/emulated/10/download/x" to false,
            "/storage/self/primary/Torrents" to true,
            "/storage/1A2B-3C4D/Download/x" to false,
            "/storage/1A2B-3C4D/Films" to true,
            "/storage/1A2B-3C4D" to true,
            "/data/user/0/com.maglev/files/Staging" to false,
        )
        for ((path, needs) in cases) assertEquals(path, needs, AllFilesAccess.needs(path))
    }

    @Test fun aFolderIsClosedOnlyWhenAndroidRefusesNewFilesForWantOfTheAccess() {
        val torrents = "/storage/emulated/0/Torrents/A"
        assertTrue(AllFilesAccess.closed(torrents, 34, false) { true })
        assertFalse(AllFilesAccess.closed(torrents, 34, true) { error("no need to try") })
        assertFalse("a folder that works without the access is never held", AllFilesAccess.closed(torrents, 34, false) { false })
        assertFalse(AllFilesAccess.closed("/storage/emulated/0/Download/A", 34, false) { error("no need to try") })
        assertFalse("Android 10 has no such access", AllFilesAccess.closed(torrents, 29, false) { error("no need to try") })
    }

    @Test fun aCardThatIsOutIsNotAClosedFolder() {
        val there = setOf("/", "/storage", "/storage/emulated/0", "/storage/1A2B-3C4D", "/storage/1A2B-3C4D/Films")
        fun tried(path: String) = AllFilesAccess.folderToTry(path) { it in there }
        assertEquals("/storage/1A2B-3C4D/Films", tried("/storage/1A2B-3C4D/Films/A"))
        assertEquals("/storage/emulated/0", tried("/storage/emulated/0/Torrents"))
        // Android refuses every file in /storage itself, which says nothing about the access.
        assertEquals(null, tried("/storage/0000-0000/Films"))
        assertEquals(null, tried("/storage/0000-0000"))
    }

    @Test fun aFolderThatCouldBeWrittenAMinuteAgoIsTriedAgainOnceItIsGone() {
        assertEquals(true, StorageManager.keptProbe(true to 0L, 59_000L) { true })
        assertEquals("the card was taken out", null, StorageManager.keptProbe(true to 0L, 1_000L) { false })
        assertEquals(false, StorageManager.keptProbe(false to 0L, 1_000L) { error("no need to look") })
        assertEquals(null, StorageManager.keptProbe(true to 0L, 60_000L) { true })
        assertEquals(null, StorageManager.keptProbe(null, 1_000L) { true })
    }

    @Test fun remountInvalidatesOnlyAnAbsentFolderProbe() {
        val absent = StorageManager.probeResult(false) { false } to 0L
        assertEquals(true, StorageManager.probeResult(true) { error("already written") })
        assertEquals(false, StorageManager.probeResult(false) { true })
        assertEquals(false, StorageManager.keptProbe(absent, 1_000L) { false })
        assertEquals(null, StorageManager.keptProbe(absent, 1_001L) { true })
        assertEquals(false, StorageManager.keptProbe(false to 0L, 1_002L) { error("read-only folder stays cached") })
    }

    @Test fun aFailedFileCallNeverEndsTheAppAndABugStillShows() {
        for (e in listOf(SecurityException("no access"), java.io.FileNotFoundException("EPERM"), RuntimeException(java.io.IOException("x")))) {
            assertTrue("$e", AllFilesAccess.isFileFailure(e))
        }
        for (e in listOf(NullPointerException(), IllegalStateException("bug"), OutOfMemoryError())) {
            assertFalse("$e", AllFilesAccess.isFileFailure(e))
        }
    }

    @Test fun workOnItsOwnThreadEndsOnAFailedFileCallAndStillShowsABug() {
        var failed = 0
        AllFilesAccess.catchingFileFailure({ failed++ }) { throw java.io.IOException("no space") }
        AllFilesAccess.catchingFileFailure({ failed++ }) { }
        assertEquals(1, failed)
        org.junit.Assert.assertThrows(IllegalStateException::class.java) {
            AllFilesAccess.catchingFileFailure({ failed++ }) { error("bug") }
        }
        assertEquals(1, failed)
    }

    @Test fun aReadOnlyOrFullCardIsNotAClosedFolder() {
        assertTrue(AllFilesAccess.isRefusal(1) && AllFilesAccess.isRefusal(13))
        for (errno in listOf(30, 28, 5, 2)) assertFalse("errno $errno", AllFilesAccess.isRefusal(errno))
    }

    @Test fun aPickedFolderIsWrittenDirectlyOnlyWithAPathTheAccessAndAWorkingFile() {
        assertTrue(AllFilesAccess.writesDirectly("/storage/emulated/0/Torrents", true) { true })
        assertFalse("cloud folder", AllFilesAccess.writesDirectly(null, true) { true })
        assertFalse(AllFilesAccess.writesDirectly("/storage/emulated/0/Torrents", false) { true })
        assertFalse("read-only card", AllFilesAccess.writesDirectly("/storage/1A2B-3C4D/x", true) { false })
    }
}
