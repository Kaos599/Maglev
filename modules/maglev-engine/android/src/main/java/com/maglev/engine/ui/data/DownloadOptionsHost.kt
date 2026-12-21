package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.download.options.AddAnswer
import com.maglev.engine.ui.screens.download.options.Admission
import com.maglev.engine.ui.screens.download.options.DownloadErrorDetails
import com.maglev.engine.ui.screens.download.options.FreeSpace
import com.maglev.engine.ui.screens.download.options.DownloadInfo
import com.maglev.engine.ui.screens.download.options.DownloadQueueRequest
import com.maglev.engine.ui.screens.download.options.ReadAnswer
import com.maglev.engine.ui.screens.download.options.SaveTarget
import com.maglev.engine.ui.screens.download.options.SignInMode
import com.maglev.engine.ui.screens.download.options.SignInUse

/** One read to run: the link, its id (so it can be cancelled), and the limits the screen keeps. */
internal data class DownloadReadRequest(
    val url: String,
    val readId: String,
    /** The read of the Quick card this screen takes over, or null. */
    val takeOver: String? = null,
    val fresh: Boolean = false,
    /** When the taken-over read began, for the 3-minute limit. */
    val since: Long? = null,
    val account: SignInMode? = null,
    /** How long the read may still run ([com.maglev.engine.ui.screens.download.options.DownloadOptionsLogic.msLeftOfReadLimit]). */
    val limitMs: Long,
)

/** One started download: where the file comes from, with the options the engine takes. */
internal data class DownloadAddRequest(
    val url: String,
    val options: Map<String, Any?>,
    /** `hls` or `dash` when the row is a playlist, saved by the stream path; null for a file. */
    val stream: String? = null,
)

/**
 * What the Download options screen needs from the Kotlin host that surrounds it: the engine's
 * reads and adds, the browser and sign-in tabs, free space, the folder picker, and the way out.
 *
 * The screen never talks to the engine itself. Each method is the host's, so a test can pass a
 * fake and the Compose sources can be compiled without the engine. The real host wires them to
 * the module's existing actions (the ones app/download-options.tsx used through
 * EngineContext), not to a second implementation.
 */
internal interface DownloadOptionsHost {
    /** The read answer: the parsed info, or the code and details of the failure. */
    suspend fun read(request: DownloadReadRequest): ReadAnswer

    /** Stops one read. Late answers must be ignored by the caller, which also drops them. */
    fun cancelRead(readId: String)

    /** Starts one download. */
    suspend fun add(request: DownloadAddRequest): AddAnswer

    /** Starts a post's queue. */
    suspend fun queue(request: DownloadQueueRequest): AddAnswer

    /** The folder saved for this download's target, as the engine sees it. */
    fun saveTargetFolder(target: SaveTarget): String?

    /** Free space for a folder, or the default one. */
    suspend fun freeSpace(folder: String?): FreeSpace?

    /** The admission check for a size in a folder. */
    suspend fun admit(sizeBytes: Long?, folder: String?): Admission

    /** Opens the sign-in tab for a site, coming back to [pageUrl]. */
    fun openSignIn(site: String, pageUrl: String)

    /** Opens a link in Maglev's browser, replacing this screen. */
    fun openBrowser(url: String)

    /** Opens the playlist picker for a link. */
    fun openPlaylist(url: String)

    /** Whether the phone is on mobile data. */
    fun metered(): Boolean

    /** Whether the link came from a trusted hand-off (a share Maglev vouched for), so it reads at once. */
    suspend fun consumeTrustedShare(url: String): Boolean

    /** Restarts the stopped engine; true when it runs again. */
    suspend fun restartEngine(): Boolean

    /** A short notice, with an optional action. */
    fun showNotice(message: String, actionLabel: String? = null, action: (() -> Unit)? = null)

    /** Whether the site is signed in (listed or known), for the account row. */
    suspend fun signInStatus(site: String): Boolean

    /** Fetches the picked subtitles for a started video. */
    fun fetchSubtitles(url: String, languages: List<String>, downloadId: String?, account: SignInMode?)

    /** Whether the link is on a music site (its options open on Audio). */
    fun isMusicLink(url: String): Boolean

    /** Whether the link is a post on a photo site (its errors say "post"). */
    fun isPostLink(url: String): Boolean

    /** Where Back goes: the screen before this one, or Transfers. */
    fun close()

    /** Opens one download's page, for a duplicate notice. */
    fun openDownload(id: String)

    /** Opens Transfers, for the queue's notice. */
    fun openTransfers()

    /** Opens the Free up space screen, for the not-enough-space banner. */
    fun openFreeSpace()
}

/** The sign-in answer one read carries, as the account row reads it. */
internal fun signInRow(use: SignInUse?, picked: SignInMode?): Boolean =
    picked == SignInMode.On || (picked != SignInMode.Off && use?.used == true)

/** The details a host answer carries, as the pure copy takes them. */
internal fun detailsOf(site: String?, source: String?): DownloadErrorDetails = DownloadErrorDetails(site, source)

/** A read answer that failed, for the host to build without repeating the fields. */
internal fun failedRead(code: String, site: String? = null, source: String? = null): ReadAnswer =
    ReadAnswer(ok = false, code = code, details = detailsOf(site, source))

/** A read answer that found a video. */
internal fun readInfo(info: DownloadInfo, readAt: Long, signIn: SignInUse? = null): ReadAnswer = ReadAnswer(ok = true, info = info, readAt = readAt, signIn = signIn)
