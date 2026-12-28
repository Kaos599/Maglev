package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ShareSelectionTest {
    @Test fun selectionRejectsEmptyDuplicateAndInvalidIds() {
        assertNull(ShareSelection.uniqueKeys(emptyList<String>(), { it }))
        assertNull(ShareSelection.uniqueKeys(listOf("a", "a"), { it }))
        assertNull(ShareSelection.uniqueKeys(listOf("a", ""), { it.takeIf(String::isNotEmpty) }))
        assertEquals(listOf("b", "a"), ShareSelection.uniqueKeys(listOf("b", "a"), { it }))
    }

    @Test fun onlyNonnegativeExactIndicesAreAccepted() {
        assertEquals(2, ShareSelection.fileIndex(2.0))
        for (index in listOf(-1, 2.5, Double.NaN, Double.POSITIVE_INFINITY, 2147483648L, "2")) {
            assertNull(index.toString(), ShareSelection.fileIndex(index))
        }
    }

    @Test fun aTorrentFileMustMatchItsFreshRecordAndBeComplete() {
        val request = mapOf("path" to "nested/file.zip", "length" to 16.0)
        val record = mapOf("path" to "nested/file.zip", "length" to 16L,
            "included" to true, "priority" to "first", "progress_bytes" to 16L)

        assertTrue(ShareSelection.torrentMatches(request, record))
        assertFalse(ShareSelection.torrentMatches(request + ("path" to "file.zip"), record))
        assertFalse(ShareSelection.torrentMatches(request + ("length" to 16.5), record))
        assertFalse(ShareSelection.torrentMatches(request, record + ("included" to false)))
        assertFalse(ShareSelection.torrentMatches(request, record + ("priority" to "skip")))
        assertFalse(ShareSelection.torrentMatches(request, record + ("progress_bytes" to 15)))
    }

    @Test fun torrentPublicationsRequireKnownFilesAndASettledCopy() {
        assertTrue(ShareSelection.mayResolveTorrent(false, false, null, false))
        assertTrue(ShareSelection.mayResolveTorrent(false, true, "Movies/exact (1).mkv", false))
        assertFalse(ShareSelection.mayResolveTorrent(true, false, null, false))
        assertFalse(ShareSelection.mayResolveTorrent(false, true, null, false))
        assertFalse(ShareSelection.mayResolveTorrent(false, true, "../outside", false))
        assertFalse(ShareSelection.mayResolveTorrent(false, false, null, true))
        assertFalse(ShareSelection.mayResolveTorrent(false, true, "Movies/exact.mkv", true))
    }

    @Test fun onlySafeRelativePathsAreAccepted() {
        assertTrue(ShareSelection.isRelativePath("A folder/item.zip"))
        for (path in listOf("", "/outside", "../outside", "folder/../item", "./item", "foo//item", "foo/")) {
            assertFalse(path, ShareSelection.isRelativePath(path))
        }
    }

    @Test fun mimeTypeUsesTheMostSpecificCommonType() {
        assertEquals("video/mp4", ShareSelection.commonMime(listOf("video/mp4", "video/mp4")))
        assertEquals("video/*", ShareSelection.commonMime(listOf("video/mp4", "video/webm")))
        assertEquals("*/*", ShareSelection.commonMime(listOf("video/mp4", "application/zip")))
    }
}
