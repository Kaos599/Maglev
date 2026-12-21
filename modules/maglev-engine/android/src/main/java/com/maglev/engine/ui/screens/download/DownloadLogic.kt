package com.maglev.engine.ui.screens.download

import com.maglev.engine.service.SpeedText
import com.maglev.engine.ui.data.ActiveBlock
import com.maglev.engine.ui.data.DownloadRow
import java.text.DateFormat
import java.util.Date
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * The pure decisions of the download page, a direct port of utils/downloadCopy.ts,
 * utils/blocks/reasons.ts, components/transfers/relink.ts, utils/speedLimits.ts and the
 * formatting helpers they read (constants/format.ts, utils/rates.ts, utils/stats/format.ts).
 *
 * Nothing here draws. DownloadScreen.kt only lays these results out, and DownloadLogicTest
 * runs each rule under JUnit; scripts/test-compose-download.js checks the copy against the
 * TypeScript source, which stays the source of truth.
 */

// ---------------------------------------------------------------------------------------------
// The status line
// ---------------------------------------------------------------------------------------------

internal enum class DownloadTone { Muted, Accent, Danger, Download }

internal enum class DownloadSlot { Speed, Size, Amount }

/** One status line, same fields as `DownloadStatus` in downloadCopy.ts. */
internal data class DownloadStatus(
    /** Whole status for screen readers, with the amount the card may not show. */
    val text: String,
    /** Left phrase: time left, "Downloading", a pause reason, an error. */
    val lead: String,
    /** Percent after the phrase ("34%"), absent when done or unknown. */
    val pct: String? = null,
    /** Right side: speed while data flows, else the amount, else the size, else "—". */
    val value: String? = null,
    /** While data flows: the amount, drawn before the speed. */
    val amount: String? = null,
    val slot: DownloadSlot? = null,
    val tone: DownloadTone,
)

private fun mk(
    lead: String,
    tone: DownloadTone,
    pct: Int?,
    value: String? = null,
    slot: DownloadSlot? = null,
    extra: String? = null,
    amount: String? = null,
    spokenAmount: String? = null,
): DownloadStatus {
    val left = if (pct == null) lead else "$lead · $pct%"
    val head = listOfNotNull(left, if (amount != null) spokenAmount ?: amount else null, value).joinToString(" · ")
    return DownloadStatus(text = if (extra != null) "$head. $extra" else head, lead = lead, pct = pct?.let { "$it%" }, value = value, amount = amount, slot = slot, tone = tone)
}

/** `formatBytes` in constants/format.ts: 1024s, one decimal below 100, whole from 100 up. */
internal fun formatBytes(bytes: Long): String {
    if (bytes < 1) return "0 B"
    val units = arrayOf("B", "KB", "MB", "GB", "TB")
    var i = min(max(floor(ln(bytes.toDouble()) / ln(1024.0)).toInt(), 0), units.size - 1)
    var value = bytes / 1024.0.pow(i)
    if (value >= 1023.5 && i < units.size - 1) {
        i += 1
        value /= 1024
    }
    val digits = if (i == 0 || value >= 99.95) 0 else 1
    return String.format(java.util.Locale.US, "%.${digits}f", value) + " ${units[i]}"
}

/** `formatSpeed` in constants/format.ts, the same words as the notification ([SpeedText]). */
internal fun formatSpeed(bps: Long): String = SpeedText.format(bps)

/** The compact amount, "134/587 MB" when both sides share a unit, "820 MB/2.1 GB" when they differ. */
internal fun formatCompactAmount(done: Long, total: Long, approx: String = ""): String {
    val d = formatBytes(done)
    val t = formatBytes(total)
    val dNum = d.substringBefore(' ')
    val dUnit = d.substringAfter(' ', "")
    val tUnit = t.substringAfter(' ', "")
    val num = dNum.replace(Regex("\\.0$"), "")
    return if (dUnit == tUnit) "$num/$approx$t" else "$num $dUnit/$approx$t"
}

/** `formatEta` in constants/format.ts (the stats grid's clock): "42s", "3m 5s", "2h 10m". */
internal fun formatEta(seconds: Long): String {
    if (seconds <= 0) return "—"
    if (seconds < 60) return "${seconds}s"
    val m = seconds / 60
    val s = seconds % 60
    if (m < 60) return "${m}m ${s}s"
    return "${m / 60}h ${m % 60}m"
}

/**
 * `formatEta` in utils/rates.ts: the coarse time-left label ("<1 min", "3 min", "1 h 5 min",
 * "over a day"). The hysteresis (keeping the previous label within 10%) is the caller's memory;
 * this is the plain decision for one value.
 */
internal fun etaLabel(secs: Long): String {
    if (secs < 0) return "—"
    return when {
        secs < 60 -> "<1 min"
        secs < 59.5 * 60 -> "${max(1, (secs / 60.0).roundToInt())} min"
        secs < 86_400 -> {
            val total = min(24 * 60 - 5, (secs / 300.0).roundToInt() * 5)
            val h = total / 60
            val m = total % 60
            if (m == 0) "$h h" else "$h h $m min"
        }
        else -> "over a day"
    }
}

/** `fmtTook` in utils/stats/format.ts: "42 s", "2 min 41 s", "1 h 5 min". */
internal fun fmtTook(secs: Long): String {
    val s = max(0, secs)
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

/** `doneLead`: "Done in 2 min 41 s" when the engine timed it, else "Done". */
internal fun doneLead(activeSecs: Long, finishedAt: Long): String =
    if (finishedAt > 0) "Done in ${if (activeSecs > 0) fmtTook(activeSecs) else "under 1 s"}" else "Done"

/** `formatLimit` in utils/speedLimits.ts: "512 KB/s", "5 MB/s", "Unlimited" for 0. */
internal fun formatLimit(bytesPerSec: Long): String {
    if (bytesPerSec <= 0) return "Unlimited"
    val mb = bytesPerSec.toDouble() / BYTES_PER_MB
    return if (mb >= 1) "${trimNumber(mb)} MB/s" else "${(bytesPerSec / 1024.0).roundToLong()} KB/s"
}

/** `formatLimitMb`: the slider's MB/s value in the same words, "No limit" at Infinity. */
internal fun formatLimitMb(mb: Double): String = if (mb.isInfinite()) "No limit" else formatLimit(mbToBps(mb))

/** `formatMb`: a slider value as Settings shows it. */
internal fun formatMb(mb: Double): String = formatLimitMb(mb)

/** Two decimals at most, trailing zeros dropped ("7.5", "5", "2.55"). */
private fun trimNumber(value: Double): String {
    val s = String.format(java.util.Locale.US, "%.2f", value)
    return s.trimEnd('0').trimEnd('.')
}

/** Bytes in one MB as speed limits count it (1024 × 1024). */
internal const val BYTES_PER_MB: Long = 1_048_576

/** `parseMb`: typed MB/s in [0.1, 1000], or null. A comma works as the decimal mark. */
internal fun parseMb(raw: String): Double? {
    val t = raw.trim().replace(',', '.')
    if (!Regex("^(\\d+\\.?\\d*|\\.\\d+)$").matches(t)) return null
    val n = t.toDoubleOrNull() ?: return null
    return if (n.isFinite() && n >= 0.1 && n <= 1000) n else null
}

internal fun bpsToMb(bps: Long): Double = if (bps > 0) bps / BYTES_PER_MB.toDouble() else Double.POSITIVE_INFINITY

internal fun mbToBps(mb: Double): Long = if (mb.isInfinite() || !(mb > 0)) 0 else (mb * BYTES_PER_MB).roundToLong()

/** `friendlyPath` in SettingsParts.tsx: the path without Android's storage prefix. */
internal fun friendlyPath(path: String): String =
    path.replace(Regex("^/storage/emulated/0/?"), "").replace(Regex("^/sdcard/?"), "").ifEmpty { path }

/** `rootFolderLeaf`: the last non-empty segment, "Maglev" when there is none. */
internal fun rootFolderLeaf(rootDisplay: String): String =
    rootDisplay.split('/', '\\').filter { it.isNotEmpty() }.lastOrNull() ?: "Maglev"

/** `fullWhen`: the phone's date and time, empty for an unknown (0 or less) time. */
internal fun fullWhen(unixSecs: Long): String {
    if (unixSecs <= 0) return ""
    return DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(unixSecs * 1000))
}

// ---------------------------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------------------------

/** `MUX_DONE`: the engine's mark for "the file is in place" (thousandths). */
private const val MUX_DONE = 1000

/** `isMakingMp3`: a sound conversion with a percent still to report, or before the engine takes it. */
internal fun isMakingMp3(d: DownloadRow): Boolean =
    d.state == "verifying" && d.audioFormat != null && d.audioFormat != "m4a" && !((d.muxProgress ?: -1) >= MUX_DONE)

/** The lead of a converting row: the Opus rewrap is not an MP3 and must not say so. */
internal fun makingLead(d: DownloadRow): String = if (d.audioFormat == "opus") "Making the Opus file…" else "Making MP3…"

/** `audioConvertFraction`: thousandths as a fraction, null when there is no real number yet. */
internal fun audioConvertFraction(d: DownloadRow): Double? {
    if (!isMakingMp3(d)) return null
    val p = d.muxProgress ?: return null
    return if (p in 0 until MUX_DONE) p / 1000.0 else null
}

/** `isSizeUnknown`: not finished and no positive size. */
internal fun isSizeUnknown(d: DownloadRow): Boolean = d.state != "finished" && (d.size == null || d.size <= 0)

/** `downloadProgress`: 0 to 1, 0 for an unknown size, 1 when finished. */
internal fun downloadProgress(d: DownloadRow): Double {
    if (d.state == "finished") return 1.0
    audioConvertFraction(d)?.let { return it }
    val size = d.size ?: return 0.0
    if (size <= 0) return 0.0
    return min(1.0, max(0.0, d.downloaded.toDouble() / size))
}

/** Bar mode: indeterminate while resolving, finishing, or downloading a file of unknown size. */
internal fun isIndeterminate(d: DownloadRow): Boolean {
    if (audioConvertFraction(d) != null) return false
    return d.state == "resolving" || d.state == "verifying" || (d.state == "downloading" && isSizeUnknown(d))
}

/** Screen-reader progress: a percentage when the size is known, bytes received when it is not. */
internal fun downloadProgressLabel(d: DownloadRow): String {
    if (d.state == "finished") {
        val known = if ((d.size ?: 0) > 0) d.size!! else d.downloaded
        return if (known > 0) "done, ${formatBytes(known)}" else "done"
    }
    if (audioConvertFraction(d) == null && isSizeUnknown(d)) {
        return if (d.downloaded > 0) "${formatBytes(d.downloaded)} so far" else "size unknown"
    }
    return "${(downloadProgress(d) * 100).roundToInt()} percent"
}

/** The percent the card shows: "42%", 100% only when finished. "—" when the size is unknown. */
internal fun percentText(d: DownloadRow): String {
    if (isSizeUnknown(d)) return "—"
    val rounded = (downloadProgress(d) * 100).roundToInt()
    return if (d.state == "finished") "$rounded%" else "${min(99, rounded)}%"
}

/** The bar's colour, the same rule as the card's (`barTone` in app/download/[id].tsx`). */
internal fun barTone(d: DownloadRow): BarTone = when (d.state) {
    "finished" -> when {
        d.copyFailed || d.fileMissing -> BarTone.Error
        d.copyPending -> BarTone.Download
        else -> BarTone.Seed
    }
    "paused" -> BarTone.Paused
    "error", "needs_link" -> BarTone.Error
    else -> BarTone.Download
}

/** The kit's ProgressTone, mirrored so this file stays pure (the screen maps it). */
internal enum class BarTone { Download, Seed, Paused, Error }

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

internal enum class ErrorKind {
    FileChanged,
    ChangedWhileDownloading,
    NotAFile,
    Checksum,
    Permission,
    FolderGone,
    TooBig,
    LocalBlocked,
    LanAddress,
    PolicyBlocked,
    HttpGone,
    AuthRequired,
    LinkRefused,
    Stalled,
    Network,
    ShareNoFile,
    Other,
}

/** True for a 4xx that a second try will not change (not "request timeout" or "too many requests"). */
internal fun isFinal4xx(status: Int?): Boolean {
    val st = status ?: 0
    return st >= 400 && st < 500 && st != 408 && st != 429
}

/** Sorts an engine error code into what the page does about it. Unknown codes land in Other. */
internal fun errorKind(code: String?, httpStatus: Int?): ErrorKind = when (code) {
    "FILE_CHANGED" -> ErrorKind.FileChanged
    "CHANGED_WHILE_DOWNLOADING" -> ErrorKind.ChangedWhileDownloading
    "NOT_A_FILE" -> ErrorKind.NotAFile
    "CHECKSUM_MISMATCH" -> ErrorKind.Checksum
    "PERMISSION" -> ErrorKind.Permission
    "HTTP_STATUS" -> if (isFinal4xx(httpStatus)) ErrorKind.HttpGone else ErrorKind.Network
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

private fun errorLine(d: DownloadRow): String = when (errorKind(d.errorCode, d.httpStatus)) {
    ErrorKind.FileChanged -> DownloadCopy.fileChanged
    ErrorKind.ChangedWhileDownloading -> DownloadCopy.changedWhileDownloading
    ErrorKind.NotAFile -> DownloadCopy.notAFile
    ErrorKind.Checksum -> DownloadCopy.checksum
    ErrorKind.Permission -> DownloadCopy.permissionText
    ErrorKind.FolderGone -> DownloadCopy.folderGoneText
    ErrorKind.TooBig -> DownloadCopy.tooBigText
    ErrorKind.LocalBlocked -> DownloadCopy.localBlockedText
    ErrorKind.LanAddress -> DownloadCopy.lanAddressText
    ErrorKind.PolicyBlocked -> DownloadCopy.policyBlockedText
    ErrorKind.AuthRequired -> DownloadCopy.authRequired
    ErrorKind.LinkRefused -> DownloadCopy.linkRefusedText
    ErrorKind.Stalled -> DownloadCopy.stalledError
    else -> d.errorMessage?.takeIf { it.isNotEmpty() } ?: DownloadCopy.somethingWrong
}

// ---------------------------------------------------------------------------------------------
// The reason table (utils/blocks/reasons.ts)
// ---------------------------------------------------------------------------------------------

/** One rule's words: `Reason` in reasons.ts. */
internal data class Reason(
    val key: String,
    /** The card line. */
    val short: String,
    /** Banner and detail heading. */
    val title: String,
    /** Banner and detail sentence. */
    val body: String,
    /** The setting that changes this rule, or null when nothing in Settings does. */
    val settingLabel: String? = null,
    val settingRoute: String? = null,
    /** Whether "Resume anyway" is allowed. */
    val override: Boolean = false,
)

private fun fixed(key: String, short: String, title: String, body: String, settingLabel: String? = null, settingRoute: String? = null, override: Boolean = false) =
    Reason(key, short, title, body, settingLabel, settingRoute, override)

private fun clock(epochMs: Long): String {
    val c = java.util.Calendar.getInstance()
    c.timeInMillis = epochMs
    return String.format(java.util.Locale.US, "%02d:%02d", c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE))
}

/** The reason for a `pausedBy` value, an active-block tag or "queued". Null for anything else. */
internal fun reasonFor(key: String?, blocks: List<ActiveBlock> = emptyList(), queueLimit: Int? = null, nowMs: Long = System.currentTimeMillis()): Reason? {
    if (key.isNullOrEmpty()) return null
    val block = blocks.firstOrNull { it.tag == key }
    return when (key) {
        "wifi_only" -> fixed(key, "Waiting for Wi-Fi", "Waiting for Wi-Fi", "Wi-Fi only is on, and this connection is metered.", "Wi-Fi only", "/settings/network", true)
        "battery" -> {
            val th = block?.thresholdPct
            val lv = block?.levelPct
            val title = if (th != null) "Battery below $th%" else "Battery is low"
            val at = if (lv != null) " It's at $lv%." else ""
            val body =
                if (th != null) "Transfers pause when the battery is under $th% and not charging.$at"
                else "Transfers pause when the battery is low and not charging."
            fixed(key, title, title, body, "Battery cut-off", "/settings/power", true)
        }
        "charging_only" -> fixed(key, "Waiting for the charger", "Waiting for the charger", "Charging only is on.", "Charging only", "/settings/power", true)
        "network_unvalidated" -> fixed(key, "Waiting for internet", "Waiting for internet", "This network can't reach the internet. If it has a sign-in page, open it.")
        "vpn_required" -> fixed(key, "Waiting for VPN", "Waiting for VPN", "VPN only is on, and no VPN is connected.", "VPN only", "/settings/network")
        "offline" -> fixed(key, "No internet connection", "No internet connection", "Transfers go on when the connection is back.")
        "schedule" -> {
            val at = block?.resumesAtMs?.takeIf { it > nowMs }
            fixed(
                key,
                "Paused by your schedule",
                "Paused by your schedule",
                if (at != null) "Resumes at ${clock(at)}." else "Your schedule doesn't allow transfers now.",
                "Schedule",
                "/settings/scheduling",
                true,
            )
        }
        "storage_full" -> fixed(key, "Storage full", "Storage almost full", "Maglev keeps some space free on your phone. Free up space to continue.", "Storage", "/settings/storage")
        "seed_metered" -> fixed(key, "Sharing waits for Wi-Fi", "Sharing waits for Wi-Fi", "Seeding on mobile data is off.", "Seeding on mobile data", "/settings/network")
        "fgs_timeout" -> fixed(key, "Stopped in the background", "Stopped in the background", "Android stopped Maglev after running a long time in the background. Tap Resume.")
        "queued" -> {
            val n = queueLimit
            val has = n != null && n > 0
            fixed(
                key,
                if (has) "Queued · $n at a time" else DownloadCopy.queued,
                "Queued",
                if (has) "$n downloads run at a time. This one starts when one finishes." else "Only some downloads run at a time. This one starts when one finishes.",
                "Active downloads",
                "/settings/speed",
            )
        }
        "user" -> fixed(key, "Paused", "Paused", "You paused this.")
        "seed_limit" -> fixed(key, "Done", "Done", "It finished sharing, as you set it to.")
        "seed_limit_more" -> fixed(key, "Paused", "Paused", "You added files after it finished. Downloads the new files when there is room.")
        "files_missing" -> fixed(key, "Needs your choice", "Needs your choice", "Some files were deleted outside Maglev.")
        "files_foreign" -> fixed(key, "Needs your choice", "Needs your choice", "Files from an earlier install of Maglev are in this folder, and Android doesn't let this install change them.")
        "files_mismatch" -> fixed(key, "Needs your choice", "Needs your choice", "Some files that were already here don't match this download.")
        "files_changed" -> fixed(key, "Files changed", "Files changed", "The files on your phone changed since Maglev last checked.")
        "storage_unavailable" -> fixed(key, "SD card removed", "Storage not available", "The folder isn't available. Is the SD card in?", "Storage", "/settings/storage")
        "no_peers" -> fixed(key, "No one sharing", "No one sharing", "No one has shared this for a while.", "Stop waiting for peers", "/settings/speed")
        else -> null
    }
}

/** `displayHold`: a Wi-Fi hold with no network at all is an offline wait, only the words change. */
internal fun displayHold(pausedBy: String?, blocks: List<ActiveBlock>): String? {
    if (pausedBy != "wifi_only") return pausedBy
    return if (blocks.any { it.tag == "offline" } && blocks.none { it.tag == "wifi_only" }) "offline" else pausedBy
}

/** Whether a Wi-Fi-only hold may be overridden with "Download now on mobile data". */
internal fun wifiOverrideAllowed(blocks: List<ActiveBlock>?): Boolean =
    !(blocks ?: emptyList()).any { it.tag != "wifi_only" && it.tag != "seed_metered" }

/** The one thing a card or page asks about an item to explain a hold. */
internal data class HeldItem(
    val finished: Boolean,
    val paused: Boolean,
    val queued: Boolean,
    val downloading: Boolean,
    val pausedBy: String? = null,
)

private val NOT_A_RULE = setOf("user", "seed_limit", "files_missing", "files_foreign", "files_mismatch", "files_changed", "storage_unavailable", "no_peers")

private val BANNER_ORDER = listOf("storage_full", "offline", "network_unvalidated", "vpn_required", "wifi_only", "charging_only", "battery", "schedule", "seed_metered")

private fun rank(tag: String): Int = BANNER_ORDER.indexOf(tag).let { if (it < 0) BANNER_ORDER.size else it }

/** Every reason that holds this item, for the "Why it's paused" block. */
internal fun reasonsForItem(item: HeldItem, blocks: List<ActiveBlock>, queueLimit: Int?, nowMs: Long = System.currentTimeMillis()): List<Reason> {
    if (item.finished) return emptyList()
    val out = mutableListOf<Reason>()
    fun add(key: String) {
        if (out.any { it.key == key }) return
        reasonFor(key, blocks, queueLimit, nowMs)?.let { out.add(it) }
    }
    val own = item.pausedBy
    val ruleHeld = item.paused && !own.isNullOrEmpty() && own !in NOT_A_RULE
    val offlineRunning = item.downloading && blocks.any { it.tag == "offline" }
    if (ruleHeld || offlineRunning) {
        for (b in blocks.sortedBy { rank(it.tag) }) if (b.tag != "seed_metered") add(b.tag)
        if (ruleHeld && own != "seed_metered") add(displayHold(own, blocks)!!)
        out.sortBy { rank(it.key) }
    }
    if (item.queued) add("queued")
    return out
}

/** How many downloads run at once; 0 in settings means no limit, so the engine default 3 applies. */
internal fun queueLimitOf(maxActiveDownloads: Int?): Int =
    if (maxActiveDownloads != null && maxActiveDownloads > 0) maxActiveDownloads else 3

// ---------------------------------------------------------------------------------------------
// The link's situation and the status line
// ---------------------------------------------------------------------------------------------

internal enum class LinkSituation { Flowing, Connecting, Waiting, Quiet }

/** Waiting: the engine's `stalled` flag, or some downloaded and no data for [quietMs]. */
internal fun linkSituation(d: DownloadRow, speedHold: Boolean = false, quietMs: Long = 0): LinkSituation? {
    if (d.state != "downloading") return null
    if (d.stalled) return LinkSituation.Waiting
    if (d.downBps > 0 || speedHold) return LinkSituation.Flowing
    if (d.downloaded <= 0) return LinkSituation.Connecting
    return if (quietMs >= QUIET_MS) LinkSituation.Waiting else LinkSituation.Quiet
}

/** A run of 0 speed this long, while downloading, means waiting, not working. */
internal const val QUIET_MS: Long = 5_000

private fun isOffline(blocks: List<ActiveBlock>): Boolean = blocks.any { it.tag == "offline" }

/** Whole percent, or null when the size is unknown. */
private fun wholePercent(d: DownloadRow): Int? {
    if ((d.size ?: 0) <= 0) return null
    return min(99, (downloadProgress(d) * 100).roundToInt())
}

/** Percent once something has arrived and the size is known. */
private fun startedPct(d: DownloadRow): Int? = if (d.downloaded > 0) wholePercent(d) else null

private data class Amount(val value: String, val slot: DownloadSlot, val full: String? = null)

private fun amountOrSize(d: DownloadRow, short: Boolean = false): Amount {
    val size = d.size ?: 0
    if (size > 0) {
        val approx = if (d.stream != null) "~" else ""
        val sizeText = "$approx${formatBytes(size)}"
        if (d.downloaded <= 0) return Amount(sizeText, DownloadSlot.Size)
        val full = "${formatBytes(d.downloaded)} of $sizeText"
        return if (short) Amount(formatBytes(d.downloaded), DownloadSlot.Amount, full) else Amount(full, DownloadSlot.Amount)
    }
    return if (d.downloaded > 0) Amount(formatBytes(d.downloaded), DownloadSlot.Amount) else Amount("—", DownloadSlot.Size)
}

/** The status under the bar and in the badge. `etaWords` is the stable label from [etaLabel]. */
internal fun downloadStatus(
    d: DownloadRow,
    blocks: List<ActiveBlock> = emptyList(),
    queueLimit: Int? = null,
    etaWords: String? = null,
    speedHold: Boolean = false,
    quietMs: Long = 0,
    rootName: String = "Maglev",
    debridService: String? = null,
    debridStoppedTitle: String? = null,
): DownloadStatus {
    val right = amountOrSize(d)
    fun held(lead: String, tone: DownloadTone, note: String? = null): DownloadStatus {
        val extra = listOfNotNull(right.full, note).joinToString(". ").ifEmpty { null }
        return mk(lead, tone, startedPct(d), right.value, right.slot, extra)
    }
    return when (d.state) {
        "resolving" -> mk(DownloadCopy.gettingInfo, DownloadTone.Muted, null, "—", DownloadSlot.Size)
        "queued" -> held(reasonFor("queued", blocks, queueLimit)?.short ?: DownloadCopy.queued, DownloadTone.Muted)
        "downloading" -> {
            val situation = linkSituation(d, speedHold, quietMs)
            if (situation != LinkSituation.Flowing && isOffline(blocks)) return held(reasonFor("offline")?.short ?: DownloadCopy.stalled, DownloadTone.Muted)
            if (situation == LinkSituation.Waiting) return held(DownloadCopy.stalled, DownloadTone.Muted)
            if (situation == LinkSituation.Connecting) return mk(DownloadCopy.connecting, DownloadTone.Muted, null, right.value, right.slot, right.full)
            val flowing = situation == LinkSituation.Flowing
            val eta = etaWords ?: etaLabel(d.etaSeconds)
            val hasEta = !isSizeUnknown(d) && d.etaSeconds >= 0 && eta != "—"
            val lead = if (hasEta) "$eta left" else DownloadCopy.downloading
            val pct = if (hasEta || flowing) wholePercent(d) else startedPct(d)
            if (flowing) {
                val speed = if (d.downBps > 0) formatSpeed(d.downBps) else "—"
                val amt = amountOrSize(d, short = true)
                val full = amountOrSize(d)
                val hasAmount = amt.slot == DownloadSlot.Amount
                return mk(lead, DownloadTone.Download, pct, speed, DownloadSlot.Speed, null, if (hasAmount) amt.value else null, if (hasAmount) full.value else null)
            }
            return mk(lead, DownloadTone.Download, pct, right.value, right.slot, right.full)
        }
        "paused" -> {
            if (d.existing != null) return held(DownloadCopy.alreadyHere, DownloadTone.Muted)
            if (d.pausedBy == "storage_full") return held(reasonFor("storage_full")?.short ?: DownloadCopy.paused, DownloadTone.Danger)
            if (d.pausedBy == "storage_unavailable") return held(DownloadCopy.folderGoneCard, DownloadTone.Danger, DownloadCopy.folderGoneText)
            if (d.notStarted && (d.pausedBy == null || d.pausedBy == "user")) return held(reasonFor("queued")?.short ?: DownloadCopy.queued, DownloadTone.Muted)
            return held(reasonFor(displayHold(d.pausedBy, blocks), blocks, queueLimit)?.short ?: DownloadCopy.paused, DownloadTone.Muted)
        }
        "verifying" -> {
            val size = if ((d.size ?: 0) > 0) formatBytes(d.size!!) else "—"
            if (isMakingMp3(d)) {
                val converting = audioConvertFraction(d)
                return mk(makingLead(d), DownloadTone.Muted, if (converting == null) null else floor((converting * 1000).roundToInt() / 10.0).toInt(), size, DownloadSlot.Size)
            }
            mk(DownloadCopy.finishing, DownloadTone.Muted, null, size, DownloadSlot.Size)
        }
        "finished" -> when {
            d.copyFailed -> mk(DownloadCopy.copyFailedLead, DownloadTone.Danger, null, d.size?.let { formatBytes(it) }, if (d.size != null) DownloadSlot.Size else null, DownloadCopy.copyFailedText)
            d.copyPending -> mk(DownloadCopy.finishing, DownloadTone.Muted, null, d.size?.let { formatBytes(it) }, if (d.size != null) DownloadSlot.Size else null)
            d.fileMissing -> mk(DownloadCopy.fileMissingLead, DownloadTone.Danger, null, d.size?.let { formatBytes(it) }, if (d.size != null) DownloadSlot.Size else null, DownloadCopy.fileMissingText)
            d.sortFallback -> {
                val lead = DownloadCopy.sortFallbackTitle(rootName)
                if (d.size != null) mk(lead, DownloadTone.Accent, null, formatBytes(d.size), DownloadSlot.Size) else mk(lead, DownloadTone.Accent, null)
            }
            else ->
                if (d.size != null) mk(doneLead(d.activeSecs, d.finishedAt), DownloadTone.Accent, null, formatBytes(d.size), DownloadSlot.Size)
                else mk(doneLead(d.activeSecs, d.finishedAt), DownloadTone.Accent, null)
        }
        "needs_link" -> when {
            d.debridJobId != null -> held(debridStoppedTitle ?: freshLinkLead(debridService), if (debridStoppedTitle != null) DownloadTone.Danger else DownloadTone.Muted)
            waitsPaused(d) -> held(DownloadCopy.paused, DownloadTone.Muted)
            offersFreshLink(d) -> held(if (d.errorCode == "LINK_REFUSED") DownloadCopy.videoSitesUpdateLead else DownloadCopy.linkExpiredUpdate, DownloadTone.Danger)
            d.linkNotKept -> held(DownloadCopy.keptLinkLead, DownloadTone.Danger)
            else ->
                held(
                    when (d.errorCode) {
                        "AUTH_REQUIRED" -> DownloadCopy.needsSignIn
                        "LINK_REFUSED" -> DownloadCopy.siteRefused
                        else -> DownloadCopy.linkExpiredPaste
                    },
                    DownloadTone.Danger,
                )
        }
        "error" -> when (errorKind(d.errorCode, d.httpStatus)) {
            ErrorKind.FolderGone -> held(DownloadCopy.folderGoneCard, DownloadTone.Danger, DownloadCopy.folderGoneText)
            ErrorKind.Permission -> held(DownloadCopy.permissionCard, DownloadTone.Danger, DownloadCopy.permissionText)
            else -> held(errorLine(d), DownloadTone.Danger)
        }
        else -> mk(DownloadCopy.gettingInfo, DownloadTone.Muted, null, "—", DownloadSlot.Size)
    }
}

/** `debridRowCopy.freshLink`: "Getting a fresh link from TorBox", or the plain line. */
internal fun freshLinkLead(service: String?): String =
    debridName(service)?.let { "Getting a fresh link from $it" } ?: "Getting a fresh link"

/** `DEBRID_NAMES` in utils/debridCopy.ts. */
internal fun debridName(service: String?): String? = when (service) {
    "torbox" -> "TorBox"
    "alldebrid" -> "AllDebrid"
    "realdebrid" -> "Real-Debrid"
    "offcloud" -> "Offcloud"
    else -> null
}

/** `waitsPaused`: a kept pause, a fresh link on offer, and no failed read for it. */
internal fun waitsPaused(d: DownloadRow, refreshFailed: Boolean = false): Boolean =
    d.state == "needs_link" && d.keepsPause && offersFreshLink(d) && !refreshFailed

/** `offersFreshLink`: a video-site download for whom an update makes sense. */
internal fun offersFreshLink(d: DownloadRow): Boolean = d.fromRead || (d.pageUrl != null && d.pageUrl.isNotEmpty())

/** A longer line the page shows under the status: the same words as `downloadCaption`. */
internal fun downloadCaption(d: DownloadRow, blocks: List<ActiveBlock> = emptyList()): String? = when {
    d.state == "downloading" && d.stalled ->
        if (!isOffline(blocks)) DownloadCopy.stalled
        else reasonFor("offline")?.let { "${it.title}. ${it.body}" } ?: DownloadCopy.stalled
    d.state == "paused" && d.pausedBy == "storage_unavailable" -> DownloadCopy.folderGoneText
    d.state == "finished" && d.copyFailed -> DownloadCopy.copyFailedText
    d.state == "finished" && d.fileMissing -> DownloadCopy.fileMissingText
    d.debridJobId != null && d.state == "needs_link" -> null
    d.state == "needs_link" && d.errorCode == "AUTH_REQUIRED" -> DownloadCopy.authBody
    d.state == "needs_link" && waitsPaused(d) -> null
    d.state == "needs_link" && d.errorCode == "LINK_REFUSED" -> if (offersFreshLink(d)) DownloadCopy.videoSitesUpdateText else DownloadCopy.linkRefusedText
    d.state == "error" -> when (errorKind(d.errorCode, d.httpStatus)) {
        ErrorKind.LanAddress -> "${DownloadCopy.lanAddressText} ${DownloadCopy.lanAddressBody}"
        ErrorKind.NotAFile -> DownloadCopy.notAFileBody
        ErrorKind.Permission, ErrorKind.FolderGone, ErrorKind.TooBig, ErrorKind.LocalBlocked,
        ErrorKind.PolicyBlocked, ErrorKind.AuthRequired, ErrorKind.LinkRefused, ErrorKind.Stalled,
        -> errorLine(d)
        else -> null
    }
    else -> null
}

// ---------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------

internal enum class DownloadActionKind {
    Pause, Resume, ResumeAnyway, Retry, Restart, DownloadAgain, NewLink, PasteAnother, FreshLink,
    AllowDevice, Remove, Open, PickFolder, OpenNetworkSettings, FreeSpace, ChooseExisting,
}

internal data class DownloadAction(
    val kind: DownloadActionKind,
    /** Icon name from the generated Pixelarticons set. */
    val icon: String,
    val label: String,
    /** The settings screen a settings action opens, when it is not the default for its kind. */
    val route: String? = null,
)

private object A {
    val pause = DownloadAction(DownloadActionKind.Pause, "pause", DownloadCopy.pause)
    val resume = DownloadAction(DownloadActionKind.Resume, "play", DownloadCopy.resume)
    val resumeAnyway = DownloadAction(DownloadActionKind.ResumeAnyway, "play", DownloadCopy.resumeAnyway)
    val resumeMobile = DownloadAction(DownloadActionKind.ResumeAnyway, "play", DownloadCopy.resumeMobile)
    val retry = DownloadAction(DownloadActionKind.Retry, "retry", DownloadCopy.retry)
    val restart = DownloadAction(DownloadActionKind.Restart, "retry", DownloadCopy.restart)
    val downloadAgain = DownloadAction(DownloadActionKind.DownloadAgain, "retry", DownloadCopy.downloadAgain)
    val removeFromList = DownloadAction(DownloadActionKind.Remove, "trash", DownloadCopy.removeFromListAction)
    val allowDevice = DownloadAction(DownloadActionKind.AllowDevice, "link", DownloadCopy.allowDevice)
    val open = DownloadAction(DownloadActionKind.Open, "external", DownloadCopy.open)
    val install = DownloadAction(DownloadActionKind.Open, "file-app", DownloadCopy.install)
    val newLink = DownloadAction(DownloadActionKind.NewLink, "link", DownloadCopy.pasteNewLink)
    val pasteAnother = DownloadAction(DownloadActionKind.PasteAnother, "link", DownloadCopy.pasteAnotherLink)
    val freshLink = DownloadAction(DownloadActionKind.FreshLink, "retry", DownloadCopy.update)
    val debridFresh = DownloadAction(DownloadActionKind.FreshLink, "retry", DownloadCopy.freshLink)
    val remove = DownloadAction(DownloadActionKind.Remove, "trash", DownloadCopy.remove)
    val pickFolder = DownloadAction(DownloadActionKind.PickFolder, "folder", DownloadCopy.pickFolderAgain)
    val openSettings = DownloadAction(DownloadActionKind.OpenNetworkSettings, "settings", DownloadCopy.openSettings)
    val freeSpace = DownloadAction(DownloadActionKind.FreeSpace, "trash", DownloadCopy.freeSpace)
    val chooseExisting = DownloadAction(DownloadActionKind.ChooseExisting, "folder", DownloadCopy.chooseExisting)
}

/** A debrid file whose link stopped working: waiting for one, or refused after the job gave up. */
private fun needsFreshDebridLink(d: DownloadRow): Boolean =
    d.state == "needs_link" || (d.state == "error" && errorKind(d.errorCode, d.httpStatus) in setOf(ErrorKind.AuthRequired, ErrorKind.LinkRefused))

/** Every action that makes sense now, the most useful first. */
internal fun downloadActions(d: DownloadRow, blocks: List<ActiveBlock> = emptyList(), queueLimit: Int? = null): List<DownloadAction> {
    if (d.debridJobId != null && needsFreshDebridLink(d)) return listOf(A.debridFresh)
    return when (d.state) {
        "downloading", "queued" -> listOf(A.pause)
        "paused" -> {
            if (d.existing != null) return listOf(A.chooseExisting)
            when {
                d.pausedBy == "storage_unavailable" -> listOf(A.pickFolder)
                d.pausedBy == "storage_full" -> listOf(A.resume, A.freeSpace)
                d.pausedBy == "fgs_timeout" -> listOf(A.resume)
                isGovernancePause(d.pausedBy) -> {
                    val reason = reasonFor(d.pausedBy, blocks, queueLimit)
                    val out = mutableListOf<DownloadAction>()
                    if (reason?.override == true && (d.pausedBy != "wifi_only" || wifiOverrideAllowed(blocks))) {
                        out.add(if (d.pausedBy == "wifi_only") A.resumeMobile else A.resumeAnyway)
                    }
                    if (reason?.settingLabel != null) out.add(DownloadAction(DownloadActionKind.OpenNetworkSettings, "settings", DownloadCopy.changeInSettings, reason.settingRoute))
                    out
                }
                else -> listOf(A.resume)
            }
        }
        "needs_link" -> {
            val links = if (offersFreshLink(d)) mutableListOf(A.freshLink, A.newLink) else mutableListOf(A.newLink)
            val all = if (d.unprovenWhole && d.stream == null) links + A.restart else links
            if (!d.keepsPause) all
            else if (waitsPaused(d)) listOf(A.resume) + all
            else all + A.resume
        }
        "finished" -> {
            if (d.copyPending) emptyList()
            else if (d.fileMissing) listOf(A.downloadAgain, A.removeFromList)
            else listOf(if (isApk(d.name)) A.install else A.open)
        }
        "error" -> when (errorKind(d.errorCode, d.httpStatus)) {
            ErrorKind.FileChanged -> listOf(A.restart)
            ErrorKind.ChangedWhileDownloading -> listOf(A.downloadAgain)
            ErrorKind.HttpGone -> listOf(A.retry)
            ErrorKind.NotAFile, ErrorKind.Checksum, ErrorKind.LocalBlocked -> listOf(A.remove)
            ErrorKind.ShareNoFile -> listOf(A.pasteAnother, A.remove)
            ErrorKind.AuthRequired, ErrorKind.LinkRefused -> listOf(A.newLink)
            ErrorKind.LanAddress -> listOf(A.allowDevice, A.remove)
            ErrorKind.Permission -> listOf(A.pickFolder, A.retry)
            ErrorKind.FolderGone, ErrorKind.TooBig -> listOf(A.pickFolder)
            ErrorKind.PolicyBlocked -> listOf(A.openSettings, A.retry)
            else -> listOf(A.retry)
        }
        else -> emptyList()
    }
}

/** True when the page's link field should ask for a new link. A debrid file never does. */
internal fun needsNewLink(d: DownloadRow): Boolean {
    if (d.debridJobId != null) return false
    return d.state == "needs_link" || (d.state == "error" && errorKind(d.errorCode, d.httpStatus) in setOf(ErrorKind.AuthRequired, ErrorKind.LinkRefused))
}

/** The "Why it stopped" block of a download that needs a new link. */
internal fun linkProblem(d: DownloadRow): Pair<String, String>? {
    if (!needsNewLink(d)) return null
    if (d.linkNotKept) return DownloadCopy.keptLinkTitle to DownloadCopy.keptLinkBody
    return when (d.errorCode) {
        "AUTH_REQUIRED" -> DownloadCopy.needsSignInTitle to DownloadCopy.authBody
        "LINK_REFUSED" -> DownloadCopy.siteRefusedTitle to DownloadCopy.linkRefusedText
        else -> DownloadCopy.linkExpiredTitle to (d.errorMessage?.takeIf { it.isNotEmpty() } ?: DownloadCopy.linkExpiredBody)
    }
}

/** `removeCopy`: what the two-step Remove sheet says. */
internal data class RemoveCopy(val keepLabel: String, val deleteLabel: String, val subtitle: String, val canDelete: Boolean)

internal fun removeCopy(d: DownloadRow): RemoveCopy = when {
    d.state == "finished" && d.fileMissing -> RemoveCopy(DownloadCopy.removeFromList, DownloadCopy.removeFromList, DownloadCopy.alreadyGone, false)
    d.state == "finished" -> RemoveCopy(DownloadCopy.keepFinished, DownloadCopy.deleteFinished, DownloadCopy.finishedSubtitle, true)
    else -> RemoveCopy(DownloadCopy.keepPartial, DownloadCopy.deletePartial, DownloadCopy.partialSubtitle, true)
}

/** `isGovernancePause`: reasons the engine clears by itself, so the card offers no Resume. */
internal fun isGovernancePause(pausedBy: String?): Boolean =
    !pausedBy.isNullOrEmpty() && pausedBy != "user" && pausedBy != "storage_full" && pausedBy != "storage_unavailable"

private fun isApk(name: String): Boolean = name.endsWith(".apk", ignoreCase = true)

/** A debrid file's link is renewed by its job: no pasted link, no Change row. */
internal fun privateLink(d: DownloadRow): Boolean = d.secretLink || d.debridJobId != null

// ---------------------------------------------------------------------------------------------
// Change link (components/transfers/relink.ts)
// ---------------------------------------------------------------------------------------------

private val STORAGE_PAUSES = setOf("storage_full", "storage_unavailable")

/** True when the page offers Change link: a plain file that is downloading or paused. */
internal fun canUpdateLink(d: DownloadRow): Boolean {
    if (d.stream != null) return false
    if (d.state == "downloading") return true
    return d.state == "paused" && d.pausedBy !in STORAGE_PAUSES
}

/** True when "Get a new link from the page" can open the page the download came from. */
internal fun canOpenPageForLink(d: DownloadRow): Boolean {
    val page = d.pageUrl ?: return false
    if (!page.startsWith("http://", ignoreCase = true) && !page.startsWith("https://", ignoreCase = true)) return false
    return d.state == "needs_link" || (d.state == "paused" && canUpdateLink(d))
}

/** How a relink answer reads: updated, ask Keep old / Start over, or an error line. */
internal sealed interface RelinkOutcome {
    data object Updated : RelinkOutcome
    data class Choose(val message: String) : RelinkOutcome
    data class Error(val message: String) : RelinkOutcome
}

/** What the engine's answer to a new link means for a download that was in [state]. */
internal fun relinkOutcome(ok: Boolean, code: String?, state: String): RelinkOutcome {
    if (ok) return RelinkOutcome.Updated
    if (code == "FILE_CHANGED") {
        if (state == "paused") return RelinkOutcome.Choose(withStop(DownloadCopy.differentFile))
        return RelinkOutcome.Error(DownloadCopy.differentFile)
    }
    if (code == "BLOCKED") return RelinkOutcome.Error(DownloadCopy.linkBlocked)
    return RelinkOutcome.Error(DownloadCopy.linkFailed)
}

private fun withStop(s: String): String = if (s.lastOrNull() in listOf('.', '!', '?')) s else "$s."

/** Why Change is off while a Wi-Fi-only or VPN-only rule holds the download, or null. */
internal fun changeHeldReason(d: DownloadRow, blocks: List<ActiveBlock>): String? {
    if (d.state != "paused") return null
    if (d.pausedBy == "wifi_only") return if (displayHold(d.pausedBy, blocks) == "offline") DownloadCopy.heldOffline else DownloadCopy.heldWifi
    if (d.pausedBy == "vpn_required") return DownloadCopy.heldVpn
    return null
}

/** A download this slow, for this long, is worth a "Try another link". */
internal const val SLOW_BPS: Long = 64 * 1024
internal const val SLOW_MS: Long = 30_000

/** Next "slow since" timestamp for one tick: null while not slow, the first tick of the run otherwise. */
internal fun advanceSlow(since: Long?, state: String, downBps: Long, stalled: Boolean, now: Long): Long? {
    val slow = state == "downloading" && (stalled || downBps < SLOW_BPS)
    if (!slow) return null
    return since ?: now
}

// ---------------------------------------------------------------------------------------------
// The link row and the "why" block
// ---------------------------------------------------------------------------------------------

/** The address the Link row shows and Copy copies (the page for a video-site read, else the file's). */
internal fun shownLink(d: DownloadRow, isVideoSite: (String) -> Boolean = { false }): String {
    val page = d.pageUrl?.trim()
    if (!page.isNullOrEmpty() && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(page) && (d.fromRead || isVideoSite(page))) {
        return scrubUrl(page)
    }
    return d.urlDisplay
}

/** Host of an address and nothing after it: never the path, a query or anything more. */
internal fun sourceHost(urlDisplay: String): String {
    val m = Regex("^[a-z][a-z0-9+.-]*://([^/?#\\s]+)", RegexOption.IGNORE_CASE).find(urlDisplay.trim())
    val host = m?.groupValues?.get(1) ?: urlDisplay.trim().split('/', '?', '#').first()
    return host.replace(Regex("^[^@]*@"), "")
}

/** Query parameters with a name like this are removed from a URL (utils/backup/format.ts SECRET_PARAM). */
private val SECRET_PARAM = Regex("^(auth|sig|pid|pass|key)$|(key|token|secret|passw(or)?d|passkey|torrent[-_]?pass|signature)$", RegexOption.IGNORE_CASE)

/** `scrubUrl`: the address with its secret query parameters dropped, never the whole query. */
internal fun scrubUrl(url: String): String {
    val m = Regex("^([a-z][a-z0-9+.-]*://)([^/?#]*)([^?#]*)(\\?[^#]*)?(#.*)?$", RegexOption.IGNORE_CASE).find(url.trim()) ?: return url
    val scheme = m.groupValues[1]
    val hostRaw = m.groupValues[2]
    val host = if (hostRaw.contains('@')) hostRaw.substringAfterLast('@') else hostRaw
    val path = m.groupValues[3]
    val rawQuery = m.groupValues[4]
    val hash = m.groupValues[5]
    val query =
        if (rawQuery.isEmpty()) ""
        else {
            val kept = rawQuery.substring(1).split('&').filter { pair -> pair.isNotEmpty() && !SECRET_PARAM.containsMatchIn(pair.substringBefore('=')) }
            if (kept.isEmpty()) "" else "?" + kept.joinToString("&")
        }
    return "$scheme$host$path$query$hash"
}

internal data class WhyStat(val label: String, val value: String)

internal data class WhyModel(
    val kind: String,
    val title: String,
    val sentence: String,
    val note: String? = null,
    val stats: List<WhyStat> = emptyList(),
    val askTrackers: Boolean = false,
)

/** "12 s", "4 min", "1 h 5 min": a span in plain words. */
internal fun formatSpan(ms: Long): String {
    val s = max(0, ms / 1000)
    if (s < 60) return "$s s"
    val m = s / 60
    if (m < 60) return "$m min"
    val rest = m % 60
    return if (rest > 0) "${m / 60} h $rest min" else "${m / 60} h"
}

/** "m:ss". */
internal fun formatClock(ms: Long): String {
    val s = max(0, ms / 1000)
    return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
}

/** The link page's block. No button. */
internal fun linkWhy(situation: String, host: String, resumable: Boolean, quietMs: Long, lastDataAgoMs: Long?): WhyModel {
    if (situation == "connecting") {
        return WhyModel(
            kind = "connecting",
            title = DownloadCopy.whyConnecting,
            sentence = DownloadCopy.linkConnecting(host),
            stats = listOf(WhyStat(DownloadCopy.labelServer, host), WhyStat(DownloadCopy.labelTrying, formatClock(quietMs))),
        )
    }
    return WhyModel(
        kind = "waiting",
        title = DownloadCopy.whyStopped,
        sentence = DownloadCopy.linkWaiting(host),
        note = if (resumable) null else DownloadCopy.cantResume,
        stats = listOf(WhyStat(DownloadCopy.labelServer, host), WhyStat(DownloadCopy.labelLastData, lastDataAgoMs?.let { DownloadCopy.spanAgo(formatSpan(it)) } ?: "—")),
    )
}

// ---------------------------------------------------------------------------------------------
// The flow clock (components/transfers/flowClock.ts): one record per transfer, time passed in
// ---------------------------------------------------------------------------------------------

internal data class FlowRecord(val lastFlowAt: Long? = null, val quietSince: Long? = null, val seenAt: Long? = null)

/** A record not fed for this long says nothing about how long data has been missing. */
internal const val STALE_MS: Long = 30_000

/** Next record for one tick of telemetry. */
internal fun advanceFlow(prev: FlowRecord?, downloading: Boolean, speedBytes: Long, now: Long): FlowRecord {
    val p = prev ?: FlowRecord()
    val flowing = downloading && speedBytes > 0
    if (flowing) return FlowRecord(now, null, now)
    if (!downloading) return FlowRecord(p.lastFlowAt, null, now)
    val stale = p.seenAt != null && now - p.seenAt!! > STALE_MS
    val quietSince = if (p.quietSince == null || stale) now else p.quietSince
    return FlowRecord(p.lastFlowAt, quietSince, now)
}

/** How long the current run of 0 speed has lasted (ms). 0 when data flows or the state is not downloading. */
internal fun quietMs(rec: FlowRecord?, now: Long): Long {
    val since = rec?.quietSince ?: return 0
    return max(0, now - since)
}

/** True while data flowed less than [QUIET_MS] ago: the speed slot keeps its place. */
internal fun flowHold(rec: FlowRecord?, now: Long): Boolean {
    val last = rec?.lastFlowAt ?: return false
    return now - last < QUIET_MS
}

/** Ms since data last arrived, or null when none was seen this session. */
internal fun lastDataAgoMs(rec: FlowRecord?, now: Long): Long? {
    val last = rec?.lastFlowAt ?: return null
    return max(0, now - last)
}

/** The ETA hysteresis: keep the previous label while the new value stays in its band and within 10%. */
internal fun stableEtaLabel(secs: Long, previous: String?): String {
    if (secs < 0) return "—"
    val next = etaLabel(secs)
    if (previous == null || previous == next) return next
    val prevSecs = etaSecondsOf(previous)
    if (!prevSecs.isFinite()) return next
    if (bandOf(prevSecs) != bandOf(secs.toDouble())) return next
    return if (abs(secs - prevSecs) <= prevSecs * 0.1) previous else next
}

private fun bandOf(secs: Double): Int = when {
    secs < 60 -> 0
    secs < 59.5 * 60 -> 1
    secs < 86_400 -> 2
    else -> 3
}

/** What a shown ETA label stands for, in seconds (rates.ts etaLabelSecs). */
internal fun etaSecondsOf(label: String): Double = when {
    label == "<1 min" -> 30.0
    label == "over a day" -> 86_400.0
    Regex("^(\\d+) h(?: (\\d+) min)?$").matches(label) -> {
        val m = Regex("^(\\d+) h(?: (\\d+) min)?$").find(label)!!
        m.groupValues[1].toDouble() * 3600 + (m.groupValues[2].toDoubleOrNull() ?: 0.0) * 60
    }
    Regex("^(\\d+) min$").matches(label) -> Regex("^(\\d+) min$").find(label)!!.groupValues[1].toDouble() * 60
    else -> Double.NaN
}
