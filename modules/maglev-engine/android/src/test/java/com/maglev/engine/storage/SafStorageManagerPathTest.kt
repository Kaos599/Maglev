package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The external-storage document id for a path, as the folder and picker actions build it. */
class SafStorageManagerPathTest {
    private val primary = "/storage/emulated/0"

    @Test
    fun primaryStorageIsThePrimaryRoot() {
        assertEquals("primary:Download/Maglev/Other", SafStorageManager.documentIdForPath("$primary/Download/Maglev/Other", primary))
        assertEquals("primary:", SafStorageManager.documentIdForPath(primary, primary))
        assertEquals("primary:Download", SafStorageManager.documentIdForPath("$primary/Download/", primary))
    }

    @Test
    fun aWorkProfileHasItsOwnPrimaryRoot() {
        assertEquals(
            "primary:Download/Maglev",
            SafStorageManager.documentIdForPath("/storage/emulated/10/Download/Maglev", "/storage/emulated/10"),
        )
    }

    @Test
    fun aCardOrUsbDriveKeepsItsVolume() {
        assertEquals("1234-ABCD:Movies/a.mkv", SafStorageManager.documentIdForPath("/storage/1234-ABCD/Movies/a.mkv", primary))
    }

    @Test
    fun aPathOnNoSharedVolumeHasNoDocument() {
        assertNull(SafStorageManager.documentIdForPath("/data/user/0/com.maglev/files/Download/x", primary))
        assertNull(SafStorageManager.documentIdForPath("/storage/self/primary/Download/x", primary))
    }
}
