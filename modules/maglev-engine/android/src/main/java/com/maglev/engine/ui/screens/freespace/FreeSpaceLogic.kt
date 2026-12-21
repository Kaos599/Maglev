package com.maglev.engine.ui.screens.freespace

import com.maglev.engine.service.StorageGuard
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.FreeSpaceInfo
import com.maglev.engine.ui.data.TorrentRow
import java.util.Locale
import kotlin.math.ln
import kotlin.math.pow

/**
 * The Free up space screen's rules, a 1:1 port of components/transfers/freeSpace.ts and
 * `formatBytes` in constants/format.ts. Pure: no Compose, no Android.
 *
 * The reserve math is not repeated here: it is [StorageGuard], the one Kotlin copy that passes
 * the same vectors as storage_guard.rs.
 */

/** Which engine list a finished row came from. Torrent and download ids never collide. */
internal enum class FinishedKind { TORRENT, DOWNLOAD }

/** One finished transfer the screen can remove. */
internal data class FinishedRow(
    val key: String,
    val kind: FinishedKind,
    val id: String,
    val name: String,
    /** Bytes the engine reported, or null when it did not. Never a made-up number. */
    val size: Long?,
)

/** A size the engine gave that is worth showing: positive and present. */
private fun known(n: Long?): Long? = n?.takeIf { it > 0 }

/** Largest first; unknown sizes last, and a tie (or two unknowns) by name. */
private val FINISHED_ORDER: Comparator<FinishedRow> =
    Comparator { a, b ->
        val asize = a.size
        val bsize = b.size
        when {
            asize == null && bsize == null -> a.name.compareTo(b.name, ignoreCase = true)
            asize == null -> 1
            bsize == null -> -1
            else -> {
                val bySize = bsize.compareTo(asize)
                if (bySize != 0) bySize else a.name.compareTo(b.name, ignoreCase = true)
            }
        }
    }

/**
 * Finished torrents and finished link downloads, largest first. A torrent is finished when the
 * engine flags it or its state says so; its size is the included bytes, else the total. Unknown
 * sizes sort last, by name. The locale collation of the RN `localeCompare` is not reproduced:
 * names compare case-insensitively.
 */
internal fun buildFinishedRows(torrents: List<TorrentRow>, downloads: List<DownloadRow>): List<FinishedRow> {
    val rows = ArrayList<FinishedRow>(torrents.size + downloads.size)
    for (t in torrents) {
        if (!(t.finished || t.state == "COMPLETED" || t.state == "SEEDING")) continue
        rows += FinishedRow("t:${t.id}", FinishedKind.TORRENT, t.id, t.name, known(t.includedBytes) ?: known(t.totalSizeBytes))
    }
    for (d in downloads) {
        if (d.state != "finished") continue
        rows += FinishedRow("d:${d.id}", FinishedKind.DOWNLOAD, d.id, d.name, known(d.size))
    }
    return rows.sortedWith(FINISHED_ORDER)
}

/** The chosen rows that are still in the list. A selection never outlives its row. */
internal fun selectedRows(rows: List<FinishedRow>, ids: Set<String>): List<FinishedRow> = rows.filter { it.id in ids }

/** Known bytes of the selected ids (a row's id; torrent and download ids never collide). */
internal fun selectedBytes(rows: List<FinishedRow>, ids: Set<String>): Long =
    rows.sumOf { if (it.id in ids) it.size ?: 0L else 0L }

/** Whether every row is selected, so the head offers Select none. An empty list is not "all". */
internal fun allSelected(rows: List<FinishedRow>, ids: Set<String>): Boolean =
    rows.isNotEmpty() && rows.all { it.id in ids }

/**
 * Free bytes writes can use (the smaller of the folder and a staged target), or null when the
 * engine did not say. A negative or missing reading is unknown, not zero.
 */
internal fun usableFree(space: FreeSpaceInfo?): Long? {
    val free = space?.freeBytes ?: return null
    if (free < 0) return null
    val target = space.targetFreeBytes
    return if (target != null && target >= 0) minOf(free, target) else free
}

/**
 * The reserve the storage guard keeps on the volume the answer describes. A missing total gives
 * the floor, never NaN: [StorageGuard.reserve] handles 0 as unknown.
 */
internal fun guardReserveOf(space: FreeSpaceInfo?): Long? {
    if (space == null) return null
    val total = space.totalBytes
    return StorageGuard.reserve(if (total != null && total > 0) total else 0L)
}

/** The warning state: free space is known and under the reserve. */
internal fun isLow(free: Long?, reserve: Long?): Boolean = free != null && reserve != null && free < reserve

/** The row's second line and spoken size: a dash when the engine gave none. */
internal fun sizeText(size: Long?): String = if (size == null) FreeSpaceCopy.unknown else formatBytes(size)

/** What the delete sheet names as the size, or null when there is none to name. */
internal fun deleteSheetSize(bytes: Long): String? = if (bytes > 0) formatBytes(bytes) else null

private val BYTE_UNITS = arrayOf("B", "KB", "MB", "GB", "TB")

/**
 * As `formatBytes` in constants/format.ts: 1024s, one decimal below 100, whole numbers from 100
 * up, and a value that would print as 1024 of a unit reads as 1.0 of the next one.
 */
internal fun formatBytes(bytes: Long): String {
    if (bytes < 1) return "0 B"
    var i = (ln(bytes.toDouble()) / ln(1024.0)).toInt().coerceIn(0, BYTE_UNITS.size - 1)
    var value = bytes / 1024.0.pow(i.toDouble())
    if (value >= 1023.5 && i < BYTE_UNITS.size - 1) {
        i += 1
        value /= 1024
    }
    val digits = if (i == 0 || value >= 99.95) 0 else 1
    return String.format(Locale.US, "%.${digits}f %s", value, BYTE_UNITS[i])
}
