package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The transfers list as a Compose screen collects it.
 *
 * The `onTelemetry` event already arrives camelCased (EngineHost camelizes the poll body), so this
 * is a direct port of `snapshotToTelemetry` and `aggregateSnapshots` in
 * modules/maglev-engine/src/snapshotMapping.ts, plus the download and debrid rows the same event
 * carries. scripts/test-compose-data.js checks every field here against those TypeScript sources;
 * when the two disagree, the TypeScript is the source and this is a bug.
 *
 * Nothing here is smoothed or optimistic: the React Native EngineContext layers smoothing
 * (utils/rates.ts), pending taps (utils/optimistic.ts) and the saved-list cache on top. A ported
 * screen adds those as its own state, so this stays the engine's answer, unchanged.
 */

/** One torrent's list row, the fields of `TorrentTelemetry` (MaglevEngine.types.ts). */
internal data class TorrentRow(
    val id: String,
    val name: String,
    val state: String,
    val pausedBy: String?,
    val finished: Boolean,
    val downloadSpeedBytes: Long,
    val uploadSpeedBytes: Long,
    val progressPercent: Double,
    val downloadedBytes: Long,
    val uploadedBytes: Long,
    val totalSizeBytes: Long,
    val etaSeconds: Long,
    val peersConnected: Int,
    val peersMobile: Int,
    val peersTotal: Int?,
    val seedsConnected: Int?,
    val ratio: Double,
    val seedDurationSeconds: Long,
    val notStarted: Boolean,
    val allowedAnyway: Boolean,
    val error: TransferError?,
    val outputFolder: String,
    val addedAt: Long,
    val downLimitBps: Long,
    val upLimitBps: Long,
    val stopWhenDone: Boolean?,
    val moveProgress: Double?,
    val health: String?,
    val includedBytes: Long,
    val allSkipped: Boolean,
    val mainFile: String?,
    val readyFiles: ReadyFiles?,
    val missingFiles: Int,
    val takingOver: Boolean,
    val heldBytes: Long,
    val webSeeds: Int,
    val resolvingSecs: Long?,
    val activeSecs: Long,
    val finishedAt: Long,
    val sessionBytes: Long,
    val bytesWifi: Long,
    val bytesMobile: Long,
    val boostMobileBytes: Long,
    val stalledSecs: Long?,
    val sortedInto: String?,
    val sortFallback: Boolean,
    val copyFailed: Boolean,
    val stats: StatsTag?,
)

/** `SnapshotError`: the engine's own reason a row failed. */
internal data class TransferError(val code: String, val message: String)

/** `readyFiles`: files that were already there and read as right, out of the files the torrent downloads. */
internal data class ReadyFiles(val ready: Int, val of: Int)

/** `StatsTag`: where an add came from. */
internal data class StatsTag(
    val via: String?,
    val format: String?,
    val durationSec: Long?,
    val batch: String?,
    val site: String?,
    val noSite: Boolean,
)

/** A saved stream's progress, the parts of `DownloadStream` a list row shows. */
internal data class DownloadStream(val kind: String, val segmentsDone: Int, val segmentsTotal: Int)

/** One track of a part file already in the folder: `role` is main, video or audio. */
internal data class ExistingTrack(val role: String, val done: Long, val total: Long, val unit: String?)

/**
 * `ExistingFile`: a file already in the folder when a link or video was added, and the answer
 * the row waits for. [tracks] is empty for a finished file.
 */
internal data class ExistingFile(
    val kind: String,
    val own: Boolean,
    val checked: Boolean,
    val size: Long?,
    val height: Int?,
    val durationSecs: Long?,
    val tracks: List<ExistingTrack>,
)

/** The detail page's name for [ExistingFile]: it reads kind, own, checked and size. */
internal typealias ExistingFileRow = ExistingFile

/** `audioConvert`: the sound conversion after a download; the row reads the format and progress. */
internal data class AudioConvert(
    val format: String,
    val kbps: Int,
    val title: String,
    val artist: String,
    val coverPath: String,
    val album: String?,
    val track: Int?,
    val trackTotal: Int?,
    val asIs: Boolean,
)

/**
 * One link download's row, the fields of `DownloadSnapshot` the list and detail screens read.
 * The first group is what the transfers list needs; the second is what the download page adds
 * (`app/download/[id].tsx`), so both screens read one mapping and there is no second snapshot.
 */
internal data class DownloadRow(
    val id: String,
    val name: String,
    val state: String,
    val pausedBy: String?,
    val urlDisplay: String,
    /** Private to a debrid account: never copy, show or save it. */
    val secretLink: Boolean,
    val size: Long?,
    val downloaded: Long,
    val downBps: Long,
    val etaSeconds: Long,
    val resumable: Boolean,
    val folder: String,
    val addedAt: Long,
    val errorCode: String?,
    val errorMessage: String?,
    val errorHttpStatus: Int?,
    val copyPending: Boolean,
    val copyFailed: Boolean,
    val fileMissing: Boolean,
    val muxNeeded: Boolean,
    val muxProgress: Int?,
    val notStarted: Boolean,
    val allowedAnyway: Boolean,
    val debridJobId: String?,
    val stalled: Boolean,
    val notice: String?,
    val segmentsActive: Int,
    val segmentsMobile: Int,
    val stream: DownloadStream?,
    val finishedAt: Long,
    val activeSecs: Long,
    /** A file already in the folder waits for an answer. */
    val existing: ExistingFile?,
    /** The page a browser download was found on. */
    val pageUrl: String?,
    /** Started from a video-site read. */
    val fromRead: Boolean,
    /** A `needs_link` wait with a pause kept for it: the row says Paused and Resume takes it back. */
    val keepsPause: Boolean,
    /** A `needs_link` wait whose whole-file link has nothing to prove the bytes: Start over drops them. */
    val unprovenWhole: Boolean,
    /** A `needs_link` wait whose secret link came back from a restart without it: paste it again. */
    val linkNotKept: Boolean,
    /** The sound conversion after the download, while it runs. */
    val audioConvert: AudioConvert?,
    /** Maglev fell back to the root folder because the type folder wasn't writable. */
    val sortFallback: Boolean,
    // The detail page's fields.
    /** Boost did not use mobile data for this download. */
    val boostOff: Boolean = false,
    /** This download's own speed limit, 0 = none. */
    val downLimitBps: Long = 0,
    /** Type folder segment chosen for this download, or null when unsorted. */
    val sortedInto: String? = null,
    /** The file's key inside its debrid job. */
    val fileKey: String? = null,
    /** Payload bytes this engine downloaded: the average speed. */
    val sessionBytes: Long = 0,
    /** Of the bytes moved: on an unmetered link. */
    val bytesWifi: Long = 0,
    /** The same on a metered link. */
    val bytesMobile: Long = 0,
) {
    /** The HTTP status of the error, the detail page's name for [errorHttpStatus]. */
    val httpStatus: Int? get() = errorHttpStatus

    /** `audioConvert.format` while the sound is converted after downloading, else null. */
    val audioFormat: String? get() = audioConvert?.format
}

/** One debrid job's list row, the scalar fields of `DebridJob`. Its files belong to the detail screen. */
internal data class DebridRow(
    val id: String,
    val service: String,
    val name: String,
    val phase: String,
    val cloudProgress: Double?,
    val noPeers: Boolean,
    val totalSize: Long?,
    val errorCode: String?,
    val errorMessage: String?,
    val retryAtMs: Long?,
    val stillOnService: Boolean,
    val addedByMaglev: Boolean?,
    val addedAt: Long,
)

/** What one `onTelemetry` event says: the rows and the totals `aggregateSnapshots` computes. */
internal data class TransfersState(
    val torrents: List<TorrentRow> = emptyList(),
    val downloads: List<DownloadRow> = emptyList(),
    val debridJobs: List<DebridRow> = emptyList(),
    val totalDownloadSpeedBytes: Long = 0,
    val totalUploadSpeedBytes: Long = 0,
    val activeDownloads: Int = 0,
    val activeUploads: Int = 0,
    val serviceBlocked: Boolean = false,
)

/**
 * Maps one `onTelemetry` payload to the list state. The totals count torrents exactly as
 * `aggregateSnapshots` does; the React Native header adds smoothed link-download speed on top,
 * which is a screen concern (utils/downloadCopy.ts), not the engine's answer.
 */
internal fun transfersState(payload: Map<String, Any?>): TransfersState {
    val torrents = rows(payload["torrents"]).map(::torrentRow)
    return TransfersState(
        torrents = torrents,
        downloads = rows(payload["downloads"]).map(::downloadRow),
        debridJobs = rows(payload["debridJobs"]).map(::debridRow),
        totalDownloadSpeedBytes = torrents.sumOf { it.downloadSpeedBytes },
        totalUploadSpeedBytes = torrents.sumOf { it.uploadSpeedBytes },
        activeDownloads = torrents.count { it.state == "DOWNLOADING" },
        activeUploads = torrents.count { it.state == "SEEDING" },
        serviceBlocked = payload["serviceBlocked"] == true,
    )
}

/** A `Snapshot` as a row, with the same fallbacks `snapshotToTelemetry` makes. */
internal fun torrentRow(raw: Map<String, Any?>): TorrentRow {
    val state = raw.text("state")
    val downloaded = raw.long("progressBytes")
    val total = raw.long("totalBytes")
    val eta = raw.long("etaSecs")
    return TorrentRow(
        id = raw.text("id"),
        name = raw.text("name"),
        state = state,
        pausedBy = raw.textOrNull("pausedBy"),
        finished = raw.flag("finished"),
        downloadSpeedBytes = raw.long("downBps"),
        uploadSpeedBytes = raw.long("upBps"),
        progressPercent = if (total > 0) minOf(100.0, downloaded.toDouble() / total * 100.0) else 0.0,
        downloadedBytes = downloaded,
        uploadedBytes = raw.long("uploadedBytes"),
        totalSizeBytes = total,
        etaSeconds = if (eta < 0) 0 else eta,
        peersConnected = raw.int("peersLive"),
        peersMobile = raw.int("peersMobile"),
        peersTotal = raw.intOrNull("peersSeen"),
        seedsConnected = raw.intOrNull("seedsLive"),
        ratio = raw.double("ratio"),
        seedDurationSeconds = raw.long("seedingSecs"),
        notStarted = raw.flag("notStarted"),
        allowedAnyway = raw.flag("allowedAnyway"),
        error = errorOf(raw["error"]),
        outputFolder = raw.text("outputFolder"),
        addedAt = raw.long("addedAt"),
        downLimitBps = raw.long("downLimitBps"),
        upLimitBps = raw.long("upLimitBps"),
        stopWhenDone = raw.booleanOrNull("stopWhenDone"),
        moveProgress = if (state == "MOVING") raw.doubleOrNull("moveProgress") ?: 0.0 else null,
        health = raw.textOrNull("health"),
        includedBytes = raw.long("includedBytes"),
        allSkipped = raw.flag("allSkipped"),
        mainFile = raw.textOrNull("mainFile"),
        readyFiles = readyFilesOf(raw["readyFiles"]),
        missingFiles = raw.int("missingFiles"),
        takingOver = raw.flag("takingOver"),
        heldBytes = raw.longOrNull("heldBytes") ?: downloaded,
        webSeeds = raw.int("webSeeds"),
        resolvingSecs = raw.longOrNull("resolvingSecs"),
        activeSecs = raw.long("activeSecs"),
        finishedAt = raw.long("finishedAt"),
        sessionBytes = raw.long("sessionBytes"),
        bytesWifi = raw.long("bytesWifi"),
        bytesMobile = raw.long("bytesMobile"),
        boostMobileBytes = raw.long("boostMobileBytes"),
        stalledSecs = raw.longOrNull("stalledSecs"),
        sortedInto = raw.textOrNull("sortedInto"),
        sortFallback = raw.flag("sortFallback"),
        copyFailed = raw.flag("copyFailed"),
        stats = statsOf(raw["stats"]),
    )
}

/** A `DownloadSnapshot` as a row. Unknown numbers stay 0, an unknown size stays null. */
internal fun downloadRow(raw: Map<String, Any?>): DownloadRow = DownloadRow(
    id = raw.text("id"),
    name = raw.text("name"),
    state = raw.text("state"),
    pausedBy = raw.textOrNull("pausedBy"),
    urlDisplay = raw.text("urlDisplay"),
    secretLink = raw.flag("secretLink"),
    size = raw.longOrNull("size"),
    downloaded = raw.long("downloaded"),
    downBps = raw.long("downBps"),
    etaSeconds = raw.long("eta"),
    resumable = raw.flag("resumable"),
    folder = raw.text("folder"),
    addedAt = raw.long("addedAt"),
    errorCode = (raw["error"] as? Map<*, *>)?.get("code") as? String,
    errorMessage = (raw["error"] as? Map<*, *>)?.get("message") as? String,
    errorHttpStatus = (raw["error"] as? Map<*, *>)?.get("httpStatus")?.let { (it as? Number)?.toInt() },
    copyPending = raw.flag("copyPending"),
    copyFailed = raw.flag("copyFailed"),
    fileMissing = raw.flag("fileMissing"),
    muxNeeded = raw.flag("muxNeeded"),
    muxProgress = raw.intOrNull("muxProgress"),
    notStarted = raw.flag("notStarted"),
    allowedAnyway = raw.flag("allowedAnyway"),
    debridJobId = raw.textOrNull("debridJobId"),
    stalled = raw.flag("stalled"),
    notice = raw.textOrNull("notice"),
    segmentsActive = raw.int("segmentsActive"),
    segmentsMobile = raw.int("segmentsMobile"),
    stream = streamOf(raw["stream"]),
    finishedAt = raw.long("finishedAt"),
    activeSecs = raw.long("activeSecs"),
    existing = existingFileOf(raw["existing"]),
    pageUrl = raw.textOrNull("pageUrl"),
    fromRead = raw.flag("fromRead"),
    keepsPause = raw.flag("keepsPause"),
    unprovenWhole = raw.flag("unprovenWhole"),
    linkNotKept = raw.flag("linkNotKept"),
    audioConvert = audioConvertOf(raw["audioConvert"]),
    sortFallback = raw.flag("sortFallback"),
    boostOff = raw.flag("boostOff"),
    downLimitBps = raw.long("downLimitBps"),
    sortedInto = raw.textOrNull("sortedInto"),
    fileKey = raw.textOrNull("fileKey"),
    sessionBytes = raw.long("sessionBytes"),
    bytesWifi = raw.long("bytesWifi"),
    bytesMobile = raw.long("bytesMobile"),
)

/** A `DebridJob` as a row. `addedByMaglev` stays null for an older engine that did not say. */
internal fun debridRow(raw: Map<String, Any?>): DebridRow = DebridRow(
    id = raw.text("id"),
    service = raw.text("service"),
    name = raw.text("name"),
    phase = raw.text("phase"),
    cloudProgress = raw.doubleOrNull("cloudProgress"),
    noPeers = raw.flag("noPeers"),
    totalSize = raw.longOrNull("totalSize"),
    errorCode = (raw["error"] as? Map<*, *>)?.get("code") as? String,
    errorMessage = (raw["error"] as? Map<*, *>)?.get("message") as? String,
    retryAtMs = raw.longOrNull("retryAtMs"),
    stillOnService = raw.flag("stillOnService"),
    addedByMaglev = raw.booleanOrNull("addedByMaglev"),
    addedAt = raw.long("addedAt"),
)

// ---------------------------------------------------------------------------
// Tolerant reads: a payload from an older engine misses fields, and a missing
// number is 0, a missing text is "", a missing list is empty. Never a guess.
// ---------------------------------------------------------------------------

private fun rows(raw: Any?): List<Map<String, Any?>> =
    (raw as? List<*>)?.filterIsInstance<Map<String, Any?>>() ?: emptyList()

private fun Map<String, Any?>.text(key: String): String = this[key] as? String ?: ""

private fun Map<String, Any?>.textOrNull(key: String): String? = this[key] as? String

private fun Map<String, Any?>.long(key: String): Long = (this[key] as? Number)?.toLong() ?: 0L

private fun Map<String, Any?>.longOrNull(key: String): Long? = (this[key] as? Number)?.toLong()

private fun Map<String, Any?>.int(key: String): Int = (this[key] as? Number)?.toInt() ?: 0

private fun Map<String, Any?>.intOrNull(key: String): Int? = (this[key] as? Number)?.toInt()

private fun Map<String, Any?>.double(key: String): Double = (this[key] as? Number)?.toDouble() ?: 0.0

private fun Map<String, Any?>.doubleOrNull(key: String): Double? = (this[key] as? Number)?.toDouble()

private fun Map<String, Any?>.booleanOrNull(key: String): Boolean? = this[key] as? Boolean

private fun Map<String, Any?>.flag(key: String): Boolean = this[key] == true

private fun errorOf(raw: Any?): TransferError? {
    val map = raw as? Map<*, *> ?: return null
    return TransferError(code = map["code"] as? String ?: "", message = map["message"] as? String ?: "")
}

private fun readyFilesOf(raw: Any?): ReadyFiles? {
    val map = raw as? Map<*, *> ?: return null
    return ReadyFiles(
        ready = (map["ready"] as? Number)?.toInt() ?: 0,
        of = (map["of"] as? Number)?.toInt() ?: 0,
    )
}

private fun streamOf(raw: Any?): DownloadStream? {
    val map = raw as? Map<*, *> ?: return null
    return DownloadStream(
        kind = map["kind"] as? String ?: "",
        segmentsDone = (map["segmentsDone"] as? Number)?.toInt() ?: 0,
        segmentsTotal = (map["segmentsTotal"] as? Number)?.toInt() ?: 0,
    )
}

private fun statsOf(raw: Any?): StatsTag? {
    val map = raw as? Map<*, *> ?: return null
    return StatsTag(
        via = map["via"] as? String,
        format = map["format"] as? String,
        durationSec = (map["durationSec"] as? Number)?.toLong(),
        batch = map["batch"] as? String,
        site = map["site"] as? String,
        noSite = map["noSite"] == true,
    )
}

private fun existingFileOf(raw: Any?): ExistingFile? {
    val map = raw as? Map<*, *> ?: return null
    val tracks = (map["tracks"] as? List<*>)?.mapNotNull { each ->
        val t = each as? Map<*, *> ?: return@mapNotNull null
        ExistingTrack(
            role = t["role"] as? String ?: "",
            done = (t["done"] as? Number)?.toLong() ?: 0L,
            total = (t["total"] as? Number)?.toLong() ?: 0L,
            unit = t["unit"] as? String,
        )
    } ?: emptyList()
    return ExistingFile(
        kind = map["kind"] as? String ?: "",
        own = map["own"] == true,
        checked = map["checked"] == true,
        size = (map["size"] as? Number)?.toLong(),
        height = (map["height"] as? Number)?.toInt(),
        durationSecs = (map["durationSecs"] as? Number)?.toLong(),
        tracks = tracks,
    )
}

private fun audioConvertOf(raw: Any?): AudioConvert? {
    val map = raw as? Map<*, *> ?: return null
    return AudioConvert(
        format = map["format"] as? String ?: "",
        kbps = (map["kbps"] as? Number)?.toInt() ?: 0,
        title = map["title"] as? String ?: "",
        artist = map["artist"] as? String ?: "",
        coverPath = map["coverPath"] as? String ?: "",
        album = map["album"] as? String,
        track = (map["track"] as? Number)?.toInt(),
        trackTotal = (map["trackTotal"] as? Number)?.toInt(),
        asIs = map["asIs"] == true,
    )
}

/**
 * Holds the transfers list for the Compose layer: the host feeds it every `onTelemetry` event,
 * a screen only collects [state]. It never invents a row; before the first event the list is
 * empty, and a failed poll simply leaves the last answer in place.
 */
internal class TransfersStore {
    private val _state = MutableStateFlow(TransfersState())
    val state: StateFlow<TransfersState> = _state.asStateFlow()

    fun onTelemetry(payload: Map<String, Any?>) {
        _state.value = transfersState(payload)
    }

    /** Drops the list, for a shutdown or a test. */
    fun clear() {
        _state.value = TransfersState()
    }
}
