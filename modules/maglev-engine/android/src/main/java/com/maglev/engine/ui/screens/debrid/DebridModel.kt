package com.maglev.engine.ui.screens.debrid

import com.maglev.engine.ui.data.DebridRow
import com.maglev.engine.ui.data.DownloadRow

/**
 * The pure debrid row model, ported from the debrid half of components/transfers/model.ts:
 * totals, progress, the bar, the status line and the actions a row offers. It reads the data
 * layer's [DebridRow] and [DownloadRow], never a payload of its own.
 *
 * Not ported: the React Native `BlockContext` reason table (utils/blocks/reasons.ts). A caller
 * that has a reason for a hold passes [pauseReason]; without it a paused job reads "Paused",
 * exactly as the React Native line does when the table has no entry.
 */

/** A job and the link downloads it started. */
internal data class DebridJobRow(
    val job: DebridRow,
    val children: List<DownloadRow>,
)

internal data class DebridTotals(
    val downloaded: Long,
    /** The bytes the job works toward, 0 when not known. */
    val size: Long,
    val downBps: Long,
    /** Seconds left at the current speed, -1 when unknown. */
    val eta: Long,
)

/** The job's own numbers: the chosen files' size (else the torrent's) and what its link downloads hold, summed. */
internal fun debridTotals(
    job: DebridRow,
    children: List<DownloadRow>,
): DebridTotals {
    val chosen = job.files.filter { it.chosen }
    val known = chosen.isNotEmpty() && chosen.all { it.size != null }
    val fromFiles = if (known) chosen.sumOf { it.size ?: 0L } else 0L
    val fromChildren = children.sumOf { it.size ?: 0L }
    val torrentSize = if (job.files.size <= 1) job.totalSize ?: 0L else 0L
    val size =
        when {
            fromFiles > 0 -> fromFiles
            torrentSize > 0 -> torrentSize
            else -> fromChildren
        }
    var downloaded = 0L
    var downBps = 0L
    for (d in children) {
        // A finished child counts its whole size, but only a real one: 0 reads like the TS's falsy.
        downloaded += if (d.state == "finished" && (d.size ?: 0L) > 0) d.size!! else d.downloaded
        if (d.state == "downloading") downBps += d.downBps
    }
    val left = size - downloaded
    return DebridTotals(downloaded, size, downBps, if (downBps > 0 && left > 0) left / downBps else -1)
}

/** True when the job has chosen files and every one of their link downloads is finished. */
private fun filesAllIn(r: DebridJobRow): Boolean = r.children.isNotEmpty() && r.children.all { it.state == "finished" }

/** Unfinished link downloads that sit paused (by the user or by a rule). */
private fun allPaused(r: DebridJobRow): Boolean {
    val open = r.children.filter { it.state != "finished" }
    return open.isNotEmpty() && open.all { it.state == "paused" }
}

/** 0 to 1: the service's own progress while it fetches, then the bytes that arrived. */
internal fun debridProgress(r: DebridJobRow): Double {
    val job = r.job
    if (job.phase == "done") return 1.0
    if (job.phase == "cloud") return job.cloudProgress ?: 0.0
    val t = debridTotals(job, r.children)
    if (t.size <= 0) return 0.0
    return minOf(1.0, maxOf(0.0, t.downloaded.toDouble() / t.size))
}

internal enum class DebridBarTone { Download, Seed, Paused, Error }

internal data class DebridBar(
    val progress: Float,
    val indeterminate: Boolean,
    val tone: DebridBarTone,
)

/** The bar of a row. A question or a stop has no progress to show, so its track stays empty. */
internal fun debridBar(r: DebridJobRow): DebridBar =
    when (r.job.phase) {
        "checking", "adding", "ready" -> DebridBar(0f, true, DebridBarTone.Download)
        "removing" ->
            if (filesAllIn(r)) DebridBar(1f, false, DebridBarTone.Seed) else DebridBar(0f, true, DebridBarTone.Download)
        "cloud" ->
            r.job.cloudProgress?.let { DebridBar(it.toFloat(), false, DebridBarTone.Download) }
                ?: DebridBar(0f, true, DebridBarTone.Download)
        "downloading" ->
            DebridBar(
                debridProgress(r).toFloat(),
                r.children.isEmpty(),
                if (allPaused(r)) DebridBarTone.Paused else DebridBarTone.Download,
            )
        "done" -> DebridBar(1f, false, DebridBarTone.Seed)
        "limit", "sign_in", "failed" -> DebridBar(0f, false, DebridBarTone.Error)
        else -> DebridBar(0f, false, DebridBarTone.Paused)
    }

internal enum class StatusTone { Muted, Accent, Danger, Download, Warning }

internal enum class StatusSlot { Speed, Upload, Size, Amount }

/** One status line, same rule as a torrent card: left is one phrase then the percent, right is one value. */
internal data class DebridStatus(
    val text: String,
    val lead: String,
    val pct: String? = null,
    val value: String? = null,
    val amount: String? = null,
    val slot: StatusSlot? = null,
    val tone: StatusTone,
    /** A debrid row: the status line starts with a cloud. */
    val cloud: Boolean,
)

/** The service is asked again by itself: a busy service, not a refusal. */
private fun retrying(job: DebridRow): Boolean = job.errorCode == "DEBRID_UNAVAILABLE"

/**
 * The status line of a row. Left: one phrase per phase, then the percent while bytes move.
 * Right: "via TorBox", and the speed or size before it when there is one.
 */
internal fun debridStatus(
    r: DebridJobRow,
    etaLabel: String,
    nowMs: Long = System.currentTimeMillis(),
    speedHold: Boolean = false,
    pauseReason: ((String?) -> String?)? = null,
): DebridStatus {
    val job = r.job
    val svc = job.service
    val via = DebridRowCopy.via(svc)
    val t = debridTotals(job, r.children)
    val size = if (t.size > 0) formatBytes(t.size) else null
    fun mk(
        lead: String,
        tone: StatusTone,
        pct: Int? = null,
        value: String? = null,
        slot: StatusSlot? = null,
    ): DebridStatus {
        val left = if (pct == null) lead else "$lead · $pct%"
        return if (value != null) {
            DebridStatus(
                text = listOf(left, value, via).joinToString(" · "),
                lead = lead,
                pct = if (pct == null) null else "$pct%",
                value = value,
                amount = via,
                slot = slot,
                tone = tone,
                cloud = true,
            )
        } else {
            DebridStatus(
                text = "$left · $via",
                lead = lead,
                pct = if (pct == null) null else "$pct%",
                value = via,
                slot = StatusSlot.Size,
                tone = tone,
                cloud = true,
            )
        }
    }
    val note =
        if (job.phase == "done" || job.phase == "cancelled") {
            null
        } else if (retrying(job)) {
            DebridRowCopy.notAnswering(svc, job.retryAtMs, nowMs)
        } else {
            null
        }
    if (note != null) return mk(note, StatusTone.Muted)
    return when (job.phase) {
        "checking" -> mk(DebridRowCopy.checking(svc), StatusTone.Muted)
        "adding" -> mk(DebridRowCopy.adding(svc), StatusTone.Muted)
        "ask" -> mk(DebridRowCopy.ask(svc), StatusTone.Muted)
        "limit" -> mk(DebridRowCopy.limit(svc), StatusTone.Danger)
        "cloud" -> {
            when {
                job.errorCode == "DEBRID_CHOOSE_ON_SERVICE" -> mk(DebridRowCopy.chooseOnService(svc), StatusTone.Muted)
                job.noPeers -> mk(DebridRowCopy.noPeers(svc), StatusTone.Muted)
                else -> mk(DebridRowCopy.fetching(svc), StatusTone.Download, job.cloudProgress?.let { minOf(99, Math.round(it * 100).toInt()) })
            }
        }
        "choose" -> mk(DebridRowCopy.choose(svc), StatusTone.Accent, null, size, if (size != null) StatusSlot.Size else null)
        "ready" -> mk(DebridRowCopy.ready(svc), StatusTone.Muted)
        "downloading" -> {
            when {
                r.children.isEmpty() -> mk(DebridRowCopy.ready(svc), StatusTone.Muted)
                r.children.any { it.state == "needs_link" } -> mk(DebridRowCopy.freshLink(svc), StatusTone.Muted)
                else -> {
                    val pct = if (t.size > 0) minOf(99, Math.round(debridProgress(r) * 100).toInt()) else null
                    if (allPaused(r)) {
                        val by = r.children.firstOrNull { it.state == "paused" }?.pausedBy
                        val lead =
                            when {
                                by == "offline" -> DebridRowCopy.offline
                                else -> pauseReason?.invoke(by) ?: DebridRowCopy.paused
                            }
                        mk(lead, StatusTone.Muted, if (t.downloaded > 0) pct else null, size, if (size != null) StatusSlot.Size else null)
                    } else {
                        val hasEta = t.eta >= 0 && etaLabel != "—"
                        val lead = if (hasEta) "$etaLabel left" else "Downloading"
                        if (t.downBps > 0 || speedHold) {
                            val amount = if (t.downloaded > 0 && t.size > 0) "${formatBytes(t.downloaded)} of ${formatBytes(t.size)}" else null
                            mk(lead, StatusTone.Download, pct, if (t.downBps > 0) formatSpeed(t.downBps) else "—", StatusSlot.Speed)
                                .copy(amount = if (amount != null) "$amount · $via" else via)
                        } else {
                            mk(
                                lead,
                                StatusTone.Download,
                                pct,
                                if (t.downloaded > 0 && t.size > 0) "${formatBytes(t.downloaded)} of ${formatBytes(t.size)}" else size,
                                StatusSlot.Amount,
                            )
                        }
                    }
                }
            }
        }
        "sign_in" -> mk(DebridRowCopy.signIn(svc), StatusTone.Danger)
        "failed" ->
            mk(
                if (job.errorCode != null) debridErrorCopy(job.errorCode, svc).title else DebridRowCopy.failed(svc),
                StatusTone.Danger,
            )
        "removing" -> mk(DebridRowCopy.removing(svc), StatusTone.Muted)
        "done" -> mk(DebridRowCopy.done, StatusTone.Accent, null, size, if (size != null) StatusSlot.Size else null)
        else -> mk(DebridRowCopy.checking(svc), StatusTone.Muted)
    }
}

internal data class DebridAction(
    val kind: DebridActionKind,
    val label: String,
    val icon: String,
)

private val ACTION_ICON: Map<DebridActionKind, String> =
    mapOf(
        DebridActionKind.Fetch to "cloud",
        DebridActionKind.Maglev to "download",
        DebridActionKind.Remove to "trash",
        DebridActionKind.Retry to "retry",
        DebridActionKind.ChooseFiles to "select",
        DebridActionKind.DownloadAll to "download",
        DebridActionKind.Pause to "pause",
        DebridActionKind.Resume to "play",
        DebridActionKind.SignIn to "cloud",
        DebridActionKind.Resend to "retry",
        DebridActionKind.Disconnect to "close",
        DebridActionKind.Open to "external",
        DebridActionKind.OpenFolder to "folder",
        DebridActionKind.Share to "share",
    )

private fun actionsOf(
    kinds: List<DebridActionKind>,
    service: String,
): List<DebridAction> = kinds.map { DebridAction(it, debridActionLabel(it, service), ACTION_ICON[it] ?: "file") }

/**
 * What a row offers, the first being the card's button. One list for the card, the swipe and the
 * detail screen. Remove is always there except while the job has nothing to remove yet.
 */
internal fun debridActions(r: DebridJobRow): List<DebridAction> {
    val job = r.job
    val svc = job.service
    return when (job.phase) {
        "checking", "adding", "ready" -> actionsOf(listOf(DebridActionKind.Remove), svc)
        "ask" -> actionsOf(listOf(DebridActionKind.Fetch, DebridActionKind.Maglev, DebridActionKind.Remove), svc)
        "limit" -> actionsOf(listOf(DebridActionKind.Retry, DebridActionKind.Maglev, DebridActionKind.Remove), svc)
        "cloud" -> actionsOf(listOf(DebridActionKind.Maglev, DebridActionKind.Remove), svc)
        "choose" -> actionsOf(listOf(DebridActionKind.ChooseFiles, DebridActionKind.DownloadAll, DebridActionKind.Remove), svc)
        "downloading" ->
            actionsOf(listOf(if (allPaused(r)) DebridActionKind.Resume else DebridActionKind.Pause, DebridActionKind.Remove), svc)
        "sign_in" -> actionsOf(listOf(DebridActionKind.SignIn, DebridActionKind.Maglev, DebridActionKind.Remove), svc)
        "failed" -> {
            // The error table decides; a bad magnet and an unknown code fall back to the plain way out.
            val errorCode = job.errorCode
            val copy = if (errorCode != null) debridErrorCopy(errorCode, svc) else null
            val kinds = copy?.actions?.map { it.toActionKind() } ?: listOf(DebridActionKind.Maglev, DebridActionKind.Remove)
            actionsOf(
                when {
                    errorCode == "INVALID_SOURCE" -> listOf(DebridActionKind.Remove)
                    DebridActionKind.Remove in kinds -> kinds
                    else -> kinds + DebridActionKind.Remove
                },
                svc,
            )
        }
        "removing" -> emptyList()
        // Share needs one file; several files open their folder.
        "done" -> actionsOf(if (r.children.size == 1) listOf(DebridActionKind.Open, DebridActionKind.Share, DebridActionKind.Remove) else listOf(DebridActionKind.OpenFolder, DebridActionKind.Remove), svc)
        else -> emptyList()
    }
}

/** "Saved as they came: 3 .rar files." for a finished job whose files are archives, else null. */
internal fun debridArchiveLine(job: DebridRow): String? {
    val counts = LinkedHashMap<String, Int>()
    for (f in job.files) {
        if (!f.chosen) continue
        val m = Regex("\\.(rar|zip|7z)$", RegexOption.IGNORE_CASE).find(f.path) ?: continue
        val ext = "." + m.groupValues[1].lowercase()
        counts[ext] = (counts[ext] ?: 0) + 1
    }
    // Stable sort, like the TypeScript: equal counts keep the order the extensions were first seen.
    val top = counts.entries.sortedByDescending { it.value }.firstOrNull() ?: return null
    return DebridDetailCopy.archives(top.value, top.key)
}
