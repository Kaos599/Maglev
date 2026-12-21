package com.maglev.engine.ui.data

/**
 * The update model the Compose Settings › Updates screen draws, a 1:1 mirror of the React
 * Native union in utils/update/machine.ts and the find type in utils/update/check.ts.
 *
 * It is a model, not a second machine: the one updater keeps the state, and the host publishes
 * it here through [UpdatesStore]. A state that is not in the React Native union is not added.
 */

/** One update GitHub offers (UpdateInfo in utils/update/check.ts). */
internal data class UpdateInfo(
    val version: String,
    /** "v0.23" or "v1.0.1". */
    val tag: String,
    val notes: String = "",
    val pageUrl: String = "",
    val apkUrl: String = "",
    /** 64 lowercase hex characters. */
    val sha256: String = "",
    val size: Long = 0,
    /** The APK's versionCode; absent from older finds. */
    val versionCode: Long? = null,
    /** The release's minSdk; absent when unknown. */
    val minSdk: Int? = null,
    /** `signed`, `backup`, `manual`; null means unsigned. */
    val mode: String? = null,
) {
    /** True only for a find that came from a verified manifest. */
    val signed: Boolean get() = mode == "signed"
}

/**
 * Every kind of [UpdateState] in machine.ts, with the fields each one carries. [kind] is the
 * React Native discriminant, kept as a string so a published state and this class name agree.
 */
internal sealed interface UpdateState {
    val kind: String

    data object Idle : UpdateState {
        override val kind = "idle"
    }

    data object Checking : UpdateState {
        override val kind = "checking"
    }

    data object UpToDate : UpdateState {
        override val kind = "upToDate"
    }

    data object CheckFailed : UpdateState {
        override val kind = "checkFailed"
    }

    data class Available(val info: UpdateInfo) : UpdateState {
        override val kind = "available"
    }

    data class Waiting(val info: UpdateInfo) : UpdateState {
        override val kind = "waiting"
    }

    data class WaitingForWifi(val info: UpdateInfo) : UpdateState {
        override val kind = "waitingForWifi"
    }

    data class Downloading(val info: UpdateInfo, val bytes: Long, val total: Long) : UpdateState {
        override val kind = "downloading"
    }

    data class DownloadFailed(val info: UpdateInfo, val code: String, val reason: String? = null) : UpdateState {
        override val kind = "downloadFailed"
    }

    data class Ready(val info: UpdateInfo, val path: String) : UpdateState {
        override val kind = "ready"
    }

    data class ReadyAsk(val info: UpdateInfo, val path: String) : UpdateState {
        override val kind = "readyAsk"
    }

    data class Installing(val info: UpdateInfo, val path: String, val silent: Boolean, val retried: Boolean) : UpdateState {
        override val kind = "installing"
    }

    data class NeedsPermission(val info: UpdateInfo, val path: String, val retried: Boolean) : UpdateState {
        override val kind = "needsPermission"
    }

    data class NeedsUser(val info: UpdateInfo, val path: String) : UpdateState {
        override val kind = "needsUser"
    }

    data class Done(val info: UpdateInfo) : UpdateState {
        override val kind = "done"
    }

    data class InstallFailed(val info: UpdateInfo, val path: String, val code: String, val reason: String? = null) : UpdateState {
        override val kind = "installFailed"
    }

    data class Skipped(val version: String) : UpdateState {
        override val kind = "skipped"
    }

    data class Managed(val by: String) : UpdateState {
        override val kind = "managed"
    }

    data object ForeignBuild : UpdateState {
        override val kind = "foreignBuild"
    }
}

/** The update this state is about, when there is one the card can show (updateInfoOf). */
internal fun updateInfoOf(state: UpdateState): UpdateInfo? =
    when (state) {
        is UpdateState.Available -> state.info
        is UpdateState.Waiting -> state.info
        is UpdateState.WaitingForWifi -> state.info
        is UpdateState.Downloading -> state.info
        is UpdateState.DownloadFailed -> state.info
        is UpdateState.Ready -> state.info
        is UpdateState.ReadyAsk -> state.info
        is UpdateState.Installing -> state.info
        is UpdateState.NeedsPermission -> state.info
        is UpdateState.NeedsUser -> state.info
        is UpdateState.Done -> state.info
        is UpdateState.InstallFailed -> state.info
        else -> null
    }

/**
 * Codes after which the file and the find are gone and the next check picks again
 * (DROPS_FIND in utils/update/rules.ts; UpdateInstallReceiver.kt keeps the same list).
 */
internal val DROPS_FIND: List<String> = listOf("UPDATE_INVALID", "CANT_INSTALL_HERE", "UPDATE_PULLED", "UPDATE_SUPERSEDED")

internal fun dropsFind(code: String): Boolean = code in DROPS_FIND

/** A manual check while another app owns updates (ManagedCheck in utils/update/index.ts). */
internal sealed interface ManagedCheck {
    data object Idle : ManagedCheck
    data object Checking : ManagedCheck
    data object UpToDate : ManagedCheck
    data object Failed : ManagedCheck
    data class Newer(val info: UpdateInfo) : ManagedCheck
}

/** A newer release this phone's Android is too old for. */
internal data class NewerAndroid(val version: String, val minSdk: Int)

/**
 * What the last check said besides its find (CheckNote in utils/update/index.ts):
 * `reason` is `found`, `none`, `unverified`, `noKey` or null.
 */
internal data class CheckNote(val reason: String? = null, val newerAndroid: NewerAndroid? = null)

/** Why the last check or install couldn't finish, with GitHub's retry time when it gave one. */
internal data class UpdateFailure(val code: String, val retryAt: Long? = null)

/** The answer to the card's "Check again" (recheckNow in utils/update/index.ts returns these). */
internal enum class RecheckResult { None, Same, Changed, Failed }

// ---------------------------------------------------------------------------------------------
// Parsing what the host publishes
// ---------------------------------------------------------------------------------------------

/**
 * A value from the bridge map: the Kotlin module hands JavaScript plain maps, so a
 * published update is read by its camelCase keys.
 */
private fun Map<String, Any?>.str(key: String): String? = (this[key] as? String)?.takeIf { it.isNotEmpty() }

private fun Map<String, Any?>.long(key: String): Long? =
    when (val v = this[key]) {
        is Number -> v.toLong()
        is String -> v.toLongOrNull()
        else -> null
    }

private fun Map<String, Any?>.int(key: String): Int? =
    when (val v = this[key]) {
        is Number -> v.toInt()
        is String -> v.toIntOrNull()
        else -> null
    }

private fun Map<String, Any?>.bool(key: String): Boolean? = this[key] as? Boolean

private fun Map<String, Any?>.map(key: String): Map<String, Any?>? {
    @Suppress("UNCHECKED_CAST")
    return this[key] as? Map<String, Any?>
}

/** UpdateInfo from its JavaScript shape; null when the version, tag, URLs or hash are missing, as normalizeInfo. */
internal fun updateInfoFrom(raw: Map<String, Any?>?): UpdateInfo? {
    if (raw == null) return null
    val version = raw.str("version") ?: return null
    val tag = raw.str("tag") ?: return null
    val apkUrl = raw.str("apkUrl") ?: return null
    val pageUrl = raw.str("pageUrl") ?: return null
    val sha = raw.str("sha256")?.lowercase() ?: return null
    if (!Regex("^[0-9a-f]{64}$").matches(sha)) return null
    return UpdateInfo(
        version = version,
        tag = tag,
        notes = raw.str("notes") ?: "",
        pageUrl = pageUrl,
        apkUrl = apkUrl,
        sha256 = sha,
        size = (raw.long("size") ?: 0L).coerceAtLeast(0L),
        versionCode = raw.long("versionCode")?.takeIf { it > 0 },
        minSdk = raw.int("minSdk")?.takeIf { it > 0 },
        mode = raw.str("mode")?.takeIf { it == "signed" || it == "backup" || it == "manual" },
    )
}

/**
 * One published state, from the map the React Native machine writes (`kind` plus that kind's
 * fields). An unknown kind is Idle: a state this build doesn't know draws nothing extra.
 */
internal fun updateStateOf(raw: Map<String, Any?>): UpdateState {
    val info = updateInfoFrom(raw.map("info"))
    return when (raw.str("kind")) {
        "checking" -> UpdateState.Checking
        "upToDate" -> UpdateState.UpToDate
        "checkFailed" -> UpdateState.CheckFailed
        "available" -> info?.let { UpdateState.Available(it) } ?: UpdateState.Idle
        "waiting" -> info?.let { UpdateState.Waiting(it) } ?: UpdateState.Idle
        "waitingForWifi" -> info?.let { UpdateState.WaitingForWifi(it) } ?: UpdateState.Idle
        "downloading" -> info?.let { UpdateState.Downloading(it, raw.long("bytes") ?: 0L, raw.long("total") ?: it.size) } ?: UpdateState.Idle
        "downloadFailed" -> info?.let { UpdateState.DownloadFailed(it, raw.str("code") ?: "", raw.str("reason")) } ?: UpdateState.Idle
        "ready" -> info?.let { UpdateState.Ready(it, raw.str("path") ?: "") } ?: UpdateState.Idle
        "readyAsk" -> info?.let { UpdateState.ReadyAsk(it, raw.str("path") ?: "") } ?: UpdateState.Idle
        "installing" ->
            info?.let { UpdateState.Installing(it, raw.str("path") ?: "", raw.bool("silent") == true, raw.bool("retried") == true) }
                ?: UpdateState.Idle
        "needsPermission" -> info?.let { UpdateState.NeedsPermission(it, raw.str("path") ?: "", raw.bool("retried") == true) } ?: UpdateState.Idle
        "needsUser" -> info?.let { UpdateState.NeedsUser(it, raw.str("path") ?: "") } ?: UpdateState.Idle
        "done" -> info?.let { UpdateState.Done(it) } ?: UpdateState.Idle
        "installFailed" -> info?.let { UpdateState.InstallFailed(it, raw.str("path") ?: "", raw.str("code") ?: "", raw.str("reason")) } ?: UpdateState.Idle
        "skipped" -> UpdateState.Skipped(raw.str("version") ?: "")
        "managed" -> UpdateState.Managed(raw.str("by") ?: "store")
        "foreignBuild" -> UpdateState.ForeignBuild
        else -> UpdateState.Idle
    }
}

/** The managed check from its published map. */
internal fun managedCheckOf(raw: Map<String, Any?>?): ManagedCheck =
    when (raw?.str("status")) {
        "checking" -> ManagedCheck.Checking
        "upToDate" -> ManagedCheck.UpToDate
        "failed" -> ManagedCheck.Failed
        "newer" -> updateInfoFrom(raw.map("info"))?.let { ManagedCheck.Newer(it) } ?: ManagedCheck.Idle
        else -> ManagedCheck.Idle
    }

/** The check note from its published map. */
internal fun checkNoteOf(raw: Map<String, Any?>?): CheckNote {
    if (raw == null) return CheckNote()
    val newer = raw.map("newerAndroid")
    return CheckNote(
        reason = raw.str("reason"),
        newerAndroid =
            newer?.let {
                val version = it.str("version") ?: return@let null
                NewerAndroid(version, it.int("minSdk") ?: 0)
            },
    )
}

/** The failure from its published map. */
internal fun updateFailureOf(raw: Map<String, Any?>?): UpdateFailure? =
    raw?.str("code")?.let { UpdateFailure(it, raw.long("retryAt")) }
