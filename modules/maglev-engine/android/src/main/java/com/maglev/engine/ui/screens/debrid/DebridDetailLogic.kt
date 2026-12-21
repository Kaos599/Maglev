package com.maglev.engine.ui.screens.debrid

import com.maglev.engine.ui.data.DebridRow
import com.maglev.engine.ui.data.DownloadRow

/**
 * The detail screen's pure decisions, ported from app/debrid/[id].tsx with the parts it reads:
 * the page state (loading, gone, ready), the buttons and header action, the banner, the file
 * lines, the choose bar and the folder lines. No Compose, so the JVM suite can run them.
 */

/** One saved debrid account, as DebridAccounts.accounts answers it (no key). */
internal data class DebridAccountInfo(
    val service: String,
    val connected: Boolean,
    val plan: String,
)

internal sealed class DebridDetailState {
    /** A cold start from a notification: the id is set but the engine's first list has not arrived. */
    data object Loading : DebridDetailState()

    data object Missing : DebridDetailState()

    data class Ready(val row: DebridJobRow) : DebridDetailState()
}

/** The job with this id, unless it was cancelled (its finished files are ordinary downloads again). */
internal fun findDebridJob(
    jobs: List<DebridRow>,
    id: String,
): DebridRow? = jobs.firstOrNull { it.id == id && it.phase != "cancelled" }

/** The page state: wait for the first list rather than say "gone", then show the job or the empty block. */
internal fun debridDetailState(
    id: String?,
    jobs: List<DebridRow>,
    downloads: List<DownloadRow>,
    listsLive: Boolean,
): DebridDetailState {
    // The RN tests `id` for truth: an empty route param is no id.
    val hasId = !id.isNullOrEmpty()
    val job = if (hasId) findDebridJob(jobs, id!!) else null
    if (hasId && job == null && !listsLive) return DebridDetailState.Loading
    if (!hasId || job == null) return DebridDetailState.Missing
    return DebridDetailState.Ready(DebridJobRow(job, downloads.filter { it.debridJobId == job.id }))
}

/** A job's link downloads. */
internal fun debridChildren(
    job: DebridRow,
    downloads: List<DownloadRow>,
): List<DownloadRow> = downloads.filter { it.debridJobId == job.id }

/** The code a stopped phase reads when the engine sent none. */
internal fun phaseCode(phase: String): String? =
    when (phase) {
        "limit" -> "DEBRID_LIMIT"
        "sign_in" -> "DEBRID_SIGN_IN"
        "failed" -> "DEBRID_FAILED"
        else -> null
    }

/** A stop that has no way on but the banner's buttons. */
internal fun stoppedPhase(phase: String): Boolean = phase == "ask" || phase == "limit" || phase == "sign_in" || phase == "failed"

/** The banner under the progress card: the question for `ask`, else the stopped phase's error table entry. */
internal fun debridErrorBanner(
    job: DebridRow,
    freePlan: Boolean,
): DebridErrorCopy? =
    when (job.phase) {
        "ask" -> null
        "failed", "limit", "sign_in" -> debridErrorCopy(job.errorCode ?: phaseCode(job.phase) ?: "", job.service, freePlan = freePlan)
        else -> null
    }

/** A finished one-file job reads like the other pages: Open, then Share | Open folder side by side. */
internal fun doneOne(r: DebridJobRow): Boolean =
    r.job.phase == "done" && r.children.size == 1 && r.children[0].state == "finished" && !r.children[0].fileMissing

/** The stacked buttons, minus Remove (the menu), Choose files (the list), Pause/Resume (the header) and a done job's Share. */
internal fun screenButtons(
    actions: List<DebridAction>,
    doneOne: Boolean,
): List<DebridAction> =
    actions.filter {
        it.kind != DebridActionKind.Remove &&
            it.kind != DebridActionKind.ChooseFiles &&
            it.kind != DebridActionKind.Pause &&
            it.kind != DebridActionKind.Resume &&
            !(doneOne && it.kind == DebridActionKind.Share)
    }

/** The one header icon: Pause or Resume while the job runs. */
internal fun headerAction(actions: List<DebridAction>): DebridAction? =
    actions.firstOrNull { it.kind == DebridActionKind.Pause || it.kind == DebridActionKind.Resume }

/** The percent the card prints: the dash while the number would be a guess. */
internal fun progressText(
    pct: Int,
    indeterminate: Boolean,
    phase: String,
    stopped: Boolean,
): String {
    if (indeterminate || phase == "ask" || stopped) return "—"
    return "$pct%"
}

/** Whole percent of a 0..1 amount, the way the screen rounds it. */
internal fun debridPercent(progress: Double): Int = Math.round(progress * 100).toInt()

internal fun debridPercent(progress: Float): Int = debridPercent(progress.toDouble())

/** The bar's spoken label: the lead and the percent, or "in progress" when the amount is unknown. */
internal fun progressAccessibilityLabel(
    lead: String,
    indeterminate: Boolean,
    pct: Int,
): String = if (indeterminate) "$lead, in progress" else "$lead, $pct percent"

/** One file of the job, as its row reads. [openId] is set when the row opens that link download. */
internal data class DebridFileLine(
    val title: String,
    val subtitle: String,
    val value: String? = null,
    val openId: String? = null,
    val skipped: Boolean = false,
    val disabled: Boolean = false,
)

/**
 * One file row: what its link download is doing, and a tap to its own page when it has started.
 * The full downloadStatus line is not ported; the lead covers the states a debrid child reaches.
 */
internal fun fileLine(
    file: com.maglev.engine.ui.data.DebridFile,
    child: DownloadRow?,
    pauseReason: ((String?) -> String?)? = null,
): DebridFileLine {
    val size = file.size?.let { formatBytes(it) }
    if (!file.chosen) {
        return DebridFileLine(file.path, listOfNotNull(DebridDetailCopy.fileSkipped, size).joinToString(" · "), skipped = true, disabled = true)
    }
    if (child == null) {
        return DebridFileLine(file.path, listOfNotNull(DebridDetailCopy.fileWaiting, size).joinToString(" · "))
    }
    val lead = childLead(child, pauseReason)
    return DebridFileLine(
        title = file.path,
        subtitle = listOfNotNull(lead, size).joinToString(" · "),
        value = "${debridPercent(downloadProgress(child))}%",
        openId = child.id,
    )
}

/** 0 to 1: a finished download is 1, an unknown size reads 0 (utils/downloadCopy.ts `downloadProgress`). */
internal fun downloadProgress(d: DownloadRow): Double {
    if (d.state == "finished") return 1.0
    val size = d.size ?: return 0.0
    if (size <= 0) return 0.0
    return minOf(1.0, maxOf(0.0, d.downloaded.toDouble() / size))
}

private const val STALLED_TEXT = "Waiting for the server"
private const val CONNECTING_SERVER_TEXT = "Connecting to the server"

/**
 * The left phrase of a link download's line, for the states a debrid child reaches. The React
 * Native `downloadStatus` adds pause reasons from the block table (a hook here), conversion
 * progress and file-health lines, none of which are ported.
 */
internal fun childLead(
    d: DownloadRow,
    pauseReason: ((String?) -> String?)? = null,
): String =
    when (d.state) {
        "resolving" -> "Getting info"
        "queued" -> pauseReason?.invoke("queued") ?: "Queued"
        "downloading" ->
            when {
                d.stalled -> STALLED_TEXT
                d.downBps > 0 || d.downloaded > 0 -> {
                    val eta = formatEta(d.etaSeconds)
                    if (d.etaSeconds >= 0 && eta != "—") "$eta left" else "Downloading"
                }
                else -> CONNECTING_SERVER_TEXT
            }
        "paused" -> pauseReason?.invoke(d.pausedBy) ?: "Paused"
        "verifying" -> "Finishing"
        "finished" -> "Done"
        "needs_link" -> if (d.debridJobId != null) DebridRowCopy.freshLink(null) else "Link expired · Paste new link"
        "error" -> "Download failed"
        else -> "Getting info"
    }

/** A folder row's line and whether it reads as skipped. */
internal data class FolderLine(val line: String, val skipped: Boolean)

/** "42.0 GB · 18 files", "37.8 of 42.0 GB · 17 of 18 files" or "Skipped · 27.4 GB · 3 files". */
internal fun folderLine(
    totalBytes: Long,
    tickedCount: Int,
    tickedBytes: Long,
    fileCount: Int,
    sizesKnown: Boolean = true,
    noun: String? = null,
): FolderLine {
    val total = formatBytes(totalBytes)
    fun files(n: Int): String = if (noun != null) "$n $noun" else DebridFolderCopy.files(n)
    fun filesOf(
        k: Int,
        n: Int,
    ): String = if (noun != null) "$k of $n $noun" else DebridFolderCopy.filesOf(k, n)
    fun size(s: String): List<String> = if (sizesKnown) listOf(s) else emptyList()
    if (tickedCount == 0) return FolderLine((listOf(DebridFolderCopy.skipped) + size(total) + files(fileCount)).joinToString(" · "), true)
    if (tickedCount == fileCount) return FolderLine((size(total) + files(fileCount)).joinToString(" · "), false)
    val part = if (sizesKnown) listOf("${formatBytes(tickedBytes)} of $total") else emptyList()
    return FolderLine((part + filesOf(tickedCount, fileCount)).joinToString(" · "), false)
}

/** What a screen reader says for a folder row: "Season 1, folder, 18 files, all ticked". */
internal fun folderSpoken(
    name: String,
    fileCount: Int,
    ticked: Int,
    extra: String? = null,
    noun: String? = null,
): String {
    val state =
        when {
            ticked == fileCount -> DebridFolderCopy.tickedAll
            ticked == 0 -> DebridFolderCopy.tickedNone
            else -> DebridFolderCopy.tickedSome(ticked, fileCount)
        }
    val files = if (noun != null) "$fileCount $noun" else DebridFolderCopy.files(fileCount)
    return listOfNotNull(name, DebridFolderCopy.folderWord, files, state, extra).joinToString(", ")
}

/** The title over the choose list: the picked bytes of the total, or the count when sizes are unknown. */
internal fun filesBarTitle(
    pickedCount: Int,
    pickedBytes: Long,
    totalBytes: Long,
    fileCount: Int,
    sizesKnown: Boolean,
): String =
    if (sizesKnown) {
        DebridFolderCopy.selectedOf(formatBytes(pickedBytes), formatBytes(totalBytes))
    } else {
        debridSelectedOf(pickedCount, fileCount)
    }

/** The line under it: how many files of how many, only when sizes are known. */
internal fun filesBarSubtitle(
    pickedCount: Int,
    fileCount: Int,
    sizesKnown: Boolean,
): String? = if (sizesKnown) DebridFolderCopy.filesOf(pickedCount, fileCount) else null

/** The select-all box's spoken label, the React Native FilesBar rule. */
internal fun filesBarBoxLabel(
    filtering: Boolean,
    inFolder: Boolean,
    dirLabel: String,
    boxState: TickState,
): String {
    val all = boxState == TickState.All
    if (filtering && !inFolder) return if (all) DebridFilterCopy.deselectAllMatching else DebridFilterCopy.selectAllMatching
    if (dirLabel.isNotEmpty()) return if (all) DebridFolderCopy.deselectAllIn(dirLabel) else DebridFolderCopy.selectAllIn(dirLabel)
    return if (all) DebridFilterCopy.deselectAll else DebridFilterCopy.selectAll
}

/** "3 matches · Videos only" while a search or Show chip is on, else null. */
internal fun filesBarMatchLine(
    filtering: Boolean,
    hasQuery: Boolean,
    inFolder: Boolean,
    visibleCount: Int,
    matchedCount: Int,
    show: ShowKind?,
): String? {
    if (!filtering) return null
    val kindWord = show?.let { DebridFolderCopy.kind(it) }
    return listOfNotNull(
        if (hasQuery) DebridFolderCopy.matches(if (inFolder) visibleCount else matchedCount) else null,
        if (kindWord != null) DebridFolderCopy.only(kindWord) else null,
    ).joinToString(" · ")
}

/** Bytes of the job's finished-or-part downloads on disk (the Remove sheet's size). */
internal fun sizedBytes(children: List<DownloadRow>): Long = children.sumOf { it.downloaded }

/**
 * The link downloads Remove drops: every one of a job that is over (it leaves the list), else the
 * finished ones (unfinished files are the cancel's). The host only performs the removals.
 */
internal fun removeDownloadIds(
    children: List<DownloadRow>,
    over: Boolean,
): List<String> = children.filter { over || it.state == "finished" }.map { it.id }

/** Whether the service's account is on its Free plan: only then is the size cap named. */
internal fun freePlan(
    accounts: List<DebridAccountInfo>,
    service: String,
): Boolean = accounts.any { it.service == service && it.connected && it.plan == "free" }
