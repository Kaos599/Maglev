package com.maglev.engine.ui.screens.transfers

import com.maglev.engine.ui.data.DebridRow
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.TorrentRow
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * The Transfers home's pure layer: the list model and the card copy of the React Native screen.
 *
 * A 1:1 port of the pure parts of:
 * - components/transfers/model.ts (filters, counts, sorting, the one merged list, finished rows);
 * - components/transfers/resumeRules.ts (the not-started group);
 * - utils/downloadCopy.ts (a link download's progress, status line and actions);
 * - utils/blocks/reasons.ts (why a transfer is held);
 * - utils/rates.ts (the stable time-left label);
 * - constants/format.ts (bytes and speed);
 * - utils/fileKind.ts and utils/cardIcon.ts (the card's file glyph).
 *
 * No Compose, no Android type: the JVM test runs it, and scripts/test-compose-transfers.js checks
 * it against the TypeScript sources field by field. When the two disagree, the TypeScript is the
 * source and this is the bug. The screen (TransfersHomeScreen.kt) only draws what is decided here.
 *
 * Known gaps, each because the Kotlin row does not carry the field yet:
 * `download.existing`, `download.sortFallback`, `download.audioConvert`, `download.activeSecs`
 * and a debrid job's file list are not in ui/data, so the branches that read them are not ported
 * (they are listed in the port notes, not guessed at).
 */

// ---------------------------------------------------------------------------------------------
// Filters (model.ts FILTERS)
// ---------------------------------------------------------------------------------------------

/** The six chips of the Transfers list, in the order the screen shows them. */
internal enum class TransferFilter(val id: String, val label: String) {
    All("all", "All"),
    Downloading("downloading", "Downloading"),
    Seeding("seeding", "Seeding"),
    Paused("paused", "Paused"),
    Done("done", "Done"),
    Errors("errors", "Errors"),
}

internal fun transferFilter(id: String?): TransferFilter? = TransferFilter.entries.firstOrNull { it.id == id }

// ---------------------------------------------------------------------------------------------
// What each filter holds (model.ts matchesFilter, downloadMatchesFilter, debridFilterOf)
// ---------------------------------------------------------------------------------------------

/** True when files were deleted outside Maglev: the health tag, the pause reason or a counted file says so. */
internal fun hasMissingFiles(t: TorrentRow): Boolean =
    t.health == "files_missing" || t.pausedBy == "files_missing" || t.missingFiles > 0

/**
 * Files were deleted from a torrent that had finished. Only a finished torrent gets this: one
 * stopped part way keeps its percent and its pause reason.
 */
internal fun missingAfterFinish(t: TorrentRow): Boolean {
    if (!hasMissingFiles(t) || t.allSkipped) return false
    if (t.state == "SEEDING" || t.state == "COMPLETED") return true
    if (t.state != "PAUSED") return false
    val target = if (t.includedBytes > 0) t.includedBytes else t.totalSizeBytes
    return t.finished || (target > 0 && t.downloadedBytes >= target)
}

/**
 * A `seed_limit` stop the engine still counts as finished. The RN rule is `finished !== false`
 * (an older engine may not send the flag at all); the Kotlin row folds a missing flag to false,
 * so a seed-limit stop only reads done when the engine said finished.
 */
internal fun seedStopDone(t: TorrentRow): Boolean = t.pausedBy == "seed_limit" && t.finished

/** The reason key for a pause: a `seed_limit` stop with files to download again has its own. */
internal fun pauseKey(t: TorrentRow): String? {
    if (t.pausedBy == "seed_limit" && t.health == "storage_unavailable") return t.health
    return if (t.pausedBy == "seed_limit" && !seedStopDone(t)) "seed_limit_more" else t.pausedBy
}

/** Done means the files are all here: completed, seeding, finished seeding or seeding that waits for Wi-Fi. */
internal fun matchesFilter(t: TorrentRow, f: TransferFilter): Boolean {
    // Files deleted outside Maglev: never Done, whatever state or pause reason the engine kept.
    if (hasMissingFiles(t) && (t.state == "SEEDING" || t.state == "COMPLETED" || t.state == "PAUSED")) {
        return f == TransferFilter.All || f == TransferFilter.Paused
    }
    return when (f) {
        TransferFilter.All -> true
        TransferFilter.Downloading ->
            t.state == "DOWNLOADING" || t.state == "QUEUED" || t.state == "INITIALIZING" || t.state == "CHECKING"
        TransferFilter.Seeding -> t.state == "SEEDING"
        TransferFilter.Paused -> t.state == "PAUSED" && !seedStopDone(t) && t.pausedBy != "seed_metered"
        TransferFilter.Done ->
            t.state == "COMPLETED" || t.state == "SEEDING" || (t.state == "PAUSED" && (seedStopDone(t) || t.pausedBy == "seed_metered"))
        TransferFilter.Errors -> t.state == "ERROR"
    }
}

/** Link downloads in the matching state. There is no "seeding" for a link, and one that needs a new link is an error. */
internal fun downloadMatchesFilter(d: DownloadRow, f: TransferFilter): Boolean =
    when (f) {
        TransferFilter.All -> true
        TransferFilter.Downloading ->
            d.state == "resolving" || d.state == "queued" || d.state == "downloading" || d.state == "verifying" ||
                (d.state == "finished" && d.copyPending && !d.copyFailed)
        TransferFilter.Seeding -> false
        TransferFilter.Paused -> d.state == "paused"
        TransferFilter.Done -> d.state == "finished" && !d.copyPending && !d.copyFailed
        TransferFilter.Errors -> d.state == "error" || d.state == "needs_link" || (d.state == "finished" && d.copyFailed)
    }

/** A debrid job with the link downloads it started. The job's own files stay on its detail screen. */
internal data class DebridItem(val job: DebridRow, val children: List<DownloadRow>)

/** True when the job has chosen files and every one of their link downloads is finished. */
internal fun filesAllIn(r: DebridItem): Boolean = r.children.isNotEmpty() && r.children.all { it.state == "finished" }

/** Unfinished link downloads that sit paused (by the user or by a rule). */
internal fun allChildrenPaused(r: DebridItem): Boolean {
    val open = r.children.filter { it.state != "finished" }
    return open.isNotEmpty() && open.all { it.state == "paused" }
}

/** Which chip holds a row. A debrid row never seeds. */
internal fun debridFilterOf(r: DebridItem): TransferFilter =
    when (r.job.phase) {
        "done" -> TransferFilter.Done
        "limit", "sign_in", "failed" -> TransferFilter.Errors
        "ask", "choose" -> TransferFilter.Paused
        "removing" -> if (filesAllIn(r)) TransferFilter.Done else TransferFilter.Downloading
        "downloading" -> if (allChildrenPaused(r)) TransferFilter.Paused else TransferFilter.Downloading
        else -> TransferFilter.Downloading
    }

internal fun debridMatchesFilter(r: DebridItem, f: TransferFilter): Boolean {
    if (f == TransferFilter.All) return true
    return f != TransferFilter.Seeding && debridFilterOf(r) == f
}

/**
 * Counts torrents, link downloads and debrid jobs together, with the same rule as the list.
 * The work rows of the video queue are not counted: that store is not in the Compose data layer.
 */
internal fun countByFilter(
    list: List<TorrentRow>,
    downloads: List<DownloadRow> = emptyList(),
    debrid: List<DebridItem> = emptyList(),
): Map<TransferFilter, Int> {
    val out = TransferFilter.entries.associateWith { 0 }.toMutableMap()
    out[TransferFilter.All] = list.size + downloads.size + debrid.size
    for (r in debrid) out[debridFilterOf(r)] = out.getValue(debridFilterOf(r)) + 1
    for (t in list) {
        for (f in TransferFilter.entries) {
            if (f.id != "all" && matchesFilter(t, f)) out[f] = out.getValue(f) + 1
        }
    }
    for (d in downloads) {
        for (f in TransferFilter.entries) {
            if (f.id != "all" && downloadMatchesFilter(d, f)) out[f] = out.getValue(f) + 1
        }
    }
    return out
}

// ---------------------------------------------------------------------------------------------
// Sorting (model.ts value, sortTorrents, mergeTransfers)
// ---------------------------------------------------------------------------------------------

/** The sort keys, in the sheet's order (utils/prefs/transfers.ts SORT_KEYS). */
internal enum class SortKey(val id: String, val label: String) {
    Name("name", "Name"),
    Progress("progress", "Progress"),
    DownSpeed("downSpeed", "Download speed"),
    UpSpeed("upSpeed", "Upload speed"),
    Eta("eta", "ETA"),
    Size("size", "Size"),
    Added("added", "Date added"),
    Recent("recent", "Recent activity"),
    Ratio("ratio", "Ratio"),
}

internal enum class SortDir(val id: String) {
    Asc("asc"),
    Desc("desc"),
}

internal data class TransferSort(val key: SortKey, val dir: SortDir)

/** The saved default (utils/prefs/transfers.ts DEFAULT_SORT): recent first. */
internal val DEFAULT_TRANSFER_SORT: TransferSort = TransferSort(SortKey.Recent, SortDir.Desc)

/** A stored sort, or the default when the stored one is not a known key and direction. */
internal fun transferSortOf(key: String?, dir: String?): TransferSort {
    val k = SortKey.entries.firstOrNull { it.id == key } ?: return DEFAULT_TRANSFER_SORT
    val d = SortDir.entries.firstOrNull { it.id == dir } ?: return DEFAULT_TRANSFER_SORT
    return TransferSort(k, d)
}

private const val UNKNOWN_SORT = Long.MAX_VALUE

private fun sortValue(t: TorrentRow, key: SortKey): Double =
    when (key) {
        SortKey.Progress -> t.progressPercent
        SortKey.DownSpeed -> t.downloadSpeedBytes.toDouble()
        SortKey.UpSpeed -> t.uploadSpeedBytes.toDouble()
        // Unknown ETA sorts last in ascending order.
        SortKey.Eta -> if (t.etaSeconds > 0) t.etaSeconds.toDouble() else UNKNOWN_SORT.toDouble()
        SortKey.Size -> t.totalSizeBytes.toDouble()
        SortKey.Added -> t.addedAt.toDouble()
        SortKey.Ratio -> t.ratio
        else -> 0.0
    }

/**
 * The time an item last became new to the user: when it finished, else when it was added while still
 * running. Null when neither is known, so it sorts last in either direction.
 */
private fun recentTime(finishedAt: Long?, addedAt: Long?): Long? {
    if (finishedAt != null && finishedAt > 0) return finishedAt
    return if (addedAt != null && addedAt > 0) addedAt else null
}

/** Orders two optional times so an unknown one is last. Null when both are known. */
private fun unknownLast(a: Long?, b: Long?): Int? =
    when {
        a == null && b == null -> 0
        a == null -> 1
        b == null -> -1
        else -> null
    }

/** Tie-break for every sort: the more recent item first, an unknown time last. */
private fun newestFirst(a: Long?, b: Long?): Int = unknownLast(a, b) ?: ((b as Long) - (a as Long)).sign()

private fun Long.sign(): Int = when {
    this < 0L -> -1
    this > 0L -> 1
    else -> 0
}

private fun Double.cmp(other: Double): Int = when {
    this < other -> -1
    this > other -> 1
    else -> 0
}

/**
 * `localeCompare(a, b, { sensitivity: 'base', numeric: true })` for names: case is ignored and a
 * run of digits compares as a number ("2" before "10"). ASCII letters, digits and punctuation
 * sort like the TypeScript; other scripts use their lowercased code points, which is the
 * documented divergence (no ICU collation on the JVM without a locale).
 */
internal fun naturalCompare(a: String, b: String): Int {
    var i = 0
    var j = 0
    while (i < a.length && j < b.length) {
        val ca = a[i]
        val cb = b[j]
        if (ca.isDigit() && cb.isDigit()) {
            var ei = i
            while (ei < a.length && a[ei].isDigit()) ei++
            var ej = j
            while (ej < b.length && b[ej].isDigit()) ej++
            val na = a.substring(i, ei).trimStart('0')
            val nb = b.substring(j, ej).trimStart('0')
            if (na.length != nb.length) return na.length - nb.length
            val c = na.compareTo(nb)
            if (c != 0) return c
            i = ei
            j = ej
        } else {
            val la = ca.lowercaseChar()
            val lb = cb.lowercaseChar()
            if (la != lb) return la.compareTo(lb)
            i++
            j++
        }
    }
    return (a.length - i) - (b.length - j)
}

internal fun sortTorrents(list: List<TorrentRow>, sort: TransferSort): List<TorrentRow> {
    val mul = if (sort.dir == SortDir.Asc) 1 else -1
    return list.sortedWith { a, b ->
        if (sort.key == SortKey.Recent) {
            val ta = recentTime(a.finishedAt, a.addedAt)
            val tb = recentTime(b.finishedAt, b.addedAt)
            val cmp = unknownLast(ta, tb) ?: ((ta as Long) - (tb as Long)).sign() * mul
            if (cmp != 0) cmp else ((b.addedAt - a.addedAt).sign().let { if (it != 0) it else naturalCompare(a.id, b.id) })
        } else {
            val cmp =
                if (sort.key == SortKey.Name) naturalCompare(a.name, b.name)
                else sortValue(a, sort.key).cmp(sortValue(b, sort.key))
            if (cmp != 0) {
                cmp * mul
            } else {
                val tie = newestFirst(recentTime(a.finishedAt, a.addedAt), recentTime(b.finishedAt, b.addedAt))
                if (tie != 0) tie else naturalCompare(a.id, b.id)
            }
        }
    }
}

/** Lowercase info-hash of a magnet link, or null. */
internal val MAGNET_HASH = Regex("xt=urn(?:%3A|:)btih(?:%3A|:)([a-zA-Z0-9]+)", RegexOption.IGNORE_CASE)

internal fun magnetHash(magnet: String): String? = MAGNET_HASH.find(magnet)?.groupValues?.get(1)?.lowercase()

// ---- One list ----

/** One row of the merged list. Keys are `t:<id>`, `d:<id>` and `b:<jobId>`, as in the TypeScript. */
internal sealed class TransferItem {
    abstract val key: String

    data class Torrent(val torrent: TorrentRow) : TransferItem() {
        override val key: String get() = "t:${torrent.id}"
    }

    data class Download(val download: DownloadRow) : TransferItem() {
        override val key: String get() = "d:${download.id}"
    }

    data class Debrid(val row: DebridItem) : TransferItem() {
        override val key: String get() = "b:${row.job.id}"
    }
}

private fun downloadValue(d: DownloadRow, key: SortKey): Double =
    when (key) {
        SortKey.Progress -> downloadProgress(d) * 100
        SortKey.DownSpeed -> d.downBps.toDouble()
        SortKey.UpSpeed -> 0.0
        SortKey.Eta -> if (d.etaSeconds > 0) d.etaSeconds.toDouble() else UNKNOWN_SORT.toDouble()
        SortKey.Size -> (d.size ?: 0L).toDouble()
        SortKey.Added -> d.addedAt.toDouble()
        else -> 0.0
    }

/** The job's numbers from its link downloads alone: the job's own file list is not in the row. */
internal data class DebridTotals(val downloaded: Long, val size: Long, val downBps: Long, val etaSeconds: Long)

internal fun debridTotals(r: DebridItem): DebridTotals {
    val fromChildren = r.children.sumOf { it.size ?: 0L }
    // The job's file list is not in the row: its link downloads are the size we can see, then the job total.
    val size = fromChildren.takeIf { it > 0 } ?: (r.job.totalSize ?: 0L)
    var downloaded = 0L
    var downBps = 0L
    for (d in r.children) {
        downloaded += if (d.state == "finished" && d.size != null) d.size else d.downloaded
        if (d.state == "downloading") downBps += d.downBps
    }
    val left = size - downloaded
    return DebridTotals(downloaded, size, downBps, if (downBps > 0 && left > 0) left / downBps else -1)
}

/** 0 to 1: the service's own progress while it fetches, then the bytes that arrived. */
internal fun debridProgress(r: DebridItem): Double {
    if (r.job.phase == "done") return 1.0
    if (r.job.phase == "cloud") return r.job.cloudProgress ?: 0.0
    val t = debridTotals(r)
    if (t.size <= 0) return 0.0
    return min(1.0, max(0.0, t.downloaded.toDouble() / t.size))
}

private fun debridValue(r: DebridItem, key: SortKey): Double {
    val t = debridTotals(r)
    return when (key) {
        SortKey.Progress -> debridProgress(r) * 100
        SortKey.DownSpeed -> t.downBps.toDouble()
        SortKey.Eta -> if (t.etaSeconds > 0) t.etaSeconds.toDouble() else UNKNOWN_SORT.toDouble()
        SortKey.Size -> (t.size.takeIf { it > 0 } ?: (r.job.totalSize ?: 0L)).toDouble()
        SortKey.Added -> r.job.addedAt.toDouble()
        else -> 0.0
    }
}

/** Torrents, link downloads and debrid jobs in one list, ordered by the current sort. */
internal fun mergeTransfers(
    torrents: List<TorrentRow>,
    downloads: List<DownloadRow>,
    sort: TransferSort,
    debrid: List<DebridItem> = emptyList(),
): List<TransferItem> {
    val mul = if (sort.dir == SortDir.Asc) 1 else -1
    val items =
        torrents.map { TransferItem.Torrent(it) } +
            downloads.map { TransferItem.Download(it) } +
            debrid.map { TransferItem.Debrid(it) }
    fun nameOf(i: TransferItem): String =
        when (i) {
            is TransferItem.Torrent -> i.torrent.name
            is TransferItem.Download -> i.download.name
            is TransferItem.Debrid -> i.row.job.name
        }
    fun valueOf(i: TransferItem): Double =
        when (i) {
            is TransferItem.Torrent -> sortValue(i.torrent, sort.key)
            is TransferItem.Download -> downloadValue(i.download, sort.key)
            is TransferItem.Debrid -> debridValue(i.row, sort.key)
        }
    fun recentOf(i: TransferItem): Long? =
        when (i) {
            is TransferItem.Torrent -> recentTime(i.torrent.finishedAt, i.torrent.addedAt)
            is TransferItem.Download -> recentTime(i.download.finishedAt, i.download.addedAt)
            is TransferItem.Debrid -> recentTime(null, i.row.job.addedAt)
        }
    fun addedOf(i: TransferItem): Long =
        when (i) {
            is TransferItem.Torrent -> i.torrent.addedAt
            is TransferItem.Download -> i.download.addedAt
            is TransferItem.Debrid -> i.row.job.addedAt
        }
    return items.sortedWith { a, b ->
        if (sort.key == SortKey.Recent) {
            val ta = recentOf(a)
            val tb = recentOf(b)
            val cmp = unknownLast(ta, tb) ?: ((ta as Long) - (tb as Long)).sign() * mul
            if (cmp != 0) cmp else (addedOf(b) - addedOf(a)).sign().let { if (it != 0) it else naturalCompare(a.key, b.key) }
        } else {
            val cmp = if (sort.key == SortKey.Name) naturalCompare(nameOf(a), nameOf(b)) else valueOf(a).cmp(valueOf(b))
            if (cmp != 0) {
                cmp * mul
            } else {
                val tie = newestFirst(recentOf(a), recentOf(b))
                if (tie != 0) tie else naturalCompare(a.key, b.key)
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Debrid pairing, finished rows, the not-started group
// ---------------------------------------------------------------------------------------------

/** Jobs that have a row. A cancelled one has none (its finished files are ordinary downloads again). */
internal fun visibleDebridJobs(jobs: List<DebridRow>): List<DebridRow> = jobs.filter { it.phase != "cancelled" }

/** Pairs each visible job with its link downloads, and returns the downloads that belong to no visible job as plain rows. */
internal data class SplitDebrid(val rows: List<DebridItem>, val plain: List<DownloadRow>)

internal fun splitDebridChildren(jobs: List<DebridRow>, downloads: List<DownloadRow>): SplitDebrid {
    val visible = visibleDebridJobs(jobs)
    val byJob = visible.associate { it.id to mutableListOf<DownloadRow>() }
    val plain = mutableListOf<DownloadRow>()
    for (d in downloads) {
        val kids = d.debridJobId?.let { byJob[it] }
        if (kids != null) kids += d else plain += d
    }
    return SplitDebrid(visible.map { DebridItem(it, byJob[it.id].orEmpty()) }, plain)
}

/** Ids of everything that is done: finished torrents, link downloads and debrid jobs. */
internal data class FinishedTransfers(val torrents: List<String>, val downloads: List<String>, val debrid: List<String>) {
    val count: Int get() = torrents.size + downloads.size + debrid.size
}

internal fun finishedTransfers(
    list: List<TorrentRow>,
    downloads: List<DownloadRow> = emptyList(),
    debrid: List<DebridItem> = emptyList(),
): FinishedTransfers =
    FinishedTransfers(
        torrents = list.filter { matchesFilter(it, TransferFilter.Done) }.map { it.id },
        downloads = downloads.filter { downloadMatchesFilter(it, TransferFilter.Done) }.map { it.id },
        debrid = debrid.filter { debridFilterOf(it) == TransferFilter.Done }.map { it.job.id },
    )

/** One row Start all starts. */
internal data class QueuedRow(val kind: String, val id: String)

/** A row of the drawn list: a transfer, or the "Not started" header. */
internal sealed class TransferListRow {
    abstract val key: String

    data class Item(val item: TransferItem) : TransferListRow() {
        override val key: String get() = item.key
    }

    data class NotStarted(val rows: List<QueuedRow>) : TransferListRow() {
        override val key: String get() = "g:not-started"
    }
}

/**
 * Moves the not-started rows to the top, in their order, under one header row. With none, the
 * list comes back unchanged. [previous] is the header made last time: it is reused while the
 * group holds the same rows, so a telemetry tick does not redraw it.
 */
internal fun groupNotStarted(items: List<TransferItem>, previous: TransferListRow.NotStarted? = null): List<TransferListRow> {
    val group = mutableListOf<TransferItem>()
    val rest = mutableListOf<TransferItem>()
    val rows = mutableListOf<QueuedRow>()
    for (it in items) {
        val row =
            when (it) {
                is TransferItem.Torrent -> it.torrent.takeIf { t -> t.notStarted }?.let { r -> QueuedRow("torrent", r.id) }
                is TransferItem.Download -> it.download.takeIf { d -> d.notStarted }?.let { r -> QueuedRow("download", r.id) }
                is TransferItem.Debrid -> null
            }
        if (row != null) {
            group += it
            rows += row
        } else {
            rest += it
        }
    }
    if (group.isEmpty()) return items.map { TransferListRow.Item(it) }
    val same = previous != null && previous.rows.size == rows.size && previous.rows.withIndex().all { (i, r) -> r.kind == rows[i].kind && r.id == rows[i].id }
    val header = if (same) previous else TransferListRow.NotStarted(rows)
    return listOf(header!!) + group.map { TransferListRow.Item(it) } + rest.map { TransferListRow.Item(it) }
}

// ---------------------------------------------------------------------------------------------
// Selection (utils/bulkSummary.ts selectionKey, splitSelection)
// ---------------------------------------------------------------------------------------------

internal fun selectionKey(kind: Char, id: String): String = "$kind:$id"

internal data class Selection(val torrents: List<String>, val downloads: List<String>, val debrid: List<String>) {
    val size: Int get() = torrents.size + downloads.size + debrid.size
}

internal fun splitSelection(keys: Set<String>): Selection {
    val torrents = mutableListOf<String>()
    val downloads = mutableListOf<String>()
    val debrid = mutableListOf<String>()
    for (key in keys) {
        val id = key.substringAfter(':', "")
        when (key.substringBefore(':')) {
            "t" -> torrents += id
            "d" -> downloads += id
            "b" -> debrid += id
        }
    }
    return Selection(torrents, downloads, debrid)
}

// ---------------------------------------------------------------------------------------------
// The screen's own decisions
// ---------------------------------------------------------------------------------------------

/** The saved links that are still worth offering above the list: not dismissed, and not already a torrent. */
internal fun clipboardIsNew(magnet: String?, dismissed: Boolean, torrents: List<TorrentRow>): Boolean {
    if (magnet.isNullOrEmpty() || dismissed) return false
    val hash = magnetHash(magnet)
    return !(hash != null && torrents.any { it.id.lowercase() == hash })
}

/** How far down the list may be scrolled and still count as at its top: the rows for links being added sit there. */
internal const val AT_TOP_DP: Int = 48

internal fun atListTop(offsetY: Float): Boolean = offsetY <= AT_TOP_DP

/**
 * With a large font, or a smaller one on a narrow phone, "Clear finished" no longer fits beside the
 * count: the count goes above and the button takes the whole width. Android stores 1.3 as
 * 1.2999999, so the test leaves room below it.
 */
internal fun stackClearRow(fontScale: Float, windowWidthDp: Int): Boolean =
    fontScale >= 1.29f || (windowWidthDp < 360 && fontScale >= 1.15f)

/** The no-match / no-filter block. */
internal sealed class TransfersEmpty {
    /** No transfer at all: the teaching state with the ways to add one. */
    data object Teaching : TransfersEmpty()

    data class NoMatch(val title: String, val body: String, val filtering: Boolean) : TransfersEmpty()
}

/** What the list area shows: teaching, a no-match block, or the rows. */
internal fun emptyStateOf(
    nothingHere: Boolean,
    shownRows: Int,
    filter: TransferFilter,
    query: String,
): TransfersEmpty? =
    when {
        nothingHere -> TransfersEmpty.Teaching
        shownRows > 0 -> null
        else -> {
            val filtering = filter != TransferFilter.All || query.trim().isNotEmpty()
            val copy = if (query.trim().isNotEmpty()) TransfersHomeCopy.noMatch else TransfersHomeCopy.noneInFilter(filter.label)
            TransfersEmpty.NoMatch(copy.title, copy.body, filtering)
        }
    }

// ---------------------------------------------------------------------------------------------
// The clock and the ETA label (utils/rates.ts)
// ---------------------------------------------------------------------------------------------

/** "HH:mm" in the phone's zone, as the schedule reason shows it. */
internal fun clockText(epochMs: Long): String {
    val d = java.util.Date(epochMs)
    val fmt = java.text.SimpleDateFormat("HH:mm", Locale.US)
    return fmt.format(d)
}

private const val UNKNOWN_ETA = "—"
private const val UNDER_MINUTE = "<1 min"
private const val OVER_DAY = "over a day"
private const val DAY_SECS = 86_400L

private enum class EtaBand { Under, Min, Hour, Day }

private fun etaBand(secs: Long): EtaBand =
    when {
        secs < 60 -> EtaBand.Under
        secs < 3570 -> EtaBand.Min
        secs < DAY_SECS -> EtaBand.Hour
        else -> EtaBand.Day
    }

private fun etaLabelFor(secs: Long): String =
    when (etaBand(secs)) {
        EtaBand.Under -> UNDER_MINUTE
        EtaBand.Min -> "${max(1L, Math.round(secs / 60.0))} min"
        EtaBand.Hour -> {
            val total = min(24L * 60 - 5, Math.round(secs / 300.0) * 5)
            val h = total / 60
            val m = total % 60
            if (m == 0L) "$h h" else "$h h $m min"
        }
        EtaBand.Day -> OVER_DAY
    }

/** The seconds a label stands for. Null for the unknown dash. */
internal fun etaLabelSecs(label: String): Long? {
    if (label == UNDER_MINUTE) return 30
    if (label == OVER_DAY) return DAY_SECS
    Regex("^(\\d+) h(?: (\\d+) min)?$").find(label)?.let {
        return it.groupValues[1].toLong() * 3600 + (it.groupValues[2].toLongOrNull() ?: 0) * 60
    }
    Regex("^(\\d+) min$").find(label)?.let { return it.groupValues[1].toLong() * 60 }
    return null
}

/**
 * Time-left label in coarse steps. The label shown last is kept while the new value is within 10%
 * of what it stands for and in the same step, so the card's text does not flicker every second.
 */
internal fun formatEtaLabel(secs: Long, prevLabel: String?): String {
    if (secs < 0) return UNKNOWN_ETA
    val next = etaLabelFor(secs)
    if (prevLabel.isNullOrEmpty() || prevLabel == next) return next
    val prevSecs = etaLabelSecs(prevLabel) ?: return next
    if (etaBand(prevSecs) != etaBand(secs)) return next
    return if (abs(secs - prevSecs) <= prevSecs * 0.1) prevLabel else next
}

// ---------------------------------------------------------------------------------------------
// Bytes and speed (constants/format.ts)
// ---------------------------------------------------------------------------------------------

private val BYTE_UNITS = listOf("B", "KB", "MB", "GB", "TB")

/** "0 B", "3.2 MB", "412 MB": binary units, one decimal below 100, whole from 100 up. */
internal fun formatBytes(bytes: Long): String {
    if (bytes < 1) return "0 B"
    var i = min(max(floor(ln(bytes.toDouble()) / ln(1024.0)).toInt(), 0), BYTE_UNITS.size - 1)
    var value = bytes / 1024.0.pow(i)
    if (value >= 1023.5 && i < BYTE_UNITS.size - 1) {
        i += 1
        value /= 1024
    }
    val digits = if (i == 0 || value >= 99.95) 0 else 1
    return String.format(Locale.US, "%.${digits}f", value) + " " + BYTE_UNITS[i]
}

/** A speed in 7-9 characters: 3 significant digits, the unit moving up at 1000. */
internal fun formatSpeed(bytesPerSec: Long): String {
    var i = 0
    var value = if (bytesPerSec >= 1) bytesPerSec.toDouble() else 0.0
    while (i < BYTE_UNITS.size - 1 && String.format(Locale.US, "%.0f", value).toDouble() >= 1000) {
        i += 1
        value /= 1024
    }
    if (i == 0) return "${Math.round(value)} B/s"
    val two = String.format(Locale.US, "%.2f", value)
    val one = String.format(Locale.US, "%.1f", value)
    val shown = if (two.toDouble() < 10) two else if (one.toDouble() < 100) one else String.format(Locale.US, "%.0f", value)
    return "$shown ${BYTE_UNITS[i]}/s"
}

/** The compact amount, "134/587 MB" or "820 MB/2.1 GB". */
internal fun formatCompactAmount(done: Long, total: Long, approx: String = ""): String {
    val d = formatBytes(done)
    val t = formatBytes(total)
    val dNum = d.substringBefore(' ').removeSuffix(".0")
    val dUnit = d.substringAfter(' ', "")
    val tUnit = t.substringAfter(' ', "")
    return if (dUnit == tUnit) "$dNum/$approx$t" else "$dNum $dUnit/$approx$t"
}

// ---------------------------------------------------------------------------------------------
// Why a transfer is held (utils/blocks/reasons.ts)
// ---------------------------------------------------------------------------------------------

/** One active hold, the fields the reason table reads. */
internal data class ActiveBlock(
    val tag: String,
    val thresholdPct: Int? = null,
    val levelPct: Int? = null,
    val resumesAtMs: Long? = null,
)

/** What the table needs beyond the key: the active blocks, the queue size and the current time. */
internal data class BlockContext(
    val blocks: List<ActiveBlock> = emptyList(),
    val queueLimit: Int? = null,
    val nowMs: Long = 0,
)

internal data class ReasonSetting(val label: String, val route: String)

internal data class Reason(
    val key: String,
    val short: String,
    val title: String,
    val body: String,
    val setting: ReasonSetting?,
    val override: Boolean,
)

private fun reason(key: String, short: String, title: String, body: String, setting: ReasonSetting?, override: Boolean) =
    Reason(key, short, title, body, setting, override)

private val NETWORK_REASON = ReasonSetting("Network", "/settings/network")
private val POWER_REASON = ReasonSetting("Power", "/settings/power")

/** The reason for a `pausedBy` value, an active-block tag or "queued". Null for anything else. */
internal fun reasonFor(key: String?, ctx: BlockContext = BlockContext()): Reason? {
    if (key.isNullOrEmpty()) return null
    val block = ctx.blocks.firstOrNull { it.tag == key }
    return when (key) {
        "wifi_only" ->
            reason(key, "Waiting for Wi-Fi", "Waiting for Wi-Fi", "Wi-Fi only is on, and this connection is metered.", ReasonSetting("Wi-Fi only", "/settings/network"), true)
        "battery" -> {
            val th = block?.thresholdPct
            val lv = block?.levelPct
            val title = if (th != null) "Battery below $th%" else "Battery is low"
            val body =
                if (th != null) {
                    "Transfers pause when the battery is under $th% and not charging." + (if (lv != null) " It's at $lv%." else "")
                } else {
                    "Transfers pause when the battery is low and not charging."
                }
            reason(key, title, title, body, ReasonSetting("Battery cut-off", "/settings/power"), true)
        }
        "charging_only" ->
            reason(key, "Waiting for the charger", "Waiting for the charger", "Charging only is on.", ReasonSetting("Charging only", "/settings/power"), true)
        "network_unvalidated" ->
            reason(key, "Waiting for internet", "Waiting for internet", "This network can't reach the internet. If it has a sign-in page, open it.", null, false)
        "vpn_required" ->
            reason(key, "Waiting for VPN", "Waiting for VPN", "VPN only is on, and no VPN is connected.", ReasonSetting("VPN only", "/settings/network"), false)
        "offline" ->
            reason(key, "No internet connection", "No internet connection", "Transfers go on when the connection is back.", null, false)
        "schedule" -> {
            val now = if (ctx.nowMs > 0) ctx.nowMs else System.currentTimeMillis()
            val at = block?.resumesAtMs?.takeIf { it > now }
            val body = if (at != null) "Resumes at ${clockText(at)}." else "Your schedule doesn't allow transfers now."
            reason(key, "Paused by your schedule", "Paused by your schedule", body, ReasonSetting("Schedule", "/settings/scheduling"), true)
        }
        "storage_full" ->
            reason(key, "Storage full", "Storage almost full", "Maglev keeps some space free on your phone. Free up space to continue.", ReasonSetting("Storage", "/settings/storage"), false)
        "seed_metered" ->
            reason(key, "Sharing waits for Wi-Fi", "Sharing waits for Wi-Fi", "Seeding on mobile data is off.", ReasonSetting("Seeding on mobile data", "/settings/network"), false)
        "fgs_timeout" ->
            reason(key, "Stopped in the background", "Stopped in the background", "Android stopped Maglev after running a long time in the background. Tap Resume.", null, false)
        "queued" -> {
            val n = ctx.queueLimit
            val has = n != null && n > 0
            reason(
                key,
                if (has) "Queued · $n at a time" else "Queued",
                "Queued",
                if (has) "$n downloads run at a time. This one starts when one finishes." else "Only some downloads run at a time. This one starts when one finishes.",
                ReasonSetting("Active downloads", "/settings/speed"),
                false,
            )
        }
        "user" -> reason(key, "Paused", "Paused", "You paused this.", null, false)
        "seed_limit" -> reason(key, "Done", "Done", "It finished sharing, as you set it to.", null, false)
        "seed_limit_more" ->
            reason(key, "Paused", "Paused", "You added files after it finished. Downloads the new files when there is room.", null, false)
        "files_missing" -> reason(key, "Needs your choice", "Needs your choice", "Some files were deleted outside Maglev.", null, false)
        "files_foreign" ->
            reason(key, "Needs your choice", "Needs your choice", "Files from an earlier install of Maglev are in this folder, and Android doesn't let this install change them.", null, false)
        "files_mismatch" ->
            reason(key, "Needs your choice", "Needs your choice", "Some files that were already here don't match this download.", null, false)
        "files_changed" ->
            reason(key, "Files changed", "Files changed", "The files on your phone changed since Maglev last checked.", null, false)
        "storage_unavailable" ->
            reason(key, "SD card removed", "Storage not available", "The folder isn't available. Is the SD card in?", ReasonSetting("Storage", "/settings/storage"), false)
        "no_peers" ->
            reason(key, "No one sharing", "No one sharing", "No one has shared this for a while.", ReasonSetting("Stop waiting for peers", "/settings/speed"), false)
        else -> null
    }
}

/** Whether a Wi-Fi-only hold may be overridden. Not while another rule that holds downloads is also on. */
internal fun wifiOverrideAllowed(blocks: List<ActiveBlock>?): Boolean =
    !(blocks ?: emptyList()).any { it.tag != "wifi_only" && it.tag != "seed_metered" }

/**
 * The hold a row should name. A Wi-Fi hold with no network at all is an offline wait: the engine
 * keeps the hold closed, only the words change.
 */
internal fun displayHold(pausedBy: String?, blocks: List<ActiveBlock>?): String? {
    if (pausedBy != "wifi_only") return pausedBy
    val list = blocks ?: emptyList()
    return if (list.any { it.tag == "offline" } && list.none { it.tag == "wifi_only" }) "offline" else pausedBy
}

// ---------------------------------------------------------------------------------------------
// A link download's progress, status line and actions (utils/downloadCopy.ts)
// ---------------------------------------------------------------------------------------------

/** The tone of a card's bar. The screen maps it to the kit's ProgressTone. */
internal enum class DownloadBarTone { Download, Seed, Paused, Error }

internal fun barToneOf(d: DownloadRow): DownloadBarTone =
    when (d.state) {
        "finished" ->
            when {
                d.copyFailed || d.fileMissing -> DownloadBarTone.Error
                d.copyPending -> DownloadBarTone.Download
                else -> DownloadBarTone.Seed
            }
        "paused" -> DownloadBarTone.Paused
        "error", "needs_link" -> DownloadBarTone.Error
        else -> DownloadBarTone.Download
    }

/** True when the server has not said how big the file is, so a percentage would be a guess. */
internal fun isSizeUnknown(d: DownloadRow): Boolean = d.state != "finished" && (d.size == null || d.size <= 0)

/** Bar mode: indeterminate while resolving, finishing, or downloading a file of unknown size. */
internal fun isIndeterminate(d: DownloadRow): Boolean =
    d.state == "resolving" || d.state == "verifying" || (d.state == "downloading" && isSizeUnknown(d))

/** 0 to 1. Unknown size reads as 0; check [isSizeUnknown] and show an indeterminate bar instead. */
internal fun downloadProgress(d: DownloadRow): Double {
    if (d.state == "finished") return 1.0
    if (d.size == null || d.size <= 0) return 0.0
    return min(1.0, max(0.0, d.downloaded.toDouble() / d.size))
}

/** Screen-reader progress: a percentage when the size is known, bytes received when it is not. */
internal fun downloadProgressLabel(d: DownloadRow): String {
    if (d.state == "finished") {
        val known = if (d.size != null && d.size > 0) d.size else d.downloaded
        return if (known > 0) "done, ${formatBytes(known)}" else "done"
    }
    if (isSizeUnknown(d)) return if (d.downloaded > 0) "${formatBytes(d.downloaded)} so far" else "size unknown"
    return "${Math.round(downloadProgress(d) * 100)} percent"
}

/** One status line, same rule as a torrent card: left is one phrase then the percent, right is one value. */
internal data class CardStatus(
    val text: String,
    val lead: String,
    val pct: String? = null,
    val value: String? = null,
    val amount: String? = null,
    val slot: String? = null,
    val tone: String = "muted",
    val cloud: Boolean = false,
)

private fun statusLine(
    lead: String,
    tone: String,
    pct: Int?,
    value: String? = null,
    slot: String? = null,
    extra: String? = null,
    amount: String? = null,
    spokenAmount: String? = null,
): CardStatus {
    val left = if (pct == null) lead else "$lead · $pct%"
    val head = listOfNotNull(left, if (amount != null) spokenAmount ?: amount else null, value).joinToString(" · ")
    return CardStatus(
        text = if (extra != null) "$head. $extra" else head,
        lead = lead,
        pct = pct?.let { "$it%" },
        value = value,
        amount = amount,
        slot = slot,
        tone = tone,
    )
}

/** What a downloading link is doing, for the card and the page. Same words as `torrentSituation`. */
internal enum class LinkSituation { Flowing, Connecting, Waiting, Quiet }

internal fun linkSituation(d: DownloadRow, speedHold: Boolean = false, quietMs: Long = 0): LinkSituation? {
    if (d.state != "downloading") return null
    if (d.stalled) return LinkSituation.Waiting
    if (d.downBps > 0 || speedHold) return LinkSituation.Flowing
    if (d.downloaded <= 0) return LinkSituation.Connecting
    return if (quietMs >= QUIET_MS) LinkSituation.Waiting else LinkSituation.Quiet
}

/** No data for this long and a running transfer says it is waiting instead of downloading. */
internal const val QUIET_MS: Long = 5000

/** Whole percent, or null when the size is unknown. Only done items say 100, and they show no percent. */
private fun wholePercent(d: DownloadRow): Int? {
    if (d.size == null || d.size <= 0) return null
    return min(99, Math.round(downloadProgress(d) * 100).toInt())
}

/** Percent once something has arrived and the size is known. */
private fun startedPct(d: DownloadRow): Int? = if (d.downloaded > 0) wholePercent(d) else null

private data class AmountOrSize(val value: String, val slot: String, val full: String? = null)

/** "412 MB of 1.2 GB" once something has arrived, else the size, else "—". */
private fun amountOrSize(d: DownloadRow, shortOpt: Boolean = false, compact: Boolean = false): AmountOrSize {
    if (d.size != null && d.size > 0) {
        val approx = if (d.stream != null) "~" else ""
        val size = "$approx${formatBytes(d.size)}"
        if (d.downloaded <= 0) return AmountOrSize(size, "size")
        val full = "${formatBytes(d.downloaded)} of $size"
        if (!shortOpt) return AmountOrSize(full, "amount")
        if (compact) {
            val text = formatCompactAmount(d.downloaded, d.size, approx)
            return AmountOrSize(text, "amount", full)
        }
        return AmountOrSize(formatBytes(d.downloaded), "amount", full)
    }
    // Unknown total: only what has arrived.
    return if (d.downloaded > 0) AmountOrSize(formatBytes(d.downloaded), "amount") else AmountOrSize("—", "size")
}

/** Options the card passes: the speed hold, a narrower amount, and the debrid job a child belongs to. */
internal data class DownloadStatusOpts(
    val speedHold: Boolean = false,
    val shortAmount: Boolean = false,
    val quietMs: Long = 0,
    val debridService: String? = null,
    val debridStoppedTitle: String? = null,
)

/** The status under the bar. `etaLabel` is the stable label from [formatEtaLabel]. */
internal fun downloadStatus(d: DownloadRow, etaLabel: String = UNKNOWN_ETA, ctx: BlockContext = BlockContext(), opts: DownloadStatusOpts = DownloadStatusOpts()): CardStatus {
    val right = amountOrSize(d, opts.shortAmount)
    fun held(lead: String, tone: String, note: String? = null): CardStatus {
        val extra = listOfNotNull(right.full, note).joinToString(". ").ifEmpty { null }
        return statusLine(lead, tone, startedPct(d), right.value, right.slot, extra)
    }
    val offline = ctx.blocks.any { it.tag == "offline" }
    return when (d.state) {
        "resolving" -> statusLine("Getting info", "muted", null, "—", "size")
        "queued" -> held(reasonFor("queued", ctx)?.short ?: "Queued", "muted")
        "downloading" -> {
            val situation = linkSituation(d, opts.speedHold, opts.quietMs)
            // Data that still arrives wins over the offline tag, which can lag the network.
            if (situation != LinkSituation.Flowing && offline) return held(reasonFor("offline")?.short ?: "No internet connection", "muted")
            if (situation == LinkSituation.Waiting) return held("Waiting for the server", "muted")
            if (situation == LinkSituation.Connecting) return statusLine("Connecting to the server", "muted", null, right.value, right.slot, right.full)
            val flowing = situation == LinkSituation.Flowing
            val eta = etaLabel
            val hasEta = !isSizeUnknown(d) && d.etaSeconds >= 0 && eta != UNKNOWN_ETA
            val lead = if (hasEta) "$eta left" else "Downloading"
            val pct = if (hasEta || flowing) wholePercent(d) else startedPct(d)
            if (flowing) {
                val speed = if (d.downBps > 0) formatSpeed(d.downBps) else "—"
                val amt = amountOrSize(d, opts.shortAmount, compact = true)
                val full = amountOrSize(d)
                val hasAmount = amt.slot == "amount"
                return statusLine(lead, "download", pct, speed, "speed", null, if (hasAmount) amt.value else null, if (hasAmount) full.value else null)
            }
            return statusLine(lead, "download", pct, right.value, right.slot, right.full)
        }
        "paused" -> {
            // `existing` is not in the Kotlin row yet: that branch waits for the data layer.
            if (d.pausedBy == "storage_full") return held(reasonFor("storage_full")?.short ?: "Storage full", "danger")
            if (d.pausedBy == "storage_unavailable") return held("Folder not available", "danger", "The folder isn't available. Is the SD card in?")
            if (d.notStarted && (d.pausedBy == null || d.pausedBy == "user")) return held("In the queue", "muted")
            return held(reasonFor(displayHold(d.pausedBy, ctx.blocks), ctx)?.short ?: "Paused", "muted")
        }
        "verifying" -> {
            val size = if (d.size != null && d.size > 0) formatBytes(d.size) else "—"
            return statusLine("Finishing", "muted", null, size, "size")
        }
        "finished" -> {
            if (d.copyFailed) return statusLine("Couldn't save to your folder", "danger", null, d.size?.let { formatBytes(it) }, if (d.size != null) "size" else null, TransfersHomeCopy.COPY_FAILED_TEXT)
            if (d.copyPending) return statusLine("Finishing", "muted", null, d.size?.let { formatBytes(it) }, if (d.size != null) "size" else null)
            if (d.fileMissing) return statusLine("File deleted outside Maglev", "danger", null, d.size?.let { formatBytes(it) }, if (d.size != null) "size" else null, TransfersHomeCopy.FILE_MISSING_TEXT)
            // `sortFallback` and `activeSecs` are not in the Kotlin row yet: the saved-to-root and "Done in …" leads wait for them.
            return if (d.size != null) statusLine("Done", "accent", null, formatBytes(d.size), "size") else statusLine("Done", "accent", null)
        }
        "needs_link" -> {
            if (d.debridJobId != null) {
                return held(opts.debridStoppedTitle ?: TransfersHomeCopy.debridFreshLink(opts.debridService), if (opts.debridStoppedTitle != null) "danger" else "muted")
            }
            // The pause kept for the wait and the fresh-link flags (linkNotKept, offersFreshLink)
            // are not in the Kotlin row or the JS video-site layer yet: the row says the plain wait.
            val lead =
                when (d.errorCode) {
                    "AUTH_REQUIRED" -> "Needs sign-in · Paste new link"
                    "LINK_REFUSED" -> "Site refused · Paste new link"
                    else -> "Link expired · Paste new link"
                }
            return held(lead, "danger")
        }
        "error" -> {
            val kind = errorKind(d.errorCode)
            if (kind == ErrorKind.FolderGone) return held("Folder not available", "danger", "The folder isn't available. Is the SD card in?")
            if (kind == ErrorKind.Permission) return held("Can't write to folder", "danger", "Maglev can't write to that folder.")
            return held(errorLine(d), "danger")
        }
        else -> statusLine("Getting info", "muted", null, "—", "size")
    }
}

// ---- Errors ----

internal enum class ErrorKind { FileChanged, ChangedWhileDownloading, NotAFile, Checksum, Permission, FolderGone, TooBig, LocalBlocked, LanAddress, PolicyBlocked, HttpGone, AuthRequired, LinkRefused, Stalled, Network, ShareNoFile, Other }

/** Sorts an engine error code into what the card does about it. Unknown codes land in Other. */
internal fun errorKind(code: String?): ErrorKind =
    when (code) {
        "FILE_CHANGED" -> ErrorKind.FileChanged
        "CHANGED_WHILE_DOWNLOADING" -> ErrorKind.ChangedWhileDownloading
        "NOT_A_FILE" -> ErrorKind.NotAFile
        "CHECKSUM_MISMATCH" -> ErrorKind.Checksum
        "PERMISSION" -> ErrorKind.Permission
        "HTTP_STATUS" -> ErrorKind.Network
        "NETWORK" -> ErrorKind.Network
        "FILE_TOO_LARGE" -> ErrorKind.TooBig
        "STORAGE_UNAVAILABLE" -> ErrorKind.FolderGone
        "LOCAL_REDIRECT" -> ErrorKind.LocalBlocked
        "LAN_ADDRESS" -> ErrorKind.LanAddress
        "BLOCKED" -> ErrorKind.PolicyBlocked
        "AUTH_REQUIRED" -> ErrorKind.AuthRequired
        "LINK_REFUSED" -> ErrorKind.LinkRefused
        "STALLED" -> ErrorKind.Stalled
        "SHARE_NOT_A_FILE", "SHARE_FOLDER", "SHARE_GONE" -> ErrorKind.ShareNoFile
        else -> ErrorKind.Other
    }

private fun errorLine(d: DownloadRow): String =
    when (errorKind(d.errorCode)) {
        ErrorKind.FileChanged -> "That link points to a different file · Start over"
        ErrorKind.ChangedWhileDownloading -> "The file changed on the server while downloading · Download again"
        ErrorKind.NotAFile -> "This link opens a web page, not a file"
        ErrorKind.Checksum -> "File doesn't match the checksum"
        ErrorKind.Permission -> "Maglev can't write to that folder."
        ErrorKind.FolderGone -> "The folder isn't available. Is the SD card in?"
        ErrorKind.TooBig -> "This file is bigger than the card's format allows (4 GB). Use phone storage."
        ErrorKind.LocalBlocked -> "A redirect tried to send Maglev to a device on your network, so it stopped."
        ErrorKind.LanAddress -> "This address points to a device on your network."
        ErrorKind.PolicyBlocked -> "Blocked by your Wi-Fi-only or VPN setting."
        ErrorKind.AuthRequired -> "This link needs you to sign in again. Paste the link again."
        ErrorKind.LinkRefused -> "The site refused this link. Open its page again, then retry."
        ErrorKind.Stalled -> "The server stopped sending data."
        else -> d.errorMessage ?: "Something went wrong"
    }

// ---- Actions ----

internal enum class DownloadActionKind {
    Pause,
    Resume,
    ResumeAnyway,
    Retry,
    Restart,
    DownloadAgain,
    NewLink,
    PasteAnother,
    FreshLink,
    AllowDevice,
    Remove,
    Open,
    PickFolder,
    OpenNetworkSettings,
    FreeSpace,
    ChooseExisting,
}

internal data class DownloadAction(val kind: DownloadActionKind, val icon: String, val label: String, val route: String? = null)

/** Reasons the engine clears by itself. The card offers no Resume for them. */
internal fun isGovernancePause(pausedBy: String?): Boolean =
    !pausedBy.isNullOrEmpty() && pausedBy != "user" && pausedBy != "storage_full" && pausedBy != "storage_unavailable"

private val A_PAUSE = DownloadAction(DownloadActionKind.Pause, "pause", "Pause")
private val A_RESUME = DownloadAction(DownloadActionKind.Resume, "play", "Resume")
private val A_RESUME_ANYWAY = DownloadAction(DownloadActionKind.ResumeAnyway, "play", "Resume anyway")
private val A_RESUME_MOBILE = DownloadAction(DownloadActionKind.ResumeAnyway, "play", "Download now on mobile data")
private val A_RETRY = DownloadAction(DownloadActionKind.Retry, "retry", "Retry")
private val A_RESTART = DownloadAction(DownloadActionKind.Restart, "retry", "Start over")
private val A_DOWNLOAD_AGAIN = DownloadAction(DownloadActionKind.DownloadAgain, "retry", "Download again")
private val A_REMOVE_FROM_LIST = DownloadAction(DownloadActionKind.Remove, "trash", "Remove from list")
private val A_ALLOW_DEVICE = DownloadAction(DownloadActionKind.AllowDevice, "link", "Allow this device")
private val A_OPEN = DownloadAction(DownloadActionKind.Open, "external", "Open")
private val A_NEW_LINK = DownloadAction(DownloadActionKind.NewLink, "link", "Paste new link")
private val A_PASTE_ANOTHER = DownloadAction(DownloadActionKind.PasteAnother, "link", "Paste another link")
private val A_FRESH_LINK = DownloadAction(DownloadActionKind.FreshLink, "retry", "Update")
private val A_DEBRID_FRESH = DownloadAction(DownloadActionKind.FreshLink, "retry", "Get a fresh link")
private val A_PICK_FOLDER = DownloadAction(DownloadActionKind.PickFolder, "folder", "Pick folder again")
private val A_OPEN_SETTINGS = DownloadAction(DownloadActionKind.OpenNetworkSettings, "settings", "Open settings")
private val A_FREE_SPACE = DownloadAction(DownloadActionKind.FreeSpace, "trash", "Free up space")
private val A_CHOOSE_EXISTING = DownloadAction(DownloadActionKind.ChooseExisting, "folder", "Use the file already here")

/**
 * Every action that makes sense now, the most useful first. The card shows the first.
 *
 * [freshLinkOffered] stands for `offersFreshLink(d)` and [refreshFailed] for its last read: both
 * live in the JS video-site layer, which this port does not have. [canInstallApks] is the build
 * flag (a Play build cannot install).
 */
internal fun downloadActions(
    d: DownloadRow,
    ctx: BlockContext = BlockContext(),
    freshLinkOffered: Boolean = false,
    refreshFailed: Boolean = false,
    canInstallApks: Boolean = false,
): List<DownloadAction> {
    if (d.debridJobId != null && (d.state == "needs_link" || (d.state == "error" && errorKind(d.errorCode) in setOf(ErrorKind.AuthRequired, ErrorKind.LinkRefused)))) {
        return listOf(A_DEBRID_FRESH)
    }
    return when (d.state) {
        "downloading", "queued" -> listOf(A_PAUSE)
        "paused" -> {
            // `existing` is not in the Kotlin row yet.
            when {
                d.pausedBy == "storage_unavailable" -> listOf(A_PICK_FOLDER)
                d.pausedBy == "storage_full" -> listOf(A_RESUME, A_FREE_SPACE)
                d.pausedBy == "fgs_timeout" -> listOf(A_RESUME)
                isGovernancePause(d.pausedBy) -> {
                    val r = reasonFor(d.pausedBy, ctx)
                    val out = mutableListOf<DownloadAction>()
                    if (r?.override == true && (d.pausedBy != "wifi_only" || wifiOverrideAllowed(ctx.blocks))) {
                        out += if (d.pausedBy == "wifi_only") A_RESUME_MOBILE else A_RESUME_ANYWAY
                    }
                    r?.setting?.let { out += DownloadAction(DownloadActionKind.OpenNetworkSettings, "settings", "Change in Settings", it.route) }
                    out
                }
                else -> listOf(A_RESUME)
            }
        }
        "needs_link" -> {
            val links = if (freshLinkOffered) mutableListOf(A_FRESH_LINK, A_NEW_LINK) else mutableListOf(A_NEW_LINK)
            // A pause kept for the wait is taken back by Resume. Its page-read flags are not in this port:
            // [refreshFailed] keeps the row from claiming Paused while it reads.
            if (d.pausedBy != null && d.pausedBy == "user" && !refreshFailed) return listOf(A_RESUME) + links
            links
        }
        "finished" -> {
            if (d.copyPending) emptyList()
            else if (d.fileMissing) listOf(A_DOWNLOAD_AGAIN, A_REMOVE_FROM_LIST)
            else listOf(if (isApk(d.name) && canInstallApks) DownloadAction(DownloadActionKind.Open, "file-app", "Install") else A_OPEN)
        }
        "error" ->
            when (errorKind(d.errorCode)) {
                ErrorKind.FileChanged -> listOf(A_RESTART)
                ErrorKind.ChangedWhileDownloading -> listOf(A_DOWNLOAD_AGAIN)
                ErrorKind.HttpGone -> listOf(A_RETRY)
                ErrorKind.NotAFile, ErrorKind.Checksum, ErrorKind.LocalBlocked -> listOf(A_REMOVE_FROM_LIST)
                ErrorKind.ShareNoFile -> listOf(A_PASTE_ANOTHER, A_REMOVE_FROM_LIST)
                ErrorKind.AuthRequired, ErrorKind.LinkRefused -> listOf(A_NEW_LINK)
                ErrorKind.LanAddress -> listOf(A_ALLOW_DEVICE, A_REMOVE_FROM_LIST)
                ErrorKind.Permission -> listOf(A_PICK_FOLDER, A_RETRY)
                ErrorKind.FolderGone, ErrorKind.TooBig -> listOf(A_PICK_FOLDER)
                ErrorKind.PolicyBlocked -> listOf(A_OPEN_SETTINGS, A_RETRY)
                else -> listOf(A_RETRY)
            }
        else -> emptyList()
    }
}

/** The card's one button, or null when nothing can be done now. */
internal fun downloadAction(d: DownloadRow, ctx: BlockContext = BlockContext()): DownloadAction? = downloadActions(d, ctx).firstOrNull()

/** Where the settings-style actions go. Null for the ones the engine or the sheet handles. */
internal fun actionRoute(kind: DownloadActionKind, route: String?): String? =
    when (kind) {
        DownloadActionKind.PickFolder -> "/settings/storage"
        DownloadActionKind.OpenNetworkSettings -> route ?: "/settings/network"
        DownloadActionKind.FreeSpace -> "/free-space"
        DownloadActionKind.PasteAnother -> "/add-download"
        else -> null
    }

/**
 * The whole card's spoken label: the name, what the status says, and the progress.
 * [selected] adds the word the RN card adds in selection mode.
 */
internal fun downloadCardLabel(d: DownloadRow, status: CardStatus, selectionMode: Boolean = false, selected: Boolean = false): String {
    val base = "${d.name}, ${status.text}, ${downloadProgressLabel(d)}"
    return if (selectionMode && selected) "$base, selected" else base
}

// ---------------------------------------------------------------------------------------------
// The card's geometry and file glyph (TransferCard.tsx, fileKind.ts, cardIcon.ts)
// ---------------------------------------------------------------------------------------------

internal const val CARD_HEIGHT: Int = 104
internal const val CARD_GAP: Int = 8
internal const val NAME_LINE: Int = 18
private const val COLUMN_GAP: Int = 4
internal const val STACKED_ACTIONS_MIN: Int = 2 + COLUMN_GAP + 44 + COLUMN_GAP + 44 + COLUMN_GAP

internal data class CardMinHeights(val card: Int, val name: Int)

/** Minimum heights for the name row and the card at a "Transfer name lines" value. */
internal fun cardMinHeights(nameLines: Int, stackedActions: Boolean = false): CardMinHeights {
    val lines = if (nameLines == 0) 1 else nameLines
    val card = CARD_HEIGHT + (lines - 2) * NAME_LINE
    return CardMinHeights(if (stackedActions) max(card, STACKED_ACTIONS_MIN) else card, lines * NAME_LINE)
}

/** The default: two lines before a name ends in "…". 0 is the whole name. */
internal const val DEFAULT_NAME_LINES: Int = 2

private val FILE_KINDS: Map<String, String> =
    buildMap {
        fun add(kind: String, exts: List<String>) = exts.forEach { put(it, kind) }
        add("video", listOf("mp4", "mkv", "avi", "mov", "webm", "m4v", "wmv", "flv", "ts", "mpg", "mpeg"))
        add("audio", listOf("mp3", "flac", "ogg", "opus", "wav", "m4a", "aac", "wma"))
        add("image", listOf("jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "svg"))
        add("archive", listOf("zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz"))
        add("doc", listOf("pdf", "txt", "nfo", "md", "doc", "docx", "epub", "mobi", "azw3", "cbz", "cbr", "srt", "sub"))
        add("app", listOf("apk", "xapk", "aab"))
        add("disc", listOf("iso", "img", "bin", "cue"))
    }

private val FILE_EXT = Regex("\\.([A-Za-z0-9]+)$")

/** Maps a file path to a coarse kind by its extension. Unknown extensions are "other". */
internal fun fileKind(path: String): String {
    val ext = FILE_EXT.find(path)?.groupValues?.get(1)?.lowercase() ?: return "other"
    return FILE_KINDS[ext] ?: "other"
}

/** True for a file the system installer takes. */
internal fun isApk(path: String): Boolean = path.endsWith(".apk", ignoreCase = true)

private val GLYPH_OF_KIND =
    mapOf(
        "video" to "file-video",
        "audio" to "file-audio",
        "image" to "file-image",
        "archive" to "file-archive",
        "doc" to "file-doc",
        "app" to "file-app",
        "disc" to "file-disc",
        "other" to "file",
    )

/** Pixel glyph name for a file path. */
internal fun fileGlyph(path: String): String = GLYPH_OF_KIND.getValue(fileKind(path))

/** A link download's glyph: from the file name; a stream whose name says nothing is a video. */
internal fun downloadCardGlyph(name: String, isStream: Boolean): String {
    val g = fileGlyph(name)
    return if (g == "file" && isStream) "file-video" else g
}

// ---------------------------------------------------------------------------------------------
// A finished row's lead (utils/stats/format.ts fmtTook, doneLead)
// ---------------------------------------------------------------------------------------------

/** One download's time: "9 s", "2 min 41 s", "3 h 7 min". */
internal fun fmtTook(secs: Long): String {
    val s = max(0L, secs)
    if (s < 60) return "$s s"
    if (s < 3600) {
        val m = s / 60
        val r = s % 60
        return if (r > 0) "$m min $r s" else "$m min"
    }
    val h = s / 3600
    val m = (s % 3600) / 60
    return if (m > 0) "$h h $m min" else "$h h"
}

/** "Done in 2 min 41 s" (or "Done in under 1 s") when the engine timed it, else "Done". */
internal fun doneLead(activeSecs: Long = 0, finishedAt: Long = 0): String =
    if (finishedAt > 0) "Done in ${if (activeSecs > 0) fmtTook(activeSecs) else "under 1 s"}" else "Done"

// ---------------------------------------------------------------------------------------------
// A torrent's card line (components/transfers/model.ts torrentStatus, reduced)
// ---------------------------------------------------------------------------------------------

/** One torrent card line: the lead, the percent, the right value, the tone and the bar. */
internal data class TorrentSummary(
    val lead: String,
    val pct: String? = null,
    val value: String? = null,
    val tone: String = "muted",
    val progress: Float = 0f,
    val indeterminate: Boolean = false,
)

private fun torrentTargetBytes(t: TorrentRow): Long = if (t.includedBytes > 0) t.includedBytes else t.totalSizeBytes

/** 0 to 100 against the files the user kept; the engine's number when no size is known. */
internal fun torrentProgressPercent(t: TorrentRow): Double {
    val target = torrentTargetBytes(t)
    if (target > 0) return min(100.0, max(0.0, t.downloadedBytes.toDouble() / target * 100))
    return min(100.0, max(0.0, t.progressPercent))
}

/** Every byte of the target is here (the engine's flag counts too), never while files are missing. */
internal fun torrentIsFinished(t: TorrentRow): Boolean {
    if (hasMissingFiles(t)) return false
    val target = torrentTargetBytes(t)
    return t.finished || (target > 0 && t.downloadedBytes >= target)
}

/** Whole percent, or null when the size is unknown. An unfinished torrent never rounds up to 100. */
internal fun torrentWholePercent(t: TorrentRow): Int? {
    if (torrentTargetBytes(t) <= 0) return null
    if (t.finished) return 100
    return min(99, Math.round(torrentProgressPercent(t)).toInt())
}

private fun torrentStartedPct(t: TorrentRow): Int? = if (t.downloadedBytes > 0) torrentWholePercent(t) else null

private fun torrentAmountOrSize(t: TorrentRow): String {
    val target = torrentTargetBytes(t)
    return when {
        t.downloadedBytes > 0 && target > 0 -> "${formatBytes(t.downloadedBytes)} of ${formatBytes(target)}"
        t.downloadedBytes > 0 -> formatBytes(t.downloadedBytes)
        t.totalSizeBytes > 0 -> formatBytes(t.totalSizeBytes)
        else -> "—"
    }
}

/** 1234 reads "1,234", as toLocaleString('en-US') does. */
private fun grouped(n: Int): String = String.format(Locale.US, "%,d", n)

/** The connecting line: how many addresses were reached, since "found" counts ones that may never answer. */
internal fun connectingLead(t: TorrentRow): String {
    val live = t.peersConnected
    if (live > 0) return "Connected to ${grouped(live)} ${if (live == 1) "peer" else "peers"}, waiting for data"
    val total = t.peersTotal
    if (total != null && total > 0) return "Connecting to peers · 0 of ${grouped(total)} reachable"
    return "Connecting to peers"
}

/** "5 ready · 7 to go" for the first minute of downloading over files that were already there, else null. */
internal fun readyLead(t: TorrentRow): String? {
    val r = t.readyFiles ?: return null
    if (r.ready <= 0 || r.of <= r.ready || t.activeSecs >= READY_LEAD_SECS) return null
    return "${r.ready} ready · ${r.of - r.ready} to go"
}

internal const val READY_LEAD_SECS: Long = 60

/** What a torrent is doing while downloading. Waiting needs the quiet clock; 0 quiet ms is Quiet, as in the RN default. */
internal fun torrentSituation(t: TorrentRow, quietMs: Long = 0): String? {
    if (t.state != "DOWNLOADING") return null
    if (t.downloadSpeedBytes > 0) return "flowing"
    if (t.downloadedBytes <= 0) return "connecting"
    return if (quietMs >= QUIET_MS) "waiting" else "quiet"
}

/**
 * The torrent card's line, ported branch by branch from model.ts `torrentStatus` where the row
 * and this layer carry everything the branch reads. What is not here yet: the saved root folder
 * name (sort fallback), `resolvingLine`, the flow clock (a real "waiting" after silence), and
 * the swipe/menu around the card.
 */
internal fun torrentSummary(t: TorrentRow, ctx: BlockContext = BlockContext(), quietMs: Long = 0, etaLabel: String? = null): TorrentSummary {
    val total = if (t.totalSizeBytes > 0) formatBytes(t.totalSizeBytes) else "—"
    val progress = (torrentProgressPercent(t) / 100.0).toFloat().coerceIn(0f, 1f)
    fun held(lead: String, tone: String) = TorrentSummary(lead, torrentStartedPct(t)?.let { "$it%" }, torrentAmountOrSize(t), tone, progress)
    if (missingAfterFinish(t)) return TorrentSummary(filesMissingLead(t.missingFiles), null, total, "warning", progress)
    if (t.copyFailed && (t.state == "SEEDING" || t.state == "COMPLETED" || t.state == "PAUSED") && torrentIsFinished(t)) {
        return TorrentSummary("Couldn't save to your folder", null, total, "danger", progress)
    }
    return when (t.state) {
        "DOWNLOADING" -> {
            if (ctx.blocks.any { it.tag == "offline" }) return held(reasonFor("offline")?.short ?: "No internet connection", "muted")
            val situation = torrentSituation(t, quietMs)
            val flowing = situation == "flowing"
            if (situation == "connecting") return TorrentSummary(connectingLead(t), null, torrentAmountOrSize(t), "muted", progress)
            if (situation == "waiting") return held("Waiting for peers", "muted")
            val eta = etaLabel ?: formatEtaLabel(t.etaSeconds, null)
            val hasEta = t.etaSeconds >= 0 && eta != "—"
            val pct = if (hasEta || flowing) torrentWholePercent(t) else torrentStartedPct(t)
            val lead = readyLead(t) ?: if (hasEta) "$eta left" else "Downloading"
            val value = if (flowing) formatSpeed(t.downloadSpeedBytes) else torrentAmountOrSize(t)
            TorrentSummary(lead, pct?.let { "$it%" }, value, "download", progress)
        }
        "SEEDING" -> TorrentSummary("Done · Seeding", null, "↑ ${formatSpeed(t.uploadSpeedBytes)}", "accent", 1f)
        "PAUSED" -> {
            if (t.allSkipped) return TorrentSummary("All files skipped", null, null, "muted", progress)
            if (t.pausedBy == "seed_metered") return TorrentSummary("Done · Sharing waits for Wi-Fi", null, total, "accent", 1f)
            if (seedStopDone(t)) return TorrentSummary(doneLead(t.activeSecs, t.finishedAt), null, total, "accent", 1f)
            if (t.pausedBy == "seed_limit") return held(reasonFor(pauseKey(t), ctx)?.short ?: "Paused", "muted")
            if (t.pausedBy != "storage_full" && torrentIsFinished(t)) {
                val fileTag = t.health?.takeIf { it == "files_changed" || it == "files_foreign" || it == "files_mismatch" }
                return TorrentSummary("Done · ${reasonFor(fileTag ?: t.pausedBy, ctx)?.short ?: "Paused"}", null, total, "muted", 1f)
            }
            if (t.notStarted && (t.pausedBy == null || t.pausedBy == "user")) return held(TransfersHomeCopy.notStartedRow, "muted")
            if (t.pausedBy == "storage_full") return held(reasonFor("storage_full")?.short ?: "Storage full", "danger")
            held(reasonFor(displayHold(t.pausedBy, ctx.blocks), ctx)?.short ?: "Paused", "muted")
        }
        "COMPLETED" -> TorrentSummary(doneLead(t.activeSecs, t.finishedAt), null, total, "accent", 1f)
        "MOVING" -> TorrentSummary("Moving files", t.moveProgress?.let { "${Math.round(it * 100)}%" }, total, "accent", (t.moveProgress ?: 0.0).toFloat())
        "ERROR" -> TorrentSummary(errorActionsMessage(t.error?.code ?: "", t.pausedBy).removeSuffix("."), null, null, "danger", progress)
        "QUEUED" -> held(reasonFor("queued", ctx)?.short ?: "Queued", "muted")
        "CHECKING" -> TorrentSummary("Checking", if (t.progressPercent > 0) "${min(99, Math.round(t.progressPercent))}%" else null, torrentAmountOrSize(t), "muted", (t.progressPercent / 100).toFloat())
        else -> TorrentSummary("Getting info", null, "—", "muted", progress)
    }
}

/** The count of files gone, as the torrent card says it (filesMissingCopy.lead). */
internal fun filesMissingLead(n: Int): String = when {
    n == 1 -> "1 file missing"
    n > 1 -> "$n files missing"
    else -> "Files missing"
}

/** The torrent error banner's one-line message (components/detail/errorActions.ts actionsFor). */
internal fun errorActionsMessage(code: String, pausedBy: String?): String =
    when {
        pausedBy == "storage_unavailable" -> "The SD card isn't there."
        pausedBy == "storage_full" -> "Storage full."
        code == "DISK_FULL" -> "Storage full."
        code == "PERMISSION" -> "Maglev can't write to this folder."
        code == "FILES_MISSING" -> "Some files are missing."
        code == "NETWORK" || code.contains("TRACKER") -> "Can't reach anyone right now."
        else -> "Something went wrong."
    }

// ---------------------------------------------------------------------------------------------
// A debrid job's status line (model.ts debridStatus, utils/debridCopy.ts)
// ---------------------------------------------------------------------------------------------

/**
 * The status line of a debrid row. Left: one phrase per phase, then the percent while bytes
 * move. Right: "via TorBox", and the speed or size before it when there is one.
 */
internal fun debridStatus(
    r: DebridItem,
    etaLabel: String = "—",
    ctx: BlockContext = BlockContext(),
    speedHold: Boolean = false,
    nowMs: Long = 0,
): CardStatus {
    val job = r.job
    val svc = job.service
    val via = TransfersHomeCopy.debridVia(svc)
    val t = debridTotals(r)
    val size = if (t.size > 0) formatBytes(t.size) else null
    fun mk(lead: String, tone: String, pct: Int? = null, value: String? = null, slot: String? = null): CardStatus {
        val left = if (pct == null) lead else "$lead · $pct%"
        return if (value != null) {
            CardStatus(text = listOf(left, value, via).joinToString(" · "), lead = lead, pct = pct?.let { "$it%" }, value = value, amount = via, slot = slot, tone = tone, cloud = true)
        } else {
            CardStatus(text = "$left · $via", lead = lead, pct = pct?.let { "$it%" }, value = via, slot = "size", tone = tone, cloud = true)
        }
    }
    val retrying = job.errorCode == "DEBRID_UNAVAILABLE"
    val note =
        if (job.phase == "done" || job.phase == "cancelled") null
        else if (retrying) TransfersHomeCopy.debridNotAnswering(svc, job.retryAtMs, if (nowMs > 0) nowMs else System.currentTimeMillis())
        else null
    if (note != null) return mk(note, "muted")
    return when (job.phase) {
        "checking" -> mk(TransfersHomeCopy.debridChecking(svc), "muted")
        "adding" -> mk(TransfersHomeCopy.debridAdding(svc), "muted")
        "ask" -> mk(TransfersHomeCopy.debridAsk(svc), "muted")
        "limit" -> mk(TransfersHomeCopy.debridLimit(svc), "danger")
        "cloud" -> {
            if (job.errorCode == "DEBRID_CHOOSE_ON_SERVICE") return mk(TransfersHomeCopy.debridChooseOnService(svc), "muted")
            if (job.noPeers) return mk(TransfersHomeCopy.debridNoPeers(svc), "muted")
            mk(TransfersHomeCopy.debridFetching(svc), "download", job.cloudProgress?.let { min(99, Math.round(it * 100).toInt()) })
        }
        "choose" -> mk(TransfersHomeCopy.debridChoose(svc), "accent", null, size, if (size != null) "size" else null)
        "ready" -> mk(TransfersHomeCopy.debridReady(svc), "muted")
        "downloading" -> {
            if (r.children.isEmpty()) return mk(TransfersHomeCopy.debridReady(svc), "muted")
            if (r.children.any { it.state == "needs_link" }) return mk(TransfersHomeCopy.debridFreshLink(svc), "muted")
            val pct = if (t.size > 0) min(99, Math.round(debridProgress(r) * 100).toInt()) else null
            if (allChildrenPaused(r)) {
                val by = r.children.firstOrNull { it.state == "paused" }?.pausedBy
                val lead = if (by == "offline") TransfersHomeCopy.debridOffline else reasonFor(displayHold(by, ctx.blocks), ctx)?.short ?: TransfersHomeCopy.debridPaused
                return mk(lead, "muted", if (t.downloaded > 0) pct else null, size, if (size != null) "size" else null)
            }
            val hasEta = t.etaSeconds >= 0 && etaLabel != "—"
            val lead = if (hasEta) "$etaLabel left" else "Downloading"
            if (t.downBps > 0 || speedHold) {
                val amount = if (t.downloaded > 0 && t.size > 0) "${formatBytes(t.downloaded)} of ${formatBytes(t.size)}" else null
                val base = mk(lead, "download", pct, if (t.downBps > 0) formatSpeed(t.downBps) else "—", "speed")
                return if (amount != null) base.copy(amount = "$amount · $via") else base.copy(amount = via)
            }
            return mk(lead, "download", pct, if (t.downloaded > 0 && t.size > 0) "${formatBytes(t.downloaded)} of ${formatBytes(t.size)}" else size, "amount")
        }
        "sign_in" -> mk(TransfersHomeCopy.debridSignIn(svc), "danger")
        "failed" -> mk(if (job.errorCode != null) TransfersHomeCopy.debridErrorTitle(job.errorCode, svc) else TransfersHomeCopy.debridFailed(svc), "danger")
        "removing" -> mk(TransfersHomeCopy.debridRemoving(svc), "muted")
        "done" -> mk(TransfersHomeCopy.debridDone, "accent", null, size, if (size != null) "size" else null)
        else -> mk(TransfersHomeCopy.debridChecking(svc), "muted")
    }
}

/** A debrid row's bar: how full, whether it sweeps, and its tone ("download", "seed", "paused", "error"). */
internal data class DebridBar(val progress: Float, val indeterminate: Boolean, val tone: String)

/** The bar of a debrid row. A question or a stop has no progress, so its track stays empty (model.ts debridBar). */
internal fun debridBar(r: DebridItem): DebridBar =
    when (r.job.phase) {
        "checking", "adding", "ready" -> DebridBar(0f, true, "download")
        "removing" -> if (filesAllIn(r)) DebridBar(1f, false, "seed") else DebridBar(0f, true, "download")
        "cloud" -> r.job.cloudProgress?.let { DebridBar(it.toFloat(), false, "download") } ?: DebridBar(0f, true, "download")
        "downloading" -> DebridBar(debridProgress(r).toFloat(), r.children.isEmpty(), if (allChildrenPaused(r)) "paused" else "download")
        "done" -> DebridBar(1f, false, "seed")
        "limit", "sign_in", "failed" -> DebridBar(0f, false, "error")
        else -> DebridBar(0f, false, "paused")
    }

/** What the clipboard offer and Paste link accept: a magnet link or any http(s) link (utils/addableLink.ts). */
internal fun isAddableLink(text: String): Boolean {
    val t = text.trim()
    if (Regex("^magnet:\\?xt=", RegexOption.IGNORE_CASE).containsMatchIn(t)) return true
    // One link, no spaces, with a host.
    return Regex("^https?://[^\\s/?#]+\\S*$", RegexOption.IGNORE_CASE).containsMatchIn(t)
}
