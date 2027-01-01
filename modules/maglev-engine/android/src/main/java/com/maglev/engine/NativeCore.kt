package com.maglev.engine

import java.nio.ByteBuffer
import java.util.function.BooleanSupplier

/**
 * JNI holder. Symbols resolve to `Java_com_maglev_engine_NativeCore_<name>`.
 * Structured replies use UTF-8 JSON. Some calls return primitive results or fill a bitfield buffer.
 * Use a background dispatcher for blocking calls. The Pause all epoch update can run on the tapping thread.
 */
object NativeCore {
    private const val TORRENT_TICKET_ABI_VERSION = 3

    const val TICKET_FINISH_FAILED = 0
    const val TICKET_FINISH_PUBLISHED = 1
    const val TICKET_FINISH_PAUSE_REQUIRED = 2

    @JvmField
    val loaded: Boolean

    @JvmField
    val loadError: String?

    init {
        var ok = false
        var err: String? = null
        try {
            System.loadLibrary("maglev_core")
            // Check before an add can create a ticket that this library cannot finish.
            if (nativeTorrentTicketAbiVersion() == TORRENT_TICKET_ABI_VERSION) {
                ok = true
            } else {
                err = "The downloader library is incompatible with this build"
            }
        } catch (e: LinkageError) {
            err = e.message ?: "maglev_core could not be loaded"
        } catch (e: SecurityException) {
            err = e.message ?: "maglev_core load denied"
        }
        loaded = ok
        loadError = err
    }

    @JvmStatic external fun nativeInit(configJson: String, sessionDir: String, defaultDownloadDir: String): String
    @JvmStatic external fun nativeShutdown(): String
    /** Whether access to all files can be given on this phone and is off. Before nativeInit, and again when that changes. */
    @JvmStatic external fun nativeSetAllFilesAccessOff(off: Boolean): String

    /** Whether this phone is low on memory: video streams then hold less of it. For the engine the next nativeInit starts. */
    @JvmStatic external fun nativeSetLowMemory(low: Boolean): String
    /** Forgets the debrid key and cancels its jobs. The token argument is empty. */
    @JvmStatic external fun nativeSetDebridToken(service: String, token: String, validated: Boolean): String
    @JvmStatic external fun nativeSuspendDebridSessions(): String
    /** While held, the service's jobs wait for their key instead of asking for a sign-in. A commit or disconnect ends it. */
    @JvmStatic external fun nativeHoldDebridAccount(service: String, held: Boolean): String
    @JvmStatic external fun nativeRestoreDebridAccount(service: String, token: String, accountId: String): String
    @JvmStatic external fun nativeCommitDebridAccount(
        service: String, token: String, accountId: String, plan: String, saveCredential: BooleanSupplier,
    ): String
    /** Whole links of downloads whose only secret is their query, `{"<id>": "<link>"}`, for the next restore of [sessionDir]. Before nativeInit. */
    @JvmStatic external fun nativeSetKeptLinks(sessionDir: String, linksJson: String): String
    /** `{gen}`, or `{gen, links}` when the set of whole links to keep changed since [since]. */
    @JvmStatic external fun nativeKeptLinks(since: Long): String
    // Debrid jobs and sign-in. `nativeDebridSignInPoll` is the only answer that holds a key; Kotlin saves it and never forwards it.
    @JvmStatic external fun nativeAddDebridTorrent(source: String, optionsJson: String): String
    @JvmStatic external fun nativeDebridJobAction(id: String, action: String): String
    @JvmStatic external fun nativeDebridCancelJob(id: String, childInstancesJson: String): String
    @JvmStatic external fun nativeDebridChooseFiles(id: String, filesJson: String): String
    @JvmStatic external fun nativeDebridToTorrent(id: String): String
    @JvmStatic external fun nativeDebridRefreshLink(id: String): String
    @JvmStatic external fun nativeDebridCheck(service: String, source: String): String
    @JvmStatic external fun nativeDebridSignInStart(service: String): String
    @JvmStatic external fun nativeDebridSignInPoll(service: String): String
    @JvmStatic external fun nativeDebridSignInCancel(service: String): String
    @JvmStatic external fun nativeDebridCheckKey(service: String, key: String): String
    @JvmStatic external fun nativeDebridAccount(service: String): String
    @JvmStatic external fun nativeResolveMetadata(source: String, timeoutMs: Long): String
    @JvmStatic external fun nativeResolveActivity(infoHash: String): String
    @JvmStatic external fun nativeCancelResolve(infoHash: String): String
    @JvmStatic external fun nativeAddTorrent(source: String, optionsJson: String): String
    @JvmStatic external fun nativeRecoverTorrentAdd(ticket: String): String
    @JvmStatic private external fun nativeTorrentTicketAbiVersion(): Int

    /** Fast path for a Pause all tap. Rust only advances a process-wide atomic. */
    @JvmStatic external fun nativeNotifyTorrentPauseAll(epoch: Long)

    @JvmStatic private external fun nativeFinishTorrentAddV3(ticket: String, pauseForAll: Boolean, abandon: Boolean): Int

    @JvmStatic
    fun nativeFinishTorrentAdd(ticket: String, pauseForAll: Boolean, abandon: Boolean): Int =
        if (loaded) nativeFinishTorrentAddV3(ticket, pauseForAll, abandon) else TICKET_FINISH_FAILED
    /** Continue for a torrent held for another app's files. Blocks for the whole copy. [io] is a [com.maglev.engine.storage.Takeover.Io]. */
    @JvmStatic external fun nativeTakeOver(id: String, io: Any): String
    @JvmStatic external fun nativeCancelTakeOver(id: String): String
    /** Continue for another app's shorter file under a download's name. Blocks for the copy. */
    @JvmStatic external fun nativeTakeOverDownload(id: String, io: Any): String
    /** Ids whose take-over Android cut short: `{value: [id]}`. */
    @JvmStatic external fun nativeTakeOversWaiting(): String
    @JvmStatic external fun nativeListTorrents(): String
    /** Internal durable completion queue. These keys never cross the JS bridge. */
    @JvmStatic external fun nativeNewsPending(): String
    @JvmStatic external fun nativeNewsDelivered(key: String): String
    @JvmStatic external fun nativeNewsAck(keysJson: String): String
    @JvmStatic external fun nativeGetDetail(id: String): String
    @JvmStatic external fun nativePause(id: String): String
    @JvmStatic external fun nativePauseByHand(id: String): String
    @JvmStatic external fun nativeResume(id: String): String
    @JvmStatic external fun nativeResumeAnyway(id: String): String
    /** Default SAF free bytes (-3 retains the last reading) and all measured one-off staging roots. */
    @JvmStatic external fun nativeSetTargetFree(bytes: Long, pickedJson: String): String
    /** JSON array of the link download ids with an automatic retry scheduled; the resume admission counts only those errors. */
    @JvmStatic external fun nativeSetRetrying(idsJson: String): String
    /** [user]: the Recheck the user tapped (it answers missing files); false for Maglev's own check. */
    @JvmStatic external fun nativeRecheck(id: String, user: Boolean): String
    @JvmStatic external fun nativeResumeRestoredTorrent(id: String, instance: String, stagingFreedAtStop: Boolean): String
    @JvmStatic external fun nativeRecheckRestoredTorrent(id: String, instance: String): String
    @JvmStatic external fun nativeDeleteInstance(id: String, deleteFiles: Boolean, transferInstance: String, onlyUnfinished: Boolean, savedElsewhere: String): String
    @JvmStatic external fun nativeSetIncludedFiles(id: String, indicesJson: String): String
    @JvmStatic external fun nativeSetFilePriorities(id: String, json: String): String
    /** Call it before a removal with files, with no lock held: it can read them whole. [filesJson] is "null" for every file. */
    @JvmStatic external fun nativeProveFiles(id: String, filesJson: String, transferInstance: String, savedElsewhere: String): String
    @JvmStatic external fun nativeRemoveFiles(id: String, filesJson: String, transferInstance: String, savedElsewhere: String): String
    @JvmStatic external fun nativeReannounce(id: String): String
    @JvmStatic external fun nativeAddTrackers(id: String, urlsJson: String): String
    @JvmStatic external fun nativeRemoveTracker(id: String, url: String): String
    @JvmStatic external fun nativeExportTorrent(id: String, destPath: String): String
    @JvmStatic external fun nativeSetGlobalLimits(downBps: Long, upBps: Long): String
    @JvmStatic external fun nativeApplyConfig(configJson: String): String
    @JvmStatic external fun nativeGetEffectiveConfig(): String
    @JvmStatic external fun nativeSetTransfersAllowed(allowed: Boolean, reason: String): String
    @JvmStatic external fun nativeSetNetworkMetered(metered: Boolean): String
    @JvmStatic external fun nativeSetNetworkOff(off: Boolean): String
    @JvmStatic external fun nativeNetworkChanged(): String
    // Boost (Wi-Fi and mobile data together). All process-wide and safe before nativeInit. A handle of 0 turns it off and
    // cancels every mobile connection before the call returns.
    @JvmStatic external fun nativeSetBoostNetwork(handle: Long): String
    @JvmStatic external fun nativeSetBoostLimit(json: String): String
    @JvmStatic external fun nativeResetBoostCount(): String
    @JvmStatic external fun nativeBoostStatus(): String
    @JvmStatic external fun nativeGetPieceBitfield(id: String, out: ByteBuffer): Int
    @JvmStatic external fun nativeSetTorrentLimits(id: String, json: String): String
    @JvmStatic external fun nativeSetTorrentStopWhenDone(id: String, json: String): String
    @JvmStatic external fun nativeMoveStorage(id: String, destDir: String, savedElsewhere: String): String
    /** Reads the whole saved copy, which takes minutes for a big torrent. Never call it on the control thread. */
    @JvmStatic external fun nativeFilesInUse(id: String, pathsJson: String, savedElsewhere: String): String
    @JvmStatic external fun nativeCheckSaved(id: String, folder: String, unproven: Boolean): String
    @JvmStatic external fun nativeShareFromSaved(id: String, folder: String, unproven: Boolean): String
    @JvmStatic external fun nativeSetHealth(id: String, tag: String): String
    @JvmStatic external fun nativeReleaseToHealth(id: String): String
    @JvmStatic external fun nativeScanFileHealth(): String
    @JvmStatic external fun nativeFileHealth(id: String): String
    @JvmStatic external fun nativeResolveFiles(id: String, action: String, indicesJson: String, dir: String, selectionJson: String, savedElsewhere: String): String
    @JvmStatic external fun nativeStreamUrl(id: String, fileIndex: Int): String
    // URL downloads
    @JvmStatic external fun nativeProbeUrl(url: String, optionsJson: String, timeoutMs: Long): String
    /** Pull request builds only: the connection test's two requests (debug/ConnectionTest.kt). */
    @JvmStatic external fun nativeTestConnection(url: String, optionsJson: String, timeoutMs: Long): String
    @JvmStatic external fun nativeDownloadConflict(url: String, optionsJson: String): String
    @JvmStatic external fun nativeAddDownload(url: String, optionsJson: String): String
    @JvmStatic external fun nativePauseDownload(id: String): String
    @JvmStatic external fun nativePauseDownloadByHand(id: String): String
    @JvmStatic external fun nativeResumeRestoredDownload(id: String, instance: String): String
    @JvmStatic external fun nativeResumeDownload(id: String): String
    @JvmStatic external fun nativeResumeDownloadAnyway(id: String): String
    @JvmStatic external fun nativeResolveExistingDownload(id: String, action: String): String
    @JvmStatic external fun nativeRetryDownload(id: String, auto: Boolean): String
    @JvmStatic external fun nativeDownloadAgain(id: String, transferInstance: String): String
    @JvmStatic external fun nativeRemoveDownloadInstance(id: String, deleteFiles: Boolean, transferInstance: String, onlyUnfinished: Boolean, deleteCurrentFile: Boolean, savedElsewhere: String): String
    /** Removes an unfinished download with its partial file; refuses one that has finished. */
    @JvmStatic external fun nativeRefreshDownloadUrl(id: String, url: String, optionsJson: String): String

    /** Which address and area ask for the sign-in of a waiting download. Null data when a saved password can't answer. */
    @JvmStatic external fun nativeDownloadSignInAsking(id: String): String

    /** The same for a link that isn't a download yet. */
    @JvmStatic external fun nativeLinkSignInAsking(url: String, optionsJson: String): String

    /** Answers it once. [password] is UTF-8; wipe it after the call. */
    @JvmStatic external fun nativeDownloadSignIn(id: String, origin: String, realm: String, username: String, password: ByteArray): String
    @JvmStatic external fun nativeSetDownloadLimits(id: String, json: String): String
    @JvmStatic external fun nativeAllowLanHost(id: String): String
    // Stream downloads, HLS and DASH. `errorMessage` is "" when there is none.
    @JvmStatic external fun nativeProbeStream(url: String, optionsJson: String, timeoutMs: Long): String
    @JvmStatic external fun nativeFinishMux(id: String, ok: Boolean, errorMessage: String): String
    /** The join or rewrap wasn't tried: the download fails with `message` and keeps every part for Retry. */
    @JvmStatic external fun nativeStopMux(id: String, message: String): String
    /** Kotlin's progress of a sound conversion in thousandths, -1 unknown. The reply is ignored. */
    @JvmStatic external fun nativeMuxProgress(id: String, permille: Int): String
    // MP3 encoder (not JSON). Open returns a handle, 0 on failure and -1 when the storage is full. Encode and Finish return
    // 0 when done, 1 when the storage is full and 2 for any other failure. `title`, `artist`, `album` and `cover` may be
    // empty; `track` (the song's place on its album or in its playlist) and `trackTotal` are 0 when unknown.
    @JvmStatic external fun nativeMp3Open(path: String, sampleRate: Int, channels: Int, kbps: Int, title: String, artist: String, album: String, track: Int, trackTotal: Int, lyrics: String, cover: ByteArray): Long
    @JvmStatic external fun nativeMp3Encode(handle: Long, pcm: ShortArray, count: Int): Int
    @JvmStatic external fun nativeMp3Finish(handle: Long): Int
    @JvmStatic external fun nativeMp3Abort(handle: Long)
    // Ogg Opus writer (not JSON). Open takes the OpusHead packet and writes the header pages; it returns a handle, 0 on
    // failure and -1 when the storage is full. Write and Finish return 0 when done, 1 when the storage is full and 2 for
    // any other failure. `title`, `artist`, `album` and `cover` may be empty; `track` and `trackTotal` are 0 when unknown.
    @JvmStatic external fun nativeOpusOpen(path: String, head: ByteArray, title: String, artist: String, album: String, track: Int, trackTotal: Int, lyrics: String, cover: ByteArray, coverMime: String): Long
    @JvmStatic external fun nativeOpusWrite(handle: Long, packet: ByteArray): Int
    @JvmStatic external fun nativeOpusFinish(handle: Long): Int
    @JvmStatic external fun nativeOpusAbort(handle: Long)
    // MP4 and M4A tags (not JSON). Writes a copy of `src` at `dst` (which must not exist) with the title, artist, album,
    // track number (0: none), the album's or playlist's size (`trackTotal`, 0: unknown), lyrics (may be empty) and cover (JPEG
    // or PNG, may be empty). Returns 0 done, 1 the storage is full, 2 any other failure, 3 not a plain MP4 it can tag (rewrite
    // it with the muxer first). `audioOnly` refuses a picture track.
    @JvmStatic external fun nativeMp4Tag(src: String, dst: String, title: String, artist: String, album: String, track: Int, trackTotal: Int, lyrics: String, cover: ByteArray, audioOnly: Boolean): Int
    // Lyrics found after a song was saved (not JSON). Writes a copy of the MP3, Opus or M4A at `src` to `dst` (which must
    // not exist) with `lyrics` (plain text) as its lyrics tag, everything else kept. Returns 0 done, 1 the storage is full,
    // 2 any other failure, 3 not a file it can add lyrics to. Not synced.
    @JvmStatic external fun nativeAddLyrics(src: String, dst: String, lyrics: String): Int
    @JvmStatic external fun nativeAddCover(src: String, dst: String, cover: ByteArray): Int
    // A saved video's tags, chapters and subtitle tracks (not JSON back). Writes a copy of `src` at `dst` (which must not
    // exist) with what `specJson` names ({title, artist, date, description, chapters: [{start_ms, title}], subtitles:
    // [{path, language, name}]}) and `cover` (JPEG or PNG, may be empty). Same replies as nativeMp4Tag.
    @JvmStatic external fun nativeMp4Embed(src: String, dst: String, specJson: String, cover: ByteArray): Int
    @JvmStatic external fun nativeSortPreview(requestJson: String): String
    @JvmStatic external fun nativeVersion(): String
    // The browser's filter engine (native/maglev-core/src/filters). Blocking calls, never on the main thread;
    // nativeFiltersCheck is the only one request threads call, and it answers an Int (1 block, 0 allow,
    // 2 a block an exception overrides, 3 block with a redirect resource, -1 no engine, -2 an address the engine can't read).
    @JvmStatic external fun nativeFiltersCompile(epoch: Long, listsJson: String, outPath: String): String
    @JvmStatic external fun nativeFiltersLoad(path: String, epoch: Long): String
    @JvmStatic external fun nativeFiltersCheck(url: String, sourceUrl: String, type: String, method: String): Int
    @JvmStatic external fun nativeFiltersInspect(path: String, format: String, oldPath: String): String
    @JvmStatic external fun nativeFiltersDrop(epoch: Long): String
    // Element hiding (phase 2). Pure reads of the engine in use, safe on any thread.
    @JvmStatic external fun nativeFiltersCosmetic(url: String): String
    @JvmStatic external fun nativeFiltersHiddenIds(classesJson: String, idsJson: String, exceptionsJson: String): String
    // Scriptlets and redirects (phase 3).
    @JvmStatic external fun nativeFiltersResources(path: String): String
    @JvmStatic external fun nativeFiltersRedirect(url: String, sourceUrl: String, type: String, method: String): String
    @JvmStatic external fun nativeFiltersRewrite(url: String, sourceUrl: String): String
}
