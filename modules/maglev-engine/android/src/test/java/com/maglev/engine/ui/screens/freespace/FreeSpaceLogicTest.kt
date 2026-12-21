package com.maglev.engine.ui.screens.freespace

import com.maglev.engine.service.StorageGuard
import com.maglev.engine.ui.data.FreeSpaceInfo
import com.maglev.engine.ui.data.transfersState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Free up space rules against the RN originals: components/transfers/freeSpace.ts,
 * `formatBytes` in constants/format.ts and the delete sheet's copy. Rows are built through the
 * one transfers mapping, the way the screen gets them.
 */
class FreeSpaceLogicTest {
    private fun rows(
        torrents: List<Map<String, Any?>> = emptyList(),
        downloads: List<Map<String, Any?>> = emptyList(),
    ): List<FinishedRow> {
        val state = transfersState(mapOf("torrents" to torrents, "downloads" to downloads))
        return buildFinishedRows(state.torrents, state.downloads)
    }

    @Test
    fun `finished rows keep finished transfers, largest first, unknown last`() {
        val rows =
            rows(
                torrents =
                    listOf(
                        mapOf("id" to "t1", "name" to "seeding", "state" to "SEEDING", "includedBytes" to 300L, "totalBytes" to 900L),
                        mapOf("id" to "t2", "name" to "done-flag", "state" to "STOPPED", "finished" to true, "totalBytes" to 200L),
                        mapOf("id" to "t3", "name" to "unknown", "state" to "COMPLETED"),
                        mapOf("id" to "t4", "name" to "busy", "state" to "DOWNLOADING", "includedBytes" to 999L),
                    ),
                downloads =
                    listOf(
                        mapOf("id" to "d1", "name" to "link", "state" to "finished", "size" to 400L),
                        mapOf("id" to "d2", "name" to "link-unknown", "state" to "finished"),
                        mapOf("id" to "d3", "name" to "link-busy", "state" to "downloading", "size" to 500L),
                    ),
            )
        assertEquals(listOf("d1", "t1", "t2", "d2", "t3"), rows.map { it.id })
        assertEquals(listOf(400L, 300L, 200L, null, null), rows.map { it.size })
        assertEquals(listOf("d:d1", "t:t1", "t:t2", "d:d2", "t:t3"), rows.map { it.key })
        assertEquals(FinishedKind.DOWNLOAD, rows.first().kind)
    }

    @Test
    fun `unknown sizes sort by name and a size tie breaks by name`() {
        val unknown =
            rows(
                torrents =
                    listOf(
                        mapOf("id" to "b", "name" to "beta", "state" to "SEEDING"),
                        mapOf("id" to "a", "name" to "Alpha", "state" to "SEEDING"),
                    ),
            )
        assertEquals(listOf("Alpha", "beta"), unknown.map { it.name })
        val tied =
            rows(
                downloads =
                    listOf(
                        mapOf("id" to "2", "name" to "zeta", "state" to "finished", "size" to 10L),
                        mapOf("id" to "1", "name" to "Alpha", "state" to "finished", "size" to 10L),
                    ),
            )
        assertEquals(listOf("Alpha", "zeta"), tied.map { it.name })
    }

    @Test
    fun `a selection counts known bytes and never outlives its row`() {
        val rows =
            rows(
                downloads =
                    listOf(
                        mapOf("id" to "d1", "name" to "a", "state" to "finished", "size" to 400L),
                        mapOf("id" to "d2", "name" to "b", "state" to "finished"),
                    ),
            )
        assertEquals(400L, selectedBytes(rows, setOf("d1", "d2")))
        assertEquals(0L, selectedBytes(rows, emptySet()))
        assertEquals(listOf("d1"), selectedRows(rows, setOf("d1", "gone")).map { it.id })
    }

    @Test
    fun `select all reads the rows, not a stale count`() {
        val rows =
            rows(
                downloads =
                    listOf(
                        mapOf("id" to "d1", "name" to "a", "state" to "finished", "size" to 1L),
                        mapOf("id" to "d2", "name" to "b", "state" to "finished", "size" to 2L),
                    ),
            )
        assertFalse(allSelected(rows, setOf("d1")))
        assertTrue(allSelected(rows, setOf("d1", "d2")))
        assertTrue(allSelected(rows, setOf("d1", "d2", "gone")))
        assertFalse(allSelected(emptyList(), emptySet()))
    }

    @Test
    fun `usable free takes the smaller of the folder and a staged target`() {
        assertEquals(80L, usableFree(FreeSpaceInfo(freeBytes = 100, targetFreeBytes = 80)))
        assertEquals(100L, usableFree(FreeSpaceInfo(freeBytes = 100)))
        assertEquals(100L, usableFree(FreeSpaceInfo(freeBytes = 100, targetFreeBytes = null)))
        // An unreadable target is unknown, so the folder alone counts.
        assertEquals(100L, usableFree(FreeSpaceInfo(freeBytes = 100, targetFreeBytes = -5)))
        assertNull(usableFree(null))
        assertNull(usableFree(FreeSpaceInfo(freeBytes = null)))
        assertNull(usableFree(FreeSpaceInfo(freeBytes = -1)))
    }

    @Test
    fun `the reserve is the storage guard's, and a missing total gives the floor`() {
        assertNull(guardReserveOf(null))
        assertEquals(StorageGuard.FLOOR_BYTES, guardReserveOf(FreeSpaceInfo()))
        assertEquals(StorageGuard.FLOOR_BYTES, guardReserveOf(FreeSpaceInfo(totalBytes = 0)))
        val hundredGb = 100L * 1024 * 1024 * 1024
        assertEquals(StorageGuard.reserve(hundredGb), guardReserveOf(FreeSpaceInfo(totalBytes = hundredGb)))
    }

    @Test
    fun `low means free space is known and under the reserve`() {
        assertFalse(isLow(null, 100))
        assertFalse(isLow(100, null))
        assertTrue(isLow(99, 100))
        assertFalse(isLow(100, 100))
    }

    @Test
    fun `bytes read like the RN formatter`() {
        assertEquals("0 B", formatBytes(0))
        assertEquals("0 B", formatBytes(-5))
        assertEquals("1 B", formatBytes(1))
        assertEquals("1.0 KB", formatBytes(1024))
        assertEquals("412 MB", formatBytes(412L * 1024 * 1024))
        assertEquals("45.5 MB", formatBytes(47_710_208L))
        assertEquals("1.2 GB", formatBytes(1_288_490_189L))
        // 1023.96 MB is 1.0 GB, never 1024.0 MB.
        assertEquals("1.0 GB", formatBytes(1_073_737_729L))
        assertTrue(formatBytes(Long.MAX_VALUE).endsWith(" TB"))
    }

    @Test
    fun `a size is a dash when unknown, and the sheet names one only when there is one`() {
        assertEquals("—", sizeText(null))
        assertEquals("1.0 KB", sizeText(1024))
        assertNull(deleteSheetSize(0))
        assertEquals("691 MB", deleteSheetSize(691L * 1024 * 1024))
    }

    @Test
    fun `the delete sheet's words count transfers and items the RN way`() {
        assertEquals("1 transfer", FreeSpaceCopy.transferCount(1))
        assertEquals("2 transfers", FreeSpaceCopy.transferCount(2))
        assertEquals("Remove 1 transfer?", FreeSpaceCopy.removeTitle(1))
        assertEquals("Delete 3 transfers and files?", FreeSpaceCopy.deleteTitle(3))
        assertEquals("Remove and delete 1 item", FreeSpaceCopy.removeSelected(1))
        assertEquals("Remove and delete 2 items", FreeSpaceCopy.removeSelected(2))
        assertEquals("Removed 2 items.", FreeSpaceCopy.removed(2))
        assertEquals(
            "This permanently deletes 1.0 KB from your device.",
            FreeSpaceCopy.deleteSubtitle(deleteSheetSize(1024)),
        )
        assertEquals("This permanently deletes the downloaded files.", FreeSpaceCopy.deleteSubtitle(deleteSheetSize(0)))
        assertEquals("Delete 1.0 KB", FreeSpaceCopy.deleteSize("1.0 KB"))
    }
}
