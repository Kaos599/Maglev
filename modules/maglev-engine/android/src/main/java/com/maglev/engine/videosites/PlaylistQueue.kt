package com.maglev.engine.videosites

import android.content.Context
import android.util.Log
import com.maglev.engine.CodecProbe
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.browser.WebViewSupport
import com.maglev.engine.service.BackgroundStart
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.share.ShareClassify
import com.maglev.engine.share.ShareKind
import com.maglev.engine.share.LinkSignIn
import com.maglev.engine.share.QuickShareAdd
import com.maglev.engine.share.QuickSharePrefs
import com.maglev.engine.util.Json
import com.maglev.engine.videosites.signin.Need
import com.maglev.engine.videosites.signin.SignInException
import com.maglev.engine.videosites.signin.SignInFiles
import com.maglev.engine.videosites.signin.SignInGrants
import com.maglev.engine.videosites.signin.SignInSites
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.Future
import java.util.UUID

/** Tickets are consumed once and cancelling also removes the scheduled task. */
internal class QueueCloseRetryGate {
    internal class Ticket { var future: Future<*>? = null }
    private val pending = HashMap<String, Ticket>()
    fun arm(id: String): Ticket {
        cancel(id)
        return Ticket().also { pending[id] = it }
    }
    fun cancel(id: String) { pending.remove(id)?.future?.cancel(false) }
    fun take(id: String, ticket: Ticket): Boolean {
        if (pending[id] !== ticket) return false
        pending.remove(id)
        return true
    }
}

/**
 * The playlist queue ([model](../../../../../../../../../../specs/video-sites-quick/PlaylistQueue.tla)): the videos
 * picked in Choose videos, added one at a time under the foreground service, with every step written to disk first.
 *
 * - An entry is marked `reading`, read with a 90 s limit (then its read is killed and it's `timeout`), marked
 *   `adding`, added, and given its result. Only the next playlist read may overlap it.
 * - Stop adding kills the read and gives every entry left `stopped`. The add itself checks the queue still runs under
 *   [VideoWork.lock], which Stop also takes, so nothing is added after the tap.
 * - The engine never refuses an add for space (on a full disk it adds the download paused with `storage_full`), so the
 *   queue checks first: a `storage_full` pause before each entry, and the free space before adding one whose size is
 *   known. A shortage stops the queue. A file over the card's limit fails only that entry.
 * - Before an entry is marked `adding` it is looked up in Transfers by its page link and kind (sound or picture): there
 *   it ends `duplicate` ("Already in Maglev") and is never added, so adding the same playlist again adds only what is new.
 *   For marked post entries, the same post, media kind and original digest must match even if the item moved.
 * - After Android closed Maglev, recovery checks the origin mark in Transfers. Legacy playlist entries
 *   without a selection identity can also match an unmarked download by page link.
 * - A read can end on a code every later entry would get too (a rate limit, private browsing, a cookies file that can't be
 *   read, a browser that can't share its sign-in, no sign-in for the site): [stopItself] (`ListStopsItself`) gives the
 *   entry its failure and every entry left `listStopped`, saves the reason, and ends the queue as done, not as stopped by
 *   you. [retryWithAccount] (`YouRetryWithAccount`) runs the entries that needed your account again, under a grant.
 * - A queue's grant is written before the queue. A full or done queue parks it until retry; a stop, dismissal or site
 *   revocation removes it, including while parked (`FullRetryConsent.tla`).
 *
 * The same queue also runs "Add multiple links" (a batch: `batch: true`, each entry has a `kind`). The runner takes every
 * entry that is not a video page first (a magnet or a file link is quick), then the video pages, one entry at a time. Before
 * a torrent or a video page is marked `adding` it is looked up in Transfers; a file link is left to the engine's refusal of
 * the same link. Either way a copy ends `duplicate` and `preexisting`, and the batch never removes it. A restart finds an
 * entry at `adding` by its hash, page link or the mark on its download, so a match is this batch's own add. Undo ([undo])
 * stops the batch and removes what it added; a torrent's files go with it only when none was on disk before the add.
 */
object PlaylistQueue {
    private const val TAG = "MaglevQueue"
    /** Each entry's read limit: one stuck site can't hold the queue. */
    const val ENTRY_LIMIT_MS = 90_000L

    /** One queue takes at most this many entries; the screen says so, and this keeps a bad caller from writing a huge file. */
    const val MAX_ENTRIES = 500

    /** Coalesced disk-sync checkpoint interval: every 25 entries or 5 seconds. */
    internal const val CHECKPOINT_ENTRIES = 25
    internal const val CHECKPOINT_MS = 5_000L

    /**
     * Serializes `EngineHost.addTorrent()` / `addDownload()` against [stop], [undo], [takeBack], [startAll], and
     * `EngineHost` Stop Maglev holds. Aliased to [VideoWork.lock] so `EngineHost` and `VideoJobs` share the same
     * outer lock without changing their callers. Lock ordering when needed:
     * [retryLock] -> [restoreAdmissionLock] -> [addLock] -> [VideoWork.stateLock].
     */
    internal val addLock: Any get() = VideoWork.lock

    /** Tracks periodic `fsync` checkpoints; always accessed under [addLock]. */
    private val checkpoint = SyncCheckpoint()

    private val running = AtomicBoolean(false)
    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "maglev-queue-timer").apply { isDaemon = true } }

    /** The holder id of the entry read in flight, so Stop can kill it. */
    @Volatile private var currentHolder: String? = null
    @Volatile private var currentQueue: String? = null

    private const val SIGN_PRIVATE = "SIGN_IN_PRIVATE"
    private const val SIGN_MISSING = "SIGN_IN_MISSING"
    private const val SIGN_FILE_UNREADABLE = "SIGN_IN_FILE_UNREADABLE"
    private const val SIGN_BROWSER_UNSUPPORTED = "SIGN_IN_BROWSER_UNSUPPORTED"

    private val FINAL = setOf("added", "duplicate", "failed", "timeout", "no_space", "stopped", "listStopped", "removed")
    private val IN_FLIGHT = setOf("waiting", "reading", "adding")
    /** Entry results the Wi-Fi only check applies to before the runner takes the entry. */
    private val NETWORK_WAITS = setOf("waiting", "adding")

    /** Every step of a batch entry has a limit, so one stuck host can't hold the rest. */
    private const val PROBE_MS = 30_000L
    private const val PAGE_GUESS_MS = 20_000L
    private const val METADATA_MS = 30_000L

    private val RUNNING = setOf("running")
    /** A queue's states once it has stopped running: its grant and notice are settled then, and only then. */
    private val ENDED = setOf("done", "stopped", "full")
    private val UNDO_ENDED = setOf("undone", "undoIncomplete")
    private val KINDS = setOf("video", "torrent", "file", "stream", "link")

    /** Codes that every later entry would get too: the list stops itself (`ListStopsItself`). */
    private val STOPS_LIST = setOf(
        VideoSites.RATE_LIMITED, SIGN_PRIVATE, SIGN_MISSING, SIGN_FILE_UNREADABLE, SIGN_BROWSER_UNSUPPORTED,
    )
    /** The codes that say an entry needs your account: Try these with my account runs them again. */
    private val NEEDS_ACCOUNT = setOf(VideoSites.NEEDS_LOGIN, VideoSites.MAY_NEED_LOGIN, SIGN_MISSING)
    /** The biggest track number a tag holds (MP4's `trkn` keeps it in 16 bits). */
    private const val MAX_TRACK = 65535
    /** `photo`: every entry is one photo of a post (its link carries its place, `img_index`), saved full size as it is. */
    private val QUALITIES = setOf("best", "2160p", "1440p", "1080p", "720p", "480p", "360p", "audio", "photo")

    /**
     * `videoQueueStart`: writes the queue to disk (synced) before it answers, then starts it. [spec] is
     * `{title, pageUrl, quality, audio?, folder?, signIn?, usedSite?, useAccount?, noSite?, entries: [{id, title, url, kind?: photo|video, number?, trackNumber?, totalTracks?}]}` with only the picked
     * entries. `signIn` is `auto` or `off` and is kept with the queue. `useAccount` (Choose videos' "Use my account for these
     * N videos") writes a grant for this queue and `usedSite` before the queue is written (`YouStart(yes)`); without a
     * `usedSite` it is refused and nothing is written.
     */
    fun start(c: Context, spec: Map<String, Any?>, parentJob: String? = null): Map<String, Any?> =
        synchronized(retryLock) { startLocked(c, spec, parentJob) }

    private fun startLocked(c: Context, spec: Map<String, Any?>, parentJob: String?): Map<String, Any?> {
        val entries = Json.list(spec["entries"]).take(MAX_ENTRIES)
        if (entries.isEmpty()) return Json.failure("INVALID_ARGUMENT", "Pick at least one video.")
        val quality = (spec["quality"] as? String)?.takeIf { it in QUALITIES } ?: "720p"
        val useAccount = spec["useAccount"] == true
        val usedSite = (spec["usedSite"] as? String)?.takeIf { it.isNotBlank() }?.let { SignInSites.siteOf(it) }
        if (useAccount && usedSite == null) return Json.failure("INVALID_ARGUMENT", "Pick the site the account is for.")
        val id = parentJob ?: VideoWork.newId("queue")
        val arr = JSONArray()
        // Every update finds its entry by id, so two entries sharing one (the screen numbers entries without an id per page)
        // would have the second one's result written onto the first and the second left waiting for good.
        val usedIds = HashSet<String>()
        for ((i, e) in entries.withIndex()) {
            val url = (e["url"] as? String)?.trim() ?: continue
            if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(url)) continue
            var eid = (e["id"] as? String)?.ifEmpty { null } ?: "e$i"
            if (!usedIds.add(eid)) {
                eid = "$eid#$i"
                usedIds.add(eid)
            }
            val entry = JSONObject()
                .put("id", eid)
                .put("title", (e["title"] as? String) ?: "")
                .put("url", url)
                .put("result", "waiting")
            if (useAccount) QueueRetryRules.accountHint(url, usedSite)?.let { entry.put("accountRetrySite", it) }
            // In a queue of a post's photos and videos ("All"): a photo is saved as the photo whatever the queue's quality, and a video under its own title.
            (e["kind"] as? String)?.takeIf { it == "photo" || it == "video" }?.let { entry.put("kind", it) }
            // The position in the playlist as the screen wrote it ("01"): the file is named "01 - Title". Digits only.
            (e["number"] as? String)?.takeIf { Regex("^[0-9]{1,6}$").matches(it) }?.let { entry.put("number", it) }
            // The entry's place in the whole album or playlist and that list's size, written into a song's tags as its
            // track number whatever the numbering setting says. The size is kept only with a place it can hold.
            val track = (e["trackNumber"] as? Number)?.toInt()?.takeIf { it in 1..MAX_TRACK }
            if (track != null) {
                entry.put("trackNumber", track)
                (e["totalTracks"] as? Number)?.toInt()?.takeIf { it in track..MAX_TRACK }?.let { entry.put("totalTracks", it) }
            }
            arr.put(entry)
        }
        if (arr.length() == 0) return Json.failure("INVALID_ARGUMENT", "Pick at least one video.")
        val q = JSONObject()
            .put("id", id)
            .put("kind", "queue")
            .put("title", (spec["title"] as? String) ?: "")
            .put("pageUrl", (spec["pageUrl"] as? String) ?: "")
            .put("quality", quality)
            .put("signIn", if (spec["signIn"] == VideoSites.SIGN_IN_OFF) VideoSites.SIGN_IN_OFF else VideoSites.SIGN_IN_AUTO)
            .put("state", "running")
            .put("cleanupRun", UUID.randomUUID().toString())
            .put("createdAt", System.currentTimeMillis())
            .put("entries", arr)
        if (parentJob != null) {
            q.put("parentJob", parentJob)
            (spec["omittedVideos"] as? Int)?.takeIf { it > 0 }?.let { q.put("omittedVideos", it) }
        }
        if (usedSite != null) q.put("usedSite", usedSite)
        // This snapshot is not authority for a retry: only the revocable grant store can give the account its yes.
        if (useAccount) q.put("useAccount", true)
        // Saved with the queue so every entry's add (and a Try again) keeps the host out of Stats for a post opened from private browsing.
        if (spec["noSite"] == true) q.put("noSite", true)
        // The Audio settings at the moment the queue starts, so changing them later doesn't change a running queue. An
        // `audio` object in the spec wins; a value missing from it or not known takes the current setting.
        if (quality == "audio") q.put("audio", audioSnapshot(c, spec))
        (spec["folder"] as? String)?.takeIf { it.isNotBlank() }?.let { q.put("folder", it) }
        // The playlist's or album's own folder, kept with the queue so every entry (and a Try again) saves into it. The
        // engine cleans the name again where it makes the folder.
        (spec["subfolder"] as? String)?.trim()?.take(200)?.takeIf { it.isNotEmpty() }?.let { q.put("subfolder", it) }
        // Restore and Add to queue both save a hold for every later child, including after restart.
        if (spec["paused"] == true) q.put("paused", true)
        // The grant first, then the queue (a grant after it could be lost to Android closing Maglev in between, and the queue
        // would run again with no yes). A grant that can't be written means no queue: never one that silently has no yes.
        if (useAccount && usedSite != null) {
            try {
                val run = q.getString("cleanupRun")
                SignInGrants.prepareQueue(
                    c, id, previousRun = null, run = run, sites = setOf(usedSite),
                    postGeneration = spec["postGeneration"] as? String ?: if (parentJob != null || spec["noSite"] == true) "" else null,
                )
                q.put("accountGrantRun", run)
            } catch (e: SignInException) {
                return Json.failure(e.code, e.code, mapOf("site" to usedSite))
            }
        }
        // Replace the parent in one atomic write. Cancel sees either the job or its queue, and a restart cannot retry
        // a job whose queue was already saved. A Stop Maglev since the job's check holds the same id across the write.
        val held = try {
            synchronized(addLock) {
                if (parentJob != null) {
                    val parent = VideoWork.load(c, id)
                    if (parent?.optString("kind") != "job" || parent.optString("state") != "adding") {
                        return Json.failure("INVALID_STATE", "The post is no longer being added.")
                    }
                    // Undo measures the window from publication, even if building the entries took a while.
                    q.put("createdAt", System.currentTimeMillis())
                }
                val held = EngineHost.holdNewVideo(c, id, parentJob)
                VideoWork.save(c, q, sync = true)
                checkpoint.markSynced()
                closeRetries.cancel(id)
                closePending.remove(id)
                held
            }
        } catch (t: Throwable) {
            if (parentJob == null) EngineHost.unholdVideo(c, id)
            return saveFailure(t, "videos")
        }
        if (held) return mapOf("ok" to true, "id" to id)
        // The app is on screen, so Android lets the service start; it keeps running while the queue has work.
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c)
        return mapOf("ok" to true, "id" to id)
    }

    internal fun isJobReceipt(queue: JSONObject, jobId: String): Boolean =
        isPostJobQueue(queue) && queue.optString("id") == jobId

    private fun audioSnapshot(c: Context, spec: Map<String, Any?>): JSONObject {
        val given = spec["audio"] as? Map<*, *>
        val now = QuickSharePrefs.audio(c)
        return JSONObject()
            .put("audioFormat", (given?.get("audioFormat") as? String)?.takeIf { it in QuickSharePrefs.AUDIO_FORMATS } ?: now.format)
            .put("audioQuality", (given?.get("audioQuality") as? String)?.takeIf { it in QuickSharePrefs.AUDIO_QUALITIES } ?: now.quality)
            .put("mp3Bitrate", (given?.get("mp3Bitrate") as? String)?.takeIf { it in QuickSharePrefs.MP3_BITRATES } ?: now.mp3)
    }

    /**
     * `linkQueueStart`: a batch of links of mixed kinds. [spec] is `{title, quality, audio?, folder?, paused, entries:
     * [{kind, url, title?}]}`. Written to disk (synced) before it answers, so a batch is all there or not there. A kind
     * that isn't known, or a link that doesn't fit its kind, is left out; the ids stay index-based (`e0`, `e1`…).
     */
    fun startLinks(c: Context, spec: Map<String, Any?>): Map<String, Any?> =
        synchronized(retryLock) { startLinksLocked(c, spec) }

    private fun startLinksLocked(c: Context, spec: Map<String, Any?>): Map<String, Any?> {
        val given = Json.list(spec["entries"]).take(MAX_ENTRIES)
        val quality = (spec["quality"] as? String)?.takeIf { it in QUALITIES } ?: "720p"
        val arr = JSONArray()
        for ((i, e) in given.withIndex()) {
            val kind = (e["kind"] as? String)?.takeIf { it in KINDS } ?: continue
            val url = (e["url"] as? String)?.trim().orEmpty()
            if (!BatchRules.fitsKind(kind, url)) continue
            arr.put(
                JSONObject()
                    .put("id", "e$i")
                    .put("title", (e["title"] as? String) ?: "")
                    .put("url", url)
                    .put("kind", kind)
                    .put("result", "waiting"),
            )
        }
        if (arr.length() == 0) return Json.failure("INVALID_ARGUMENT", "Pick at least one link.")
        // The runner cannot work without the downloader: say so now, so the screen offers to start it, and nothing is saved.
        EngineHost.attach(c)
        val started = EngineHost.ensureStarted()
        if (started["ok"] != true) return Json.failure("NOT_INITIALIZED", (started["message"] as? String) ?: "The downloader isn't running.")
        val id = VideoWork.newId("queue")
        val q = JSONObject()
            .put("id", id)
            .put("kind", "queue")
            .put("batch", true)
            .put("title", (spec["title"] as? String) ?: "")
            .put("pageUrl", "")
            .put("quality", quality)
            .put("signIn", VideoSites.SIGN_IN_AUTO)
            .put("paused", spec["paused"] == true)
            .put("state", "running")
            .put("cleanupRun", UUID.randomUUID().toString())
            .put("createdAt", System.currentTimeMillis())
            .put("entries", arr)
        // The links may come from the private tab that is open now: the queue then asks for them without the browser's session,
        // also after a restart or once private browsing is off. On a phone without profiles the marker says so.
        // A video page among them is read without your account, unless you tap Try these with my account.
        // `noSite` marks its downloads as private, so a later fresh link is asked for without your account as well.
        if (LinkSignIn.heldBack(c)) q.put("noSession", true).put("signIn", VideoSites.SIGN_IN_OFF).put("noSite", true)
        if (quality == "audio") q.put("audio", audioSnapshot(c, spec))
        (spec["folder"] as? String)?.takeIf { it.isNotBlank() }?.let { q.put("folder", it) }
        try {
            synchronized(addLock) {
                VideoWork.save(c, q, sync = true)
                checkpoint.markSynced()
                closeRetries.cancel(id)
                closePending.remove(id)
            }
        } catch (t: Throwable) {
            return saveFailure(t, "links")
        }
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c)
        return mapOf("ok" to true, "id" to id)
    }

    /** `linkQueueGet`: the queue with every entry, for Show details. Reads memory under [VideoWork.stateLock] only. */
    fun get(c: Context, id: String): Map<String, Any?> {
        val q = VideoWork.load(c, id) ?: return Json.failure("NOT_FOUND", "That list is gone.")
        if (q.optString("kind") != "queue") return Json.failure("NOT_FOUND", "That list is gone.")
        return mapOf("ok" to true, "queue" to toMap(q, withEntries = true))
    }

    private val startAllLock = Any()
    private val restoreAdmissionLock = Any()
    private val resumeRefused = setOf(
        "BUSY", "INVALID_STATE", "ENGINE_UNAVAILABLE", "NOT_INITIALIZED", "PERMISSION", "STORAGE_UNAVAILABLE",
    )

    /**
     * Releases the hold and records the children added under it in the same queue write. Only those children can
     * need another Start all. The admission gate orders each restored child against list Stop without holding [addLock]
     * across the engine call.
     */
    fun startAll(c: Context, id: String, pausesBefore: Long = EngineHost.pauseAllsSoFar()): Map<String, Any?> = synchronized(startAllLock) {
        val allowed = { EngineHost.restoreQueueAllowed(c, id, pausesBefore) }
        fun save(q: JSONObject) {
            VideoWork.save(c, q, sync = true)
            checkpoint.markSynced()
        }
        try {
            startAllWith(
                addLock,
                load = { VideoWork.load(c, id) },
                save = ::save,
                recover = ::recoverBeforeRelease,
                recovered = { VideoWork.requiresIndividualResume(c, id) },
                canResume = { allowed() && VideoWork.canResumeRestoredQueue(c, id) },
                admissionLock = restoreAdmissionLock,
                saveProgress = { q ->
                    try {
                        save(q)
                        true
                    } catch (e: IOException) {
                        // Keep the settled starts in memory so retrying a failed write doesn't start them again.
                        VideoWork.putMemory(c, q)
                        false
                    }
                },
            ) { target ->
                val id = target.id
                val origin = target.origin
                when {
                    origin != null -> resumeOwnedDownload(id, origin, snapshot()) {
                        EngineHost.resumeRestoredDownload(it, target.transferInstance, allowed)
                    }
                    target.torrent -> EngineHost.resumeTorrent(id)
                    target.retake -> EngineHost.retryDownload(id).takeIf { it["ok"] == true } ?: EngineHost.resumeDownload(id)
                    else -> EngineHost.resumeDownload(id)
                }
            }
        } catch (t: Throwable) {
            saveFailure(t, "videos")
        }
    }

    /** Runs one release attempt with the queue store and child resume operation supplied by the caller. */
    internal fun startAllWith(
        lock: Any,
        load: () -> JSONObject?,
        save: (JSONObject) -> Unit,
        saveProgress: (JSONObject) -> Boolean = { save(it); true },
        recover: (JSONObject) -> Boolean = { true },
        recovered: () -> Boolean = { false },
        canResume: () -> Boolean,
        admissionLock: Any = lock,
        resume: (ResumeTarget) -> Map<String, Any?>,
    ): Map<String, Any?> {
        val (backup, targets) = synchronized(lock) {
            val q = load()?.takeIf { it.optString("kind") == "queue" }
                ?: return Json.failure("NOT_FOUND", "That list is gone.")
            if (isPostJobQueue(q)) {
                return Json.failure("INVALID_STATE", "Start the downloads from Transfers.") + ("started" to 0)
            }
            val restored = backupRestore(q)
            // Older released lists have restore-numbered entries but no saved release or retry permission.
            if ((recovered() || !restored) && hasRestoreChildren(q)) {
                return Json.failure("INVALID_STATE", "Resume each download separately.") + ("started" to 0)
            }
            if (restored && q.optString("state") == "stopped") {
                return Json.failure("INVALID_STATE", "This list was stopped. Resume each download separately.") + ("started" to 0)
            }
            if (restored && !canResume()) return Json.failure("BUSY", "This list is paused.")
            val paused = q.optBoolean("paused")
            if (paused && restored && !recover(q)) {
                return Json.failure("BUSY", "Maglev couldn't read its downloads. Try again.")
            }
            val list = entries(q)
            if (paused) {
                // Pause all can finish while recovery reads Transfers, even if it finds no child.
                if (restored && !canResume()) return Json.failure("BUSY", "This list is paused.")
                q.remove("paused")
                if (restored) {
                    q.put("backupReleased", true)
                    q.remove("backupRetryReady")
                    for (entry in list) {
                        if (resumeTarget(q, entry) != null) entry.put("backupStartPending", true)
                    }
                }
                save(q)
            } else if (restored && list.any { it.optBoolean("backupStartPending") }) {
                // A crash after resume can leave the original intent on disk even after a later manual pause.
                // Older boolean permissions could include storage holds that went on to start on their own.
                // Consume the refusal-only permission before calling the engine.
                if (q.remove("backupRetryReady") == "unstarted") {
                    save(q)
                } else {
                    for (entry in list) entry.remove("backupStartPending")
                    save(q)
                    return mapOf("ok" to true, "started" to 0, "individualResume" to true)
                }
            }
            val ids = list.filter { !restored || it.optBoolean("backupStartPending") }.mapNotNull { resumeTarget(q, it) }
            restored to if (restored) ids.distinct() else ids
        }
        if (!backup) return mapOf("ok" to true, "started" to targets.count { resume(it)["ok"] == true })

        var started = 0
        var downloadsHeld = 0
        var individualResume = false
        val settled = HashSet<ResumeTarget>()
        for (target in targets) {
            if (target.transferInstance.isBlank()) {
                individualResume = true
                settled.add(target)
                continue
            }
            val reply = synchronized(admissionLock) {
                // The final read distinguishes a stopped or missing queue from a retryable pause.
                if (!synchronized(lock) { canResume() }) break
                // An exception or lost reply can follow a real start. Only a confirmed refusal permits another attempt.
                try { resume(target) } catch (_: Exception) { null }
            }
            val code = reply?.get("code")
            val complete = when {
                reply?.get("started") == true -> {
                    if (reply["ok"] == true && reply["held"] != true) started++ else individualResume = true
                    true
                }
                reply?.get("ok") == true -> {
                    if (reply["held"] == true) downloadsHeld++
                    true
                }
                reply?.get("ok") == false && code == "NOT_FOUND" -> true
                reply?.get("ok") == false && code in resumeRefused -> false
                else -> {
                    individualResume = true
                    true
                }
            }
            if (complete) settled.add(target)
        }

        val pending = synchronized(lock) {
            val q = load()
            if (q == null || q.optString("state") == "stopped") {
                individualResume = true
                return@synchronized false
            }
            val list = entries(q)
            for (entry in list) {
                val target = resumeTarget(q, entry)
                if (target == null || target in settled) entry.remove("backupStartPending")
            }
            val retry = list.any { it.optBoolean("backupStartPending") }
            if (retry) q.put("backupRetryReady", "unstarted")
            !saveProgress(q) || retry
        }
        return buildMap {
            put("ok", true)
            put("started", started)
            if (downloadsHeld > 0) put("downloadsHeld", downloadsHeld)
            if (individualResume) put("individualResume", true)
            if (pending) put("pending", true)
        }
    }

    /**
     * `videoQueueRetryFailed` (`YouRetryFailed`): Try again on a playlist queue that is done. Under [VideoWork.lock] the entries
     * that failed or took too long (only [entryId] when one is named, and then only an entry that failed or took too long) go
     * back to waiting and the queue runs again; the entries that were added stay as they are, so nothing is read or added twice.
     * Without [entryId] the entries the list stopped itself before reaching run too, whatever stopped it: they never failed,
     * and if the site still limits you the first read stops the list again. Entries that need your account, and the rest of a
     * list that stopped for want of one, run again only while its revocable grant still exists; otherwise they are left to
     * Try these with my account. A full queue, a batch of links too (`YouRetryFull`), retries every entry that isn't in, in place;
     * a stopped queue starts over from the screen. `INVALID_STATE` for a batch that ended any other way, an ineligible queue or
     * a queue with nothing to run. A queue that is already running again (a second tap) answers ok.
     * One retry at a time ([retryLock]), like the retry with your account.
     */
    fun retryFailed(c: Context, id: String, entryId: String?): Map<String, Any?> = synchronized(retryLock) { retryFailedLocked(c, id, entryId) }

    private fun retryFailedLocked(c: Context, id: String, entryId: String?): Map<String, Any?> {
        val refused = Json.failure("INVALID_STATE", "These can't be run again.")
        val q0 = try {
            VideoWork.load(c, id)
        } catch (t: Throwable) {
            return saveFailure(t, "videos")
        } ?: return refused
        if (q0.optString("kind") != "queue") return refused
        // A second tap finds the first one's run already going: that is what it asked for.
        if (q0.optString("state") == "running") return mapOf("ok" to true)
        val wasFull = q0.optString("state") == "full"
        if (q0.optString("state") != "done" && !wasFull) return refused
        if (q0.optBoolean("batch") && !wasFull) return refused
        if (wasFull && entryId != null) return refused
        // A saved site or old flag cannot restore permission after a site or queue stop. Resume only a grant
        // that still exists in the revocable grant store, before writing the running queue.
        val withAccount = try {
            SignInGrants.resumeQueue(c, id)
        } catch (e: SignInException) {
            return Json.failure(e.code, e.code)
        }
        val ok = try {
            synchronized(addLock) {
                val q = VideoWork.load(c, id) ?: return@synchronized false
                if (q.optString("kind") != "queue" || q.optString("state") != q0.optString("state")) return@synchronized false
                val list = entries(q)
                val why = q.optString("stoppedWhy")
                val again = list.filter { x ->
                    val r = x.optString("result")
                    // A site that blocks the reader blocks the next read too: a retry can't fix it.
                    val blocked = x.optString("code") == VideoSites.BLOCKS_READER
                    if (wasFull) return@filter QueueRetryRules.full(r, blocked)
                    if (blocked || legacyPost(q, x)) return@filter false
                    val needsAccount = r == "failed" && x.optString("code") in NEEDS_ACCOUNT
                    if (entryId != null) x.optString("id") == entryId && (r == "failed" || r == "timeout")
                    else if (r == "failed" || r == "timeout") withAccount || !needsAccount
                    // The entries the list never reached go on with the rest.
                    else r == "listStopped" && BatchRules.restGoesOn(why, withAccount)
                }
                if (again.isEmpty()) return@synchronized false
                for (x in again) {
                    x.put("result", "waiting")
                    if (!withAccount || QueueRetryRules.accountHint(x.optString("url"), x.optString("accountRetrySite")) == null) {
                        x.remove("accountRetrySite")
                    }
                    x.remove("code"); x.remove("site"); x.remove("source")
                }
                if (list.none { it.optString("result") == "listStopped" }) {
                    q.remove("listStoppedBy"); q.remove("listStoppedSite"); q.remove("stoppedWhy")
                    // A batch keeps its reasons per site.
                    q.remove("stoppedSites")
                }
                q.put("state", "running")
                q.put("cleanupRun", UUID.randomUUID().toString())
                q.remove("cleanupDue")
                VideoWork.save(c, q, sync = true)
                checkpoint.markSynced()
                closeRetries.cancel(id)
                closePending.remove(id)
                true
            }
        } catch (t: Throwable) {
            if (withAccount) SignInGrants.parkQueue(c, id)
            return saveFailure(t, "videos")
        }
        if (!ok) {
            // A failed retry keeps only consent that has not been revoked meanwhile.
            if (withAccount) SignInGrants.parkQueue(c, id)
            return refused
        }
        VideoNotices.cancel(c, id)
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c, resumeId = id)
        return mapOf("ok" to true)
    }

    /**
     * What a failed save of a queue file answers: a full disk (an `IOException`) is `DISK_FULL`; anything else is logged by
     * its class name only and answered as a plain failure, so it is never mistaken for a full disk.
     */
    private fun saveFailure(t: Throwable, what: String): Map<String, Any?> {
        if (t is IOException) return Json.failure("DISK_FULL", "Couldn't save the list of $what.")
        Log.w(TAG, "queue save failed: ${t.javaClass.simpleName}")
        return Json.failure("INTERNAL", "Couldn't update the list. Try again.")
    }

    /**
     * The end of a queue's run: park a full or done queue's consent, or remove it after a stop; then post its notice. A Try again
     * can start it between the write of its end and here, and must not lose its grant to the end it replaced. Under
     * [retryLock], the lock every retry holds from its first read to its write.
     */
    private fun undoCleanupDue(q: JSONObject): Boolean =
        q.optString("state") in UNDO_ENDED && q.optBoolean("cleanupDue")

    private fun canCloseQueue(q: JSONObject): Boolean = q.optString("state") in ENDED || undoCleanupDue(q)

    private fun closeOut(c: Context, qid: String) = synchronized(retryLock) {
        val q = VideoWork.load(c, qid) ?: return@synchronized
        if (q.optString("kind") != "queue" || !canCloseQueue(q)) return@synchronized
        if (q.optString("state") in setOf("full", "done")) SignInGrants.parkQueue(c, qid)
        else SignInGrants.revokeQueue(c, qid)
        val told = qid + ":" + q.optString("cleanupRun")
        if (q.optString("state") in UNDO_ENDED) {
            VideoNotices.cancel(c, qid)
        } else if (told !in toldRuns) {
            VideoNotices.queueEnded(c, q)
            toldRuns.add(told)
        }
        synchronized(addLock) finishLock@ {
            val fresh = VideoWork.load(c, qid) ?: return@finishLock
            if (fresh.optBoolean("cleanupDue") && fresh.optString("cleanupRun") == q.optString("cleanupRun")) {
                if (fresh.optString("state") == "undone" && isJobReceipt(fresh, qid)) {
                    VideoWork.delete(c, qid)
                } else {
                    fresh.remove("cleanupDue")
                    VideoWork.save(c, fresh, sync = true)
                    checkpoint.markSynced()
                }
            }
        }
    }

    private val closeRetries = QueueCloseRetryGate()
    /** Lists whose close failed and waits for the person. In memory: a restart tries each once more before it asks. */
    private val closePending = HashSet<String>()
    /** Runs whose result notice went out, so a close tried again (its last save failed) doesn't post it a second time. */
    private val toldRuns = HashSet<String>()
    internal fun <T> withCleanupLock(block: () -> T): T = synchronized(retryLock, block)
    internal fun cleanupPending(id: String): Boolean = synchronized(retryLock) { id in closePending }
    internal fun forgetCleanup(id: String) = synchronized(retryLock) {
        closeRetries.cancel(id)
        closePending.remove(id)
    }
    internal fun attemptClose(cleanup: () -> Unit, retry: (Exception) -> Unit): Boolean = try {
        cleanup()
        true
    } catch (t: Exception) {
        retry(t)
        false
    }

    private fun closeOutSafely(c: Context, qid: String): Boolean = synchronized(retryLock) {
        closeRetries.cancel(qid)
        val run = try { VideoWork.load(c, qid)?.optString("cleanupRun")?.takeIf { it.isNotEmpty() } } catch (_: Exception) { null }
        // Marked before the attempt, so a close cut off by a fatal error stays one to try again. The lock hides the mark meanwhile.
        closePending.add(qid)
        val ok = attemptClose({ closeOut(c, qid) }) { t ->
            Log.w(TAG, "queue cleanup failed: ${t.javaClass.simpleName}")
            if (run != null) {
                val ticket = closeRetries.arm(qid)
                try {
                    ticket.future = timer.schedule({
                        synchronized(retryLock) timerLock@ {
                            if (!closeRetries.take(qid, ticket)) return@timerLock
                            attemptClose({
                                val q = VideoWork.load(c, qid)
                                if (q != null && q.optString("kind") == "queue" &&
                                    canCloseQueue(q) && q.optString("cleanupRun") == run) {
                                    closeOut(c, qid)
                                    closePending.remove(qid)
                                }
                            }) { error -> Log.w(TAG, "queue cleanup retry failed: ${error.javaClass.simpleName}") }
                        }
                    }, 30, TimeUnit.SECONDS)
                } catch (error: java.util.concurrent.RejectedExecutionException) {
                    closeRetries.cancel(qid)
                    Log.w(TAG, "queue cleanup retry unavailable: ${error.javaClass.simpleName}")
                }
            }
        }
        if (ok) closePending.remove(qid)
        ok
    }

    /**
     * Finishes the close of every ended list that Android cut off after its end was saved, its notice included, without
     * running the list again. One that failed in this process waits for its own retry or for the person.
     */
    internal fun resumeCleanup(c: Context) = synchronized(retryLock) {
        for (q in VideoWork.all(c)) {
            val id = q.optString("id")
            if (q.optString("kind") == "queue" && canCloseQueue(q) && q.optBoolean("cleanupDue") && id !in closePending) closeOutSafely(c, id)
        }
    }

    /** An add interrupted before the queue saved its ID can already have a paused child in Transfers. */
    private fun recoverBeforeRelease(q: JSONObject): Boolean {
        if (entries(q).none { it.optString("result") == "adding" }) return true
        val snap = snapshot()
        if (snap["ok"] != true) return false
        adoptAdding(q) { findAdd(q, it, snap) }
        return true
    }

    internal data class ResumeTarget(val torrent: Boolean, val id: String, val retake: Boolean, val origin: String?, val transferInstance: String = "")

    private fun resumeTarget(q: JSONObject, e: JSONObject): ResumeTarget? {
        if (e.optString("result") != "added") return null
        val id = e.optString("downloadId").ifEmpty { return null }
        val torrent = e.optString("kind") == "torrent"
        val retake = e.optBoolean("retake")
        if (!backupRestore(q)) return ResumeTarget(torrent, id, retake, null)
        if (torrent || retake || e.optBoolean("preexisting")) return null
        return ResumeTarget(false, id, false, BatchRules.mark(q.optString("id"), e.optString("id")),
            e.opt("transferInstance") as? String ?: "")
    }

    /** Check the saved origin before using IDs from older restore records that could have claimed an existing row. */
    internal fun resumeOwnedDownload(
        id: String, origin: String, snap: Map<String, Any?>, resume: (String) -> Map<String, Any?>,
    ): Map<String, Any?> {
        if (snap["ok"] != true) return Json.failure("BUSY", "Maglev couldn't read its downloads. Try again.")
        if (Json.list(snap["downloads"]).none { it["id"] == id && it["origin"] == origin }) {
            return Json.failure("NOT_FOUND", "That restored download is gone.")
        }
        return resume(id)
    }

    /** `videoQueueStop`: kills the read in flight and gives every entry left `stopped`. */
    fun stop(c: Context, id: String): Map<String, Any?> = synchronized(retryLock) { stopLocked(c, id) }

    private fun stopLocked(c: Context, id: String): Map<String, Any?> {
        var cancelRead = false
        synchronized(restoreAdmissionLock) {
            synchronized(addLock) {
                val q = VideoWork.load(c, id) ?: return mapOf("ok" to true)
                if (canCloseQueue(q)) {
                    if (!q.optBoolean("cleanupDue") || q.optString("cleanupRun").isEmpty()) {
                        if (q.optString("cleanupRun").isEmpty()) q.put("cleanupRun", UUID.randomUUID().toString())
                        q.put("cleanupDue", true)
                        VideoWork.save(c, q, sync = true)
                        checkpoint.markSynced()
                    }
                } else {
                    if (q.optString("state") != "running" && q.optString("state") != "waitingNetwork") return mapOf("ok" to true)
                    adoptBatchAdds(q)
                    endAll(q, "stopped")
                    cancelRead = true
                    if (q.optString("cleanupRun").isEmpty()) q.put("cleanupRun", UUID.randomUUID().toString())
                    q.put("cleanupDue", true)
                    q.put("state", "stopped")
                    VideoWork.save(c, q, sync = true)
                    checkpoint.markSynced()
                    // A stopped queue has no work left: a hold Stop Maglev put on it ends, so VideoWork.busy can cache again.
                    EngineHost.unholdVideo(c, id)
                }
            }
        }
        if (cancelRead) cancelReads(id)
        // After the VideoWork step: the queue's grant ends with it.
        if (!closeOutSafely(c, id)) return Json.failure("INTERNAL", "Couldn't finish stopping the list. Try again.")
        EngineHost.pollNow()
        return mapOf("ok" to true)
    }

    /** Undo on the share bar uses the same durable worker as Undo on a link batch. */
    fun takeBack(c: Context, id: String): Map<String, Any?> =
        try { beginUndo(c, id, post = true) } catch (t: Throwable) { saveFailure(t, "videos") }

    /**
     * Starts the runner thread when it isn't running. [resumeId]: you retried or undid that queue, so a hold Stop Maglev
     * put on it ends; other held queues stay held.
     */
    fun kick(c: Context, resumeId: String? = null) {
        if (resumeId != null) EngineHost.unholdVideo(c, resumeId)
        if (!running.compareAndSet(false, true)) return
        Thread({
            // True only when the loop left because no queue was running. A runner that quit for another reason must not
            // start itself again, or an engine that can't start would spin.
            var drained = false
            try {
                resumeCleanup(c)
                drained = loop(c)
            } catch (t: Throwable) {
                // Out of memory too: the lists stay on disk and the next start goes on, where letting it through would close Maglev.
                Log.w(TAG, "queue runner stopped: ${t.javaClass.simpleName}")
            } finally {
                discardAhead()
                running.set(false)
                EngineHost.pollNow()
            }
            // A queue saved just as the loop saw none had its `kick` refused, because this thread still counted as running.
            // Looking again after the flag is cleared closes that gap: either this sees the queue or its kick sees the flag clear.
            if (drained && nextRunning(c) != null) kick(c)
        }, "maglev-queue").start()
    }

    private fun nextRunning(c: Context): JSONObject? {
        val now = System.currentTimeMillis()
        return VideoWork.all(c).firstOrNull {
            it.optString("kind") == "queue" && it.optString("state") in LIVE && (undoRetryAt[it.optString("id")] ?: 0L) <= now &&
                // What Stop Maglev holds waits for its Resume.
                !EngineHost.videoHeld(c, it.optString("id"))
        }
    }

    /** An Undo whose remove the engine refused (a torrent still moving its files) waits until then, so other queues go on. */
    private val undoRetryAt = java.util.concurrent.ConcurrentHashMap<String, Long>()
    private const val UNDO_RETRY_MS = 30_000L

    /** Spend the run's single automatic retry, then keep the unresolved entries for an explicit attempt. */
    internal fun deferUndoState(queue: JSONObject): Boolean {
        if (queue.optBoolean("undoRetried")) {
            queue.put("state", "undoIncomplete").put("undoRetryable", true)
            return false
        }
        queue.put("undoRetried", true)
        return true
    }

    private fun deferUndo(c: Context, id: String) {
        val retry = synchronized(addLock) {
            val queue = VideoWork.load(c, id) ?: return@synchronized false
            if (queue.optString("state") != "undoing") return@synchronized false
            val automatic = deferUndoState(queue)
            try {
                VideoWork.save(c, queue, sync = true)
                checkpoint.markSynced()
                automatic
            } catch (t: Exception) {
                // If storage cannot save the retry decision, stop dispatching in this process and keep the receipt.
                queue.put("state", "undoIncomplete").put("undoRetryable", true)
                VideoWork.putMemory(c, queue)
                Log.w(TAG, "Undo retry could not be saved: ${t.javaClass.simpleName}")
                false
            }
        }
        if (retry) {
            undoRetryAt[id] = System.currentTimeMillis() + UNDO_RETRY_MS
            timer.schedule({ kick(c) }, UNDO_RETRY_MS, TimeUnit.MILLISECONDS)
        } else {
            undoRetryAt.remove(id)
            synchronized(retryLock) {
                if (VideoWork.load(c, id)?.let(::undoCleanupDue) == true) closeOutSafely(c, id)
            }
        }
    }

    /** A running queue or one whose Undo still has removes to finish. */
    private val LIVE = setOf("running", "undoing")

    private fun entries(q: JSONObject): List<JSONObject> {
        val arr = q.getJSONArray("entries")
        return (0 until arr.length()).map { arr.getJSONObject(it) }
    }

    private fun endAll(q: JSONObject, result: String) {
        for (e in entries(q)) if (e.optString("result") !in FINAL) e.put("result", result)
    }

    /**
     * The Stats tag's batch id: 12 hex characters, the same for every entry of one queue run. Made from the queue's own
     * random id, so it needs no field in the saved queue and is the same after a restart.
     */
    private fun batchOf(qid: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest(qid.toByteArray()).take(6).joinToString("") { "%02x".format(it) }

    /**
     * Applies [change] to entry [eid] of queue [qid] on disk (unsynced `tmp -> rename`), only while the queue is in one
     * of [states]. Used when a recovering `.torrent` entry changes hash and leaves `adding`, and when persisting
     * failure/timeout results so a process kill cannot re-run failing entries indefinitely.
     */
    private fun update(c: Context, qid: String, eid: String, states: Set<String> = RUNNING, settled: Boolean = false, change: (JSONObject, JSONObject) -> Unit): Boolean = synchronized(addLock) {
        val q = VideoWork.load(c, qid) ?: return false
        if (q.optString("state") !in states) return false
        val e = entries(q).firstOrNull { it.optString("id") == eid } ?: return false
        change(q, e)
        VideoWork.save(c, q, sync = false)
        if (settled) checkpoint.noteEntrySettled()
        true
    }

    /**
     * Applies [change] to entry [eid] of queue [qid] in the in-memory cache only (no disk write). Transient states
     * (`reading`, intermediate `title`) and settled entry results ride on the next entry's `adding` write or lifecycle sync.
     */
    private fun updateMemory(
        c: Context,
        qid: String,
        eid: String,
        states: Set<String> = RUNNING,
        settled: Boolean = false,
        change: (JSONObject, JSONObject) -> Unit,
    ): Boolean = synchronized(addLock) {
        val q = VideoWork.load(c, qid) ?: return false
        if (q.optString("state") !in states) return false
        val e = entries(q).firstOrNull { it.optString("id") == eid } ?: return false
        change(q, e)
        VideoWork.putMemory(c, q)
        if (settled) checkpoint.noteEntrySettled()
        true
    }

    /** A file over the card's format limit says nothing about room for later entries. */
    private fun checkEntrySpace(c: Context, qid: String, eid: String, bytes: Long?, output: Long?, folder: String?): Boolean {
        val low = QuickShareAdd.lowSpace(bytes ?: return true, output, folder) ?: return true
        if (low.tooBigForCard) {
            update(c, qid, eid, settled = true) { _, entry ->
                markEntryFailed(entry, "FILE_TOO_LARGE", null, null)
            }
        } else {
            storageFull(c, qid)
        }
        return false
    }

    private fun storageFull(c: Context, qid: String) {
        synchronized(retryLock) {
        synchronized(addLock) {
            val q = VideoWork.load(c, qid) ?: return
            if (q.optString("state") != "running") return
            adoptBatchAdds(q)
            endAll(q, "no_space")
            if (q.optString("cleanupRun").isEmpty()) q.put("cleanupRun", UUID.randomUUID().toString())
            q.put("cleanupDue", true)
            q.put("state", "full")
            VideoWork.save(c, q, sync = true)
            checkpoint.markSynced()
        }
        closeOutSafely(c, qid)
        }
    }

    /**
     * `ListStopsItself`: entry [eid]'s read ended on [code], which every later entry would get too. Under [addLock]
     * and only while the queue runs (after your Stop the write is refused, as for any answer): the entry keeps its failure,
     * every entry still waiting, reading or adding becomes `listStopped`, the reason is saved, and the queue ends as done.
     * [SIGN_MISSING] is the one reason that Try these with my account can fix (`stoppedWhy` is `account`).
     */
    private fun stopItself(c: Context, qid: String, eid: String, code: String, site: String?, source: String?) {
        synchronized(retryLock) {
        val ended = synchronized(addLock) stateLock@ {
            val q = VideoWork.load(c, qid) ?: return@stateLock false
            if (q.optString("state") != "running") return@stateLock false
            adoptBatchAdds(q)
            for (x in entries(q)) {
                if (x.optString("id") == eid) {
                    markEntryFailed(x, code, site, source)
                } else if (x.optString("result") in IN_FLIGHT) {
                    x.put("result", "listStopped")
                }
            }
            q.put("state", "done").put("listStoppedBy", code).put("stoppedWhy", if (code == SIGN_MISSING) "account" else "other")
            if (q.optString("cleanupRun").isEmpty()) q.put("cleanupRun", UUID.randomUUID().toString())
            q.put("cleanupDue", true)
            if (site != null) q.put("listStoppedSite", site) else q.remove("listStoppedSite")
            VideoWork.save(c, q, sync = true)
            checkpoint.markSynced()
            true
        }
        if (!ended) return
        closeOutSafely(c, qid)
        EngineHost.pollNow()
        }
    }

    /**
     * `videoQueueRetryWithAccount` (`YouRetryWithAccount`): on a queue that is done, writes one grant per site the entries
     * need (each entry that ended on [VideoSites.NEEDS_LOGIN] or `SIGN_IN_MISSING` kept its `site`; one with none uses the
     * playlist page's), then, under [VideoWork.lock], sets the queue's `signIn` to `auto`, those entries and the entries the
     * list stopped after `SIGN_IN_MISSING` back to waiting, and runs the queue again. `INVALID_STATE` for a queue that isn't
     * done, that you stopped, that filled the disk, that stopped itself for another reason, or that has no entry to run.
     * The grants are prepared first. Only the matching queue save admits them.
     */
    fun retryWithAccount(c: Context, id: String): Map<String, Any?> = synchronized(retryLock) { retryWithAccountLocked(c, id) }

    /**
     * One retry at a time. A second tap that arrives while the first is writing grants waits, then finds the queue running
     * and is refused before it writes anything, so its refusal can never revoke the grants the first one just made.
     * Taken before every other lock and never inside one, so it can't deadlock with them.
     */
    private val retryLock = Any()

    private fun retryWithAccountLocked(c: Context, id: String): Map<String, Any?> {
        val refused = Json.failure("INVALID_STATE", "These can't be run again.")
        val q0 = try { VideoWork.load(c, id) } catch (t: Exception) { return saveFailure(t, "videos") } ?: return refused
        val sites = retrySites(q0) ?: return refused
        if (sites.isEmpty()) return refused
        val run = UUID.randomUUID().toString()
        try {
            SignInGrants.prepareQueue(c, id, q0.optString("accountGrantRun"), run, sites)
        } catch (e: SignInException) {
            return Json.failure(e.code, e.code, mapOf("site" to (e.site ?: "")))
        }
        val ok = try {
            synchronized(addLock) {
                val q = VideoWork.load(c, id) ?: return@synchronized false
                val again = retrySites(q) ?: return@synchronized false
                if (again.isEmpty()) return@synchronized false
                val stoppedForAccount = q.optString("listStoppedBy") == SIGN_MISSING
                val sites = q.optJSONObject("stoppedSites")
                for (x in entries(q)) {
                    val r = x.optString("result")
                    if (legacyPost(q, x)) continue
                    // A batch's entry was stopped for its own site's reason; a playlist's for the one reason of the whole list.
                    val listStoppedForAccount = if (q.optBoolean("batch")) sites?.optString(BatchRules.siteOf(x.optString("url"))) == SIGN_MISSING else stoppedForAccount
                    if ((r == "failed" && x.optString("code") in NEEDS_ACCOUNT) || (r == "listStopped" && listStoppedForAccount)) {
                        x.put("result", "waiting")
                        val knownSite = x.optString("site")
                        // A stopped entry never ran. Its own site must be one the user just approved.
                        val ownSite = SignInSites.siteOf(x.optString("url"))
                        if (r == "listStopped" && ownSite != null && ownSite in again) x.put("accountRetrySite", ownSite)
                        else if (r == "failed" && x.optString("code") in setOf(VideoSites.NEEDS_LOGIN, SIGN_MISSING) &&
                            knownSite.isNotEmpty() && knownSite == SignInSites.siteOf(x.optString("url"))
                        ) x.put("accountRetrySite", knownSite)
                        else x.remove("accountRetrySite")
                        x.remove("code"); x.remove("site"); x.remove("source")
                    }
                }
                q.put("signIn", VideoSites.SIGN_IN_AUTO).put("state", "running")
                q.put("cleanupRun", run).put("accountGrantRun", run)
                q.remove("cleanupDue")
                q.remove("listStoppedBy"); q.remove("listStoppedSite"); q.remove("stoppedWhy")
                // Only the sites that were stopped for want of an account run again; a rate-limited site stays stopped.
                if (sites != null) for (k in sites.keys().asSequence().toList()) if (sites.optString(k) == SIGN_MISSING) sites.remove(k)
                VideoWork.save(c, q, sync = true)
                checkpoint.markSynced()
                closeRetries.cancel(id)
                closePending.remove(id)
                true
            }
        } catch (t: Exception) {
            return saveFailure(t, "videos")
        }
        if (!ok) return refused
        VideoNotices.cancel(c, id)
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c, resumeId = id)
        return mapOf("ok" to true)
    }

    /**
     * The sites [q]'s retry would need your account for, or null when it isn't offered: the queue isn't done, it stopped
     * itself for another reason, or it has no entry to run. Pure; reads the queue only.
     */
    private fun retrySites(q: JSONObject): Set<String>? {
        if (q.optString("kind") != "queue" || q.optString("state") != "done") return null
        val batch = q.optBoolean("batch")
        // A playlist stopped for another reason has nothing to retry; a batch decides per site below.
        if (!batch && q.optString("stoppedWhy") == "other") return null
        val page = SignInSites.siteOf(q.optString("pageUrl"))
        val stoppedForAccount = q.optString("listStoppedBy") == SIGN_MISSING
        val stoppedSite = q.optString("listStoppedSite").ifEmpty { null }
        val sites = q.optJSONObject("stoppedSites")
        val out = LinkedHashSet<String>()
        var any = false
        for (x in entries(q)) {
            if (legacyPost(q, x)) continue
            val r = x.optString("result")
            if (r == "failed" && x.optString("code") in NEEDS_ACCOUNT) {
                any = true
                (x.optString("site").ifEmpty { null } ?: if (batch) BatchRules.siteOf(x.optString("url")).ifEmpty { null } else page)?.let { out.add(it) }
            } else if (r == "listStopped" && batch) {
                val site = BatchRules.siteOf(x.optString("url"))
                if (sites?.optString(site) == SIGN_MISSING) {
                    any = true
                    site.ifEmpty { null }?.let { out.add(it) }
                }
            } else if (r == "listStopped" && stoppedForAccount) {
                any = true
                (stoppedSite ?: page)?.let { out.add(it) }
            }
        }
        return if (any) out else null
    }

    /**
     * A batch's version of [stopItself]: entry [eid]'s read ended on [code], which every later entry on the same site would
     * get too. The entry keeps its failure and the waiting video entries on that site become `listStopped`, with the reason
     * saved per site in `stoppedSites`. Entries on other sites and entries that are not video pages carry on. Under
     * [VideoWork.lock] and only while the batch runs. [failed] is false for an entry that goes on without its read, as a file.
     */
    private fun stopSite(c: Context, qid: String, eid: String, code: String, site: String?, source: String?, failed: Boolean = true) {
        synchronized(addLock) {
            val q = VideoWork.load(c, qid) ?: return
            if (q.optString("state") != "running") return
            val list = entries(q)
            val me = list.firstOrNull { it.optString("id") == eid } ?: return
            val key = BatchRules.siteOf(me.optString("url"))
            adoptBatchAdds(q)
            if (failed) markEntryFailed(me, code, site, source)
            for (x in list) {
                if (x !== me && x.optString("result") in IN_FLIGHT && BatchRules.stoppedBy(x.optString("kind").ifEmpty { "video" }, BatchRules.siteOf(x.optString("url")), key)) {
                    x.put("result", "listStopped")
                }
            }
            val sites = q.optJSONObject("stoppedSites") ?: JSONObject().also { q.put("stoppedSites", it) }
            sites.put(key, code)
            // Try these with my account is offered while any site stopped for want of an account.
            val why = if (sites.keys().asSequence().any { sites.optString(it) == SIGN_MISSING }) "account" else "other"
            q.put("stoppedWhy", why)
            VideoWork.save(c, q, sync = true)
            checkpoint.markSynced()
        }
    }

    /** An entry's failure: its code, and the site that asked for an account and where it would have come from. */
    private fun markEntryFailed(x: JSONObject, code: String, site: String?, source: String?) {
        x.put("result", "failed").put("code", code)
        if (site != null) x.put("site", site) else x.remove("site")
        if (source != null) x.put("source", source) else x.remove("source")
    }

    /** The engine's list, read once: torrents and link downloads. Empty when the engine can't answer. */
    private fun snapshot(): Map<String, Any?> {
        val list = EngineHost.call { NativeCore.nativeListTorrents() }
        return if (list["ok"] == true) list else emptyMap()
    }

    private fun downloads(): List<Map<String, Any?>> = Json.list(snapshot()["downloads"])

    internal fun diskFull(snap: Map<String, Any?>): Boolean =
        Json.list(snap["downloads"]).any { it["paused_by"] == "storage_full" }

    private fun isRunning(c: Context, qid: String): Boolean =
        VideoWork.isRunning(c, qid)

    /** Find the interrupted add by mark or torrent hash. Old playlists may have only a page. */
    internal fun findAdd(q: JSONObject, e: JSONObject, snap: Map<String, Any?>): String? {
        if (!q.optBoolean("batch")) {
            val downloads = Json.list(snap["downloads"])
            val found = BatchRules.recoveredAdd(downloads, q.optString("id"), e.optString("id"), protectsExistingDownload(q)) {
                if (legacyPost(q, e)) return@recoveredAdd null
                downloads.firstOrNull { it["origin"] == null && VideoWork.pageLinkMatches(it["page_url"] as? String, e.optString("url")) }
            }
            return found?.get("id") as? String
        }
        if (e.optString("kind") == "torrent") {
            val hash = e.optString("hash").ifEmpty { null } ?: BatchRules.magnetHash(e.optString("url")) ?: return null
            return Json.list(snap["torrents"]).firstOrNull { (it["id"] as? String)?.lowercase() == hash }?.get("id") as? String
        }
        val mark = BatchRules.mark(q.optString("id"), e.optString("id"))
        return Json.list(snap["downloads"]).firstOrNull { it["origin"] == mark }?.get("id") as? String
    }

    private fun adoptBatchAdds(q: JSONObject) {
        if (!q.optBoolean("batch")) return
        val snap by lazy { snapshot() }
        adoptAdding(q) { findAdd(q, it, snap) }
    }

    /** Reconcile adds whose result was interrupted before deciding which downloads to remove. */
    private fun adoptAdding(q: JSONObject, includeStopped: Boolean = false, find: (JSONObject) -> String?) {
        for (entry in entries(q)) {
            val result = entry.optString("result")
            if (entry.optBoolean("preexisting") || (result != "adding" && !(includeStopped && result == "stopped"))) continue
            find(entry)?.let { markAdded(entry, it) }
        }
    }

    /**
     * One write under [addLock]: the optional look-up in Transfers ([there]) and its outcome. Calls [snapshot] only when
     * [there] is non-null (and [snap] is not supplied), always before acquiring [VideoWork.stateLock]. True when entry
     * [eid] is now `adding`; false when it was there first (`duplicate` and `preexisting`) or the batch no longer runs.
     */
    private fun claim(
        c: Context,
        qid: String,
        eid: String,
        there: ((Map<String, Any?>) -> Boolean)?,
        snap: Map<String, Any?>? = null,
        extra: (JSONObject) -> Unit = {},
    ): Boolean = claimWithStore(VideoWork.store, VideoWork.dirOf(c), addLock, checkpoint, qid, eid, there, snap = snap, extra = extra)

    internal fun claimWithStore(
        store: WorkStore,
        dir: File,
        lock: Any,
        cp: SyncCheckpoint,
        qid: String,
        eid: String,
        there: ((Map<String, Any?>) -> Boolean)?,
        snapProvider: () -> Map<String, Any?> = { snapshot() },
        snap: Map<String, Any?>? = null,
        extra: (JSONObject) -> Unit = {},
    ): Boolean {
        // Poll the engine only when duplicate lookup is needed, and before acquiring stateLock.
        val checkedSnap = if (there != null) (snap ?: snapProvider()) else null
        return synchronized(lock) {
            val q = store.load(dir, qid) ?: return false
            if (q.optString("state") != "running") return false
            val x = entries(q).firstOrNull { it.optString("id") == eid } ?: return false
            if (there != null && there(checkedSnap!!)) {
                x.put("result", "duplicate").put("preexisting", true)
                store.putMemory(dir, q)
                cp.noteEntrySettled()
                return false
            }
            x.put("result", "adding")
            extra(x)
            val sync = cp.shouldSync()
            store.save(dir, q, sync = sync)
            if (sync) cp.markSynced()
            true
        }
    }

    /**
     * Runs queues until none is running. True when it left for that reason (a queue Stop Maglev holds doesn't count as
     * running: it stays as it is on disk until you resume it); false when the engine didn't start.
     */
    private fun loop(c: Context): Boolean {
        // Nothing to run, nor a batch waiting for Wi-Fi (or only queues Stop Maglev holds): never start the engine for it.
        val held = EngineHost.videoHeldIds(c)
        val idle = VideoWork.all(c).none {
            it.optString("kind") == "queue" && it.optString("state") in LIVE + "waitingNetwork" && it.optString("id") !in held
        }
        if (idle) return true
        if (!QuickShareAdd.startEngine(c)) {
            Log.w(TAG, "engine didn't start; the queue waits for the next start")
            return false
        }
        // A batch that waited for Wi-Fi before Android closed Maglev carries on when Wi-Fi is there now.
        if (!EngineHost.wifiOnlyBlocked()) wakeWaiting(c)
        while (true) {
            // A queue Stop Maglev held meanwhile is skipped here; one whose add was on its way is held at that add.
            val q = nextRunning(c) ?: return true
            val qid = q.getString("id")
            if (ahead != null && ahead?.queue != qid) discardAhead()
            if (q.optString("state") == "undoing") {
                // A remove the engine refused leaves the queue undoing for another attempt.
                // It steps aside for a while (other queues carry on) and the runner is kicked again to retry it.
                val finished = try { finishUndo(c, q) } catch (t: Exception) {
                    Log.w(TAG, "Undo could not finish: ${t.javaClass.simpleName}")
                    false
                }
                if (finished) {
                    undoRetryAt.remove(qid)
                } else {
                    deferUndo(c, qid)
                }
                continue
            }
            val batch = q.optBoolean("batch")
            val list = q.getJSONArray("entries")
            val at = BatchRules.nextIndex(list, batch)
            val e = list.optJSONObject(at)
            if (e == null) {
                synchronized(retryLock) {
                    val ended = synchronized(addLock) {
                        val fresh = VideoWork.load(c, qid)
                        if (fresh != null && fresh.optString("state") == "running") {
                            fresh.put("state", "done")
                            if (fresh.optString("cleanupRun").isEmpty()) fresh.put("cleanupRun", UUID.randomUUID().toString())
                            fresh.put("cleanupDue", true)
                            VideoWork.save(c, fresh, sync = true)
                            checkpoint.markSynced()
                            true
                        } else false
                    }
                    if (ended) closeOutSafely(c, qid)
                }
                continue
            }
            // Probes and reads use data: with Wi-Fi only on and no Wi-Fi the batch waits, and is not busy while it does.
            // An entry cut off at `adding` waits too: when its add isn't found it is probed or read again.
            if (batch && e.optString("result") in NETWORK_WAITS && BatchRules.needsNetwork(e.optString("kind"), e.optString("url")) && EngineHost.wifiOnlyBlocked()) {
                waitForNetwork(c, qid)
                continue
            }
            val iterSnap = snapshot()
            if (protectsExistingDownload(q) && e.optString("result") == "adding" && iterSnap["ok"] != true) return false
            if (diskFull(iterSnap)) { storageFull(c, qid); continue }
            val total = list.length()
            val number = if (batch) (0 until total).count { list.getJSONObject(it).optString("result") in FINAL } + 1 else at + 1
            // Under the lock Stop takes, and only while the queue runs, so progress never covers the result notice.
            synchronized(addLock) {
                if (VideoWork.isRunning(c, qid)) VideoNotices.queueProgress(c, qid, number, total)
            }
            try {
                runEntry(c, q, e, iterSnap)
            } catch (t: Throwable) {
                // One entry going wrong in an unexpected way still gets a result, so the queue moves on and finishes. An error
                // counts too (out of memory, a page nested too deep): it would close Maglev, and every start would read the entry again.
                Log.w(TAG, "entry failed: ${t.javaClass.simpleName}")
                val eid = e.optString("id")
                update(c, qid, eid, settled = true) { _, y -> y.put("result", "failed").put("code", VideoSites.FAILED) }
            }
        }
    }

    private fun waitForNetwork(c: Context, qid: String) {
        synchronized(addLock) {
            val fresh = VideoWork.load(c, qid) ?: return
            if (fresh.optString("state") != "running") return
            fresh.put("state", "waitingNetwork")
            VideoWork.save(c, fresh, sync = true)
            checkpoint.markSynced()
        }
        VideoNotices.cancel(c, qid)
        EngineHost.pollNow()
        // Wi-Fi may have come back between the check and this write; its wake-up found the batch still running then.
        if (!EngineHost.wifiOnlyBlocked()) wakeWaiting(c)
    }

    /** Puts every batch that waited for Wi-Fi back to running. True when there was one. */
    private fun wakeWaiting(c: Context): Boolean = synchronized(addLock) {
        var any = false
        // A batch Stop Maglev holds stays as it is: its Resume wakes it, through the runner.
        val held = EngineHost.videoHeldIds(c)
        for (q in VideoWork.all(c)) {
            if (q.optString("kind") == "queue" && q.optString("state") == "waitingNetwork" && q.optString("id") !in held) {
                q.put("state", "running")
                VideoWork.save(c, q, sync = true)
                checkpoint.markSynced()
                any = true
            }
        }
        any
    }

    /** Wi-Fi is back: the batches that waited for it carry on. Called by the transfer rules' network watch. */
    fun networkBack(c: Context) {
        if (!wakeWaiting(c)) return
        BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        kick(c)
    }

    /** The Audio settings a queue was started with, or the current ones for a queue saved without them. */
    private fun audioPrefsOf(c: Context, q: JSONObject): QuickSharePrefs.AudioPrefs {
        val a = q.optJSONObject("audio") ?: return QuickSharePrefs.audio(c)
        val now = QuickSharePrefs.audio(c)
        return QuickSharePrefs.AudioPrefs(
            a.optString("audioFormat").takeIf { it in QuickSharePrefs.AUDIO_FORMATS } ?: now.format,
            a.optString("audioQuality").takeIf { it in QuickSharePrefs.AUDIO_QUALITIES } ?: now.quality,
            a.optString("mp3Bitrate").takeIf { it in QuickSharePrefs.MP3_BITRATES } ?: now.mp3,
        )
    }

    /**
     * The option every add of a batch carries: the mark recovery and Undo find the add by. Whether the add waits paused is
     * not here: it is read from the queue under the lock (`holdOf`), so a Start all is seen by an add that was already prepared.
     */
    /**
     * True when [downloads] hold [link]'s page of the given kind (sound or picture) still in Maglev: any state but a failed
     * (`error`) or removed (`gone`) one. Waiting for a new link (`needs_link`) counts: its bytes are kept and it goes on.
     */
    internal fun copyInMaglev(downloads: List<Map<String, Any?>>, link: VideoWork.PageLink, sound: Boolean): Boolean =
        downloads.any { d -> d["state"] !in NOT_IN_MAGLEV && VideoJobs.isSound(d) == sound && link.matches(d["page_url"] as? String) }

    private val NOT_IN_MAGLEV = setOf("error", "gone")

    private fun batchExtra(q: JSONObject, qid: String, eid: String): Map<String, Any?> =
        if (!q.optBoolean("batch")) emptyMap() else linkedMapOf<String, Any?>("origin" to BatchRules.mark(qid, eid)).apply {
            // Links from a private tab: a download the site stops later is never asked with the normal session.
            if (q.optBoolean("noSession", false)) put("privateTab", true)
        }

    private fun folderOf(q: JSONObject): String? = q.optString("folder").ifEmpty { null }

    /**
     * The track number and size a song's tags get from its place in the list it was picked from, added after the read's own
     * tags. The read's own track number always wins: a song whose read has one keeps it and its album (no place, no size
     * from here). Only a read with no track number takes the song's place in the playlist or album instead, and then the
     * size is added only when the read has no album either, since the list's size is the size of that album only when the
     * list is the album: with no album the queue's own title is the album, so the album and the track agree.
     */
    private fun trackExtra(q: JSONObject, info: VideoSiteInfo.Info, e: JSONObject): Map<String, Any?> {
        if (info.trackNumber != null) return emptyMap()
        val track = e.optInt("trackNumber", 0).takeIf { it in 1..MAX_TRACK } ?: return emptyMap()
        val out = LinkedHashMap<String, Any?>()
        out["audioTrack"] = track
        if (info.album.isNullOrBlank()) {
            VideoSiteInfo.cleanTitle(q.optString("title")).takeIf { it.isNotEmpty() }?.let { out["audioAlbum"] = it }
            e.optInt("totalTracks", 0).takeIf { it in track..MAX_TRACK }?.let { out["audioTrackTotal"] = it }
        }
        return out
    }

    /**
     * What a playlist queue adds to every download's options: its folder, and the entry's number as a name prefix. An entry of
     * a post's photos and videos (All) carries a kind and is named by a title that already ends with its place in the post,
     * so it gets the folder only: a number in front would count it twice.
     */
    private fun playlistExtra(q: JSONObject, e: JSONObject): Map<String, Any?> {
        val out = LinkedHashMap<String, Any?>()
        q.optString("subfolder").ifEmpty { null }?.let { out["subfolder"] = it }
        if (!e.has("kind")) e.optString("number").ifEmpty { null }?.let { out["namePrefix"] = "$it - " }
        return out
    }

    /** Writes an add's answer on entry [x]. True when the disk is full. */
    internal fun settle(
        x: JSONObject,
        res: Map<String, Any?>,
        batch: Boolean,
        mark: String,
        recovering: Boolean = false,
        knownId: String? = null,
        isTorrent: Boolean = false,
        snap: Map<String, Any?>? = null,
        protectExisting: Boolean = false,
    ): Boolean {
        when {
            // The engine can refresh an existing download and answer with its id: that one is not ours, so it stays protected from Undo.
            // Torrents never appear in downloads(), so skip refreshedOther for them.
            res["ok"] == true && (batch || protectExisting) && !recovering && !isTorrent && refreshedOther(res, mark, snap) -> {
                x.put("result", "duplicate")
                x.put("preexisting", true)
            }
            res["ok"] == true -> markAdded(x, (res["id"] as? String) ?: knownId, res["transferInstance"] as? String)
            // The engine refuses a second torrent with one hash. For an entry cut off at `adding` that second one is our own.
            res["code"] == "DUPLICATE" && recovering -> markAdded(x, (res["id"] as? String) ?: knownId)
            res["code"] == "DUPLICATE" -> { x.put("result", "duplicate"); if (batch || protectExisting) x.put("preexisting", true) }
            res["code"] == "DISK_FULL" -> { x.put("result", "no_space"); return true }
            else -> x.put("result", "failed").put("code", BatchRules.failureCode(res["code"] as? String))
        }
        return false
    }

    /**
     * True when the answer's download is one that already existed: it carries another mark (or none). A torrent's id is not
     * a download, so it is never found here and stays ours. Uses [snap] when provided to avoid an extra engine poll.
     */
    internal fun refreshedOther(res: Map<String, Any?>, mark: String, snap: Map<String, Any?>? = null): Boolean {
        if (res["refreshed"] == true) return true
        val id = res["id"] as? String ?: return false
        val list = if (snap != null) Json.list(snap["downloads"]) else downloads()
        val d = list.firstOrNull { it["id"] == id } ?: return false
        return d["origin"] != mark
    }

    private fun markAdded(x: JSONObject, id: String?, transferInstance: String? = null) {
        x.put("result", "added")
        if (id != null) x.put("downloadId", id)
        x.put("transferInstance", transferInstance)
    }

    /**
     * Persists the outcome of an add in [fresh]: an `added` result stays in memory (it rides on the next entry's
     * `adding` write or a lifecycle sync; a kill in between leaves the entry at `adding`, and the restart finds the add in
     * Transfers). A `duplicate`, batch or playlist, and a failure or timeout are written at once (`sync = false` unless a
     * checkpoint is due): left at `adding`, a duplicate would be found in Transfers after a kill and taken as the queue's
     * own add, so Undo or cancelling the post job would remove the user's download, and a failure would run again.
     */
    private fun persistCommitResult(
        store: WorkStore,
        dir: File,
        cp: SyncCheckpoint,
        fresh: JSONObject,
        x: JSONObject,
        full: Boolean,
    ) {
        val persistNow = !full && x.optString("result") in setOf("duplicate", "failed", "timeout")
        if (persistNow) {
            val sync = cp.shouldSync()
            store.save(dir, fresh, sync = sync)
            if (sync) cp.markSynced() else cp.noteEntrySettled()
        } else {
            store.putMemory(dir, fresh)
            cp.noteEntrySettled()
        }
    }

    /**
     * Runs [add] under [addLock], after checking the queue still runs and Stop Maglev doesn't hold it (Stop, Undo and
     * Stop Maglev take the same lock, so nothing is added after the tap), and writes its answer on the entry.
     * Null when it did not run; otherwise true when the disk is full.
     */
    private fun commit(
        c: Context,
        qid: String,
        eid: String,
        recovering: Boolean = false,
        knownId: String? = null,
        isTorrent: Boolean = false,
        snap: Map<String, Any?>? = null,
        add: (JSONObject) -> Map<String, Any?>?,
    ): Boolean? = commitWithStore(
        store = VideoWork.store,
        dir = VideoWork.dirOf(c),
        lock = addLock,
        cp = checkpoint,
        qid = qid,
        eid = eid,
        recovering = recovering,
        knownId = knownId,
        isTorrent = isTorrent,
        snap = snap,
        isHeld = { EngineHost.videoAddHeld(c, it) },
        add = add,
    )

    internal fun commitWithStore(
        store: WorkStore,
        dir: File,
        lock: Any,
        cp: SyncCheckpoint,
        qid: String,
        eid: String,
        recovering: Boolean = false,
        knownId: String? = null,
        isTorrent: Boolean = false,
        snap: Map<String, Any?>? = null,
        isHeld: (String) -> Boolean,
        add: (JSONObject) -> Map<String, Any?>?,
    ): Boolean? = synchronized(lock) {
        val fresh = store.load(dir, qid) ?: return@synchronized null
        if (fresh.optString("state") != "running") return@synchronized null
        // A null add leaves the entry at adding for the next pass, including a route change during cover fetch.
        // Stop Maglev, tapped while this entry was read: the entry stays at `adding` and is looked up, then added,
        // when you resume the queue.
        if (isHeld(qid)) return@synchronized null
        val res = add(fresh) ?: return@synchronized null
        val x = entries(fresh).firstOrNull { it.optString("id") == eid } ?: return@synchronized null
        val batch = fresh.optBoolean("batch")
        val full = settle(
            x, res, batch, BatchRules.mark(qid, eid), recovering, knownId, isTorrent = isTorrent,
            snap = snap, protectExisting = protectsExistingDownload(fresh),
        )
        persistCommitResult(store, dir, cp, fresh, x, full)
        full
    }

    private fun runEntry(c: Context, q: JSONObject, e: JSONObject, iterSnap: Map<String, Any?>) {
        if (!q.optBoolean("batch")) {
            runVideo(c, q, e, quiet = false, iterSnap = iterSnap)
            return
        }
        when (e.optString("kind").ifEmpty { "video" }) {
            "torrent" -> runTorrent(c, q, e, iterSnap)
            "file", "link" -> runFile(c, q, e, iterSnap)
            "stream" -> runStream(c, q, e, e.getString("url"), iterSnap)
            else -> runVideo(c, q, e, quiet = false, iterSnap = iterSnap)
        }
    }

    // region batch entries

    private fun runTorrent(c: Context, q: JSONObject, e: JSONObject, iterSnap: Map<String, Any?>) {
        val qid = q.getString("id")
        val eid = e.getString("id")
        val url = e.getString("url")
        val wanted = BatchRules.trackerOnlyHash(url)
        var recovering = e.optString("result") == "adding"
        val saved = e.optString("hash").ifEmpty { null }
        var hash = saved ?: BatchRules.magnetHash(url)
        var pendingHash: String? = null
        // A .torrent link is fetched once and that same copy is read for its hash and then added, so a link whose file changes
        // between two fetches cannot be saved under one hash and added as another.
        var source = url
        var temp: File? = null
        try {
            if (recovering && hash != null && Json.list(iterSnap["torrents"]).any { (it["id"] as? String)?.lowercase() == hash }) {
                // At `adding` it is ours (anything older was caught before `adding`).
                val found: String = hash ?: return
                updateMemory(c, qid, eid, settled = true) { _, y -> markAdded(y, found) }
                return
            }
            // A magnet's hash is in its link. A .torrent link has none before it is fetched, so it is fetched on every run (one
            // cut off at `adding` that is not in Transfers too), and the copy read here is the one added: a saved hash is only
            // ever the hash of a file this code added or is about to.
            if (BatchRules.magnetHash(url) == null) {
                if (!isRunning(c, qid)) return
                val (local, fetchFailure) = EngineHost.fetchTorrentOnce(url)
                if (local != url && EngineHost.isTempCopy(url)) temp = File(local)
                source = local
                val meta = fetchFailure ?: EngineHost.resolveMetadata(local, METADATA_MS)
                val fetched = (meta["info_hash"] as? String)?.lowercase()
                // A private search result's link names the torrent it stands for: another file is not that result.
                if (fetched == null || (wanted != null && fetched != wanted)) {
                    val code = if (fetched == null) meta["code"] as? String else "INVALID_SOURCE"
                    update(c, qid, eid, settled = true) { _, y -> y.put("result", BatchRules.resultFor(code)).put("code", BatchRules.failureCode(code)) }
                    return
                }
                // Another file than the one the cut-off add saved: it is a new add, checked for ownership like any other. The new hash
                // and the entry leaving `adding` are one write, so Undo never sees a hash nobody has checked as ours.
                val changed = recovering && fetched != saved
                if (changed) {
                    recovering = false
                    if (!update(c, qid, eid) { _, y -> y.put("hash", fetched).put("result", "waiting") }) return
                } else if (fetched != saved) {
                    pendingHash = fetched
                }
                hash = fetched
            }
            // A .torrent was fetched and read for its hash, which can take a minute: the look-up in Transfers before
            // `adding` is then made fresh, so a copy added meanwhile is caught as there first and never taken as ours.
            val fetched = BatchRules.magnetHash(url) == null
            addTorrentEntry(c, q, qid, eid, source, hash ?: return, recovering, iterSnap, pendingHash, claimSnap = if (fetched) null else iterSnap, trackerOnlyHash = wanted)
        } finally {
            temp?.delete()
        }
    }

    private fun addTorrentEntry(
        c: Context,
        q: JSONObject,
        qid: String,
        eid: String,
        source: String,
        hash: String,
        recovering: Boolean,
        iterSnap: Map<String, Any?>,
        pendingHash: String? = null,
        claimSnap: Map<String, Any?>? = iterSnap,
        trackerOnlyHash: String? = null,
    ) {
        val wanted = hash
        val inTorrents = { snap: Map<String, Any?> -> Json.list(snap["torrents"]).any { (it["id"] as? String)?.lowercase() == wanted } }
        if (recovering) {
            // At `adding` it is ours (anything older was caught before `adding`).
            if (inTorrents(iterSnap)) { updateMemory(c, qid, eid, settled = true) { _, y -> markAdded(y, wanted) }; return }
        } else if (!claim(c, qid, eid, inTorrents, snap = claimSnap, extra = { x -> if (pendingHash != null) x.put("hash", pendingHash) })) {
            return
        }
        val opts = LinkedHashMap<String, Any?>()
        opts["paused"] = false
        folderOf(q)?.let { opts["outputFolder"] = it }
        // The fetched copy is a plain file, so the link's restriction goes with the add.
        trackerOnlyHash?.let { opts["trackerOnlyHash"] = it }
        val full = commit(c, qid, eid, recovering = recovering, knownId = hash, isTorrent = true) { fresh -> EngineHost.addTorrent(source, opts + holdOf(fresh)) }
        if (full == true) storageFull(c, qid)
    }

    /**
     * A file link or a link of unknown kind: probed, then added with the probe's name; a page that isn't a file is read
     * quietly. A page of a site the reader knows is read too when the probe gives an error, no answer, or JSON or a script
     * ([ReaderSites]); when the page holds nothing, what the probe said stands: its error, or the file. JSON or a script whose
     * page couldn't be read fails instead. A sign-in, a paywall, a missing page and a busy server are never read, whatever page
     * comes with them.
     */
    private fun runFile(c: Context, q: JSONObject, e: JSONObject, iterSnap: Map<String, Any?>) {
        val qid = q.getString("id")
        val eid = e.getString("id")
        val url = e.getString("url")
        if (e.optString("result") == "adding" && adoptByMark(c, qid, eid, iterSnap)) return
        if (!isRunning(c, qid)) return
        // The browser's sign-in for this link (its exact address only; none in a private session), so a file behind a login
        // is not refused. The same headers go with the add below.
        val signIn = LinkSignIn.headersFor(c, url, q.optBoolean("noSession", false)).let { if (it.isEmpty()) emptyMap<String, Any?>() else mapOf<String, Any?>("headers" to it) }
        val probe = EngineHost.probeUrl(url, signIn, PROBE_MS)
        val then = ReaderSites.afterCheck(probe, ReaderSites.mayBePage(c, url))
        val readFirst = then == ReaderSites.Then.PAGE && !siteStopped(c, qid, url)
        if (probe["ok"] != true) {
            val code = (probe["code"] as? String)?.uppercase()
            val fail = {
                update(c, qid, eid, settled = true) { _, y ->
                    y.put("result", BatchRules.resultFor(code)).put("code", BatchRules.probeFailureCode(code, (probe["http_status"] as? Number)?.toInt()))
                }
                Unit
            }
            when (code) {
                "IS_STREAM" -> runStream(c, q, e, url, iterSnap)
                // The server says it is not a file (or refuses a plain request): the page may still hold a video, unless
                // its site already stopped the batch (a rate limit, an account), which a read would only ask again.
                "NOT_A_FILE", "LINK_REFUSED", "SITE_CHECK" -> if (then != ReaderSites.Then.PAGE) fail() else if (!failIfSiteStopped(c, qid, eid, url)) runVideo(c, q, e, quiet = true, iterSnap = iterSnap)
                else -> if (readFirst) runVideo(c, q, e, quiet = true, iterSnap = iterSnap, instead = fail) else fail()
            }
            return
        }
        if (readFirst) runVideo(c, q, e, quiet = true, iterSnap = iterSnap, instead = { addProbed(c, q, e, probe, signIn, iterSnap) }, file = true)
        // JSON or a script whose page isn't read, because its site stopped the batch, is no more the media than after a failed read.
        else if (then == ReaderSites.Then.PAGE && failIfSiteStopped(c, qid, eid, url)) Unit
        else addProbed(c, q, e, probe, signIn, iterSnap)
    }

    /** Adds a link the probe called a file, with the probe's name. */
    private fun addProbed(c: Context, q: JSONObject, e: JSONObject, probe: Map<String, Any?>, signIn: Map<String, Any?>, iterSnap: Map<String, Any?>) {
        val qid = q.getString("id")
        val eid = e.getString("id")
        val url = e.getString("url")
        if (!isRunning(c, qid)) return
        val size = (probe["size"] as? Number)?.toLong()
        if (!checkEntrySpace(c, qid, eid, size, size, folderOf(q))) return
        if (!claimLink(c, qid, eid)) return
        val opts = LinkedHashMap<String, Any?>(batchExtra(q, qid, eid))
        opts.putAll(signIn)
        if (q.optBoolean("noSite", false)) opts["stats"] = mapOf("noSite" to true)
        (probe["name"] as? String)?.takeIf { it.isNotBlank() }?.let { opts["name"] = it }
        folderOf(q)?.let { opts["folder"] = it }
        opts.putAll(playlistExtra(q, e))
        val full = commit(c, qid, eid, snap = iterSnap) { fresh -> EngineHost.addDownload(url, opts + holdOf(fresh)) }
        if (full == true) storageFull(c, qid)
    }

    /** True when [url]'s site already stopped this batch: its page isn't asked again. */
    private fun siteStopped(c: Context, qid: String, url: String): Boolean {
        val site = BatchRules.siteOf(url)
        return BatchRules.guessStoppedBy(site, VideoWork.load(c, qid)?.optJSONObject("stoppedSites")?.optString(site)) != null
    }

    /** True, and the entry failed with its site's stop reason, when [url]'s site already stopped this batch. */
    private fun failIfSiteStopped(c: Context, qid: String, eid: String, url: String): Boolean = synchronized(addLock) {
        val q = VideoWork.load(c, qid) ?: return false
        if (q.optString("state") != "running") return false
        val code = BatchRules.guessStoppedBy(BatchRules.siteOf(url), q.optJSONObject("stoppedSites")?.optString(BatchRules.siteOf(url))) ?: return false
        val x = entries(q).firstOrNull { it.optString("id") == eid } ?: return false
        x.put("result", "failed").put("code", code)
        VideoWork.save(c, q, sync = false)
        checkpoint.noteEntrySettled()
        true
    }

    /** A playlist link (HLS or DASH): the variant the batch quality asks for, by the 1.3 rule, through the stream download. */
    private fun runStream(c: Context, q: JSONObject, e: JSONObject, url: String, iterSnap: Map<String, Any?>) {
        val qid = q.getString("id")
        val eid = e.getString("id")
        if (e.optString("result") == "adding" && adoptByMark(c, qid, eid, iterSnap)) return
        if (!isRunning(c, qid)) return
        // Pasted links have no player frame. A regular HTTPS batch can use the WebView's
        // default User-Agent to match playback without borrowing the browser's session.
        val playback = if (q.optBoolean("batch") && !q.optBoolean("noSession") && !q.optBoolean("noSite") && LinkSignIn.isHttps(url)) {
            mapOf("headers" to mapOf("User-Agent" to WebViewSupport.userAgent(c)))
        } else emptyMap()
        val probe = EngineHost.probeStream(url, playback, PROBE_MS)
        if (probe["ok"] != true) {
            val code = when (val raw = probe["code"] as? String) {
                "STREAM_PROTECTED" -> VideoSites.PROTECTED
                "STREAM_UNSUPPORTED" -> "SITE_NO_FORMAT"
                else -> raw
            }
            update(c, qid, eid, settled = true) { _, y ->
                y.put("result", BatchRules.resultFor(code)).put("code", BatchRules.probeFailureCode(code, (probe["http_status"] as? Number)?.toInt()))
            }
            return
        }
        val quality = q.optString("quality", "720p")
        val sound = quality == "audio"
        val stream = VideoStreams.selection(probe, BatchRules.heightOf(quality), sound)
        if (stream == null) {
            update(c, qid, eid, settled = true) { _, y -> y.put("result", "failed").put("code", "SITE_NO_FORMAT") }
            return
        }
        if (!claimLink(c, qid, eid)) return
        val opts = LinkedHashMap<String, Any?>(batchExtra(q, qid, eid))
        opts.putAll(playback)
        if (q.optBoolean("noSite")) opts["stats"] = mapOf("noSite" to true)
        folderOf(q)?.let { opts["folder"] = it }
        opts.putAll(playlistExtra(q, e))
        // A sound row is saved as an `.m4a`: the engine copies the sound out of the saved stream.
        if (sound) {
            opts["extractAudio"] = true
            // A bare stream has no read to plan a source from, so only an MP3 setting changes the saved file: it is converted at the saved bitrate.
            val prefs = audioPrefsOf(c, q)
            if (prefs.format == "mp3") {
                opts["audioFormat"] = "mp3"
                opts["mp3Bitrate"] = AudioLadder.mp3Kbps(prefs.mp3)
            }
        }
        opts["stream"] = stream
        val full = commit(c, qid, eid, snap = iterSnap) { fresh -> EngineHost.addDownload(url, opts + holdOf(fresh)) }
        if (full == true) storageFull(c, qid)
    }

    /**
     * The `adding` write before a file or stream is added. The list's saved link drops the query, so it can't tell
     * `/download` from `/download?id=1`; a copy is left to the engine, which refuses the same link whole (DUPLICATE, written
     * as `duplicate` and `preexisting`) or answers with the download it refreshed (also `preexisting`). Passes `null` for
     * `there` so no `snapshot()` poll is issued.
     */
    private fun claimLink(c: Context, qid: String, eid: String): Boolean = claim(c, qid, eid, there = null)

    /** After a restart at `adding`: the download carrying this entry's mark is ours (a same link added elsewhere has none). True when found. */
    private fun adoptByMark(c: Context, qid: String, eid: String, iterSnap: Map<String, Any?>): Boolean {
        val mark = BatchRules.mark(qid, eid)
        val found = Json.list(iterSnap["downloads"]).firstOrNull { it["origin"] == mark } ?: return false
        updateMemory(c, qid, eid, settled = true) { _, x -> markAdded(x, found["id"] as? String) }
        return true
    }

    // endregion

    /** Read one neighbour in parallel, never add it until its own turn. The worker receives only
     * immutable values, since the queue can be saved, stopped or retried while it is reading. */
    private class Ahead(
        val queue: String, val run: String, val entry: String, val url: String, val holder: String,
        val answer: Future<Result<VideoSites.Answer>>, val timeout: AtomicBoolean,
        val generation: Long, val consent: String, val routeId: String,
    )

    private val reader = Executors.newSingleThreadExecutor { r -> Thread(r, "maglev-next-video").apply { isDaemon = true } }
    @Volatile private var ahead: Ahead? = null

    private fun discardAhead(queue: String? = null) {
        val drop = synchronized(addLock) {
            ahead?.takeIf { queue == null || it.queue == queue }?.also { ahead = null }
        }
        drop?.let { VideoSites.cancel(it.holder) }
    }

    private fun cancelReads(id: String) {
        discardAhead(id)
        if (currentQueue == id) currentHolder?.let { VideoSites.cancel(it) }
    }

    private fun readAhead(c: Context, q: JSONObject, e: JSONObject, budget: Int, snap: Map<String, Any?>) {
        // Mixed batches have separate site stops, and post entries can share the same read.
        if (budget < 2 || q.optBoolean("batch") || q.optBoolean("noSite") || e.has("kind") || isPhoto(q, e) ||
            EngineHost.wifiOnlyBlocked()) return
        val list = q.getJSONArray("entries")
        val at = (0 until list.length()).firstOrNull { list.getJSONObject(it).optString("id") == e.optString("id") } ?: return
        val next = list.optJSONObject(at + 1) ?: return
        if (next.optString("result") != "waiting" || next.has("kind")) return
        val url = next.getString("url")
        if (Json.list(snap["downloads"]).any { it["state"] == "error" && VideoWork.pageLinkMatches(it["page_url"] as? String, url) }) return
        val qid = q.getString("id")
        val run = q.optString("cleanupRun")
        val eid = next.getString("id")
        val mode = q.optString("signIn", VideoSites.SIGN_IN_AUTO)
        val site = next.optString("accountRetrySite").ifEmpty { null }
        val routeId = VideoSites.currentRouteId() ?: return
        val token = VideoSites.newHolder()
        val timeout = AtomicBoolean()
        synchronized(addLock) {
            if (!VideoWork.matchesEntry(c, qid, eid, run, "waiting") ||
                EngineHost.videoHeld(c, qid) || !VideoJobs.readSlots.acquire(token, budget)) return
            VideoSites.reserve(token)
            val generation = SignInFiles.readCacheGeneration()
            val consent = SignInGrants.postGeneration()
            val result = reader.submit<Result<VideoSites.Answer>> {
                val limit = timer.schedule({ timeout.set(true); VideoSites.cancel(token) }, ENTRY_LIMIT_MS, TimeUnit.MILLISECONDS)
                try {
                    runCatching { VideoSites.read(c, url, token, signIn = mode, queueId = qid, accountRetrySite = site, playlistEntry = true) }
                } finally {
                    limit.cancel(false)
                    VideoJobs.readSlots.release(token)
                }
            }
            ahead = Ahead(qid, run, eid, url, token, result, timeout, generation, consent, routeId)
        }
    }

    /**
     * A video page. For a playlist entry or a batch's video: read with the 90 s limit, pick by quality, check space, mark
     * `adding`, add under the lock. [quiet] is a batch link that was not a file and is read as a guess (20 s): a page with
     * no video there ends as `NOT_A_FILE_NO_VIDEO`, not as the page's own error, or with [instead] when the caller has
     * something else to do with a link whose page holds nothing. [file]: the probe named a file, so [instead] adds it unless a
     * video or sound is really found, or the page was never really read.
     */
    private fun runVideo(c: Context, q: JSONObject, e: JSONObject, quiet: Boolean, iterSnap: Map<String, Any?>, instead: (() -> Unit)? = null, file: Boolean = false) {
        val qid = q.getString("id")
        val eid = e.getString("id")
        val url = e.getString("url")
        val batch = q.optBoolean("batch")
        // An entry left at "adding" when Android closed Maglev may have reached the engine just before: look first.
        if (e.optString("result") == "adding") {
            val list = Json.list(iterSnap["downloads"])
            // Every queue finds its own add by its mark, so the same link added from elsewhere meanwhile is not taken as ours.
            // A playlist entry written at `adding` by an older build has no mark on its add: it is found by page link, of the
            // kind the entry was going to save (sound or picture) when the entry says, and only a copy still in Maglev.
            val found = BatchRules.recoveredAdd(list, qid, eid, batch || protectsExistingDownload(q)) {
                if (legacyPost(q, e)) return@recoveredAdd null
                val link = VideoWork.PageLink(url)
                val sound = if (e.has("sound")) e.optBoolean("sound") else null
                list.firstOrNull { d -> d["origin"] == null && (sound == null || VideoJobs.isSound(d) == sound) && copyInMaglev(listOf(d), link, VideoJobs.isSound(d)) }
            }
            if (found != null) {
                updateMemory(c, qid, eid, settled = true) { _, x -> x.put("result", "added"); (found["id"] as? String)?.let { x.put("downloadId", it) } }
                return
            }
        }
        // A position saved before media marks cannot identify today's occupant.
        // The details screen offers to choose again from a fresh read.
        if (legacyPost(q, e)) {
            update(c, qid, eid, settled = true) { _, y -> markEntryFailed(y, VideoSites.VIDEO_UNAVAILABLE, null, null) }
            return
        }
        // Transient `reading` state stays in memory only (process death resets `reading` to `waiting`).
        val live = if (batch) isRunning(c, qid) else updateMemory(c, qid, eid) { _, x -> x.put("result", "reading") }
        if (!live) return
        val holder = "queue-$qid-$eid"
        // A failed download of this page was added from an earlier read, whose file links the engine refuses to take twice:
        // the page is read afresh (not from the read cache), so adding the list again gets that video back.
        val failedCopy = !isPhoto(q, e) && Json.list(iterSnap["downloads"]).any { d -> d["state"] == "error" && VideoWork.pageLinkMatches(d["page_url"] as? String, url) }
        val pending = ahead?.takeIf { it.queue == qid && it.run == q.optString("cleanupRun") && it.entry == eid &&
            it.url == url && !failedCopy && VideoSites.routeMatches(it.routeId) && it.generation == SignInFiles.readCacheGeneration() && it.consent == SignInGrants.postGeneration() }
        var budget = 0
        if (pending == null) {
            if (ahead != null) discardAhead()
            budget = VideoJobs.readLimit()
            var refreshAt = android.os.SystemClock.elapsedRealtime() + 10_000
            while (!VideoJobs.readSlots.awaitAvailable(holder, budget)) {
                if (!isRunning(c, qid) || EngineHost.videoHeld(c, qid)) return
                val now = android.os.SystemClock.elapsedRealtime()
                if (now >= refreshAt) {
                    budget = VideoJobs.readLimit()
                    refreshAt = now + 10_000
                }
            }
        }
        synchronized(addLock) {
            if (!isRunning(c, qid) || EngineHost.videoHeld(c, qid)) {
                VideoJobs.readSlots.release(holder)
                return
            }
            if (pending == null) VideoSites.reserve(holder)
            currentHolder = pending?.holder ?: holder
            currentQueue = qid
        }
        val timedOut = pending?.timeout ?: AtomicBoolean(false)
        val limit = if (pending != null) null else timer.schedule({ timedOut.set(true); VideoSites.cancel(holder) },
            if (quiet) PAGE_GUESS_MS else ENTRY_LIMIT_MS, TimeUnit.MILLISECONDS)
        var nothing = false
        val read: VideoSites.Answer? = try {
            if (pending == null) readAhead(c, q, e, budget, iterSnap)

            // The queue's `signIn` and its id: a read that needs your account may use it only for a listed site or a site the
            // queue has a grant for, checked again where the cookies file is written.
            // A photo reads its post without the place, so the read cache answers every photo of one post after the first.
            val readUrl = if (isPhoto(q, e)) VideoHosts.postLink(url) else url
            pending?.answer?.get()?.getOrThrow()?.also { answer ->
                if (!VideoSites.routeMatches(answer.routeId)) return
                // Consent can end while the queue is still adding the previous entry. Leave this
                // entry at reading and repeat under the current policy if its account is gone.
                if (answer.signIn.used && (pending.generation != SignInFiles.readCacheGeneration() ||
                    !SignInGrants.allows(c, answer.signIn.site, Need.Grant(qid, grantOnly = e.has("accountRetrySite"))))) return
            } ?: VideoSites.read(c, readUrl, holder, failedCopy, null, q.optString("signIn", VideoSites.SIGN_IN_AUTO), qid,
                privateRead = q.optBoolean("noSite"), accountRetrySite = e.optString("accountRetrySite").ifEmpty { null },
                playlistEntry = !batch && !e.has("kind"))
        } catch (x: VideoSites.VideoSitesException) {
            if (pending != null && !VideoSites.routeMatches(pending.routeId)) return
            // The probe sends a link that names a file here only when that file is JSON or a script ([ReaderSites.afterCheck]).
            // Before the page was really read, that isn't saved as the media: the entry fails and Try again asks once more.
            val unread = file && (timedOut.get() || ReaderSites.notRead(x.code))
            when {
                x.code == VideoSites.CANCELLED && !timedOut.get() -> Unit // Stop adding: the entry already says so
                !unread && instead != null && (file || timedOut.get() || !BatchRules.provesVideo(x.code)) -> {
                    // The site asks for a pause: no more of its pages are read, and the files it names are still added.
                    if (batch && x.code == VideoSites.RATE_LIMITED) stopSite(c, qid, eid, x.code, x.site, x.source, failed = false)
                    nothing = true
                }
                timedOut.get() -> update(c, qid, eid, settled = true) { _, y -> y.put("result", "timeout") }
                // A guess at a page that isn't a known video site: any answer that doesn't prove a video is there is "no video".
                quiet && !unread && !BatchRules.provesVideo(x.code) -> update(c, qid, eid, settled = true) { _, y -> y.put("result", "failed").put("code", "NOT_A_FILE_NO_VIDEO") }
                x.code in STOPS_LIST -> if (batch) stopSite(c, qid, eid, x.code, x.site, x.source) else stopItself(c, qid, eid, x.code, x.site, x.source)
                else -> update(c, qid, eid, settled = true) { _, y -> markEntryFailed(y, x.code, x.site, x.source) }
            }
            null
        } finally {
            if (pending != null) synchronized(addLock) { if (ahead === pending) ahead = null }
            limit?.cancel(false)
            VideoJobs.readSlots.release(holder)
            currentHolder = null
            currentQueue = null
        }
        if (nothing) instead?.invoke()
        if (read == null) return
        // A prefetched entry has released its reader. Start the next one while we prepare this add.
        if (pending != null) readAhead(c, q, e, VideoJobs.readLimit(), iterSnap)
        // A private save remembers that you let your account read it: its later fresh links may then use it too.
        val hidden = q.optBoolean("noSite", false)
        val site = q.optString("usedSite").takeIf { it.isNotEmpty() }
        val account = hidden && (read.signIn.used || (site != null && SignInGrants.hasGrant(c, qid, site)))
        val info = try {
            VideoSiteInfo.build(JSONObject(read.json), QuickSharePrefs.soundLanguage(c), CodecProbe.get(c)) {
                VideoHosts.siteOf(VideoHosts.all(c), it) != null
            }.let { info -> if (hidden) info.copy(thumbnail = null) else info }
        } catch (t: Throwable) { null }
        // Compare the actual selected video or original photo before handing any bytes to the engine.
        // A backup restore has a saved page (restore-N) and no picker snapshot.
        if (!batch && (isPhoto(q, e) && eid.startsWith("photo-") || e.has("kind"))) {
            val photo = isPhoto(q, e)
            val position = VideoHosts.photoPosition(url) ?: 1
            val identity = if (photo) info?.photos?.singleOrNull { it.position == position }?.identity else info?.id
            if (!VideoSiteInfo.matchesPostEntry(eid, position, photo, identity)) {
                update(c, qid, eid, settled = true) { _, y -> y.put("result", "failed").put("code", VideoSites.VIDEO_UNAVAILABLE) }
                return
            }
        }
        if (isPhoto(q, e)) { addPhoto(c, q, e, info, hidden, account, read.routeId); return }
        // A song (a JioSaavn album's entries) has no picture to pick a height for: it saves as Audio whatever the chip says,
        // as the Quick card does for a sound-only read.
        val postVideo = if (!batch && e.optString("kind") == "video") PostMediaAdmission(url, eid) else null
        val soundOnly = postVideo == null && info != null && info.options.isNotEmpty() && info.options.none { !it.audioOnly }
        val quality = if (soundOnly) "audio" else q.optString("quality", "720p")
        // Audio follows the Audio settings the queue was started with; a queue saved without them uses the current ones.
        val audio = if (quality == "audio" && info != null) AudioAdd.choose(info, audioPrefsOf(c, q)) else null
        val option = if (quality == "audio") null else info?.let { VideoSiteInfo.pick(it, quality) }
        if (info == null || (audio == null && option == null)) {
            val noVideo = quiet && (info == null || info.options.isEmpty())
            if (instead != null && (file || noVideo)) { instead(); return }
            update(c, qid, eid, settled = true) { _, y -> y.put("result", "failed").put("code", if (noVideo) "NOT_A_FILE_NO_VIDEO" else "SITE_NO_FORMAT") }
            return
        }
        val readTitle = if (e.optString("title").isEmpty() && info.title.isNotEmpty()) info.title else null
        // Intermediate title stays in memory only and rides on the `adding` write below.
        if (readTitle != null && !batch) updateMemory(c, qid, eid) { _, y -> y.put("title", readTitle) }
        val need = audio?.needBytes ?: option?.estBytes
        val output = audio?.outputBytes ?: option?.outputBytes
        if (!checkEntrySpace(c, qid, eid, need, output, folderOf(q))) return
        // Ownership is decided in the same step as `adding` using one fresh post-read snapshot, reused by commit's refreshedOther.
        // A playlist is looked up too, as the model's MarkAdding has it: a video already in Maglev ends "Already in Maglev"
        // and is not added again, so adding the same playlist twice adds only what is new (and never a "(1)" copy). So is a
        // Quick card job of the same page still on its way. A download that failed (`error`) is not "in Maglev": adding the
        // playlist again is how its videos are got back, so it is added anew (its failed row stays until you remove it).
        val claimSnap = snapshot()
        // A copy of the same page that is the other kind (sound or picture) is a request to add it, as on the Quick card.
        // Undo still spares what was there (see `settle`).
        val wantsSound = audio != null
        val link = VideoWork.PageLink(url)
        val marked = claim(
            c,
            qid,
            eid,
            // A live page job has no selection mark and cannot prove that it owns this video.
            there = { snap ->
                val downloads = Json.list(snap["downloads"])
                if (postVideo != null) postVideo.hasCopy(downloads)
                else copyInMaglev(downloads, link, wantsSound) || VideoJobs.liveJobFor(c, link, wantsSound)
            },
            snap = claimSnap,
            // The kind is kept with the entry so a restart at `adding` looks for the same kind.
            extra = { x -> x.put("sound", wantsSound); if (readTitle != null) x.put("title", readTitle) },
        )
        if (!marked) return
        // The picture is fetched before the lock Stop takes, so a slow thumbnail never delays a Stop.
        val cover = if (!hidden && audio?.wantsCover == true) {
            val publicQueue = qid.takeIf { !read.signIn.used && !read.keepsCookies && site == null }
            CoverFetch.pending(c, info.thumbnail, publicQueue, read.routeId)
        } else null
        // A playlist's video carries the mark too, so a restart at `adding` finds this add and never another copy.
        val extra = linkedMapOf<String, Any?>("origin" to BatchRules.mark(qid, eid)) + playlistExtra(q, e)
        val folder = folderOf(q)
        var full: Boolean? = null
        var answer: Map<String, Any?>? = null
        var duplicateSnap = claimSnap
        try {
            val tag = batchOf(qid)
            // A video of a post's photos and videos (All) is named by the title the screen gave it, with its place in the post,
            // like its photos. A batch's title is only the review row's label, so a batch video keeps the name its read gives.
            val named = if (!batch && e.optString("kind") == "video") e.optString("title").ifEmpty { null } else null
            val probe = VideoStreams.probe(audio, option) {
                synchronized(addLock) {
                    if (!VideoWork.matchesEntry(c, qid, eid, q.optString("cleanupRun"), "adding") ||
                        EngineHost.videoAddHeld(c, qid)) return
                    if (!VideoSites.routeMatches(read.routeId)) return
                }
            }
            full = commit(c, qid, eid, snap = claimSnap) { fresh ->
                if (postVideo != null) {
                    // Video may have saved this item since the earlier snapshot, under this same lock.
                    duplicateSnap = snapshot()
                    if (postVideo.hasCopy(Json.list(duplicateSnap["downloads"]))) {
                        return@commit mapOf("ok" to false, "code" to "DUPLICATE")
                    }
                }
                // The hold is read from the copy loaded under the lock, so a Start all that landed meanwhile is seen.
                val add = extra + mediaAddOptions(fresh)
                if (!VideoSites.routeMatches(read.routeId)) return@commit null
                val res: Map<String, Any?> = if (audio != null) {
                    AudioAdd.add(info, audio, url, folder, cover?.path, tag, add + trackExtra(q, info, e), noSite = hidden, account = account, probe = probe)
                } else {
                    val row = option!!
                    if (row.stream != null) VideoStreams.add(info, row, url, folder, add, batch = tag, noSite = hidden, account = account, probe = probe) else EngineHost.addDownload(row.video.url, VideoSiteInfo.addOptions(info, row, url, folder, tag, named = named, noSite = hidden, account = account) + add)
                }
                cover?.added(c, res)
                val checked = if (postVideo != null && res["code"] == "DUPLICATE") {
                    postVideo.checkedAdd(res, Json.list(duplicateSnap["downloads"]), option?.video?.url)
                } else res
                answer = checked
                checked
            }
        } finally {
            cover?.close()
        }
        if (full == true) storageFull(c, qid) else retakeFailed(c, qid, eid, answer, duplicateSnap)
    }

    /**
     * The engine refused the add as the same link as a download of this page that failed (a fresh read can still give the
     * same links): that download is tried again instead, and the entry says it went in. It was there first, so it is
     * marked `preexisting` and a batch's Undo leaves it. The retry starts a download, so it is an add like any other: it
     * runs under [addLock] on the queue as it is now, only while the queue runs, as in `commit`. Held by Stop Maglev, the
     * entry goes back to waiting and is read again when you resume the queue. Restores and queued posts leave the existing
     * download alone. A held batch can keep `retake` for its own release.
     */
    private fun retakeFailed(c: Context, qid: String, eid: String, res: Map<String, Any?>?, snap: Map<String, Any?>) {
        if (res == null || res["ok"] == true || res["code"] != "DUPLICATE") return
        val id = res["id"] as? String ?: return
        if (Json.list(snap["downloads"]).none { it["id"] == id && it["state"] == "error" }) return
        synchronized(addLock) {
            val fresh = VideoWork.load(c, qid) ?: return
            if (fresh.optString("state") != "running" || protectsExistingDownload(fresh)) return
            when {
                EngineHost.videoAddHeld(c, qid) -> update(c, qid, eid) { _, y -> y.put("result", "waiting").remove("preexisting") }
                fresh.optBoolean("paused", false) -> update(c, qid, eid, settled = true) { _, y ->
                    y.put("result", "added").put("downloadId", id).put("preexisting", true).put("retake", true)
                }
                EngineHost.retryDownload(id)["ok"] == true -> update(c, qid, eid, settled = true) { _, y ->
                    y.put("result", "added").put("downloadId", id).put("preexisting", true)
                }
                // The retry was refused: the entry keeps what the add wrote (Already in Maglev).
                else -> Unit
            }
        }
    }

    /** `linkQueueUndo` stops a link batch and leaves its removals for the runner. */
    fun undo(c: Context, id: String): Map<String, Any?> = beginUndo(c, id, post = false)

    private fun beginUndo(c: Context, id: String, post: Boolean): Map<String, Any?> =
        synchronized(retryLock) { beginUndoLocked(c, id, post) }

    private fun beginUndoLocked(c: Context, id: String, post: Boolean): Map<String, Any?> {
        synchronized(addLock) {
            val q = VideoWork.load(c, id) ?: return mapOf("ok" to true)
            val canUndo = if (post) isJobReceipt(q, id) else q.optBoolean("batch")
            if (!canUndo) return Json.failure("INVALID_STATE", "That list can't be undone.")
            when (q.optString("state")) {
                "undoing" -> return@synchronized
                "undone" -> return mapOf("ok" to true)
                "undoIncomplete" -> if (!q.optBoolean("undoRetryable")) {
                    return Json.failure("STALE_TRANSFER", "Couldn't finish Undo. Check Transfers.")
                }
            }
            if (q.optString("state") != "undoIncomplete") {
                if (!post) adoptBatchAdds(q)
                // The post worker checks stopped entries by exact mark once it has a usable engine snapshot.
                endAll(q, "stopped")
            }
            q.remove("undoRetried")
            q.remove("undoRetryable")
            if (q.optString("cleanupRun").isEmpty()) q.put("cleanupRun", UUID.randomUUID().toString())
            q.put("cleanupDue", true)
            q.put("state", "undoing")
            VideoWork.save(c, q, sync = true)
            checkpoint.markSynced()
        }
        undoRetryAt.remove(id)
        try {
            cancelReads(id)
            BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        } finally {
            kick(c, resumeId = id)
        }
        VideoNotices.cancel(c, id)
        EngineHost.pollNow()
        return mapOf("ok" to true, "pending" to true)
    }

    /**
     * Reconciles removals from one engine snapshot. The receipt stays on disk until the worker has finished, so a
     * restart can finish a partial Undo. Link batches keep their completed row and post queues disappear when undone.
     */
    private fun finishUndo(c: Context, q: JSONObject): Boolean {
        val qid = q.getString("id")
        try {
            SignInGrants.revokeQueue(c, qid)
        } catch (t: Exception) {
            Log.w(TAG, "Undo account cleanup failed: ${t.javaClass.simpleName}")
            return false
        }
        val snap = snapshot()
        if (snap["ok"] != true) return false
        var aborted = false
        val done = finishUndoWith(
            q = q,
            snap = snap,
            remove = { target, torrent, withFiles, instance ->
                if (torrent) EngineHost.deleteTorrent(target, withFiles, instance) else EngineHost.removeDownload(target, withFiles, instance)
            },
            commit = { removed, unconfirmed, status ->
                synchronized(addLock) {
                    val fresh = VideoWork.load(c, qid) ?: run { aborted = true; return@synchronized }
                    if (fresh.optString("state") != "undoing") { aborted = true; return@synchronized }
                    for (entry in entries(fresh)) {
                        val id = entry.optString("id")
                        if (id in removed) entry.put("result", "removed")
                        if (id in unconfirmed) entry.put("undoUnconfirmed", true)
                    }
                    if (status == UndoStatus.COMPLETE && isJobReceipt(fresh, qid) && !fresh.optBoolean("cleanupDue")) {
                        VideoWork.delete(c, qid)
                    } else {
                        when (status) {
                            UndoStatus.RETRY -> Unit
                            UndoStatus.COMPLETE -> fresh.put("state", "undone")
                            UndoStatus.INCOMPLETE -> fresh.put("state", "undoIncomplete")
                        }
                        VideoWork.save(c, fresh, sync = true)
                        checkpoint.markSynced()
                    }
                }
            },
        )
        if (aborted) return true
        if (!done) return false
        synchronized(retryLock) {
            if (VideoWork.load(c, qid)?.optBoolean("cleanupDue") == true) closeOutSafely(c, qid)
            else VideoNotices.cancel(c, qid)
        }
        EngineHost.pollNow()
        return true
    }

    internal enum class UndoStatus { RETRY, COMPLETE, INCOMPLETE }

    /** A missing collection or malformed row cannot confirm the absence of a selected transfer. */
    private fun undoInventory(snap: Map<String, Any?>, kind: String): List<Map<String, Any?>>? {
        val raw = snap[kind] as? List<*> ?: return null
        val rows = Json.list(raw)
        return rows.takeIf { it.size == raw.size && it.all { row -> !(row["id"] as? String).isNullOrBlank() } }
    }

    internal fun finishUndoWith(
        q: JSONObject,
        snap: Map<String, Any?>,
        remove: (id: String, isTorrent: Boolean, withFiles: Boolean, transferInstance: String) -> Map<String, Any?>,
        retryDelay: () -> Unit = { Thread.sleep(1_000) },
        commit: (removed: Set<String>, unconfirmed: Set<String>, status: UndoStatus) -> Unit,
    ): Boolean {
        if (snap["ok"] != true) return false
        val qid = q.getString("id")
        val postReceipt = isJobReceipt(q, qid)
        val torrents = undoInventory(snap, "torrents")
        val downloads = undoInventory(snap, "downloads")
        if (postReceipt) {
            if (downloads == null) return false
            adoptAdding(q, includeStopped = true) { entry ->
                val mark = BatchRules.mark(qid, entry.getString("id"))
                downloads.firstOrNull { it["origin"] == mark }?.get("id") as? String
            }
        }
        val removed = LinkedHashSet<String>()
        val unconfirmed = LinkedHashSet<String>()
        var retry = false
        for (entry in entries(q)) {
            val eid = entry.getString("id")
            if (entry.optBoolean("undoUnconfirmed")) {
                unconfirmed.add(eid)
                continue
            }
            if (!BatchRules.undoRemoves(entry.optString("result"), entry.optBoolean("preexisting"))) continue
            val torrent = !postReceipt && entry.optString("kind") == "torrent"
            val inventory = if (torrent) torrents else downloads
            if (inventory == null) {
                retry = true
                continue
            }
            val target = entry.optString("downloadId")
            val instance = entry.optString("transferInstance")
            val row = inventory.firstOrNull { (it["id"] as? String)?.equals(target, ignoreCase = torrent) == true }
            if (target.isBlank() || instance.isBlank() || row == null || row["transferInstance"] != instance ||
                (postReceipt && row["origin"] != BatchRules.mark(qid, eid))) {
                unconfirmed.add(eid)
                continue
            }
            // Only the batch's own bytes go. An add that reused an existing file keeps it.
            val withFiles = when {
                torrent -> BatchRules.torrentFilesOurs(row)
                postReceipt -> row["kept_existing"] == false
                else -> BatchRules.downloadFilesOurs(row)
            }
            for (attempt in 0 until 3) {
                val result = remove(target, torrent, withFiles, instance)
                val rowRemoved = (result["details"] as? Map<*, *>)?.get("row_removed") == true
                if (rowRemoved || result["code"] in setOf("NOT_FOUND", "STALE_TRANSFER")) {
                    unconfirmed.add(eid)
                    break
                }
                if (result["ok"] == true) {
                    removed.add(eid)
                    break
                }
                // Android can refuse deletion of a particular file. Retire only the same
                // transfer and report incomplete cleanup. Revoked all-files access must wait.
                if (withFiles && !torrent && result["code"] == "PERMISSION") {
                    val kept = remove(target, false, false, instance)
                    if (kept["ok"] == true || kept["code"] in setOf("NOT_FOUND", "STALE_TRANSFER") ||
                        (kept["details"] as? Map<*, *>)?.get("row_removed") == true) {
                        unconfirmed.add(eid)
                        break
                    }
                }
                if (attempt < 2) retryDelay()
            }
            if (eid !in removed && eid !in unconfirmed) retry = true
        }
        val status = when {
            retry -> UndoStatus.RETRY
            unconfirmed.isNotEmpty() -> UndoStatus.INCOMPLETE
            else -> UndoStatus.COMPLETE
        }
        if (!retry || removed.isNotEmpty() || unconfirmed.isNotEmpty()) commit(removed, unconfirmed, status)
        return !retry
    }

    /** Reads the hold from the queue as just loaded under the add lock. */
    private fun holdOf(q: JSONObject): Map<String, Any?> = if (q.optBoolean("paused", false)) mapOf("paused" to true) else emptyMap()

    /** These flags identify lists with explicit restore state. Older released entries require individual resume. */
    private fun backupRestore(q: JSONObject): Boolean =
        !q.optBoolean("batch") && !isPostJobQueue(q) && (q.optBoolean("paused") || q.optBoolean("backupReleased"))

    private fun queuedPost(q: JSONObject): Boolean = isPostJobQueue(q) && q.optBoolean("paused")

    /** A held add may encounter someone else's download of the same media. Only adopt a child with our mark. */
    private fun protectsExistingDownload(q: JSONObject): Boolean = backupRestore(q) || queuedPost(q)

    internal fun mediaAddOptions(q: JSONObject): Map<String, Any?> = when {
        queuedPost(q) -> holdOf(q) + mapOf("queued" to true, "skipWaitingLinkRefresh" to true)
        backupRestore(q) -> holdOf(q) + ("skipWaitingLinkRefresh" to true)
        else -> holdOf(q)
    }

    private val oldPosition = Regex("""(?:photo|video)-\d+""")
    private fun legacyPost(q: JSONObject, e: JSONObject): Boolean =
        !q.optBoolean("batch") && (isPhoto(q, e) || e.optString("kind") == "video") &&
            oldPosition.matches(e.optString("id"))

    /** A photo entry: every entry of a Photo queue, or one marked `photo` in a queue of a post's photos and videos. */
    private fun isPhoto(q: JSONObject, e: JSONObject): Boolean = q.optString("quality") == "photo" || e.optString("kind") == "photo"

    /**
     * A photo entry after its read: the photo at the entry's place in the post (`img_index`, 1 when the link has none),
     * added as a plain file that keeps the entry's link as its page, with the selection mark for refresh. The same
     * steps as a video entry: "adding" on disk first, then the add under the lock Stop takes, only while the queue runs.
     */
    private fun addPhoto(c: Context, q: JSONObject, e: JSONObject, info: VideoSiteInfo.Info?, hidden: Boolean, account: Boolean, routeId: String?) {
        val qid = q.getString("id")
        val eid = e.getString("id")
        val url = e.getString("url")
        val position = VideoHosts.photoPosition(url) ?: 1
        val photo = info?.photos?.firstOrNull { it.position == position }
        if (info == null || photo == null) {
            // The post no longer has a photo at that place (it was edited or removed).
            update(c, qid, eid, settled = true) { _, y -> y.put("result", "failed").put("code", VideoSites.VIDEO_UNAVAILABLE) }
            return
        }
        val given = VideoSiteInfo.cleanTitle(e.optString("title"))
        // A restored photo's title is its saved file name, which already ends in the extension.
        val name = if (given.isNotEmpty()) VideoSiteInfo.withExt(given, photo.ext) else VideoSiteInfo.photoFileName(info, photo)
        // Re-read Transfers after resolving the original. A previous queue can own
        // this photo at another position, even when the CDN link has changed.
        val selected = PostMediaAdmission(url, eid)
        val claimSnap = snapshot()
        val rows = Json.list(claimSnap["downloads"])
        if (!claim(c, qid, eid, there = { selected.hasCopy(rows) }, snap = claimSnap)) return
        var full = false
        synchronized(addLock) {
            val fresh = VideoWork.load(c, qid) ?: return
            if (fresh.optString("state") != "running") return
            // Held by Stop Maglev, as in `commit`.
            if (EngineHost.videoAddHeld(c, qid)) return
            val folder = q.optString("folder").ifEmpty { null }
            if (!VideoSites.routeMatches(routeId)) return
            val res = EngineHost.addDownload(photo.url, VideoSiteInfo.photoAddOptions(photo, url, name, folder, noSite = hidden, account = account) + ("origin" to BatchRules.mark(qid, eid)) + playlistExtra(q, e) + mediaAddOptions(fresh))
            val x = entries(fresh).first { it.optString("id") == eid }
            when {
                protectsExistingDownload(fresh) -> full = settle(
                    x, res, batch = false, mark = BatchRules.mark(qid, eid), snap = claimSnap, protectExisting = true,
                )
                res["ok"] == true -> markAdded(x, res["id"] as? String, res["transferInstance"] as? String)
                res["code"] == "DUPLICATE" -> selected.settlePhotoCollision(
                    x, res, rows, fresh.optBoolean("paused", false), photo.url, EngineHost::retryDownload,
                )
                res["code"] == "DISK_FULL" -> { x.put("result", "no_space"); full = true }
                else -> x.put("result", "failed").put("code", (res["code"] as? String) ?: "SITE_FAILED")
            }
            persistCommitResult(VideoWork.store, VideoWork.dirOf(c), checkpoint, fresh, x, full = full)
        }
        if (full) storageFull(c, qid)
    }

    /** The queue as `videoWorkList` sends it. A batch sends counts and no entries unless [withEntries] (`linkQueueGet`). */
    fun toMap(q: JSONObject, withEntries: Boolean = false): Map<String, Any?> {
        val list = entries(q)
        val batch = q.optBoolean("batch")
        val out = linkedMapOf<String, Any?>(
            "id" to q.optString("id"),
            "title" to q.optString("title"),
            "pageUrl" to q.optString("pageUrl"),
            "state" to q.optString("state"),
            "total" to list.size,
            "done" to list.count { it.optString("result") in FINAL },
            "createdAt" to q.optLong("createdAt"),
            "entries" to (if (batch && !withEntries) emptyList() else list.map { e ->
                val row = linkedMapOf<String, Any?>(
                    "id" to e.optString("id"),
                    "title" to e.optString("title"),
                    "url" to e.optString("url"),
                    // What an All queue's entry is (photo or video), so a Try again sends it back the same way.
                    "kind" to (if (e.has("kind")) e.optString("kind") else null),
                    "number" to (if (e.has("number")) e.optString("number") else null),
                    // Sent back on a Try again, so a song saved again keeps its track number.
                    "trackNumber" to (if (e.has("trackNumber")) e.optInt("trackNumber") else null),
                    "totalTracks" to (if (e.has("totalTracks")) e.optInt("totalTracks") else null),
                    "result" to e.optString("result"),
                    "code" to (if (e.has("code")) e.optString("code") else null),
                    "site" to (if (e.has("site")) e.optString("site") else null),
                    "source" to (if (e.has("source")) e.optString("source") else null),
                )
                if (e.optBoolean("undoUnconfirmed")) row["undoUnconfirmed"] = true
                if (batch) {
                    row["kind"] = e.optString("kind").ifEmpty { "video" }
                    if (e.optBoolean("preexisting")) row["preexisting"] = true
                }
                row
            }),
            // Why the list stopped itself (an error code), and the site it concerned, for "The list stopped. {reason}".
            "listStoppedBy" to (if (q.has("listStoppedBy")) q.optString("listStoppedBy") else null),
            "listStoppedSite" to (if (q.has("listStoppedSite")) q.optString("listStoppedSite") else null),
            "stoppedWhy" to (if (q.has("stoppedWhy")) q.optString("stoppedWhy") else null),
            "usedSite" to (if (q.has("usedSite")) q.optString("usedSite") else null),
            // Kept so a Try again on the queue screen starts the new queue with the same Stats privacy.
            "noSite" to (if (q.optBoolean("noSite", false)) true else null),
            // What the queue was started with, so a plain Try again on the queue screen keeps it.
            "quality" to q.optString("quality", "720p"),
            "signIn" to q.optString("signIn", VideoSites.SIGN_IN_AUTO),
            "folder" to (if (q.has("folder")) q.optString("folder") else null),
            // The playlist's own folder, kept so a Try again saves into the same one.
            "subfolder" to (if (q.has("subfolder")) q.optString("subfolder") else null),
            // The Audio settings the queue runs with, kept so a Try again keeps them.
            "audio" to q.optJSONObject("audio")?.let { a -> linkedMapOf("audioFormat" to a.optString("audioFormat"), "audioQuality" to a.optString("audioQuality"), "mp3Bitrate" to a.optString("mp3Bitrate")) },
        )
        if (q.optBoolean("undoRetryable")) out["undoRetryable"] = true
        if (q.has("omittedVideos")) out["omittedVideos"] = q.optInt("omittedVideos")
        if (batch) {
            out["batch"] = true
            out["counts"] = BatchRules.counts(list.map { it.optString("result") })
            // One reason per site, for "Try these with my account" and the lines that name a stopped site.
            out["stoppedSites"] = q.optJSONObject("stoppedSites")?.let { o -> o.keys().asSequence().associateWith { k -> o.optString(k) } } ?: emptyMap<String, String>()
            out["listStoppedBy"] = null
            out["listStoppedSite"] = null
        }
        return out
    }
}

/**
 * Periodic `fsync` checkpoint policy for [PlaylistQueue]: syncs every [everyEntries] settled entries or every [everyMs]
 * milliseconds, whichever comes first. Pure Kotlin so JVM tests can drive it with a deterministic clock.
 */
internal class SyncCheckpoint(
    private val everyEntries: Int = PlaylistQueue.CHECKPOINT_ENTRIES,
    private val everyMs: Long = PlaylistQueue.CHECKPOINT_MS,
    private val clockMs: () -> Long = { System.nanoTime() / 1_000_000L },
) {
    private var entriesSinceSync = 0
    private var lastSyncMs = clockMs()

    fun markSynced() {
        entriesSinceSync = 0
        lastSyncMs = clockMs()
    }

    fun noteEntrySettled() {
        entriesSinceSync++
    }

    fun shouldSync(): Boolean =
        entriesSinceSync >= everyEntries || (clockMs() - lastSyncMs) >= everyMs
}

/**
 * The batch's decisions, kept pure so a JVM test can read them. No Android types.
 */
internal object BatchRules {
    /** The mark `addDownload` saves with a batch's add; recovery and Undo find the add by it. */
    fun mark(queueId: String, entryId: String) = "$queueId:$entryId"

    /** Only old playlists and imports lack a durable selection mark. */
    fun recoveredAdd(
        list: List<Map<String, Any?>>, queueId: String, entryId: String, batch: Boolean,
        legacy: () -> Map<String, Any?>?,
    ): Map<String, Any?>? {
        val expected = mark(queueId, entryId)
        return list.firstOrNull { it["origin"] == expected }
            ?: if (batch || Regex("""(?:photo|video)-\d+@.*""").matches(entryId)) null else legacy()
    }

    /** A link fits its kind: a torrent is a magnet or a web link to a .torrent; every other kind is a web link. */
    fun fitsKind(kind: String, url: String): Boolean {
        val web = Regex("^https?://\\S+$", RegexOption.IGNORE_CASE).containsMatchIn(url)
        return when (kind) {
            "torrent" -> web || Regex("^magnet:\\?\\S+$", RegexOption.IGNORE_CASE).containsMatchIn(url)
            else -> web
        }
    }

    /** True for the kinds that use data before anything is added: everything but a magnet (the engine's own rule holds it). */
    fun needsNetwork(kind: String, url: String): Boolean = !(kind == "torrent" && url.startsWith("magnet:", ignoreCase = true))

    /**
     * The next entry to run: one cut off at `adding` first, then one at `reading`, then the waiting entries that are not video
     * pages (quick, no yt-dlp), then the waiting video pages. -1 when none is left. Only mixed batches reorder waiting entries.
     */
    fun nextIndex(entries: JSONArray, batch: Boolean): Int {
        var reading = -1
        var quick = -1
        var waiting = -1
        for (i in 0 until entries.length()) {
            val entry = entries.getJSONObject(i)
            when (entry.optString("result")) {
                "adding" -> return i
                "reading" -> if (reading < 0) reading = i
                "waiting" -> {
                    if (waiting < 0) waiting = i
                    if (batch && quick < 0 && entry.optString("kind").ifEmpty { "video" } != "video") quick = i
                }
            }
        }
        return when {
            reading >= 0 -> reading
            quick >= 0 -> quick
            else -> waiting
        }
    }

    /**
     * The site an entry belongs to for a stop: the account's site (youtube.com for youtu.be), else the link's host. A rate
     * limit error carries no site, so the entry's own link decides. Empty when the link has no host.
     */
    fun siteOf(url: String?): String = SignInSites.siteOf(url) ?: VideoHosts.hostOf(url) ?: ""

    /**
     * Whether Try again (Resume) on a list that stopped itself runs what it never reached. [why] is its `stoppedWhy`; only a
     * missing account holds the rest back, for Try these with my account, unless this run has the account ([withAccount]).
     */
    fun restGoesOn(why: String, withAccount: Boolean): Boolean = withAccount || why != "account"

    /** Does a stop on [stoppedSite] stop entry of [kind] on [entrySite]? Only video pages on the same site. */
    fun stoppedBy(kind: String, entrySite: String, stoppedSite: String): Boolean = kind == "video" && entrySite == stoppedSite

    /**
     * The code a link that isn't a file fails with, without a read, when its site ([stoppedCode] for [entrySite]) already
     * stopped the batch; null when the site carries on. A file on that site was still added: only the read is skipped.
     */
    fun guessStoppedBy(entrySite: String, stoppedCode: String?): String? =
        stoppedCode?.takeIf { entrySite.isNotEmpty() && it.isNotEmpty() }

    /** The share of each result, as `videoWorkList` sends them (keyed `noSpace`, the shape the bridge sends anyway). */
    fun counts(results: List<String>): Map<String, Int> = linkedMapOf(
        "added" to results.count { it == "added" },
        "duplicate" to results.count { it == "duplicate" },
        "failed" to results.count { it == "failed" },
        "timeout" to results.count { it == "timeout" },
        "noSpace" to results.count { it == "no_space" },
        "stopped" to results.count { it == "stopped" },
        "listStopped" to results.count { it == "listStopped" },
        "removed" to results.count { it == "removed" },
        "waiting" to results.count { it == "waiting" || it == "reading" || it == "adding" },
    )

    /** Undo removes an entry that is `added` and not `preexisting`. An entry cut off at `adding` was looked up under the lock first. */
    fun undoRemoves(result: String, preexisting: Boolean): Boolean = !preexisting && result == "added"

    /** The info hash of a magnet, lower case (a base-32 hash is converted), or null for anything else. */
    fun magnetHash(source: String): String? =
        ShareClassify.classify(source, null).takeIf { it.kind == ShareKind.MAGNET }?.infoHash

    private val TRACKER_ONLY = Regex("^https?://[^\\s#]+#x\\.maglev\\.private=1&xt=urn:btih:([0-9a-f]{40})$", RegexOption.IGNORE_CASE)

    /** The hash a private search result's .torrent link carries after its "#", lower case, or null for any other link. */
    fun trackerOnlyHash(url: String): String? = TRACKER_ONLY.find(url)?.groupValues?.get(1)?.lowercase()

    /**
     * True when a batch's Undo may delete torrent [row]'s files with it: the engine found none of them on disk when it was
     * added. Unknown (no row, a magnet still reading its metadata) keeps them: nothing you had before is ever deleted.
     */
    fun torrentFilesOurs(row: Map<String, Any?>?): Boolean = row?.get("files_were_there") == false

    /**
     * A download's file is the batch's to delete unless the engine found it already in the folder (`kept_existing`): a
     * finished file it kept, or a part file it carried on from. A download the list no longer shows has nothing left to keep, so its partial file goes.
     */
    fun downloadFilesOurs(row: Map<String, Any?>?): Boolean = row?.get("kept_existing") != true

    /** The picture height a batch quality asks for; null for best and audio. */
    fun heightOf(quality: String): Int? = quality.removeSuffix("p").toIntOrNull()

    /** A read's answer that proves a video is on the page, so a guess keeps its own message. */
    fun provesVideo(code: String): Boolean =
        code == VideoSites.NEEDS_LOGIN || code == VideoSites.MAY_NEED_LOGIN || code == VideoSites.RATE_LIMITED || code == VideoSites.PROTECTED || code.startsWith("SIGN_IN_")

    /** `timeout` for an answer that means a step ran out of time, else `failed`. */
    fun resultFor(code: String?): String = if (code == "METADATA_TIMEOUT" || code == "TIMEOUT") "timeout" else "failed"

    fun failureCode(code: String?): String = code ?: VideoSites.FAILED

    /**
     * The file and stream probes keep the reason a link failed, so the list can say what went wrong
     * ("Can't reach this site", "This page doesn't exist"). A 404 or 410 becomes `HTTP_404`. A failed video read keeps `failureCode`.
     */
    fun probeFailureCode(code: String?, httpStatus: Int?): String =
        if (code == "HTTP_STATUS" && (httpStatus == 404 || httpStatus == 410)) "HTTP_404" else failureCode(code)
}
