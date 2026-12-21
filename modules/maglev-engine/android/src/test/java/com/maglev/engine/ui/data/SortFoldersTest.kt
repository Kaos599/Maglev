package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Kotlin side of sortFolders.ts: the name cleaner, the saved-name sanitizer and the rename
 * check, against the same examples the TypeScript gives.
 */
class SortFoldersTest {
    @Test
    fun `a folder name drops what a file system refuses`() {
        assertEquals("Films", cleanSortFolderName("Films"))
        assertEquals("ab", cleanSortFolderName("a/b"))
        assertEquals("ab", cleanSortFolderName("a\\b"))
        assertEquals("abcdefgh", cleanSortFolderName("a:b*c?d\"e<f>g|h"))
        assertEquals("ab", cleanSortFolderName("a\u0000b"))
        assertEquals("ab", cleanSortFolderName("a..b"))
        assertEquals("name", cleanSortFolderName("...name"))
        assertEquals("Two words", cleanSortFolderName("  Two   words  "))
        // JavaScript whitespace, which Kotlin's trim() does not cover: a no-break space is a gap too.
        assertEquals("Two words", cleanSortFolderName("\u00a0Two\u00a0\u00a0words\u00a0"))
        assertEquals("name", cleanSortFolderName("name. . "))
        assertEquals("", cleanSortFolderName("   "))
        assertEquals("", cleanSortFolderName("..."))
    }

    @Test
    fun `the cap counts characters and bytes without splitting a cluster`() {
        val emoji = cleanSortFolderName("\uD83D\uDE00".repeat(70))
        // 4 UTF-8 bytes each: 200 bytes allows 50, under the 64-character cap.
        assertEquals(50, emoji.codePointCount(0, emoji.length))
        // Every pair is whole: the cut is between clusters, never inside one.
        assertEquals("\uD83D\uDE00".repeat(50), emoji)

        val combining = cleanSortFolderName("e\u0301".repeat(70))
        // Two code points and 3 bytes per cluster: 32 whole clusters fit in the 64-code-point cap.
        assertEquals(64, combining.codePointCount(0, combining.length))
        assertEquals(32, combining.length / 2)
        // The last cluster is whole, not a bare base or a lone mark.
        assertTrue(combining.endsWith("e\u0301"))

        val ascii = cleanSortFolderName("a".repeat(100))
        assertEquals(64, ascii.length)
    }

    @Test
    fun `saved names are made distinct, ignoring case`() {
        val raw = mapOf("enabled" to true, "folders" to mapOf("videos" to "Films", "music" to "films"))
        val out = sanitizeSortByType(raw)
        assertTrue(out.enabled)
        assertEquals("Films", out.folders["videos"])
        assertEquals("Music", out.folders["music"])
        assertTrue("music" in out.resetCategories)
        assertEquals(DEFAULT_SORT_FOLDERS.keys, out.folders.keys)
    }

    @Test
    fun `a kept name equal to a reset default is reset too`() {
        // "Music" is kept for videos while music is reset to "Music": videos must move off it.
        val out = sanitizeSortByType(mapOf("folders" to mapOf("videos" to "Music", "music" to "")))
        assertEquals("Videos", out.folders["videos"])
        assertEquals("Music", out.folders["music"])
        assertTrue("videos" in out.resetCategories)
    }

    @Test
    fun `enabled is true only when saved true`() {
        assertFalse(sanitizeSortByType(null).enabled)
        assertFalse(sanitizeSortByType(mapOf("enabled" to "true")).enabled)
        assertTrue(sanitizeSortByType(mapOf("enabled" to true)).enabled)
    }

    @Test
    fun `a rename is checked against the other six, ignoring case`() {
        val folders = DEFAULT_SORT_FOLDERS
        assertEquals(SortFolderValidation.Empty, validateSortFolderRename("videos", "  ", folders))
        assertEquals(
            SortFolderValidation.Taken("music", "Music"),
            validateSortFolderRename("videos", "music", folders),
        )
        assertEquals(SortFolderValidation.Ok("Films"), validateSortFolderRename("videos", "Films", folders))
        // Its own current name is not a clash.
        assertEquals(SortFolderValidation.Ok("Videos"), validateSortFolderRename("videos", "Videos", folders))
        // The cleaned name is what comes back.
        assertEquals(SortFolderValidation.Ok("My Films"), validateSortFolderRename("videos", "My   Films", folders))
    }
}
