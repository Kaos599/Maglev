package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AllFilesAccessTest {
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

    @Test fun aHeldDownloadGoesOnOnlyWhenItsFolderCanBeWritten() {
        val torrents = "/storage/emulated/0/Torrents/A"
        assertFalse(AllFilesAccess.reachable(torrents, 34, false) { false })
        assertTrue(AllFilesAccess.reachable(torrents, 34, true) { error("no need to try") })
        assertTrue("a folder that works without the access is never held", AllFilesAccess.reachable(torrents, 34, false) { true })
        assertTrue(AllFilesAccess.reachable("/storage/emulated/0/Download/A", 34, false) { error("no need to try") })
        assertTrue("Android 10 has no such access", AllFilesAccess.reachable(torrents, 29, false) { error("no need to try") })
    }

    @Test fun aPickedFolderIsWrittenDirectlyOnlyWithAPathTheAccessAndAWorkingFile() {
        assertTrue(AllFilesAccess.writesDirectly("/storage/emulated/0/Torrents", true) { true })
        assertFalse("cloud folder", AllFilesAccess.writesDirectly(null, true) { true })
        assertFalse(AllFilesAccess.writesDirectly("/storage/emulated/0/Torrents", false) { true })
        assertFalse("read-only card", AllFilesAccess.writesDirectly("/storage/1A2B-3C4D/x", true) { false })
    }
}
