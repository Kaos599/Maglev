package com.maglev.engine.ui.screens.settings.storage

import com.maglev.engine.ui.data.SortFolderValidation
import com.maglev.engine.ui.data.UiDownloadFolder
import com.maglev.engine.ui.data.UiStorageStatus
import com.maglev.engine.ui.data.UiTypeFolder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure decisions of Settings › Storage against app/settings/storage.tsx: the folder line,
 * the caption, which banner wins, and the rename sheet's error text.
 */
class StorageLogicTest {
    private fun folder(mode: String = "direct") = UiDownloadFolder("content://tree/x", "Family", mode)

    @Test
    fun `a friendly path drops the storage root`() {
        assertEquals("Download/Maglev", friendlyPath("/storage/emulated/0/Download/Maglev"))
        assertEquals("Download", friendlyPath("/sdcard/Download"))
        assertEquals("Pictures", friendlyPath("/storage/emulated/0/Pictures"))
        // Nothing left after the root: the whole path, as the RN's `|| path`.
        assertEquals("/storage/emulated/0", friendlyPath("/storage/emulated/0"))
        assertEquals("/data/local/x", friendlyPath("/data/local/x"))
    }

    @Test
    fun `the folder row shows the picked name or the friendly path`() {
        assertEquals("Family", rootDisplay(folder(), "/storage/emulated/0/Download/Maglev", "/storage/emulated/0/Download/Maglev"))
        assertEquals("Download/Maglev", rootDisplay(null, "/storage/emulated/0/Download/Maglev", "/x"))
        // No engine answer yet: the saved default path.
        assertEquals("Download/Maglev", rootDisplay(null, null, "/storage/emulated/0/Download/Maglev"))
        assertEquals("Download/Maglev", rootDisplay(null, "", "/storage/emulated/0/Download/Maglev"))
    }

    @Test
    fun `the leaf is the last path piece, Maglev when there is none`() {
        assertEquals("Family", rootLeaf(folder(), "Family"))
        assertEquals("Maglev", rootLeaf(null, "Download/Maglev"))
        assertEquals("Download", rootLeaf(null, "Download"))
        assertEquals("Maglev", rootLeaf(null, ""))
        assertEquals("x", rootLeaf(null, "a\\b\\x"))
    }

    @Test
    fun `the caption says where the files land`() {
        assertEquals(StorageCopy.defaultFolderCaption, folderCaption(null))
        assertEquals(StorageCopy.stagingCaption, folderCaption(folder("staging")))
        assertEquals(StorageCopy.directCaption, folderCaption(folder("direct")))
        // An unknown mode reads as direct, as the RN store's sanitizer.
        assertEquals(StorageCopy.directCaption, folderCaption(folder("weird")))
    }

    @Test
    fun `an unwritable folder needs Sort by type on and a working root`() {
        val bad = UiTypeFolder("videos", "Videos", usable = false)
        val status = UiStorageStatus(path = "/x", typeFolders = listOf(UiTypeFolder("music", "Music", true), bad))
        assertEquals(bad, unwritableFolder(status, sortEnabled = true))
        assertNull(unwritableFolder(status, sortEnabled = false))
        assertNull(unwritableFolder(status.copy(safLost = true), sortEnabled = true))
        assertNull(unwritableFolder(status.copy(fallback = true), sortEnabled = true))
        assertNull(unwritableFolder(UiStorageStatus(typeFolders = listOf(UiTypeFolder("videos", "Videos", true))), true))
    }

    @Test
    fun `the banner precedence is lost access, then fallback, then unwritable`() {
        val bad = UiTypeFolder("videos", "Videos", usable = false)
        val all = UiStorageStatus(safLost = true, fallback = true, typeFolders = listOf(bad))
        assertEquals(StorageBannerKind.AccessLost, storageBanner(all, sortEnabled = true)?.kind)
        assertEquals(StorageBannerKind.Fallback, storageBanner(all.copy(safLost = false), sortEnabled = true)?.kind)
        val unwritable = storageBanner(all.copy(safLost = false, fallback = false), sortEnabled = true)
        assertEquals(StorageBannerKind.Unwritable, unwritable?.kind)
        assertEquals(bad, unwritable?.folder)
        assertNull(storageBanner(null, sortEnabled = true))
    }

    @Test
    fun `a rename error shows only once touched`() {
        assertNull(renameError(SortFolderValidation.Ok("Videos"), touched = true))
        assertNull(renameError(SortFolderValidation.Empty, touched = false))
        assertEquals(StorageCopy.renameEmptyError, renameError(SortFolderValidation.Empty, touched = true))
        assertEquals(
            "Music already uses this name.",
            renameError(SortFolderValidation.Taken("music", "Music"), touched = true),
        )
    }

    @Test
    fun `use default shows only while the name differs, ignoring case`() {
        assertFalse(showUseDefault("Videos", "Videos"))
        assertFalse(showUseDefault("  videos ", "Videos"))
        assertTrue(showUseDefault("Films", "Videos"))
    }

    @Test
    fun `type folder rows keep the RN order and fill missing names`() {
        val rows = typeFolderRows(mapOf("videos" to "Films"))
        assertEquals(7, rows.size)
        assertEquals("videos" to "Films", rows.first())
        assertEquals("music" to "Music", rows[1])
        assertEquals("other" to "Other", rows.last())
        assertEquals("Videos", typeFolderName(emptyMap(), "videos"))
    }
}
