package com.maglev.engine.videosites

import android.content.Context
import android.net.Uri
import android.util.Log
import com.maglev.engine.CodecProbe
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.R
import com.maglev.engine.news.News
import com.maglev.engine.service.BackgroundStart
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.share.LinkSignIn
import com.maglev.engine.share.QuickShareAdd
import com.maglev.engine.share.QuickSharePrefs
import com.maglev.engine.share.QuickVideoFlow
import com.maglev.engine.share.QuickShareText
import com.maglev.engine.share.VideoErrorSteps
import com.maglev.engine.share.backgroundPostSpec
import com.maglev.engine.share.privatePostSpec
import com.maglev.engine.storage.AllFilesAccess
import com.maglev.engine.text
import com.maglev.engine.util.Json
import com.maglev.engine.videosites.signin.SignInCodes
import com.maglev.engine.videosites.signin.SignInGrants
import com.maglev.engine.videosites.signin.SignInSites
import org.json.JSONObject
import java.util.Collections
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The Quick card's background job ([model](../../../../../../../../../../specs/video-sites-quick/QuickCard.tla)): a
 * Download tapped on the card, written to disk before the card closes and run under the foreground service until the
 * video is added or a notification says why not. Each model action is one function here, each write under
 * [VideoWork.lock]:
 *
 * - [create] is `YouTapDownload`: the job is saved as `reading` when the card's read still runs (the read is handed
 *   over, so it isn't read twice), `adding` with the card's answer when that answer is fresh, or `waiting` when it is
 *   10 minutes old or older (its file links may have expired).
 * - [startRead] is `JobStartsRead`, [read] is the job's `ReadAnswers` or `JobHardLimit` (3 minutes), [add] is
 *   `JobAdds` (the add and its result written under one lock) and [lookUp] is `JobLooksUp`.
 * - A job is `added` by deleting its file; `failed` keeps a line on Transfers and posts a notification with the reason
 *   and one action, so a muted channel can't hide it.
 * - After Android closed Maglev, a job saved by another process ([PROC]) at `reading` reads again, and one at `adding`
 *   looks in Transfers before a single add. A whole-post job resumes handing off to its queue, which replaces the job.
 */
object VideoJobs {
    private const val TAG = "MaglevVideoJob"
    /** The job's read limit, as the card's: a site that never answers ends on "took too long". */
    const val READ_LIMIT_MS = 3 * 60 * 1000L
    /** How long a job waits for the server to say whether the link is a file ([askForFile]), as long as the card does. */
    private const val ASK_MS = 15_000L

    /** This process. A job saved by another one was cut off when Android closed Maglev. */
    private val PROC = VideoWork.newId("proc")

    private val running: MutableSet<String> = Collections.synchronizedSet(HashSet())
    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "maglev-job-timer").apply { isDaemon = true } }

    private val QUALITIES = setOf("best", "2160p", "1440p", "1080p", "720p", "480p", "360p", "audio")

    private fun holderOf(id: String) = "job-$id"

    /** The card can have completed an automatic account retry before the tap, even without an explicit grant. */
    internal fun canUseAnswer(noSession: Boolean, account: Boolean, answer: String): Boolean =
        !noSession || runCatching { JSONObject(answer).optBoolean(VideoSites.READ_WITH_ACCOUNT) == account }.getOrDefault(false)

    // Older jobs set "account" even after automatic sign-in. Only the new, card-specific marker is consent.
    private fun explicitAccount(j: JSONObject): Boolean =
        j.opt("explicitAccount") == true && j.optString("postGeneration") == SignInGrants.postGeneration()

    internal fun readMode(j: JSONObject): String = when {
        !j.optBoolean("noSession") -> j.optString("signIn", VideoSites.SIGN_IN_AUTO)
        explicitAccount(j) -> VideoSites.SIGN_IN_ON
        else -> VideoSites.SIGN_IN_OFF
    }

    /** Older jobs could persist an account answer. Retain the clip choice and force a new read before adding. */
    internal fun discardAccountAnswer(j: JSONObject): Boolean {
        if (!j.optBoolean("noSession")) return false
        val answer = j.optString("answer")
        if (!j.optBoolean("account") && (answer.isEmpty() || canUseAnswer(true, explicitAccount(j), answer))) return false
        j.remove("account")
        j.remove("explicitAccount")
        j.remove("answer")
        j.remove("readAt")
        j.remove("answerRoute")
        j.remove("title")
        return true
    }

    /**
     * `YouTapDownload`. Writes the job (synced) and starts it; the card closes after this returns. [cardHolder] is the
     * card's read when it still runs, [answer] and [readAt] the card's answer when it has one. Null when the job
     * couldn't be saved, so the card stays and says so. [signIn] is `auto` or `off`. A private job can separately retain
     * the card's explicit per-video retry, proved by the native holder or a completed explicit answer. [anyway]
     * is Download anyway on a card that showed "Not enough space": the job skips its own space check, and keeps that
     * across a retry or a restart because it is saved with the job. [file] is a file the server named while the card still
     * read the page: it is saved with the job too, and added when the read finds no video or sound. [askFile]: the server
     * hadn't answered the card by the tap, so the job asks it before it ends without a video. [noSession]: private browsing
     * held the browser's sign-in back at the tap or during the card read. [account]: [answer] was read with your account
     * because you asked for it there.
     */
    fun create(
        c: Context, url: String, title: String?, quality: String, cardHolder: String?, answer: String?, readAt: Long?,
        signIn: String? = null, anyway: Boolean = false, queued: Boolean = false, videoOnly: Boolean = false, audioOnly: Boolean = false,
        file: QuickShareAdd.Info? = null, askFile: Boolean = false, noSession: Boolean = false, account: Boolean = false,
        postGeneration: String? = null, answerRoute: String? = null,
    ): String? {
        val id = VideoWork.newId("job")
        val now = System.currentTimeMillis()
        val usable = answer != null && canUseAnswer(noSession, account, answer)
        val fresh = usable && readAt != null && now - readAt in 0 until VideoSites.FRESH_MS
        val state = when {
            cardHolder != null -> "reading"
            fresh -> "adding"
            else -> "waiting"
        }
        val j = JSONObject()
            .put("id", id)
            .put("kind", "job")
            .put("url", url)
            .put("title", if (noSession && !usable) "" else title.orEmpty())
            .put("quality", quality.takeIf { it in QUALITIES } ?: "best")
            .put("signIn", if (signIn == VideoSites.SIGN_IN_OFF) VideoSites.SIGN_IN_OFF else VideoSites.SIGN_IN_AUTO)
            .put("state", state)
            .put("proc", PROC)
            .put("createdAt", now)
        if (anyway) j.put("anyway", true)
        // Add to queue: the video is added paused, so it waits on Transfers under Not started. Saved with the job, so a
        // retry or a restart still adds it paused.
        if (queued) j.put("queued", true)
        // Quality alone cannot distinguish Video from a share submitted before the post was read.
        if (videoOnly) j.put("videoOnly", true)
        if (audioOnly) j.put("audioOnly", true)
        rememberTap(j, file, askFile, noSession)
        if (noSession && ((usable && account) || (cardHolder != null && VideoSites.hasExplicitCardChoice(cardHolder, url)))) {
            j.put("explicitAccount", true)
            if (postGeneration != null) j.put("postGeneration", postGeneration)
        }
        capturePostVideo(j, answer)
        if (state == "adding") {
            j.put("answer", answer).put("readAt", readAt).put("answerRoute", answerRoute)
        }
        // A stale answer is read again past the 10-minute read cache.
        if (state == "waiting") j.put("fresh", true)
        try {
            News.admitting(c) {
                synchronized(VideoWork.lock) {
                    VideoWork.save(c, j)
                    if (cardHolder != null) VideoSites.handoffToJob(cardHolder, holderOf(id), url, noSession)
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't save the job: ${t.javaClass.simpleName}")
            return null
        }
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c, id)
        return id
    }

    /**
     * Saves with job [j] the file it may end on, and whether private browsing was open at the tap: the private tab may be
     * closed, or Maglev started again, before the job ends. Only an explicit choice can enable an account for the video.
     * Stats keeps no site, and any fallback file still goes without the normal session.
     */
    internal fun rememberTap(j: JSONObject, file: QuickShareAdd.Info?, askFile: Boolean, noSession: Boolean) {
        if (file != null) j.put("file", namedFile(file))
        if (askFile) j.put("askFile", true)
        j.put("noSession", noSession)
        if (noSession) j.put("signIn", VideoSites.SIGN_IN_OFF)
    }

    private fun namedFile(file: QuickShareAdd.Info): JSONObject = JSONObject()
        .put("name", file.name ?: "").put("mime", file.mime).put("plan", file.plan)

    /** What [rememberTap] saved, for a file. A job from a version that didn't save it goes by what is true [now]. */
    internal fun noSessionOf(j: JSONObject, now: () -> Boolean): Boolean = if (j.has("noSession")) j.optBoolean("noSession") else now()

    /** For a route that opens a private job's link again: that screen reads it as one from a private tab. */
    internal fun privateParam(held: Boolean): String = if (held) "&private=1" else ""

    /** What [createDirect] did with a share. */
    sealed class Direct {
        /** The job is on disk. [serviceStarted] is false when Android refused the foreground service from the share. */
        class Added(val id: String, val serviceStarted: Boolean) : Direct()
        /** A job for this page link is still waiting, reading or adding: no second one. */
        object Already : Direct()
        /** The job couldn't be written. The share opens the card instead, so it is never lost quietly. */
        object Failed : Direct()
    }

    /**
     * `YouShareDirect`: a share with Download right away on. The check for a live job of the same page link and the
     * write are one step under [VideoWork.lock]: two shares of one link from two apps reach two activity instances, and
     * a check outside the lock would let both write a job. The job starts at `waiting` and may use the read cache, as
     * nothing was read for it yet. [quality] is the Video quality setting's height, or `audio`.
     */
    fun createDirect(c: Context, url: String, title: String?, quality: String): Direct {
        News.noteNewsUse(c, "video")
        val id = VideoWork.newId("job")
        val j = JSONObject()
            .put("id", id)
            .put("kind", "job")
            .put("url", url)
            .put("title", title ?: "")
            .put("quality", quality.takeIf { it in QUALITIES } ?: "best")
            .put("signIn", VideoSites.SIGN_IN_AUTO)
            .put("state", "waiting")
            .put("proc", PROC)
            .put("createdAt", System.currentTimeMillis())
        rememberTap(j, null, askFile = false, noSession = LinkSignIn.heldBack(c))
        val already = try {
            News.admitting(c) {
                synchronized(VideoWork.lock) {
                    val live = VideoWork.all(c).any {
                        it.optString("kind") == "job" && it.optString("state") in BUSY && VideoWork.pageLinkMatches(it.optString("url"), url)
                    }
                    if (!live) VideoWork.save(c, j)
                    live
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't save the job: ${t.javaClass.simpleName}")
            return Direct.Failed
        }
        if (already) return Direct.Already
        val started = BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c, id)
        return Direct.Added(id, started)
    }

    /** How long Undo can still take back a download the job added. The bar never stays longer than this. */
    const val RECENT_ADD_MS = 30_000L

    /**
     * The download each single-download job added, kept in memory for [RECENT_ADD_MS] so Undo can remove it.
     * A post's queue carries its own receipt under the original job id.
     */
    internal class RecentAdd(val downloadId: String, private val transferInstance: String?, val at: Long) {
        private var admitted = false
        private var settled: Map<String, Any?>? = null

        @Synchronized
        fun cancel(tapped: Long, remove: (String, String) -> Map<String, Any?>): Map<String, Any?> {
            settled?.let { return it }
            if (!admitted && tapped - at >= RECENT_ADD_MS) return undoUnconfirmed()
            admitted = true
            val instance = transferInstance?.takeIf { it.isNotBlank() }
            val result = if (instance == null) undoUnconfirmed() else try {
                remove(downloadId, instance)
            } catch (t: Exception) {
                Log.w(TAG, "couldn't remove the added download: ${t.javaClass.simpleName}")
                Json.failure("INTERNAL", "Couldn't finish Undo. Try again.")
            }
            if (result["ok"] == true || result["code"] in setOf("STALE_TRANSFER", "NOT_FOUND") ||
                (result["details"] as? Map<*, *>)?.get("row_removed") == true) settled = result
            return result
        }
    }

    private fun undoUnconfirmed() = Json.failure("STALE_TRANSFER", "Couldn't finish Undo. Check Transfers.")
    private val recentAdds = java.util.concurrent.ConcurrentHashMap<String, RecentAdd>()

    /** Stop the job, or remove the exact download its completed add returned. */
    fun cancel(c: Context, id: String): Map<String, Any?> {
        var wasReading = false
        var addedQueue: String? = null
        var removedJob = false
        var uncertainAdd = false
        val tapped = System.currentTimeMillis()
        val added = synchronized(VideoWork.lock) {
            val j = VideoWork.load(c, id)
            if (j == null) {
                recentAdds[id]
            } else if (PlaylistQueue.isJobReceipt(j, id)) {
                if (j.optString("state") != "undoing" && !j.optBoolean("undoRetryable") &&
                    tapped - j.getLong("createdAt") >= RECENT_ADD_MS) return undoUnconfirmed()
                addedQueue = id
                null
            } else {
                if (j.optString("kind") != "job") return Json.failure("INVALID_STATE", "Not a video job.")
                val state = j.optString("state")
                wasReading = state == "reading"
                val receipt = recentAdds[id]
                uncertainAdd = state == "adding" && receipt == null
                VideoWork.delete(c, id)
                removedJob = true
                receipt
            }
        }
        addedQueue?.let { return PlaylistQueue.takeBack(c, it) }
        if (wasReading) VideoSites.cancel(holderOf(id))
        VideoNotices.cancel(c, id)
        if (added != null) return added.cancel(tapped) { download, instance ->
            EngineHost.removeDownload(download, deleteFiles = true, transferInstance = instance)
        }
        if (uncertainAdd) return undoUnconfirmed()
        return if (removedJob) mapOf("ok" to true) else Json.failure("NOT_FOUND", "Couldn't finish Undo. Check Transfers.")
    }

    /** Runs every job on disk that still has work, except those Stop Maglev holds. Safe to call any number of times. */
    fun resume(c: Context) {
        val ids = synchronized(VideoWork.lock) {
            val held = EngineHost.videoHeldIds(c)
            VideoWork.all(c).filter { it.optString("kind") == "job" && it.optString("state") in BUSY && it.optString("id") !in held }.map { it.optString("id") }
        }
        ids.forEach { kick(c, it, byUser = false) }
    }

    /** The notification's Try again: a failed job reads again (past the read cache). */
    fun retry(c: Context, id: String) {
        val ok = News.admitting(c) {
            synchronized(VideoWork.lock) {
                val j = VideoWork.load(c, id) ?: return@synchronized false
                if (j.optString("state") != "failed") return@synchronized false
                if (j.optString("code") == "CHECK_LINK") j.optJSONObject("file")?.remove("plan")
                preservePostVideo(j)
                j.put("state", "waiting").put("fresh", true).put("proc", PROC)
                j.remove("code"); j.remove("message"); j.remove("action"); j.remove("site"); j.remove("source")
                VideoWork.save(c, j)
                true
            }
        }
        if (!ok) return
        VideoNotices.cancel(c, id)
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c, id)
    }

    private val BUSY = setOf("waiting", "reading", "adding")

    /**
     * One runner thread per job; a job already running here isn't started twice. [byUser]: you started the job or tapped
     * Try again, so a hold Stop Maglev put on this job ends; other held jobs stay held.
     */
    private fun kick(c: Context, id: String, byUser: Boolean = true) {
        if (byUser) EngineHost.unholdVideo(c, id)
        if (!running.add(id)) return
        Thread({
            var clean = false
            try {
                run(c.applicationContext, id)
                clean = true
            } catch (t: Throwable) {
                // Something unexpected still ends on a notification, never on a silent stop.
                // The class only: a read's own text can be yt-dlp's, which can hold the account's cookies.
                Log.w(TAG, "job failed: ${(t as? VideoSites.VideoSitesException)?.code ?: t.javaClass.simpleName}")
                // Saving the failure can fail too, on full storage. The job stays on disk as it was and runs at the next start.
                AllFilesAccess.catchingFileFailure { fail(c, id, VideoSites.FAILED) }
            } finally {
                readSlots.release(id)
                running.remove(id)
                EngineHost.pollNow()
            }
            // A Try again that landed while this thread was leaving had its `kick` refused (the id still counted as
            // running). Looking again after the id is released closes that gap. Only after a clean run, so a failure
            // that could not be saved can't loop.
            if (clean && !EngineHost.videoHeld(c, id) && synchronized(VideoWork.lock) { (VideoWork.load(c, id)?.optString("state") ?: "") in BUSY }) {
                kick(c, id, byUser = false)
            }
        }, "maglev-job").start()
    }

    private fun run(c: Context, id: String) {
        // Stop Maglev holds this job: it stays as it is on disk, and the engine is never started again for it.
        if (EngineHost.videoHeld(c, id)) return
        if (!QuickShareAdd.startEngine(c)) {
            fail(c, id, "ENGINE_UNAVAILABLE")
            return
        }
        while (true) {
            if (EngineHost.videoHeld(c, id)) return
            val j = synchronized(VideoWork.lock) { VideoWork.load(c, id) } ?: return
            val cutOff = j.optString("proc") != PROC
            when (j.optString("state")) {
                "waiting" -> if (!awaitReadSlot(c, id) || !startRead(c, id)) return
                // A read cut off by Android closing Maglev died with it: read again.
                "reading" -> if (!read(c, j, fresh = cutOff || j.optBoolean("fresh"))) return
                "adding" -> if (cutOff) { if (!lookUp(c, id)) return } else if (!add(c, id)) return
                else -> return
            }
        }
    }

    /**
     * Jobs whose yt-dlp read runs or is about to. Each read is a heavy process, so a job at `waiting` starts its read
     * only while fewer than Active downloads (Settings › Speed and sharing) are running; the rest wait at `waiting`
     * ("Waiting to start…" in Transfers). Reads are counted apart from downloads, so a read never waits behind downloads
     * already running. A read handed over by the card or resumed at `reading` is counted but never held back, and a
     * lower setting never stops a read that started. In memory only: it changes nothing on disk.
     */
    internal val readSlots = ReadSlots()

    internal fun readLimit(): Int = try {
        (EngineHost.call { NativeCore.nativeGetEffectiveConfig() }["max_active_downloads"] as? Number)?.toInt()?.takeIf { it > 0 }
    } catch (t: Throwable) {
        null
    } ?: 3

    /** Waits for a read slot. False when the job moved on while it waited (Undo or Cancel). */
    private fun awaitReadSlot(c: Context, id: String): Boolean {
        var limit = readLimit()
        var refreshAt = android.os.SystemClock.elapsedRealtime() + 10_000
        while (true) {
            if (EngineHost.videoHeld(c, id)) return false
            if (synchronized(VideoWork.lock) { VideoWork.load(c, id)?.optString("state") } != "waiting") return false
            if (readSlots.awaitAvailable(id, limit)) return true
            // Timeout still observes cancellations and setting changes without a slot release.
            val now = android.os.SystemClock.elapsedRealtime()
            if (now >= refreshAt) {
                limit = readLimit()
                refreshAt = now + 10_000
            }
        }
    }

    /** Applies [change] to job [id] on disk while it is at [from]. False when it moved on (or is gone). */
    private fun step(c: Context, id: String, from: String, change: (JSONObject) -> Unit): Boolean = synchronized(VideoWork.lock) {
        val j = VideoWork.load(c, id) ?: return false
        if (j.optString("state") != from) return false
        change(j)
        j.put("proc", PROC)
        VideoWork.save(c, j)
        true
    }

    /** Check the old process before step records the current one. */
    private fun startRead(c: Context, id: String): Boolean = step(c, id, "waiting") {
        beginVideoRead(it, PROC)
    }

    /**
     * The job's read: joins the card's read it took over, or reads. A video becomes `adding` with its answer; a playlist
     * or an error ends on a notification; the 3-minute limit kills the read and ends on "took too long".
     */
    private fun read(c: Context, j: JSONObject, fresh: Boolean): Boolean {
        val id = j.getString("id")
        val url = j.getString("url")
        if (VideoHosts.isPlaylist(c, url)) { playlist(c, id); return false }
        preservePostVideo(j)
        if (postVideoId(j) == "") {
            fail(c, id, VideoSites.VIDEO_UNAVAILABLE, readChoice = j)
            return false
        }
        val holder = holderOf(id)
        readSlots.countRunning(id)
        // Cancel deletes the job under this lock and then kills the read by its holder. Checking the job and reserving
        // the holder in one step means a Cancel in between either leaves no job here (no read starts) or finds the
        // reservation to cancel; otherwise a cancelled job's read would run to its time limit.
        val alive = synchronized(VideoWork.lock) {
            val here = VideoWork.load(c, id) != null
            if (here) VideoSites.reserve(holder)
            here
        }
        if (!alive) {
            readSlots.release(id)
            return false
        }
        // A restored job may predate the local feature history.
        News.noteNewsUse(c, "video")
        val timedOut = AtomicBoolean(false)
        val limit = timer.schedule({ timedOut.set(true); VideoSites.cancel(holder) }, READ_LIMIT_MS, TimeUnit.MILLISECONDS)
        val hidden = j.optBoolean("noSession")
        var explicit = hidden && explicitAccount(j)
        var postReadSite: String? = null
        var cachedAt: Long? = null
        var answerRoute: String? = null
        val trimmed = try {
            val readUrl = if (!postVideoId(j).isNullOrBlank()) VideoHosts.postLink(url) else url
            val first = JSONObject(VideoSites.read(c, readUrl, holder, fresh, null, readMode(j), privateRead = hidden,
                accountGeneration = j.optString("postGeneration").takeIf { explicit }).also { answer ->
                cachedAt = answer.cachedAt
                answerRoute = answer.routeId
                if (hidden && answer.signIn.explicit && answer.signIn.used) explicit = explicitAccount(j)
                if (explicit && answer.signIn.used) postReadSite = answer.signIn.site
            }.json)
            if (first.optString("_type") == "playlist") first else resolvePostVideo(j, first) { position ->
                // The first read released its reservation. Cancel either finds this one or removes the job before we reserve.
                val reserved = synchronized(VideoWork.lock) {
                    if (timedOut.get() || VideoWork.load(c, id)?.optString("state") != "reading" || EngineHost.videoHeld(c, id)) {
                        false
                    } else {
                        VideoSites.reserve(holder)
                        true
                    }
                }
                if (!reserved || timedOut.get()) {
                    if (reserved) VideoSites.cancel(holder)
                    throw VideoSites.VideoSitesException(VideoSites.CANCELLED, "Stopped.")
                }
                val mode = readMode(j)
                cachedAt = null // The selected video gets its own fresh read.
                JSONObject(VideoSites.read(c, VideoHosts.photoLink(url, position), holder, fresh = true, signIn = mode, privateRead = hidden,
                    accountGeneration = j.optString("postGeneration").takeIf { hidden && mode == VideoSites.SIGN_IN_ON }).also { answerRoute = it.routeId }.json)
            } ?: throw VideoSites.VideoSitesException(VideoSites.VIDEO_UNAVAILABLE, "Couldn't verify the selected video. Open the post and pick it again.")
        } catch (e: VideoSites.VideoSitesException) {
            // The read is over: asking for a file below must not run into its limit.
            limit.cancel(false)
            when {
                e.code == VideoSites.CANCELLED && EngineHost.videoHeld(c, id) -> Unit
                addKnownFile(c, id, notRead = timedOut.get() || ReaderSites.notRead(e.code)) -> Unit
                timedOut.get() -> fail(c, id, VideoSites.READ_TIMEOUT)
                // Nothing else kills a job's read, so a kill here is a read that went wrong: it still ends visibly.
                e.code == VideoSites.CANCELLED -> fail(c, id, VideoSites.FAILED)
                else -> fail(c, id, e.code, site = e.site, source = e.source, readChoice = j)
            }
            return false
        } finally {
            limit.cancel(false)
            readSlots.release(id)
        }
        if (trimmed.optString("_type") == "playlist") {
            if (addKnownFile(c, id)) return false
            if (postVideoId(j) != null) fail(c, id, VideoSites.VIDEO_UNAVAILABLE) else playlist(c, id)
            return false
        }
        val title = trimmed.optString("title").trim()
        return step(c, id, "reading") {
            savePostVideoChoice(j, it)
            it.put("answerRoute", answerRoute)
            it.put("state", "adding").put("answer", trimmed.toString()).put("readAt", cachedAt ?: System.currentTimeMillis())
            it.remove("fresh")
            it.remove("account")
            it.put("postReadSite", postReadSite)
            if (explicit && explicitAccount(it) && trimmed.optBoolean(VideoSites.READ_WITH_ACCOUNT)) it.put("explicitAccount", true)
            else it.remove("explicitAccount")
            if (title.isNotEmpty()) it.put("title", title)
        }
    }

    /** Rebuild the same choices for both the original add and recovery after a process restart. */
    private fun savedInfo(c: Context, raw: JSONObject): VideoSiteInfo.Info? = try {
        VideoSiteInfo.build(raw, QuickSharePrefs.soundLanguage(c), CodecProbe.get(c)) { VideoHosts.siteOf(VideoHosts.all(c), it) != null }
    } catch (_: Exception) { null }

    /** Save a legacy clip choice before consulting or changing Transfers, even when the saved read is still fresh. */
    private fun loadAddingJob(c: Context, id: String): JSONObject? = synchronized(VideoWork.lock) {
        val j = VideoWork.load(c, id) ?: return null
        if (j.optString("state") != "adding") return null
        if (preservePostVideo(j)) VideoWork.save(c, j)
        j
    }

    private class TransferPage(
        private val original: String, result: JSONObject?, info: VideoSiteInfo.Info,
        private val postVideo: PostMediaAdmission?, pinned: Boolean,
    ) {
        val spotlight = result?.let { SnapchatSpotlight.verifiedPage(original, it) }
        val page = spotlight ?: postVideo?.position?.let { VideoHosts.photoLink(original, it) } ?: original
        val mixed = info.mixed || pinned
        val ordinaryVideo = !mixed && info.photos.isEmpty() && info.videoItems.isEmpty()

        fun videoReceipt(): Map<String, Any?>? =
            if (mixed) postVideo?.let { mapOf("origin" to it.entryId) } else emptyMap()

        fun checkedAdd(added: Map<String, Any?>, downloads: List<Map<String, Any?>>, link: String): Map<String, Any?> =
            postVideo?.checkedAdd(added, downloads, link) ?: added

        fun matches(row: Map<String, Any?>, audio: Boolean): Boolean {
            if (spotlight != null) return SnapchatSpotlight.matches(row, original, spotlight) && isSound(row) == audio
            if (mixed && !audio) return postVideo?.hasCopy(listOf(row)) == true
            return VideoWork.pageLinkMatches(row["page_url"] as? String, original) && isSound(row) == audio
        }
    }

    /**
     * `JobLooksUp`: a job at `adding` when Android closed Maglev may have reached the engine just before. Found in
     * Transfers by its page link, it's added; otherwise this process adds it now.
     */
    private fun lookUp(c: Context, id: String): Boolean {
        val j = loadAddingJob(c, id) ?: return false
        val url = j.getString("url")
        val result = runCatching { JSONObject(j.getString("answer")) }.getOrNull()
        val quality = j.optString("quality", "best")
        val videoOnly = j.optBoolean("videoOnly")
        val audioOnly = j.optBoolean("audioOnly")
        val info = result?.let { savedInfo(c, it) }
        // A single transfer from this page cannot finish a whole post. If the answer cannot be rebuilt, let add
        // reread or report the missing format instead of guessing what the job was trying to save.
        if (info == null || queuePost(info, quality, videoOnly, audioOnly)) return step(c, id, "adding") { }
        val transfer = TransferPage(url, result, info, postVideoAdmission(j, info), postVideoId(j) != null)
        val (sound, picture) = kindFor(info, quality, QuickSharePrefs.audio(c), QuickSharePrefs.videoQuality(c), videoOnly, audioOnly)
        if (sound == null && picture == null) return step(c, id, "adding") { }
        val audio = sound != null
        if (!audio && transfer.videoReceipt() == null) return step(c, id, "adding") { }
        val list = EngineHost.call { NativeCore.nativeListTorrents() }
        val downloads = if (list["ok"] == true) Json.list(list["downloads"]) else emptyList()
        if (downloads.any { transfer.matches(it, audio) }) {
            synchronized(VideoWork.lock) {
                if (VideoWork.load(c, id)?.optString("state") != "adding") return false
                VideoWork.delete(c, id)
                clearFailedFor(c, j, audio, transfer.ordinaryVideo)
            }
            return false
        }
        return step(c, id, "adding") { }
    }

    /**
     * `JobAdds`: picks the quality in Kotlin and adds the download; the add and its result are written under one lock.
     * An answer 10 minutes old (the job sat on disk across a restart) is read again first, since its file links may
     * have expired.
     */
    private fun add(c: Context, id: String): Boolean {
        val j = loadAddingJob(c, id) ?: return false
        val url = j.getString("url")
        // Crash recovery has already checked the receipt. Only now discard a legacy account answer so
        // a completed add is never repeated and its signed links can never be sent to another download.
        val discarded = discardAccountAnswer(j)
        val readAt = j.optLong("readAt", 0L)
        val answer = j.optString("answer").ifEmpty { null }
        fun reread(): Boolean = step(c, id, "adding") {
            preservePostVideo(it)
            it.put("state", "waiting").put("fresh", true)
            if (discarded) {
                it.remove("account")
                it.remove("explicitAccount")
                it.remove("title")
            }
            it.remove("answer")
            it.remove("readAt")
            it.remove("answerRoute")
        }
        if (answer == null || System.currentTimeMillis() - readAt !in 0 until VideoSites.FRESH_MS ||
            !VideoSites.routeMatches(j.optString("answerRoute"))) return reread()
        val result = runCatching { JSONObject(answer) }.getOrNull()
        val hidden = j.optBoolean("noSession")
        // VideoEmbed fetches the thumbnail in the tags even when no audio cover was requested.
        val info = result?.let { savedInfo(c, it) }?.let { info -> if (hidden) info.copy(thumbnail = null) else info }
        val quality = j.optString("quality", "best")
        val videoOnly = j.optBoolean("videoOnly")
        val audioOnly = j.optBoolean("audioOnly")
        // Pictures are no video, so they never replace a file the server named.
        val noVideo = info?.options.isNullOrEmpty()
        if (noVideo && addKnownFile(c, id)) return false
        // The default for a mixed post submitted without the chooser is to save all identifiable items.
        if (info != null && queuePost(info, quality, videoOnly, audioOnly)) {
            // A Stop Maglev since the read holds the job here, as at the add below: its photos aren't handed on.
            if (synchronized(VideoWork.lock) { EngineHost.videoAddHeld(c, id) }) return false
            return addPhotos(c, j, info, withVideos = info.mixed, queued = j.optBoolean("queued"))
        }
        val account = hidden && explicitAccount(j)
        val hold: Map<String, Any?> = if (j.optBoolean("queued")) mapOf("paused" to true, "queued" to true) else emptyMap()
        val (audio, option) = if (info == null) null to null
        else kindFor(info, quality, QuickSharePrefs.audio(c), QuickSharePrefs.videoQuality(c), videoOnly, audioOnly)
        if (info == null || (audio == null && option == null)) {
            if (noVideo || !addKnownFile(c, id)) fail(c, id, "SITE_NO_FORMAT")
            return false
        }
        val transfer = TransferPage(url, result, info, postVideoAdmission(j, info), postVideoId(j) != null)
        val videoReceipt = if (audio != null) emptyMap() else transfer.videoReceipt()
        if (videoReceipt == null) { fail(c, id, VideoSites.VIDEO_UNAVAILABLE); return false }
        // Queue and Download anyway defer a shortage, but cannot change the card format.
        val checkRoom = !j.optBoolean("anyway") && !j.optBoolean("queued")
        val output = audio?.outputBytes ?: option?.outputBytes
        val need = audio?.needBytes ?: option?.estBytes
        if (need != null && (checkRoom || output != null)) {
            val low = QuickShareAdd.lowSpace(need, output)
            if (low != null && (low.tooBigForCard || checkRoom)) {
                if (low.tooBigForCard) fail(c, id, FILE_TOO_LARGE)
                else fail(c, id, NO_SPACE, VideoSiteInfo.bytes(low.shortfallBytes))
                return false
            }
        }
        // The engine's own duplicate check compares file links, and a video site's file links change on every read, so a
        // video already in Transfers is found by its page link and kind instead.
        if (inTransfers(transfer, audio != null)) { alreadyIn(c, id, audio != null, transfer.ordinaryVideo); return false }
        // The picture is fetched before the lock, so a slow thumbnail never holds what the lock protects.
        val cover = if (!hidden && audio?.wantsCover == true) CoverFetch.pending(c, info.thumbnail, null, j.optString("answerRoute")) else null
        try {
            val probe = VideoStreams.probe(audio, option) {
                synchronized(VideoWork.lock) {
                    val current = VideoWork.load(c, id) ?: return false
                    if (current.optString("state") != "adding" || EngineHost.videoAddHeld(c, id)) return false
                    if (!VideoSites.routeMatches(j.optString("answerRoute"))) return reread()
                }
            }
            synchronized(VideoWork.lock) {
                val fresh = VideoWork.load(c, id) ?: return false
                if (fresh.optString("state") != "adding") return false
                // Stop Maglev, tapped during the read: the job stays at `adding` (EngineHost.videoAddHeld).
                if (EngineHost.videoAddHeld(c, id)) return false
                // Another job for this page link may have added it since the check above: one live job at a time is not
                // enough when a failed job is retried beside a new share, so look again right before the add.
                if (inTransfers(transfer, audio != null)) { alreadyIn(c, id, audio != null, transfer.ordinaryVideo); return false }
                if (!VideoSites.routeMatches(j.optString("answerRoute"))) return reread()
                val added = if (audio != null) {
                    AudioAdd.add(info, audio, transfer.page, null, cover?.path, extra = hold, noSite = hidden, account = account, probe = probe)
                } else {
                    val row = option!!
                    val extra = hold + videoReceipt
                    if (row.stream != null) VideoStreams.add(info, row, transfer.page, null, extra = extra, noSite = hidden, account = account, probe = probe)
                    else EngineHost.addDownload(row.video.url, VideoSiteInfo.addOptions(info, row, transfer.page, null, noSite = hidden, account = account) + extra)
                }
                cover?.added(c, added)
                // A collision proves this item only by its mark, or by the same file link on a download saved before marks.
                val res = if (added["code"] == DUPLICATE && audio == null && transfer.mixed) {
                    transfer.checkedAdd(added, transfers(), option!!.video.url)
                } else added
                when {
                    res["ok"] == true -> {
                        val instance = res["transferInstance"] as? String
                        newDownloadId(res)?.let { remember(id, it, instance) }
                        VideoWork.delete(c, id)
                        clearFailedFor(c, fresh, audio != null, transfer.ordinaryVideo)
                    }
                    res["code"] == DUPLICATE -> alreadyIn(c, id, audio != null, transfer.ordinaryVideo)
                    else -> {
                        val ended = (res["code"] as? String) ?: VideoSites.FAILED
                        markFailed(fresh, ended)
                        VideoWork.save(c, fresh)
                        // Posted under the lock Cancel deletes under, so a cancelled job can't get its alert back.
                        notify(c, fresh, ended, null)
                    }
                }
            }
        } finally {
            cover?.close()
        }
        return false
    }

    /**
     * Download was tapped before the server had said what the link is, and the read found no video: the job asks it now, once
     * and outside the lock. A file it names is saved with the job, like one the card knew. Any other answer leaves the job to
     * say how its read ended, and a Try again asks once more after its own read.
     */
    private fun askForFile(c: Context, id: String) {
        val url = synchronized(VideoWork.lock) {
            VideoWork.load(c, id)?.takeIf { it.optBoolean("askFile") && it.optString("state") in BUSY && !EngineHost.videoAddHeld(c, id) }?.getString("url")
        } ?: return
        val file = (QuickShareAdd.askServer(url, ASK_MS, mayBePage = false) as? QuickShareAdd.Answer.File)?.info ?: return
        synchronized(VideoWork.lock) {
            val j = VideoWork.load(c, id) ?: return
            if (j.optString("state") !in BUSY) return
            j.put("file", namedFile(file))
            j.remove("askFile")
            VideoWork.save(c, j)
        }
    }

    /**
     * Ends a job whose read found no video or sound on the file the server named, to the card or now ([askForFile]), when
     * there is one: the add and its result are written under one lock, as in [add]. False when there is no file, or the job is
     * gone. An add cut off before the job was deleted reads again, and the engine then knows the link. [notRead]: the read
     * failed before it could say what the page holds. A site's JSON, script, XML or text is then not saved as the media: the
     * job says why it stopped and keeps the file for a Try again whose read finds that the page holds nothing.
     */
    private fun addKnownFile(c: Context, id: String, notRead: Boolean = false): Boolean {
        askForFile(c, id)
        return addNamedFile(c, id, notRead)
    }

    private fun addNamedFile(c: Context, id: String, notRead: Boolean): Boolean = synchronized(VideoWork.lock) {
        val j = VideoWork.load(c, id) ?: return false
        val file = j.optJSONObject("file")
        if ((file == null && !j.optBoolean("askFile")) || j.optString("state") !in BUSY) return false
        // Stop Maglev holds the job as it is, also when it may still have to ask.
        if (EngineHost.videoAddHeld(c, id)) return true
        if (file == null || (notRead && isPageData(c, j))) return false
        val info = QuickShareAdd.Info(
            file.optString("name"), null, null, null,
            mime = file.optString("mime").ifEmpty { null }, plan = file.optString("plan").ifEmpty { null },
        )
        val res = QuickShareAdd.addNamed(
            c, j.getString("url"), info, paused = j.optBoolean("queued"), noSession = noSessionOf(j) { LinkSignIn.heldBack(c) },
        )
        val code = res["code"] as? String
        if (res["ok"] == true || code == DUPLICATE) {
            // Posted before the delete, under the lock Cancel deletes under, so a cancelled job gets no notice.
            if (code == DUPLICATE) notify(c, j, DUPLICATE, null)
            newDownloadId(res)?.let { remember(id, it, res["transferInstance"] as? String) }
            VideoWork.delete(c, id)
        } else {
            val ended = code ?: VideoSites.FAILED
            markFailed(j, ended)
            VideoWork.save(c, j)
            notify(c, j, ended, null)
        }
        true
    }

    /** The file job [j] knows of is data from a site whose pages the reader takes, so most likely not what you asked for. */
    private fun isPageData(c: Context, j: JSONObject): Boolean {
        val file = j.optJSONObject("file") ?: return false
        return ReaderSites.isData(file.optString("mime"), file.optString("name")) && ReaderSites.mayBePage(c, j.optString("url"))
    }

    /** A private job can only pass on an account used for this post before revocation. */
    internal fun privateJobPost(j: JSONObject, post: Map<String, Any?>): Map<String, Any?> =
        postQueueSpec(post, j.optString("url"), true, j.optString("postReadSite").takeIf { explicitAccount(j) }, j.optString("postGeneration"))

    /** A future-use prompt is independent of the account that actually read this post. */
    internal fun postQueueSpec(
        post: Map<String, Any?>, source: String, hidden: Boolean, accountSite: String?, generation: String?,
    ): Map<String, Any?> {
        val site = accountSite?.takeIf {
            !generation.isNullOrBlank() && it == SignInSites.siteOf(source) && it == SignInSites.siteOf(post["pageUrl"] as? String)
        }
        val spec = if (hidden) privatePostSpec(post, account = site != null) else post
        return if (site == null) spec else spec +
            mapOf("usedSite" to site, "useAccount" to true, "postGeneration" to generation)
    }

    /**
     * The photos of a post, through the playlist queue the card's Photo and All use. The first queue write replaces
     * this job under the same id, so a restart before it can retry and a restart after it just sees the queue.
     */
    private fun addPhotos(c: Context, j: JSONObject, info: VideoSiteInfo.Info, withVideos: Boolean, queued: Boolean): Boolean {
        val id = j.getString("id")
        // Keep the saved queue hold while applying the private account grant to the post's child reads.
        val items = QuickVideoFlow.itemsSpec(info, j.getString("url"), withVideos, QuickSharePrefs.videoQuality(c))
        val post = backgroundPostSpec(items, info.videoItems, queued)
        val spec = if (j.optBoolean("noSession")) privateJobPost(j, post) else post
        val res = try { PlaylistQueue.start(c, spec, parentJob = id) } catch (t: Throwable) { mapOf("ok" to false) }
        if (res["ok"] != true) {
            synchronized(VideoWork.lock) {
                if (VideoWork.load(c, id)?.optString("state") == "adding" && !EngineHost.videoAddHeld(c, id)) {
                    val code = if (res["code"] == SignInCodes.UNAVAILABLE) SignInCodes.UNAVAILABLE else VideoSites.FAILED
                    fail(c, id, code, wholePost = true)
                }
            }
        }
        return false
    }

    /**
     * The video is already in Transfers: that is an answer, not a failure. The job ends with the "Already in Maglev"
     * notice and leaves no failed line behind (a red "Couldn't add the video" that no later download would clear).
     */
    private fun alreadyIn(c: Context, id: String, audio: Boolean, ordinaryVideo: Boolean) {
        synchronized(VideoWork.lock) {
            val j = VideoWork.load(c, id) ?: return
            // Posted before the delete, under the lock Cancel deletes under, so a cancelled job gets no notice.
            notify(c, j, DUPLICATE, null)
            VideoWork.delete(c, id)
            clearFailedFor(c, j, audio, ordinaryVideo)
        }
    }

    /**
     * Keep failed jobs whose media request is still unresolved, including a whole post after saving only Video.
     */
    private fun clearFailedFor(c: Context, completed: JSONObject, audio: Boolean, ordinaryVideo: Boolean) {
        synchronized(VideoWork.lock) {
            for (id in settledFailedJobs(VideoWork.all(c), completed, audio, ordinaryVideo)) {
                VideoWork.delete(c, id)
                VideoNotices.cancel(c, id)
            }
        }
    }

    internal fun settledFailedJobs(
        jobs: List<JSONObject>, completed: JSONObject, audio: Boolean, ordinaryVideo: Boolean = false,
    ): List<String> {
        val page = VideoWork.PageLink(completed.optString("url"))
        val completedId = completed.optString("id")
        return jobs.filter {
            it.optString("kind") == "job" && it.optString("state") == "failed" && it.optString("id") != completedId &&
                (it.optString("quality") == "audio") == audio &&
                !it.optBoolean("wholePost") &&
                postVideoId(it) == postVideoId(completed) &&
                (ordinaryVideo && !audio || it.optBoolean("videoOnly") == completed.optBoolean("videoOnly")) &&
                page.matches(it.optString("url"))
        }.map { it.getString("id") }
    }

    internal fun newDownloadId(result: Map<String, Any?>): String? =
        (result["id"] as? String)?.takeIf { result["ok"] == true && result["refreshed"] != true }

    private fun remember(jobId: String, downloadId: String, transferInstance: String?) =
        keep(jobId, RecentAdd(downloadId, transferInstance, System.currentTimeMillis()))

    private fun keep(jobId: String, add: RecentAdd) {
        // Kept well past the Undo window: a tap that waited for the lock behind this add is still measured to the tap, so a
        // record must not be dropped here the moment its window passes.
        val now = add.at
        recentAdds.entries.removeIf { now - it.value.at > RECENT_ADD_MS * 4 }
        recentAdds[jobId] = add
    }

    private val AUDIO_EXTS = setOf("m4a", "mp3", "opus", "ogg", "oga", "flac", "wav", "aac", "weba")

    /**
     * True when a Quick card job for [link]'s page of the same kind (sound or picture) is still waiting, reading or adding:
     * a playlist queue then leaves that video to the job instead of adding a second copy. Called under [VideoWork.lock].
     */
    internal fun liveJobFor(c: Context, link: VideoWork.PageLink, sound: Boolean): Boolean = VideoWork.all(c).any {
        it.optString("kind") == "job" && it.optString("state") in BUSY && (it.optString("quality") == "audio") == sound && link.matches(it.optString("url"))
    }

    /** True when Transfers already has a download of [transfer] of the same kind (sound or picture). */
    private fun inTransfers(transfer: TransferPage, audio: Boolean): Boolean =
        transfers().any { transfer.matches(it, audio) }

    private fun transfers(): List<Map<String, Any?>> {
        val list = try { EngineHost.call { NativeCore.nativeListTorrents() } } catch (t: Throwable) { return emptyList() }
        return if (list["ok"] == true) Json.list(list["downloads"]) else emptyList()
    }

    /** True when a Transfers download is sound. The saved kind decides; a download from before it was recorded falls back to its extension. */
    fun isSound(download: Map<String, Any?>): Boolean {
        val ext = (download["name"] as? String)?.substringAfterLast('.', "")?.lowercase() ?: ""
        return download["sound"] as? Boolean ?: (ext in AUDIO_EXTS)
    }

    /**
     * What the job saves, as the card switches itself: a read with only sound (a SoundCloud track) saves sound whatever
     * Save as says, and one with no sound Maglev can save saves the picture. Audio follows the Audio settings (format,
     * sound quality, MP3 bitrate); a picture row follows [quality], or the Video quality setting ([videoQuality]) when the
     * job was saved as Audio. Both null when the read has no row Maglev can save.
     */
    internal fun kindFor(
        info: VideoSiteInfo.Info, quality: String, prefs: QuickSharePrefs.AudioPrefs, videoQuality: String,
        videoOnly: Boolean = false, audioOnly: Boolean = false,
    ): Pair<AudioAdd.Choice?, VideoSiteInfo.Option?> {
        if (videoOnly) return null to VideoSiteInfo.pick(info, quality)?.takeUnless { it.audioOnly }
        val sound = AudioAdd.choose(info, prefs)
        if (audioOnly) return sound to null
        val pictures = info.options.any { !it.audioOnly }
        val asAudio = when {
            !pictures -> true
            sound == null -> false
            else -> quality == "audio"
        }
        if (asAudio) return sound to null
        // "Ask each time" has no height: a job only gets here with Save as on Audio, so the default height stands in.
        val height = if (quality == "audio") videoQuality.takeIf { it != "ask" } ?: "1080p" else quality
        return null to VideoSiteInfo.pick(info, height)
    }

    private const val PLAYLIST = "PLAYLIST"
    private const val NO_SPACE = "NO_SPACE"
    private const val FILE_TOO_LARGE = "FILE_TOO_LARGE"
    private const val DUPLICATE = "DUPLICATE"
    /** The engine's answers to an add when the download folder can't be written: the job says to pick it again. */
    private val STORAGE_CODES = setOf("PERMISSION", "DISK_FULL")
    /** The add was refused for want of the access to all files: picking a folder would not help. */
    private const val ACCESS_OFF = com.maglev.engine.service.StorageHealth.ACCESS_OFF

    private fun playlist(c: Context, id: String) = fail(c, id, PLAYLIST)

    /** The step a code's notification offers, as the Transfers line names it (`VideoJob.action`). Every code has one. */
    internal fun actionOf(code: String, hidden: Boolean): String = when (code) {
        PLAYLIST -> "choose_videos"
        NO_SPACE -> "free_space"
        DUPLICATE, "ENGINE_UNAVAILABLE" -> "show"
        VideoSites.READ_TIMEOUT -> "try_again"
        else -> VideoErrorSteps.jobAction(code).let { if (hidden && it == "open_browser") "open" else it }
    }

    /** The step for job [j]: one that keeps a named file because its page wasn't really read always has a Try again to end on. */
    internal fun stepOf(j: JSONObject, code: String): String = actionOf(code, j.optBoolean("noSession")).let {
        if (it == "show" && j.optJSONObject("file") != null && ReaderSites.notRead(code)) "try_again" else it
    }

    private fun titleOf(c: Context, code: String, url: String, source: String?): String = when (code) {
        PLAYLIST -> QuickShareText.PLAYLIST_TITLE
        NO_SPACE -> QuickShareText.NO_SPACE_TITLE
        FILE_TOO_LARGE -> QuickShareText.STORAGE_TITLE
        DUPLICATE -> QuickShareText.ALREADY_IN
        "ENGINE_UNAVAILABLE" -> QuickShareText.ENGINE_FAILED
        ACCESS_OFF -> QuickShareText.ACCESS_TITLE
        in STORAGE_CODES -> QuickShareText.STORAGE_TITLE
        VideoSites.READ_TIMEOUT -> QuickShareText.tooLong(VideoHosts.hostOf(url)?.removePrefix("www.") ?: url)
        else -> VideoHosts.kind(c, url).let { kind ->
            QuickShareText.errorTitle(code, source, VideoHosts.isPostLink(url), song = kind == VideoHosts.Kind.SONG, page = kind == VideoHosts.Kind.PAGE)
        }
    }

    private fun bodyOf(code: String, extra: String?, site: String?, source: String?, url: String?): String = when (code) {
        PLAYLIST -> QuickShareText.PLAYLIST_BODY
        NO_SPACE -> if (extra == null) text(R.string.maglev_video_free_up_unknown_size) else QuickShareText.freeUp(extra)
        FILE_TOO_LARGE -> QuickShareText.TOO_BIG_FOR_CARD
        DUPLICATE -> QuickShareText.ALREADY_BODY
        "ENGINE_UNAVAILABLE" -> ""
        ACCESS_OFF -> QuickShareText.ACCESS_BODY
        in STORAGE_CODES -> QuickShareText.STORAGE_BODY
        VideoSites.READ_TIMEOUT -> QuickShareText.TOO_LONG_BODY
        else -> QuickShareText.errorBody(code, site, source, VideoHosts.isPostLink(url))
    }

    private fun markFailed(j: JSONObject, code: String, extra: String? = null, site: String? = null, source: String? = null) {
        j.put("state", "failed").put("code", code).put("message", bodyOf(code, extra, site, source, j.optString("url")))
        // The site that asked for an account and where it would have come from (`details` on the bridge's errors).
        if (site != null) j.put("site", site) else j.remove("site")
        if (source != null) j.put("source", source) else j.remove("source")
        j.put("action", stepOf(j, code))
        preservePostVideo(j)
        j.remove("answer")
        j.remove("readAt")
        j.remove("answerRoute")
    }

    /** Ends the job on a notification and a Transfers line. Nothing more happens to it until Try again or Dismiss. */
    private fun fail(
        c: Context, id: String, code: String, extra: String? = null, site: String? = null, source: String? = null, wholePost: Boolean = false,
        readChoice: JSONObject? = null,
    ) {
        // The post is made under the lock Cancel deletes under: a job Cancel took back between the save and the post
        // would otherwise get its alert (and a Try again that does nothing) back.
        synchronized(VideoWork.lock) {
            val j = VideoWork.load(c, id) ?: return
            if (j.optString("kind") != "job" || j.optString("state") == "failed") return
            if (readChoice != null) savePostVideoChoice(readChoice, j)
            markFailed(j, code, extra, site, source)
            if (wholePost) j.put("wholePost", true)
            VideoWork.save(c, j)
            notify(c, j, code, extra)
        }
    }

    private fun notify(c: Context, j: JSONObject, code: String, extra: String?) {
        val site = j.optString("site").ifEmpty { null }
        val source = j.optString("source").ifEmpty { null }
        val id = j.getString("id")
        val url = j.getString("url")
        val step = stepOf(j, code)
        val hidden = privateParam(j.optBoolean("noSession"))
        val (label, route) = when (step) {
            "choose_videos" -> QuickShareText.CHOOSE_VIDEOS to "choose-videos?url=" + Uri.encode(url) + hidden
            "open_browser" -> QuickShareText.OPEN_IN_BROWSER to "browser?url=" + Uri.encode(url)
            "free_space" -> QuickShareText.FREE_UP_SPACE to "free-space"
            "update" -> QuickShareText.UPDATE_NOW to "settings/updates"
            "open" -> QuickShareText.OPEN to "download-options?url=" + Uri.encode(url) + hidden
            "try_again" -> (if (code == ACCESS_OFF) QuickShareText.ACCESS_TRY_AGAIN else QuickShareText.TRY_AGAIN) to null
            "storage" -> QuickShareText.OPEN_STORAGE to "settings/storage"
            else -> QuickShareText.SHOW to "from/notification"
        }
        val privateJob = j.optBoolean("noSession")
        val title = if (privateJob && code == VideoSites.READ_TIMEOUT) text(R.string.maglev_video_private_timeout) else titleOf(c, code, url, source)
        val body = bodyOf(code, extra, if (privateJob) null else site, source, url)
        VideoNotices.jobFailed(c, id, title, body.ifEmpty { if (privateJob) "" else url }, label, route, retry = step == "try_again")
    }

    /** A job as `videoWorkList` sends it. */
    fun toMap(j: JSONObject): Map<String, Any?> = linkedMapOf(
        "id" to j.optString("id"),
        "url" to j.optString("url"),
        "title" to j.optString("title"),
        "state" to j.optString("state"),
        "code" to (if (j.has("code")) j.optString("code") else null),
        "message" to (if (j.has("message")) j.optString("message") else null),
        "action" to (if (j.has("action")) j.optString("action") else null),
        "site" to (if (j.has("site")) j.optString("site") else null),
        "source" to (if (j.has("source")) j.optString("source") else null),
        "private" to j.optBoolean("noSession"),
    )
}

/** Only a first public direct share in this process can reuse a cached read. */
internal fun beginVideoRead(job: JSONObject, process: String) {
    job.put("state", "reading")
    // Retries and expired cards already carry fresh=true.
    if (job.optBoolean("noSession") || job.optString("proc") != process) job.put("fresh", true)
}
