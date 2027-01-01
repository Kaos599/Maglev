package com.maglev.engine.share

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.service.BackgroundStart
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.storage.Admission
import com.maglev.engine.util.Json
import com.maglev.engine.videosites.ReaderSites
import java.io.File

/**
 * Everything the quick share card asks of the engine. Blocking: call from a
 * worker thread. It reuses the add paths the feed drain uses (`EngineHost.addTorrent`, `EngineHost.addDownload`); nothing
 * here invents a value. An unknown size stays null.
 */
object QuickShareAdd {
    private const val METADATA_MS = 10_000L
    private const val PROBE_MS = 8_000L
    private const val MAX_TORRENT_BYTES = 10 * 1024 * 1024
    private val BUSY_STATUSES = setOf(429, 503, 509, 529)

    /** [expired]: the server refused the link and the link's own date has passed ([Answer.Expired]). */
    data class Info(
        val name: String?,
        val sizeBytes: Long?,
        val fileCount: Int?,
        val infoHash: String?,
        val mime: String? = null,
        val plan: String? = null,
        val queueOnly: Boolean = false,
        val largestFile: Long? = sizeBytes,
        val canRepair: Boolean = false,
        val expired: Boolean = false,
        val localTorrentAddress: Boolean = false,
    ) {
        /** An early or stale queue tap cannot grant permission to restore a saved torrent. */
        fun allowsTorrentAction(loaded: Boolean, restore: Boolean, queued: Boolean): Boolean =
            !localTorrentAddress && loaded && restore == canRepair && !(restore && queued)
    }
    data class Existing(val percent: Int)
    /** [shortfallBytes]: what the user must free for the share to fit. [othersPending]: unfinished downloads hold part of the space. */
    data class LowSpace(val shortfallBytes: Long, val othersPending: Boolean, val tooBigForCard: Boolean = false)
    data class Outcome(
        val ok: Boolean,
        val code: String?,
        val duplicate: Boolean,
        val serviceBlocked: Boolean,
        val blockedFile: Info? = null,
        val repaired: Boolean = false,
        /** With CHECK_LINK: the server refused the link and its own date has passed ([Info.expired]). */
        val expired: Boolean = false,
    )

    /** Starts the engine from Rust's saved config when this process has no engine yet. True when it is running. */
    fun startEngine(c: Context): Boolean {
        EngineHost.attach(c)
        return EngineHost.ensureStarted()["ok"] == true
    }

    /**
     * A `.torrent` the core can read: it only takes absolute paths. A `file://` URI becomes its path; a `content://`
     * URI is copied into the cache while the activity still holds the read grant. Null when it cannot be read.
     */
    fun localize(c: Context, source: String): String? {
        if (source.startsWith("file://", ignoreCase = true)) return readableTorrentPath(Uri.parse(source).path)
        if (!source.startsWith("content://", ignoreCase = true)) return null
        return try {
            val dir = File(c.cacheDir, "torrents").also { it.mkdirs() }
            val out = File(dir, "quick-${System.currentTimeMillis()}.torrent")
            c.contentResolver.openInputStream(Uri.parse(source))?.use { input ->
                out.outputStream().use { o ->
                    val buf = ByteArray(16 * 1024)
                    var total = 0
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > MAX_TORRENT_BYTES) { out.delete(); return null }
                        o.write(buf, 0, n)
                    }
                }
            } ?: return null
            // A torrent file is a bencoded dictionary: it starts with 'd'.
            if (out.length() == 0L || out.inputStream().use { it.read() } != 'd'.code) { out.delete(); null } else out.absolutePath
        } catch (e: Exception) {
            null
        }
    }

    /** True when the file or content address opens for reading. A torrent that opens but is not one is a different failure. */
    fun canOpen(c: Context, source: String): Boolean = try {
        if (source.startsWith("file://", ignoreCase = true)) readableTorrentPath(Uri.parse(source).path) != null
        else c.contentResolver.openInputStream(Uri.parse(source))?.use { true } ?: false
    } catch (e: Exception) {
        false
    }

    /** The file name a content URI reports, as it is. Null when it does not say. */
    fun fileName(c: Context, source: String): String? = try {
        c.contentResolver.query(Uri.parse(source), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    } catch (e: Exception) {
        null
    }

    /** The file name a content URI reports, without `.torrent`. Null when it does not say. */
    fun displayName(c: Context, source: String): String? = try {
        c.contentResolver.query(Uri.parse(source), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0)?.replace(Regex("\\.torrent$", RegexOption.IGNORE_CASE), "")?.ifEmpty { null } else null
        }
    } catch (e: Exception) {
        null
    }

    /** Name, size and file count from the core. A failure leaves the fields null (shown as unknown). */
    fun inspect(cls: ShareClass, localTorrent: String?): Info {
        return when (cls.kind) {
            ShareKind.MAGNET, ShareKind.TORRENT_FILE -> {
                val src = localTorrent ?: cls.source ?: return Info(null, null, null, null)
                val meta = EngineHost.resolveMetadata(src, METADATA_MS)
                if (meta["ok"] != true) Info(
                    null, null, null, cls.infoHash, localTorrentAddress = meta["code"] == "LAN_ADDRESS",
                )
                else {
                    val files = Json.list(meta["files"])
                    Info(
                        (meta["name"] as? String)?.ifEmpty { null },
                        Json.long(meta["total_bytes"]).takeIf { it > 0 },
                        files.size.takeIf { it > 0 },
                        (meta["info_hash"] as? String)?.lowercase() ?: cls.infoHash,
                        largestFile = Admission.largestFile(files),
                        canRepair = cls.kind == ShareKind.TORRENT_FILE && meta["can_repair"] == true,
                    )
                }
            }
            ShareKind.FILE_LINK -> {
                // The general probe permits offline attempts. A direct share can reserve
                // its local name without one. Never use that fallback for a refused link.
                val url = cls.source.orEmpty()
                val blocked = EngineHost.activeBlocksList().any {
                    when (it["tag"]) {
                        "offline", "wifi_only", "vpn_required", "network_unvalidated" -> true
                        else -> false
                    }
                } || EngineHost.networkState()["connected"] == false
                val probe = if (blocked) null else EngineHost.probeUrl(url, emptyMap(), PROBE_MS)
                if (probe == null || probe["code"] == "BLOCKED") {
                    val name = cls.name?.takeIf { it.isNotBlank() }
                        ?: Uri.parse(url).lastPathSegment?.takeIf { it.isNotBlank() } ?: "download"
                    Info(name, null, null, null, queueOnly = true)
                } else when (val answer = answerFor(url, probe)) {
                    is Answer.File -> answer.info
                    else -> Info(null, null, null, null, expired = answer == Answer.Expired)
                }
            }
            else -> Info(null, null, null, null)
        }
    }

    /** What the server said when asked about a link. See [askServer]. */
    sealed class Answer {
        /** A file, with the name and size where the server says them. */
        data class File(val info: Info) : Answer()
        /** The server answered, and called it a web page (HTML). The only answer that earns the page card. */
        object Page : Answer()
        /** HTTP 403 on a link with no file extension: often a page that refuses plain requests. It gets a quiet read. */
        object Forbidden : Answer()
        /** The server refused a signed link whose own date has passed. A fresh link is the only way on. */
        object Expired : Answer()
        /** The server is overloaded: one of [BUSY_STATUSES]. Asking again in a moment may work. */
        object Busy : Answer()
        /** Any other failure: another HTTP status, no network, a blocked request, or the engine's own timeout. */
        object Failed : Answer()
        /**
         * A link that may be a page of a site the reader knows ([ReaderSites]), where the server gave an error, no answer,
         * or JSON or a script. It gets a quiet read; [instead] stands when the page holds nothing ([shownOf]).
         */
        data class Unclear(val instead: Answer) : Answer()
        /**
         * A Google Drive, MediaFire or OneDrive share link the engine read and found no file behind: one of the `SHARE_*`
         * codes (http_dl/share_link.rs) with the engine's own words, which the card shows as Add a link does.
         */
        data class Share(val code: String, val message: String) : Answer() {
            /** The owner shares it, or another link is needed: a second try won't change these. Quota and a changed page can pass. */
            val final: Boolean get() = code == "SHARE_PRIVATE" || code == "SHARE_NOT_A_FILE" || code == "SHARE_FOLDER" || code == "SHARE_GONE"
        }
    }

    /**
     * True for a link on a cloud share host (Google Drive and Docs, MediaFire, OneDrive, SharePoint). The engine reads these
     * to the file behind them, so they are never sent to the read for video, whatever the server answered.
     */
    fun isCloudShareLink(url: String): Boolean = ShareHosts.isShareLink(url)

    /**
     * What the server says a link is, with the request Add a link makes. A file gives its name and size where the
     * server says them. The engine calls an answer a page when its content type is HTML, whatever the
     * Content-Disposition says, and its download refuses the same answers, so the card never offers Download for a
     * link the download would turn down. That HTML answer and a video playlist (IS_STREAM, a bare .m3u8 or .mpd) are
     * [Answer.Page]: both go on to the quiet read for video, which can take a playlist. An overloaded server is [Answer.Busy];
     * every other failure is [Answer.Failed], so a card never calls a link a page that the server did not call a page.
     * It never carries the browser's sign-in: the card opens from a share any app can send, and a request with the
     * user's cookies must only follow the user's own tap.
     */
    fun askServer(url: String, timeoutMs: Long, mayBePage: Boolean): Answer {
        if (url.isEmpty() || timeoutMs <= 0) return noAnswer(mayBePage)
        val probe = EngineHost.probeUrl(url, emptyMap(), timeoutMs)
        return unclear(answerFor(url, probe), probe, mayBePage)
    }

    /** The server was never asked, or not in time: the engine didn't start, or took all the time. That is no word of the server's, so it ends no read. */
    internal fun noAnswer(mayBePage: Boolean): Answer = if (mayBePage) Answer.Unclear(Answer.Failed) else Answer.Failed

    /** How the read of the page stands: still running, over with nothing to say, or over with a refusal or an error of the reader (or a playlist, or pictures only). */
    enum class PageRead { RUNNING, EMPTY, REFUSED }

    /** What the card shows: the read (running, or how it ended), what the server [said], or still "Checking". */
    enum class Shown { READ, SERVER, WAIT }

    /**
     * Which of the two answers the card shows until the read finds a video or sound (specs/video-sites-quick/FileCheck.tla).
     * [said] is null while the server hasn't answered: how the read ended is not shown then, because a file may still
     * come. Nothing the reader says ever replaces a file.
     */
    internal fun shownOf(said: Answer?, read: PageRead): Shown = when {
        said == null -> if (read == PageRead.RUNNING) Shown.READ else Shown.WAIT
        said == Answer.Page || said == Answer.Forbidden -> Shown.READ
        said !is Answer.Unclear -> Shown.SERVER
        read == PageRead.RUNNING -> Shown.READ
        read == PageRead.REFUSED && said.instead !is Answer.File -> Shown.READ
        else -> Shown.SERVER
    }

    /** [answer], or [Answer.Unclear] around it when [ReaderSites.afterCheck] says the page is read before it stands. */
    internal fun unclear(answer: Answer, probe: Map<String, Any?>, mayBePage: Boolean): Answer =
        if ((answer is Answer.File || answer == Answer.Failed) && ReaderSites.afterCheck(probe, mayBePage) == ReaderSites.Then.PAGE) Answer.Unclear(answer) else answer

    /** [answerOf], with a refusal of a link whose own date has passed told apart. */
    private fun answerFor(url: String, probe: Map<String, Any?>): Answer =
        if (refused(probe) && LinkText.expired(url, System.currentTimeMillis())) Answer.Expired else answerOf(probe)

    /**
     * True when the server itself turned the link down for good: a 401, a 403 or another 4xx that waiting won't change. The
     * phone's clock may be wrong, so a link's own date only explains such an answer.
     */
    internal fun refused(probe: Map<String, Any?>): Boolean = when (probe["code"] as? String) {
        "LINK_REFUSED", "AUTH_REQUIRED" -> true
        "HTTP_STATUS" -> ((probe["http_status"] as? Number)?.toInt() ?: -1).let { it in 400..499 && it != 408 && it != 429 }
        else -> false
    }

    /** Download options holding the browser's sign-in for [url], or none. */
    private fun signInOptions(c: Context, url: String): Map<String, Any?> {
        val headers = LinkSignIn.headersFor(c, url)
        return if (headers.isEmpty()) emptyMap() else mapOf("headers" to headers)
    }

    /** Sorts a `probeUrl` result by its `ok`, `code` and `http_status` keys (the failure map is built in error.rs). */
    internal fun answerOf(probe: Map<String, Any?>): Answer {
        if (probe["ok"] == true) {
            return Answer.File(Info((probe["name"] as? String)?.ifEmpty { null }, (probe["size"] as? Number)?.toLong()?.takeIf { it > 0 }, null, null, probe["content_type"] as? String))
        }
        val code = probe["code"] as? String
        // A share link with no file behind it: the engine's words, never the read for video.
        if (code != null && code.startsWith("SHARE_")) {
            return Answer.Share(code, (probe["message"] as? String)?.ifEmpty { null } ?: QuickShareText.COULD_NOT_CHECK)
        }
        val status = (probe["http_status"] as? Number)?.toInt() ?: -1
        // Said by the server itself, whatever page came with it (a sign-in, too many asks).
        if (status in ReaderSites.SAID_NO) return if (status in BUSY_STATUSES) Answer.Busy else Answer.Failed
        return when (code) {
            // A bare playlist is not a file either, and the read for video is what can save it.
            "NOT_A_FILE", "IS_STREAM" -> Answer.Page
            // A 403 with no sign-in details is reported as LINK_REFUSED, never as HTTP_STATUS. SITE_CHECK is the same answer
            // where the site says it is a check for a person, which only the person can pass, on the page.
            "LINK_REFUSED", "SITE_CHECK" -> Answer.Forbidden
            "HTTP_STATUS" -> when (status) {
                in BUSY_STATUSES -> Answer.Busy
                403 -> Answer.Forbidden
                else -> Answer.Failed
            }
            else -> Answer.Failed
        }
    }

    /**
     * `scheme://host/path`: how the downloads list shows a link (no user, query or fragment). A share link whose file is
     * named in its query keeps that part (`drive.google.com/uc?id=…`), as the engine's list does, so two files there are
     * never "Already in Maglev" for each other.
     */
    fun displayUrl(url: String): String {
        val m = Regex("^(https?)://([^\\s/?#]+)([^\\s?#]*)", RegexOption.IGNORE_CASE).find(url.trim()) ?: return ""
        val host = m.groupValues[2].substringAfterLast('@')
        val id = ShareHosts.fileIdQuery(url)?.let { "?$it" } ?: ""
        return "${m.groupValues[1].lowercase()}://$host${m.groupValues[3].ifEmpty { "/" }}$id"
    }

    /** Keep the original file lookup with the card. A second lookup must not silently move the add. */
    fun checkedFile(cls: ShareClass, info: Info): Pair<Info, Existing?> {
        val res = EngineHost.downloadConflict(cls.source.orEmpty(), mapOf(
            "name" to (info.name ?: cls.name), "duplicateMime" to info.mime,
        ))
        val hit = if (res["conflict"] is Map<*, *>) Existing(0) else null
        return info.copy(plan = res["plan"] as? String) to hit
    }

    /** The torrent or download already in Maglev for this source, with how far it is. Null when it is new. */
    fun findExisting(cls: ShareClass, info: Info): Existing? {
        if (cls.kind == ShareKind.FILE_LINK) return checkedFile(cls, info).second
        // The core checked the local file against the deferred row and checks again on add.
        if (info.canRepair) return null
        val list = EngineHost.call { NativeCore.nativeListTorrents() }
        if (list["ok"] != true) return null
        val hash = (cls.infoHash ?: info.infoHash) ?: return null
        val t = Json.list(list["torrents"]).firstOrNull { (it["id"] as? String).equals(hash, ignoreCase = true) } ?: return null
        val total = Json.long(t["total_bytes"])
        val pct = if (t["finished"] == true) 100 else if (total > 0) (Json.long(t["progress_bytes"]) * 100 / total).toInt() else 0
        return Existing(pct.coerceIn(0, 100))
    }

    /**
     * "Free up X": the same admission check the feed drain uses (`Admission`). Null when it fits or cannot be judged.
     * X is need minus budget, rounded up to a whole MiB so freeing it is always enough (freeUpLine in
     * utils/admissionCopy.ts uses the same rule). The card shows no "free" figure: part of the phone's free space
     * is kept for the phone, so such a figure would disagree with Android's Settings.
     */
    fun lowSpace(needBytes: Long, largestFile: Long? = needBytes, folder: String? = null): LowSpace? {
        // Judged against what the storage rule keeps free (StorageGuard), or the card offers Download for a transfer
        // that is paused as Storage full the moment it starts; staged to an SD card, the card is judged on its own.
        return lowSpace(EngineHost.admissionSnapshot(folder), needBytes, largestFile)
    }

    fun lowSpace(snapshot: EngineHost.AdmissionSnapshot?, needBytes: Long, largestFile: Long?): LowSpace? {
        val (out, pending, tooBig) = snapshot?.check(needBytes, largestFile) ?: return null
        // A FAT32 card can't hold it at all: freeing space would not help, so the card says why instead.
        if (tooBig) return LowSpace(0L, false, tooBigForCard = true)
        if (out.result != Admission.Result.DoesntFit) return null
        val mib = 1024L * 1024
        val shortfall = (out.need - out.budget).coerceAtLeast(1L)
        return LowSpace((shortfall + mib - 1) / mib * mib, pending > 0)
    }

    /**
     * Adds a file the server named to the card, for a Download tapped while the card still looked for a video on the page
     * ([com.maglev.engine.videosites.VideoJobs]). It carries the browser's sign-in for the link, as any tap on Download does,
     * unless [noSession]: private browsing held it back at the tap, which may be long over.
     */
    internal fun addNamed(c: Context, url: String, file: Info, paused: Boolean, noSession: Boolean): Map<String, Any?> =
        addNamedChecked(
            url, file, paused, noSession, EngineHost::downloadConflict, EngineHost::addDownload,
        ) { LinkSignIn.headersFor(c, url, privateNow = false) }

    /** Recheck the saved filename in the current destination. Only a new checked claim can be queued. */
    internal fun addNamedChecked(
        url: String, file: Info, paused: Boolean, noSession: Boolean,
        lookup: (String, Map<String, Any?>) -> Map<String, Any?>,
        add: (String, Map<String, Any?>) -> Map<String, Any?>,
        signIn: () -> Map<String, Any?>,
    ): Map<String, Any?> {
        val name = file.name?.takeIf { it.isNotBlank() }
            ?: return Json.failure("CHECK_LINK", "Check this link again.")
        val hints = mapOf("name" to name, "duplicateMime" to file.mime)
        val checked = try { lookup(url, hints) } catch (_: Exception) { emptyMap() }
        if (checked["ok"] != true) return Json.failure("CHECK_LINK", "Check this link again.")
        if (checked["conflict"] is Map<*, *>) return Json.failure("DUPLICATE", "Already here.")
        val plan = (checked["plan"] as? String)?.takeIf { it.isNotBlank() }
        if (plan == null || (file.plan != null && file.plan != plan)) {
            return Json.failure("CHECK_LINK", "Check this link again.")
        }
        return add(url, namedOptions(name, paused, noSession, signIn) + hints + mapOf(
            "duplicateAction" to "check", "duplicatePlan" to plan, "seenSize" to file.sizeBytes,
        ))
    }

    /** With [noSession] the download is marked as private, Stats keeps no site for it, and the normal session ([signIn]) isn't even read. */
    internal fun namedOptions(name: String, paused: Boolean, noSession: Boolean, signIn: () -> Map<String, Any?>): Map<String, Any?> {
        val opts = LinkedHashMap<String, Any?>()
        val headers = if (noSession) emptyMap<String, Any?>() else signIn()
        if (headers.isNotEmpty()) opts["headers"] = headers
        if (noSession) opts["privateTab"] = true
        opts["stats"] = shareTag(noSession)
        if (name.isNotEmpty()) opts["name"] = name
        if (paused) { opts["paused"] = true; opts["queued"] = true }
        return opts
    }

    /** A link shared while private browsing holds the sign-in back never gets the normal session later either. */
    private fun heldMark(held: Boolean): Map<String, Any?> =
        if (held) mapOf("privateTab" to true) else emptyMap()

    /** How Stats files a shared link. It never keeps the site of one shared while private browsing was open ([held]). */
    private fun shareTag(held: Boolean): Map<String, Any?> =
        if (held) mapOf("via" to "share", "noSite" to true) else mapOf("via" to "share")

    /**
     * Adds the source. Starts the engine and the foreground service first (the card is on screen, so Android allows it).
     * A refused service start is reported, not hidden: the add still happens.
     */
    fun add(
        c: Context, cls: ShareClass, localTorrent: String?, signedIn: Boolean = false, paused: Boolean = false,
        knownInfo: Info? = null, repairHash: String? = null, restorePauseEpoch: Long? = null,
    ): Outcome {
        if (cls.kind == ShareKind.TORRENT_FILE && needsTorrentRepick(cls.source, localTorrent) {
                canOpen(c, cls.source.orEmpty())
            }) return Outcome(false, "FILE_UNREADABLE", false, false)
        if (!startEngine(c)) return Outcome(false, "ENGINE_UNAVAILABLE", false, false)
        // Automatic adds also need a filename before claiming a destination. No cookies before a tap.
        val url = cls.source.orEmpty()
        val login = if (cls.kind == ShareKind.FILE_LINK && signedIn) signInOptions(c, url) else emptyMap()
        val file = if (cls.kind == ShareKind.FILE_LINK) {
            val candidate = when {
                paused -> knownInfo?.takeIf { it.plan != null }
                login.isNotEmpty() -> (answerOf(EngineHost.probeUrl(url, login, PROBE_MS)) as? Answer.File)?.info
                knownInfo?.name != null -> knownInfo
                else -> inspect(cls, null)
            }
            if (candidate?.expired == true) return Outcome(false, "CHECK_LINK", false, false, expired = true)
            if (candidate == null || candidate.name.isNullOrBlank()) return Outcome(false, "CHECK_LINK", false, false)
            if (candidate.queueOnly && !paused) {
                return Outcome(false, "CHECK_LINK", false, false, blockedFile = candidate)
            }
            val (got, hit) = checkedFile(cls, candidate)
            if (got.plan == null) return Outcome(false, "CHECK_LINK", false, false)
            if (hit != null) return Outcome(false, "DUPLICATE", true, false)
            if (knownInfo?.plan != null && knownInfo.plan != got.plan) return Outcome(false, "CHECK_LINK", false, false)
            got
        } else null
        // A paused add (Add to queue) has nothing to run, so it does not start the foreground service: the service
        // would only be turned off again at once.
        val serviceStarted = paused || BackgroundStart.start(c, MaglevTorrentService.ACTION_START)
        val hold: Map<String, Any?> = if (paused) mapOf("paused" to true, "queued" to true) else emptyMap()
        val res = if (repairHash != null) {
            EngineHost.addTorrent(
                localTorrent ?: cls.source ?: "",
                mapOf("repair_info_hash" to repairHash),
                restorePauseEpoch = restorePauseEpoch,
            )
        } else if (cls.kind == ShareKind.FILE_LINK) {
            val held = LinkSignIn.heldBack(c)
            EngineHost.addDownload(url, login + heldMark(held) + mapOf(
                "stats" to shareTag(held), "duplicateAction" to "check",
                "name" to file?.name, "duplicateMime" to file?.mime, "duplicatePlan" to file?.plan,
                "seenSize" to file?.sizeBytes,
            ) + hold)
        } else {
            EngineHost.addTorrent(localTorrent ?: cls.source ?: "", mapOf("stats" to mapOf("via" to "share")) + hold)
        }
        val ok = res["ok"] == true
        val code = res["code"] as? String
        return Outcome(ok, code, code == "DUPLICATE", !serviceStarted, repaired = ok && res["repaired"] == true)
    }
}
