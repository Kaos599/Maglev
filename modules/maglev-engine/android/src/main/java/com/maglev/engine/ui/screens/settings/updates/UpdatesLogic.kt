package com.maglev.engine.ui.screens.settings.updates

import com.maglev.engine.ui.data.AdState
import com.maglev.engine.ui.data.CheckNote
import com.maglev.engine.ui.data.ListPrefs
import com.maglev.engine.ui.data.ListsUiState
import com.maglev.engine.ui.data.ManagedCheck
import com.maglev.engine.ui.data.SourcesState
import com.maglev.engine.ui.data.UpdateFailure
import com.maglev.engine.ui.data.UpdateInfo
import com.maglev.engine.ui.data.UpdateState
import com.maglev.engine.ui.data.dropsFind
import com.maglev.engine.ui.data.updateInfoOf
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.min
import kotlin.math.roundToLong

/**
 * The pure decisions of Settings › Updates, kept out of the composable so JUnit can check them.
 * Each rule is a 1:1 port of its React Native source: app/settings/updates.tsx,
 * components/settings/updates/useHasUpdate.ts, utils/update/check.ts, utils/update/rules.ts,
 * utils/feeds.ts (relativeTime) and constants/format.ts (formatBytes).
 */

// ---------------------------------------------------------------------------------------------
// The app card
// ---------------------------------------------------------------------------------------------

/** The find the card can show: null when a failure dropped it (useHasUpdate). */
internal fun shownInfo(update: UpdateState): UpdateInfo? {
    val dropped =
        when (update) {
            is UpdateState.DownloadFailed -> dropsFind(update.code)
            is UpdateState.InstallFailed -> dropsFind(update.code)
            else -> false
        }
    return if (dropped) null else updateInfoOf(update)
}

/** Whether a newer version is waiting, and which one (useHasUpdate). */
internal fun hasUpdate(update: UpdateState, managed: ManagedCheck): Boolean =
    (shownInfo(update) != null && update.kind != "done") || managed is ManagedCheck.Newer

internal fun updateVersion(update: UpdateState, managed: ManagedCheck): String? =
    shownInfo(update)?.version ?: (managed as? ManagedCheck.Newer)?.info?.version

/** The value on the check row, or null for nothing said. */
internal fun checkValue(update: UpdateState, managed: ManagedCheck, note: CheckNote, failure: UpdateFailure?): String? =
    when {
        update.kind == "checking" || managed == ManagedCheck.Checking -> UpdatesCopy.checkChecking
        update.kind == "upToDate" && note.reason == "unverified" -> UpdatesCopy.checkUnverified
        update.kind == "upToDate" && note.reason == "noKey" -> UpdatesCopy.checkNoKey
        update.kind == "upToDate" || managed == ManagedCheck.UpToDate -> UpdatesCopy.checkUpToDate
        update.kind == "checkFailed" || managed == ManagedCheck.Failed -> checkFailedText(failure)
        else -> null
    }

/** After a failed check: when GitHub said to wait, the time to try again; else the plain failure. */
internal fun checkFailedText(failure: UpdateFailure?): String =
    if (failure != null && failure.code == "RATE_LIMITED") {
        UpdatesCopy.checkBusy(failure.retryAt?.let { clockTime(it) })
    } else {
        UpdatesCopy.checkFailed
    }

/** The newest release needs a newer Android: say which version this phone stays on. */
internal fun androidLine(note: CheckNote, phoneApi: Int?, infoVersion: String?, appVersion: String): String? {
    val newer = note.newerAndroid ?: return null
    val api = phoneApi ?: return null
    return UpdatesCopy.newerAndroid(newer.version, androidName(newer.minSdk), infoVersion ?: appVersion, androidName(api))
}

// ---------------------------------------------------------------------------------------------
// The update card
// ---------------------------------------------------------------------------------------------

/** The status line under "What's new", and whether it is a failure (painted in the danger colour). */
internal data class UpdateStatus(val text: String, val failed: Boolean = false)

/** Wi-Fi only holds the wait, as the setting is now (the card says the rule, then the way out). */
internal fun waitingOnRule(state: UpdateState, blockedBy: String?, wifiOnly: Boolean): Boolean =
    state is UpdateState.WaitingForWifi && blockedBy == "wifiOnly" && wifiOnly

internal fun statusLine(state: UpdateState, blockedBy: String?, wifiOnly: Boolean, installStalled: Boolean, failure: UpdateFailure?): UpdateStatus? =
    when (state) {
        is UpdateState.Downloading -> UpdateStatus(downloadPercent(state.bytes, state.total)?.let { "${UpdatesCopy.downloading} $it%" } ?: UpdatesCopy.downloading)
        is UpdateState.WaitingForWifi ->
            UpdateStatus(if (waitingOnRule(state, blockedBy, wifiOnly)) UpdatesCopy.waitingForWifiRule else UpdatesCopy.waitingForWifi)
        is UpdateState.Installing -> UpdateStatus(UpdatesCopy.installing)
        is UpdateState.NeedsUser -> UpdateStatus(UpdatesCopy.confirm)
        is UpdateState.DownloadFailed -> UpdateStatus(failureText(state.code, blockedBy, failure?.retryAt), failed = true)
        is UpdateState.InstallFailed -> UpdateStatus(failureText(state.code, blockedBy, failure?.retryAt), failed = true)
        is UpdateState.NeedsPermission -> UpdateStatus(UpdatesCopy.noticeNeedsPermission)
        is UpdateState.ReadyAsk -> if (installStalled) UpdateStatus(UpdatesCopy.noticeInstallDidntFinish) else null
        else -> null
    }

/** What went wrong, in plain English, from the engine code (failureText in the screen). */
internal fun failureText(code: String, blockedBy: String? = null, retryAt: Long? = null): String =
    when (code) {
        // Name the setting that holds the download, so people know what to change.
        "BLOCKED" -> if (blockedBy == "wifiOnly") UpdatesCopy.blockedWifi else if (blockedBy == "vpnOnly") UpdatesCopy.blockedVpn else UpdatesCopy.noticeBlocked
        "UPDATE_INVALID" -> UpdatesCopy.noticeInvalid
        "STORAGE_FULL" -> UpdatesCopy.noticeStorageFull
        "CANT_INSTALL_HERE" -> UpdatesCopy.noticeCantInstallHere
        "UPDATE_PULLED", "UPDATE_SUPERSEDED" -> UpdatesCopy.noticeNotOffered
        "INSTALL_BLOCKED" -> UpdatesCopy.noticeAndroidBlocked
        "CHECK_FIRST" -> if (retryAt != null) UpdatesCopy.noticeCheckFirstAt(clockTime(retryAt)) else UpdatesCopy.noticeCheckFirst
        "INSTALL_FAILED", "INSTALL_CANCELLED" -> UpdatesCopy.noticeInstallFailed
        else -> UpdatesCopy.noticeDownloadFailed
    }

/** The refusal line under a failed install, when the engine gave a reason it can word. */
internal fun refusalLine(state: UpdateState): String? {
    val reason =
        when (state) {
            is UpdateState.DownloadFailed -> state.reason.takeIf { state.code == "UPDATE_INVALID" || state.code == "CANT_INSTALL_HERE" }
            is UpdateState.InstallFailed -> state.reason.takeIf { state.code == "UPDATE_INVALID" || state.code == "CANT_INSTALL_HERE" }
            else -> null
        } ?: return null
    return UpdatesCopy.refusals[reason]
}

/** The card's buttons, each a rule of its own in the React Native screen. */
internal object CardButtons {
    fun canInstall(state: UpdateState): Boolean =
        state is UpdateState.Ready || state is UpdateState.ReadyAsk ||
            (state is UpdateState.InstallFailed && !dropsFind(state.code)) ||
            state is UpdateState.NeedsUser || state is UpdateState.NeedsPermission

    /** While Wi-Fi only holds the wait, Download would only wait again: the way out is the setting. */
    fun canDownload(state: UpdateState, waitingOnRule: Boolean): Boolean =
        (state is UpdateState.Available || state is UpdateState.Waiting || state is UpdateState.WaitingForWifi) && !waitingOnRule

    /** Something found without a signed manifest wrote nothing that sticks, so it has no Skip. */
    fun canSkip(state: UpdateState, signed: Boolean, waitingOnRule: Boolean): Boolean =
        (canDownload(state, waitingOnRule) || canInstall(state)) && signed

    fun canRecheck(state: UpdateState): Boolean =
        state is UpdateState.Available || state is UpdateState.Waiting || state is UpdateState.WaitingForWifi || state is UpdateState.ReadyAsk
}

/** Download, or Download · size when the size is known (the size is on the button on purpose). */
internal fun downloadLabel(info: UpdateInfo?): String =
    if (info != null && info.size > 0) UpdatesCopy.downloadSize(formatBytes(info.size)) else UpdatesCopy.download

/** The percentage on the downloading line: floor, capped at 100, or null without a total. */
internal fun downloadPercent(bytes: Long, total: Long): Int? =
    if (total > 0) min(100, ((bytes.toDouble() / total) * 100).toInt()) else null

// ---------------------------------------------------------------------------------------------
// The lists card
// ---------------------------------------------------------------------------------------------

/** The result line under "Search sources and trackers", or null before any check. */
internal fun sourcesResult(st: SourcesState): String? =
    when (st.kind) {
        "checking", "verifying" -> UpdatesCopy.listsChecking
        "unchanged" -> UpdatesCopy.valueUpToDate
        "applied" -> if (st.changed > 0) UpdatesCopy.valueUpdatedSources(st.changed) else UpdatesCopy.valueUpdated
        "rejected" -> UpdatesCopy.listsHintRejected
        "failed" -> if (st.why == "blocked") UpdatesCopy.listsHintBlocked else UpdatesCopy.valueFailed
        else -> null
    }

/** The result line under "Filter lists", or null before any check or when the automatic check skipped it. */
internal fun adResult(st: AdState): String? =
    when (st.kind) {
        "downloading" -> UpdatesCopy.listsChecking
        "notModified" -> UpdatesCopy.valueUpToDate
        "updated" -> UpdatesCopy.valueUpdated
        "failed" ->
            if (st.why == "blocked") UpdatesCopy.listsHintBlocked
            else if (st.why == "invalid") UpdatesCopy.listsHintRejected
            else UpdatesCopy.valueFailed
        "skipped" -> if (st.reason == "noBrowser") UpdatesCopy.listsHintNoBrowser else null
        else -> null
    }

/**
 * Joins the lines under a row. A bare "Updated" under a line that already starts with
 * "Updated 3 h ago" says the same thing twice, so it is dropped.
 */
internal fun lines(vararg parts: String?): String =
    parts
        .filterIndexed { i, part ->
            !part.isNullOrEmpty() && !(i > 0 && part == UpdatesCopy.valueUpdated && parts[0]?.startsWith(UpdatesCopy.valueUpdated) == true)
        }
        .joinToString("\n")

/** The first line under "Search sources and trackers": checked, updated, or built in. */
internal fun sourcesLine(prefs: ListPrefs, now: Long = System.currentTimeMillis()): String {
    // Date.parse(generatedAt) || lastListCheckAt, and only when there is a sources file at all.
    val stamp = if (prefs.hasSourcesFile) prefs.sourcesGeneratedAt?.takeIf { it != 0L } ?: prefs.lastListCheckAt else null
    return when {
        prefs.lastSourcesOkAt != null -> UpdatesCopy.sourcesChecked(relativeTime(prefs.lastSourcesOkAt, now))
        prefs.appliedSerial > 0 && stamp != null -> UpdatesCopy.sourcesUpdated(relativeTime(stamp, now))
        else -> UpdatesCopy.sourcesBuiltIn
    }
}

/** The first line under "Filter lists": when the newest list in use last changed, or null. */
internal fun adLine(newestFilterAt: Long?, now: Long = System.currentTimeMillis()): String? =
    newestFilterAt?.let { UpdatesCopy.adListUpdated(relativeTime(it, now)) }

/** Whether a half's Check now button shows dots instead of its label. */
internal fun listsCheckBusy(lists: ListsUiState, which: String): Boolean =
    if (which == "ad") lists.ad.kind == "downloading" else lists.sources.kind == "checking" || lists.sources.kind == "verifying"

// ---------------------------------------------------------------------------------------------
// Shared formatters (their TypeScript originals are named above each one)
// ---------------------------------------------------------------------------------------------

/** utils/feeds.ts relativeTime: just now, N min ago, N h ago, N d ago, N mo ago, N y ago. */
internal fun relativeTime(ts: Long?, now: Long = System.currentTimeMillis()): String {
    if (ts == null) return ""
    val s = ((now - ts) / 1000.0).roundToLong().coerceAtLeast(0)
    if (s < 60) return "just now"
    val m = s / 60
    if (m < 60) return "$m min ago"
    val h = m / 60
    if (h < 24) return "$h h ago"
    val d = h / 24
    if (d < 30) return "$d d ago"
    val mo = d / 30
    if (mo < 12) return "$mo mo ago"
    return "${mo / 12} y ago"
}

/** constants/format.ts formatBytes: 1024 units, one decimal below 100, whole from 100 up. */
internal fun formatBytes(bytes: Long): String {
    val units = listOf("B", "KB", "MB", "GB", "TB")
    if (bytes < 1) return "0 B"
    var i = (Math.log(bytes.toDouble()) / Math.log(1024.0)).toInt().coerceIn(0, units.size - 1)
    var value = bytes.toDouble() / Math.pow(1024.0, i.toDouble())
    // A value that would print as 1024 of a unit reads as 1.0 of the next one.
    if (value >= 1023.5 && i < units.size - 1) {
        i += 1
        value /= 1024
    }
    val decimals = if (i == 0 || value >= 99.95) 0 else 1
    return String.format(Locale.US, "%.${decimals}f %s", value, units[i])
}

/** utils/update/rules.ts clockTime: local time as HH:mm, for "Try again after 14:20." */
internal fun clockTime(ms: Long, zone: TimeZone = TimeZone.getDefault()): String =
    SimpleDateFormat("HH:mm", Locale.US).apply { timeZone = zone }.format(Date(ms))

/** utils/update/check.ts androidName: the Android version a person knows, from the API level. */
internal fun androidName(api: Int): String {
    val names =
        mapOf(
            21 to "5", 22 to "5.1", 23 to "6", 24 to "7", 25 to "7.1", 26 to "8", 27 to "8.1", 28 to "9", 29 to "10",
            30 to "11", 31 to "12", 32 to "12L", 33 to "13", 34 to "14", 35 to "15", 36 to "16",
        )
    return names[api] ?: if (api > 36) (api - 20).toString() else api.toString()
}

/** utils/update/check.ts plainNotes: markdown marks removed, trimmed, at most [max] characters. */
internal fun plainNotes(markdown: String, max: Int = 4000): String {
    var text = markdown.replace(Regex("\r\n?"), "\n")
    text = text.replace(Regex("```[a-z]*\n?", RegexOption.IGNORE_CASE), "")
    text = text.replace(Regex("!\\[[^\\]]*\\]\\([^)]*\\)"), "")
    text = text.replace(Regex("\\[([^\\]]+)\\]\\([^)]*\\)"), "$1")
    text = text.replace(Regex("^\\s{0,3}#{1,6}\\s+", RegexOption.MULTILINE), "")
    text = text.replace(Regex("^\\s*[-*+]\\s+", RegexOption.MULTILINE), "• ")
    text = text.replace(Regex("(\\*\\*|__|`)"), "")
    text = text.replace(Regex("\n{3,}"), "\n\n")
    return text.trim().take(max)
}
