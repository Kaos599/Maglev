package com.maglev.engine.videosites

import android.content.Context
import android.util.Log
import com.maglev.engine.EngineHost
import com.maglev.engine.browser.PrivateProfiles
import com.maglev.engine.share.LinkSignIn
import com.maglev.engine.util.OwnNetwork
import com.maglev.engine.videosites.signin.Cookie
import com.maglev.engine.videosites.signin.Need
import com.maglev.engine.videosites.signin.PrivateMarker
import com.maglev.engine.videosites.signin.SignInCodes
import com.maglev.engine.videosites.signin.SignInCookies
import com.maglev.engine.videosites.signin.SignInException
import com.maglev.engine.videosites.signin.SignInFiles
import com.maglev.engine.videosites.signin.SignInGrants
import com.maglev.engine.videosites.signin.SignInRedact
import com.maglev.engine.videosites.signin.SignInSites
import com.maglev.engine.videosites.signin.SignInSource
import com.maglev.engine.videosites.signin.SignInSources
import com.maglev.engine.videosites.signin.SignInStore
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import com.yausername.youtubedl_android.YoutubeDLResponse
import java.io.BufferedInputStream
import java.io.File
import java.io.InputStream
import java.util.zip.ZipInputStream
import okhttp3.Call
import org.json.JSONArray
import org.json.JSONObject

/**
 * Video sites. yt-dlp, through youtubedl-android, only finds the file addresses of a video page. Maglev's own
 * downloader fetches them. The library is initialised on the first resolve, never on the main thread (the caller runs
 * [resolve] on an IO thread).
 *
 * Library API, version 0.18.1: `YoutubeDL.init(context)`, `execute(request, processId, callback)` and
 * `destroyProcessById(processId)`.
 * https://github.com/yausername/youtubedl-android/blob/0.18.1/library/src/main/java/com/yausername/youtubedl_android/YoutubeDL.kt
 */
object VideoSites {
    /**
     * A read that ended on [code]. [site] and [source] become `details.site` and `details.source` (the site of the extractor
     * that asked for an account, and where the account would have come from). [stale] is YouTube's rotated-cookies warning,
     * seen on a read that used your account. The message is English for the log only; screens show copy keyed by [code].
     */
    class VideoSitesException(
        val code: String,
        message: String,
        val site: String? = null,
        val source: String? = null,
        val stale: Boolean = false,
        private val privateRead: Boolean = false,
    ) : Exception(message) {
        /** `details` for the bridge's failure envelope; empty when there is nothing to say. */
        fun details(): Map<String, Any?> {
            val d = linkedMapOf<String, Any?>()
            if (site != null) d["site"] = site
            if (source != null) d["source"] = source
            if (privateRead) d["private_read"] = true
            return d
        }
    }

    /** What `signIn` says about an answer: whether it came from a read with your account, for which site and from where. */
    data class SignInUse(val used: Boolean, val site: String, val source: String?, val stale: Boolean, val explicit: Boolean = false, val postGeneration: String? = null) {
        // Only the private card holder receives the marker. Never serialize it into the shared read cache.
        fun toMap(): Map<String, Any?> = linkedMapOf("used" to used, "site" to site, "source" to source, "stale" to stale) +
            (if (used && explicit) mapOf("explicit" to true) else emptyMap()) +
            (if (used && postGeneration != null) mapOf("postGeneration" to postGeneration) else emptyMap())
    }

    /**
     * A read's answer: the trimmed JSON text and how your account was used for it. [keepsCookies]: its formats carried
     * cookies, now in [ReadCookies] (memory only). Such an answer is never cached: a later read served from the cache
     * would hand out links whose cookies are gone, and the site would refuse them.
     */
    class Answer(
        val json: String, val signIn: SignInUse, val keepsCookies: Boolean = false, val cachedAt: Long? = null,
        internal val routeId: String? = null,
    )

    private const val COMPLETED_PRIVATE_PREFIX = "options-private-completed-"

    /** Native card answers and one-use Options starts. The caller holds readsLock for every access. */
    internal class CompletedPrivateAnswers(
        private val currentGeneration: () -> Long = SignInFiles::readCacheGeneration,
        private val currentPostGeneration: () -> String = SignInGrants::postGeneration,
    ) {
        internal class Entry(val url: String, val answer: Answer?, val readAt: Long, val issuedAt: Long, val generation: Long, val postGeneration: String)
        private val pending = LinkedHashMap<String, Entry>()
        private val cards = LinkedHashMap<String, Entry>()

        private fun usable(entry: Entry, now: Long): Boolean =
            entry.generation == currentGeneration() && entry.postGeneration == currentPostGeneration() && now - entry.issuedAt in 0 until VideoJobs.READ_LIMIT_MS &&
                now - entry.readAt in 0 until FRESH_MS

        fun issue(url: String, answer: Answer, readAt: Long, now: Long, generation: Long = currentGeneration(), postGeneration: String = currentPostGeneration()): String? {
            val entry = Entry(url, answer, readAt, now, generation, postGeneration)
            if (!answer.signIn.used || !usable(entry, now)) return null
            return issue(entry, now)
        }

        fun issueStartup(url: String, now: Long, generation: Long = currentGeneration(), postGeneration: String = currentPostGeneration()): String? =
            Entry(url, null, now, now, generation, postGeneration).takeIf { usable(it, now) }?.let { issue(it, now) }

        private fun issue(entry: Entry, now: Long): String {
            pending.values.removeAll { !usable(it, now) }
            if (pending.size >= 4) pending.remove(pending.keys.first())
            val holder = COMPLETED_PRIVATE_PREFIX + java.util.UUID.randomUUID()
            pending[holder] = entry
            return holder
        }

        fun take(holder: String, url: String, privateOptions: Boolean, now: Long): Entry? =
            pending.remove(holder)?.takeIf { privateOptions && it.url == url && usable(it, now) }

        fun stageCard(holder: String, url: String, answer: Answer?, readAt: Long, generation: Long = currentGeneration(), postGeneration: String = currentPostGeneration()) {
            if (answer?.signIn?.used == false || generation != currentGeneration() || postGeneration != currentPostGeneration()) return
            cards.values.removeAll { !usable(it, readAt) }
            if (cards.size >= 4) cards.remove(cards.keys.first())
            cards[holder] = Entry(url, answer, readAt, readAt, generation, postGeneration)
        }

        fun promoteCard(holder: String, url: String, now: Long): String? {
            val entry = cards.remove(holder)?.takeIf { it.url == url } ?: return null
            if (!usable(entry, now)) return null
            val answer = entry.answer ?: return issueStartup(url, now, entry.generation, entry.postGeneration)
            return issue(url, answer, entry.readAt, now, entry.generation, entry.postGeneration)
        }

        fun hasCard(holder: String, url: String, now: Long): Boolean =
            cards[holder]?.let { it.url == url && usable(it, now) } == true

        fun discard(holder: String): Boolean = pending.remove(holder) != null || cards.remove(holder) != null

        fun clear() {
            pending.clear()
            cards.clear()
        }
    }

    /**
     * The last answer of each private list, so the photos of one post are not each read again with your account: every such
     * read is one more your account is seen making. In memory only and for that list and link alone. It goes when the list
     * ends, when the account choice behind it is taken back, and when private browsing closes; an answer still on its way
     * then is not kept either. Without private browsing open nothing is kept, and each photo is read by itself.
     */
    internal class ListAnswers(
        private val currentGeneration: () -> Long = SignInFiles::readCacheGeneration,
        private val currentPostGeneration: () -> String = SignInGrants::postGeneration,
        private val privateOpen: () -> Boolean = { PrivateProfiles.anyOpen() || PrivateMarker.anyOpen() },
    ) {
        internal class Ticket(val list: String, val url: String, val drops: Long, val generation: Long, val postGeneration: String)
        internal class Entry(val ticket: Ticket, val answer: Answer, val readAt: Long)
        private val kept = LinkedHashMap<String, Entry>()
        private var drops = 0L

        /** Taken before a read of [url] for [list]; null while private browsing is closed. The count is read first, so a close after the look still counts. */
        fun ticket(list: String, url: String): Ticket? {
            val ticket = synchronized(this) { Ticket(list, url, drops, currentGeneration(), currentPostGeneration()) }
            return ticket.takeIf { privateOpen() }
        }

        private fun valid(t: Ticket): Boolean = t.generation == currentGeneration() && t.postGeneration == currentPostGeneration()

        @Synchronized fun find(ticket: Ticket, now: Long): Entry? =
            kept[ticket.list]?.takeIf { it.ticket.url == ticket.url && valid(it.ticket) && now - it.readAt in 0 until FRESH_MS }

        @Synchronized fun keep(ticket: Ticket, answer: Answer, now: Long) {
            if (ticket.drops != drops || !valid(ticket) || answer.keepsCookies) return
            kept.remove(ticket.list)
            if (kept.size >= 4) kept.remove(kept.keys.first())
            kept[ticket.list] = Entry(ticket, answer, now)
        }

        @Synchronized fun drop(list: String) {
            drops++
            kept.remove(list)
        }

        @Synchronized fun clear() {
            drops++
            kept.clear()
        }
    }

    internal val listAnswers = ListAnswers()

    /** What a read with your account sent. [cookies] are what [classify] scrubs out of yt-dlp's text. */
    class AccountUse(val site: String, val source: SignInSource, val cookies: List<Cookie>)

    const val NOT_SUPPORTED = "SITE_NOT_SUPPORTED"
    const val NEEDS_LOGIN = "SITE_NEEDS_LOGIN"
    /** A post site didn't show the post to a read without an account, and didn't say why: it may need one, or the post is gone. */
    const val MAY_NEED_LOGIN = "SITE_MAY_NEED_LOGIN"
    /** X gives the video of a post but refuses its photos to everyone: only the browser can show them. */
    const val PHOTOS_REFUSED = "SITE_PHOTOS_REFUSED"
    const val SIGN_IN_REFUSED = "SITE_SIGN_IN_REFUSED"
    const val BLOCKED_WITH_SIGN_IN = "SITE_BLOCKED_WITH_SIGN_IN"
    const val RATE_LIMITED = "SITE_RATE_LIMITED"
    const val SIGN_IN_AUTO = "auto"
    const val SIGN_IN_ON = "on"
    const val SIGN_IN_OFF = "off"

    /** `signIn` from the bridge: `on`, `off`, and `auto` for anything else (the default). */
    fun modeOf(signIn: String?): String = when (signIn) {
        SIGN_IN_ON -> SIGN_IN_ON
        SIGN_IN_OFF -> SIGN_IN_OFF
        else -> SIGN_IN_AUTO
    }
    const val NO_VIDEO = "SITE_NO_VIDEO"
    const val FAILED = "SITE_FAILED"
    const val NETWORK = "NETWORK"
    const val UNAVAILABLE = "VIDEO_SITES_UNAVAILABLE"
    /** A read failed while the library's built-in copy still runs: the sites refuse that copy. The screen offers Update now. */
    const val OUTDATED = "VIDEO_SITES_OUTDATED"
    private const val OUTDATED_MESSAGE =
        "Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now."
    /**
     * A YouTube read failed while the JavaScript engine (`libqjs.so`, [JsEngine]) doesn't run on this phone. A newer yt-dlp
     * can't fix that, so it is never reported as [OUTDATED].
     */
    const val JS_ENGINE_FAILED = "SITE_JS_ENGINE_FAILED"
    const val RESTORE_PENDING = "SITE_RESTORE_PENDING"
    const val READER_FAILED = "SITE_READER_FAILED"
    /**
     * The site answered with a check page meant to keep programs out (Bandcamp's "Client Challenge", a Cloudflare
     * anti-bot page), and yt-dlp could only get past it by posing as a desktop browser, which Maglev's yt-dlp can't do.
     * A second read gets the same page and a newer yt-dlp doesn't change that, so it is never [FAILED] or [OUTDATED].
     */
    const val BLOCKS_READER = "SITE_BLOCKS_READER"
    private const val BLOCKS_READER_MESSAGE = "This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead."
    private const val READER_FAILED_MESSAGE = "The video reader couldn't start. In Android Settings, open Apps → Maglev → Storage. If Maglev is on an SD card, move the app to internal storage. Leave your download folder as it is. Then try again."
    private const val JS_ENGINE_FAILED_MESSAGE = "The YouTube helper failed its check. If Maglev is on an SD card, move the app to internal storage and try again. Leave your download folder as it is."

    @Volatile
    private var ready = false

    private const val TAG = "MaglevVideoSites"

    @Volatile
    private var installedCache: Triple<Long, Long, String?>? = null

    /**
     * What the Settings row shows: the version read from the yt-dlp file that actually runs, null before the first read
     * or update put one in place (the built-in copy), or "unknown" when the file can't be read. No saved tag is
     * consulted, so nothing can say a version the file doesn't have.
     */
    fun versionLabel(context: Context): String? = try {
        if (YtDlpInstall.file(context).isFile) installedVersion(context) ?: "unknown" else null
    } catch (t: Throwable) {
        null
    }

    /** The version inside the yt-dlp file that runs, or null when there is no file yet or it can't be read. */
    fun installedVersion(context: Context): String? = try {
        val f = YtDlpInstall.file(context)
        if (!f.isFile) {
            null
        } else {
            val key = f.length() to f.lastModified()
            val hit = installedCache
            if (hit != null && hit.first == key.first && hit.second == key.second) {
                hit.third
            } else {
                val v = try {
                    f.inputStream().use { zipVersion(it) }
                } catch (t: Throwable) {
                    null
                }
                if (v == null) Log.w(TAG, "couldn't read the version inside the yt-dlp file (${f.length()} bytes)")
                installedCache = Triple(key.first, key.second, v)
                v
            }
        }
    } catch (t: Throwable) {
        null
    }

    /**
     * A yt-dlp file is a zip behind a `#!/usr/bin/env python3` line. Reads `__version__` from `yt_dlp/version.py`
     * (an early entry) by streaming from the first local file header, so the zip's offsets don't matter.
     */
    internal fun zipVersion(raw: InputStream): String? {
        val input = BufferedInputStream(raw, 8192)
        input.mark(4096)
        val head = ByteArray(4096)
        val n = input.read(head).coerceAtLeast(0)
        input.reset()
        var start = -1
        for (i in 0 until n - 3) {
            if (head[i] == 'P'.code.toByte() && head[i + 1] == 'K'.code.toByte() && head[i + 2] == 3.toByte() && head[i + 3] == 4.toByte()) {
                start = i
                break
            }
        }
        if (start < 0) return null
        var skipped = 0L
        while (skipped < start) {
            val s = input.skip(start - skipped)
            if (s <= 0) return null
            skipped += s
        }
        val zip = ZipInputStream(input)
        while (true) {
            val entry = zip.nextEntry ?: return null
            if (entry.name == "yt_dlp/version.py") {
                val text = zip.readBytes().toString(Charsets.UTF_8)
                return Regex("""__version__\s*=\s*['"]([^'"]+)['"]""").find(text)?.groupValues?.get(1)
            }
        }
    }

    /**
     * True while the yt-dlp that runs is not one this app checked and saw run: a fresh install still on the library's
     * built-in copy (a year behind the sites), or a copy left by an older Maglev. [VideoSitesUpdater] then asks for one
     * update soon instead of waiting for the daily one.
     */
    fun needsUpdateSoon(context: Context): Boolean = try {
        !YtDlpInstall.runsCheckedDownload(context)
    } catch (t: Throwable) {
        false
    }

    data class UpdateResult(val status: String, val version: String?, val failure: String? = null)

    const val UPDATED = "updated"
    const val CURRENT = "current"
    const val UPDATE_FAILED = "failed"

    /** Why a release was marked bad (`badKind`): its test run ended in an error, or ran out of time. */
    const val KIND_ERROR = "error"
    const val KIND_TIMEOUT = "timeout"
    /** The status-file keys that mark a release whose test run failed; a good install clears them all. */
    private val BAD_KEYS = listOf("badSha", "badReason", "badKind", "badTries")

    /** What the Settings line and the debug log say about the last check (`result` in the status file). */
    const val RESULT_UPDATED = "updated"
    const val RESULT_CURRENT = "current"
    const val RESULT_FAILED = "failed"
    const val RESULT_BLOCKED = "blocked"
    /** The newest release failed its test run on this phone's Python, so the previous copy stayed. */
    const val RESULT_ROLLED_BACK = "rolledBack"

    private val updateLock = Any()
    private val manualCheck = CheckWait<UpdateResult>()
    private const val MANUAL_WAIT_MS = 240_000L

    /**
     * Replaces yt-dlp with its newest stable release, or finds it already in place. Never throws: any failure is
     * `failed`, and the copy in use stays. Concurrent manual calls share a worker. Daily checks serialize with it.
     *
     * Steps (see the self-updating-parts model): check the newest release's SHA-256 against the file in use, download
     * next to it, check the download's SHA-256, read its version, then swap and test-run under the write lock
     * ([YtDlpInstall.install]), which rolls back when the run fails.
     *
     * [manual] is "Check now" or an Update button. It may use mobile data even with "Update on mobile data" off,
     * because the person asked for it now. Both kinds honour Wi-Fi only and VPN only, as every other download does.
     * A manual check also tries a release that failed its test run before: the cause may have been a bug that is fixed,
     * and the person asking is the one who sees the reason if it fails again. The mark stays until a run passes, so a
     * download that dies halfway doesn't hand the background check another go at it.
     */
    fun update(context: Context, manual: Boolean): UpdateResult {
        if (!manual) return synchronized(updateLock) { updateLocked(context, false) }
        val app = context.applicationContext
        // Include waiting behind a daily check, initialization, network and both process launches.
        return manualCheck.await(MANUAL_WAIT_MS) {
            synchronized(updateLock) { updateLocked(app, true) }
        } ?: UpdateResult(UPDATE_FAILED, null)
    }

    /** A matching file may still be unable to start Python after the app moved to another volume. */
    private fun unavailable(context: Context, timeout: Boolean, checked: Boolean): UpdateResult {
        val kind = if (timeout) KIND_TIMEOUT else KIND_ERROR
        YtDlpInstall.writeStatus(context) { it.remove("installedSha") }
        note(context, RESULT_FAILED, if (timeout) "The video reader took too long to start." else "The video reader failed its startup check.",
            checked, kind)
        return UpdateResult(UPDATE_FAILED, versionLabel(context), kind)
    }

    private fun updateLocked(context: Context, manual: Boolean): UpdateResult {
        return try {
            ensureInit(context)
            if (com.maglev.engine.browser.BrowserGovernance.blockedReason(context) != null) {
                note(context, RESULT_BLOCKED, null, checked = false)
                return UpdateResult(UPDATE_FAILED, versionLabel(context), RESULT_BLOCKED)
            }
            val latest = YtDlpRelease.latest()
            val running = YtDlpInstall.runningSha256(context)
            if (running == latest.sha256) {
                val probe = YtDlpInstall.probeInstalled(context)
                if (!probe.ok) {
                    if (probe.cancelled) note(context, RESULT_FAILED, "The check was stopped.", checked = true)
                    else return unavailable(context, probe.timedOut, checked = true)
                    return UpdateResult(UPDATE_FAILED, versionLabel(context))
                }
                YtDlpInstall.writeStatus(context) { it.put("installedSha", running); for (k in BAD_KEYS) it.remove(k) }
                note(context, RESULT_CURRENT, null, checked = true)
                return UpdateResult(CURRENT, versionLabel(context))
            }
            val status = YtDlpInstall.readStatus(context)
            val markedBad = latest.sha256 == status.optString("badSha", "")
            val badKind = status.optString("badKind", "")
            // A timeout may be a busy phone, not a bad release: it gets one more automatic try. A mark with no count
            // (written before counting) had one try. An error skips at once.
            val retryTimeout = badKind == KIND_TIMEOUT && status.optInt("badTries", 1) < 2
            if (markedBad && !manual && !retryTimeout) {
                // No probe ran. Keep the actual last report, including any later startup failure.
                return UpdateResult(UPDATE_FAILED, versionLabel(context))
            }
            val priorTries = if (markedBad) status.optInt("badTries", 1) else 0
            val tmp = YtDlpInstall.downloadFile(context)
            val got = YtDlpRelease.download(latest.tag, tmp)
            if (got != latest.sha256) {
                tmp.delete()
                Log.w(TAG, "yt-dlp ${latest.tag}: the download's SHA-256 doesn't match SHA2-256SUMS; deleted")
                note(context, RESULT_FAILED, "The download didn't match its published checksum.", checked = true)
                return UpdateResult(UPDATE_FAILED, versionLabel(context))
            }
            val version = try {
                tmp.inputStream().use { zipVersion(it) }
            } catch (t: Throwable) {
                null
            }
            val install = YtDlpInstall.install(context, version)
            when (install.outcome) {
                YtDlpInstall.Outcome.INSTALLED -> {
                    YtDlpInstall.writeStatus(context) { it.put("installedSha", latest.sha256); for (k in BAD_KEYS) it.remove(k) }
                    Log.i(TAG, "yt-dlp ${version ?: latest.tag} installed and ran")
                    note(context, RESULT_UPDATED, null, checked = true)
                    UpdateResult(UPDATED, versionLabel(context))
                }
                YtDlpInstall.Outcome.ROLLED_BACK -> {
                    // The old reader ran. Mark the failed release. A timeout is
                    // retried automatically once, an error not at all; after that only Check now tries again.
                    val kind = if (install.timedOut) KIND_TIMEOUT else KIND_ERROR
                    val reason = "yt-dlp ${version ?: latest.tag}: ${install.reason ?: "didn't run"}"
                    YtDlpInstall.writeStatus(context) { it.put("badSha", latest.sha256).put("badReason", reason).put("badKind", kind).put("badTries", priorTries + 1) }
                    note(context, RESULT_ROLLED_BACK, reason, checked = true, kind = kind)
                    UpdateResult(UPDATE_FAILED, versionLabel(context))
                }
                YtDlpInstall.Outcome.UNAVAILABLE -> {
                    // Neither copy proved usable. A shared startup failure must not blacklist this release.
                    unavailable(context, install.timedOut, checked = true)
                }
                YtDlpInstall.Outcome.STOPPED -> {
                    // The old copy is back and the release isn't marked: the run ended for a reason that isn't its fault.
                    tmp.delete()
                    note(context, RESULT_FAILED, "The test run was stopped before it finished. It tries again later.", checked = true)
                    UpdateResult(UPDATE_FAILED, versionLabel(context))
                }
                YtDlpInstall.Outcome.BUSY -> {
                    tmp.delete()
                    note(context, RESULT_FAILED, "A video was being read the whole time. It tries again later.", checked = true)
                    UpdateResult(UPDATE_FAILED, versionLabel(context))
                }
                YtDlpInstall.Outcome.FAILED -> {
                    tmp.delete()
                    note(context, RESULT_FAILED, "Couldn't save the new copy.", checked = true)
                    UpdateResult(UPDATE_FAILED, versionLabel(context))
                }
            }
        } catch (e: VideoSitesException) {
            unavailable(context, timeout = false, checked = false)
        } catch (e: YtDlpRelease.ReleaseException) {
            Log.w(TAG, "yt-dlp check failed: ${e.code}")
            note(context, RESULT_FAILED, e.message, checked = false)
            UpdateResult(UPDATE_FAILED, versionLabel(context))
        } catch (t: Throwable) {
            Log.w(TAG, "yt-dlp update failed: ${t.javaClass.simpleName}")
            note(context, RESULT_FAILED, t.message?.take(200), checked = false)
            UpdateResult(UPDATE_FAILED, versionLabel(context))
        }
    }

    /** Records the outcome; [checked] moves "checked …" only when GitHub was reached. Never throws. */
    private fun note(context: Context, result: String, error: String?, checked: Boolean, kind: String? = null) {
        YtDlpInstall.writeStatus(context) {
            it.put("result", result)
            if (error == null) it.remove("error") else it.put("error", error)
            if (error == null || kind == null) it.remove("errorKind") else it.put("errorKind", kind)
            if (checked) it.put("checkedAt", System.currentTimeMillis())
        }
        Log.i(TAG, "yt-dlp status: ${statusLine(context)}")
    }

    /** Epoch ms of the last check that reached GitHub, or 0 when there was none on this phone. */
    fun lastCheck(context: Context): Long = YtDlpInstall.readStatus(context).optLong("checkedAt", 0L)

    /** One line for the debug log: version in use, last check, result and error. */
    fun statusLine(context: Context): String {
        val s = YtDlpInstall.readStatus(context)
        return "installed=${versionLabel(context) ?: "built-in"} checked=${YtDlpInstall.runsCheckedDownload(context)} jsEngine=${JsEngine.file(context) != null} " +
            "lastCheckAt=${s.optLong("checkedAt", 0L)} result=${s.optString("result", "none")} error=${s.optString("error", "")} badReason=${s.optString("badReason", "")}"
    }

    /** `{ version, lastCheckAt, result, error, errorKind, builtIn }` for Settings; errorKind describes a failed probe of the new or installed reader. */
    fun report(context: Context): Map<String, Any?> {
        val s = YtDlpInstall.readStatus(context)
        val last = s.optLong("checkedAt", 0L)
        return linkedMapOf(
            "version" to versionLabel(context),
            "lastCheckAt" to (if (last > 0L) last.toDouble() else null),
            "result" to (if (s.has("result")) s.optString("result") else null),
            "error" to (if (s.has("error")) s.optString("error") else null),
            "errorKind" to (if (s.has("errorKind")) s.optString("errorKind") else null),
            "builtIn" to !YtDlpInstall.runsCheckedDownload(context),
        )
    }

    /**
     * Starts the library once per process, never on the main thread. Before that, puts back a previous yt-dlp whose
     * replacement never finished its test run ([YtDlpInstall.recover]); the library's init then copies its built-in
     * copy in only if the path is still empty.
     */
    /** True once the library is up in this process: the first read after an install unpacks Python first. */
    fun isReady(): Boolean = ready

    private val readsLock = java.lang.Object()
    private val startup = ReaderStartup(readsLock)

    private val warming = java.util.concurrent.atomic.AtomicBoolean()

    /** Prepare the local runtime after first paint. Never check for updates or contact a site. */
    fun warmWhenIdle(context: Context) {
        val app = context.applicationContext
        if (ready || !warming.compareAndSet(false, true)) return
        val manager = app.getSystemService(Context.ACTIVITY_SERVICE) as? android.app.ActivityManager
        if (manager?.isLowRamDevice != false) return
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            android.os.Looper.myQueue().addIdleHandler {
                if (!ready) Thread({
                    android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
                    runCatching { ensureInit(app) }
                }, "maglev-video-warm").apply { isDaemon = true }.start()
                false
            }
        }
    }

    fun prepare(context: Context, holder: String) {
        try {
            ensureReadReady(context) { synchronized(readsLock) { holder in cancelledEarly } }
        } catch (t: Throwable) {
            synchronized(readsLock) {
                val requested = cardAccountRequests.remove(holder)
                if (requested != null) stageCardRetry(holder, requested, null)
                reserved -= holder
                cancelledEarly -= holder
            }
            throw t
        }
    }

    private fun ensureReadReady(context: Context, stopped: () -> Boolean) {
        if (!ready) {
            val app = context.applicationContext
            if (!startup.await(stopped) { ensureInit(app) }) throw VideoSitesException(CANCELLED, "Stopped.")
        }
        if (stopped()) throw VideoSitesException(CANCELLED, "Stopped.")
    }

    private fun ensureInit(context: Context) {
        if (ready) return
        synchronized(this) {
            if (ready) return
            // The first start after an install unpacks Python, which is most of the wait on a cold read.
            val firstRun = !java.io.File(context.noBackupFilesDir, YoutubeDL.baseName).exists()
            val began = ReadTiming.now()
            try {
                YtDlpInstall.recover(context)
                // If the worker cannot start, the first read still checks the engine on demand.
                val app = context.applicationContext
                startOptionalProbe { JsEngine.works(app, early = true) }
                try {
                    YoutubeDL.init(context)
                } catch (e: NoSuchMethodError) {
                    // Replacing an older app version's Python, the library deletes it with a call that needs API 26. Gone
                    // already, there is nothing to delete, and the library unpacks its own.
                    File(File(context.noBackupFilesDir, YoutubeDL.baseName), "packages/python").deleteRecursively()
                    YoutubeDL.init(context)
                }
                ReadTiming.mark("-", null, "prepare", began, "python_unpacked=$firstRun")
            } catch (t: Throwable) {
                throw VideoSitesException(UNAVAILABLE, "Video sites aren't available in this build.")
            }
            YtDlpInstall.verifyRecovery(context)?.let { probe ->
                when {
                    probe.ok -> note(context, RESULT_ROLLED_BACK, null, checked = false)
                    probe.cancelled -> note(context, RESULT_FAILED, "The check was stopped.", checked = false)
                    else -> unavailable(context, probe.timedOut, checked = false)
                }
            }
            ready = true
        }
    }


    // region reads

    /**
     * A read can become private even after its answer is ready. Keep the write in memory until
     * the last holder detaches under readsLock, when no card can still hand this read over.
     * Never run disk I/O under either lock.
     */
    internal class HandoffCache(memoryOnly: Boolean) {
        @Volatile var memoryOnly = memoryOnly
            private set
        private var pending: (() -> Unit)? = null

        @Synchronized fun makePrivate() {
            memoryOnly = true
            pending = null
        }

        @Synchronized fun stage(write: () -> Unit) {
            if (!memoryOnly) pending = write
        }

        @Synchronized fun release(last: Boolean): (() -> Unit)? {
            if (!last) return null
            val write = pending
            pending = null
            return write
        }
    }

    /**
     * One yt-dlp read of one link. Every read runs under its own process id (`maglev-read-<n>`), because
     * `YoutubeDL.execute(request, processId, callback)` refuses an id that is already in its map. Several holders can
     * wait on one read (the card, then the background job that takes it over, or Download options attaching to it);
     * the read is killed only when the last holder lets go.
     */
    private class Read(
        val route: VideoRoute,
        val url: String,
        val processId: String,
        /** The join key (see [joinKey]); empty for a read that is never joined. */
        val key: String = "",
        val mode: String = SIGN_IN_OFF,
        /** The queue whose grant an entry's read may use, or null. */
        val queueId: String? = null,
        val fresh: Boolean = false,
        val postGeneration: String = SignInGrants.postGeneration(),
        val inheritedAccount: Need.Handoff? = null,
        val accountRetrySite: String? = null,
        val playlistEntry: Boolean = false,
    ) {
        val holders = HashSet<String>()
        // Consent belongs to one holder, even if other callers joined the same read.
        val explicitHolders = HashMap<String, Long>()
        val cache = HandoffCache(mode == SIGN_IN_OFF)
        val memoryOnly: Boolean get() = cache.memoryOnly
        val done = java.util.concurrent.CountDownLatch(1)
        @Volatile var answer: Answer? = null
        @Volatile var error: VideoSitesException? = null
        @Volatile var finished = false
        @Volatile var killing = false
        var publishCaptions: (() -> Unit)? = null
        /** The earliest time limit any holder has put on this read (elapsed time). Only ever moved earlier, under [readsLock]. */
        @Volatile var endsAt = android.os.SystemClock.elapsedRealtime() + VideoJobs.READ_LIMIT_MS
        /** An `auto` read that must not go on with your account any more ([leaveAccountOut]). */
        @Volatile var accountOut = false
        /** Only the reader thread uses this while verifying the one anonymous fallback. */
        var fallbackError: VideoSitesException? = null
        /** Disconnects this read's photo or Spotlight lookup (a Stop must not wait for it). */
        val photoStop = PhotoReader.Stop()
        @Volatile var captionCall: Call? = null
        /** The page yt-dlp is given when it isn't [url]: where a Snapchat short link leads. Null reads [url]. */
        @Volatile var target: String? = null
    }

    private val readSeq = java.util.concurrent.atomic.AtomicLong()
    private val completedPrivateAnswers = CompletedPrivateAnswers()

    /**
     * Moves the native card's read, promotes a finished answer, or lets Options start an explicit retry
     * whose card holder is still reserved. Only the one-use holder is put in the route.
     */
    internal fun handoffToOptions(from: String, to: String, url: String, held: Boolean): String? = synchronized(readsLock) {
        if (held && readsByHolder[from] == null) return@synchronized handoffUnclaimedAccount(from, url)
        completedPrivateAnswers.discard(from)
        if (held) leaveAccountOut(from, url)
        if (handOverLocked(from, to)) to else null
    }

    /** Keeps a retry available until the card handles the result or finishes its accepted handoff. */
    private fun stageCardRetry(holder: String, request: CardAccountRequest, answer: Answer?) {
        if (!request.privateRead) return
        completedPrivateAnswers.stageCard(holder, request.url, answer, System.currentTimeMillis(), request.generation, request.postGeneration)
        try {
            limitTimer.schedule({ cancel(holder) }, FRESH_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            completedPrivateAnswers.discard(holder)
        }
    }

    private fun handoffUnclaimedAccount(from: String, url: String): String? {
        val clean = runCatching { validateUrl(url) }.getOrNull()
        val now = System.currentTimeMillis()
        val request = cardAccountRequests[from]
        val holder = when {
            clean == null -> null
            from in reserved && request?.currentFor(clean) == true -> completedPrivateAnswers.issueStartup(clean, now, request.generation, request.postGeneration)
            else -> completedPrivateAnswers.promoteCard(from, clean, now)
        }
        cancel(from)
        if (holder == null) return null
        try {
            limitTimer.schedule({ cancel(holder) }, VideoJobs.READ_LIMIT_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
            return holder
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            completedPrivateAnswers.discard(holder)
            return null
        }
    }

    /**
     * Snapshots the choice before saving the job. Completion can retire the read during the save, but the saved
     * job can still repeat the explicit retry for its link. This neither moves the read nor consumes a card answer.
     */
    internal fun hasExplicitCardChoice(holder: String, url: String): Boolean = synchronized(readsLock) {
        val clean = runCatching { validateUrl(url) }.getOrNull() ?: return@synchronized false
        val read = readsByHolder[holder]
        val active = holder in reserved || (read?.url == clean && read.mode == SIGN_IN_ON && read.fresh && !read.killing)
        (active && cardAccountRequests[holder]?.currentFor(clean) == true) ||
            completedPrivateAnswers.hasCard(holder, clean, System.currentTimeMillis())
    }

    /** Live reads by join key. Guarded by [readsLock]. */
    private val readsByKey = HashMap<String, Read>()
    /** Live reads by holder id. Guarded by [readsLock]. */
    private val readsByHolder = HashMap<String, Read>()
    /**
     * Holders [reserve]d by a bridge call whose read hasn't started yet (it starts on another thread). Guarded by
     * [readsLock]. A [cancel] that arrives in that gap moves the holder to [cancelledEarly], and the read refuses to start.
     */
    private val reserved = HashSet<String>()
    // Only the native card registers a tap on Try again with my account, before it renders the share actions.
    private data class CardAccountRequest(
        val url: String, val generation: Long, val postGeneration: String, val privateRead: Boolean = false,
    ) {
        fun currentFor(link: String?): Boolean = privateRead && url == link && generation == SignInFiles.readCacheGeneration() &&
            postGeneration == SignInGrants.postGeneration()
    }
    private val cardAccountRequests = HashMap<String, CardAccountRequest>()
    private val cancelledEarly = HashSet<String>()
    /** When [limitRead] ends each holder's read (elapsed time), for a read that starts after it. Guarded by [readsLock]. */
    private val limitEnds = HashMap<String, Long>()

    /**
     * The join key of a read: `url`, the mode and the source decided at start, so a read that is still running is joined
     * only by a caller that would have read the same way. `startSource` is `-` for `off` and `auto` (an `auto` read always
     * starts without your account) and the picked source for `on`. A queue entry's `auto` read is told apart by its queue,
     * so it never joins a read whose account step another caller's grant allowed.
     */
    private fun joinKey(url: String, mode: String, queueId: String?, startSource: String): String =
        url + "\u0000" + (if (mode == SIGN_IN_AUTO && queueId != null) "auto+$queueId" else mode) + "\u0000" + startSource

    /**
     * The site the last read of [url] that needed an account named (the extractor's, which can differ from the link's),
     * so Try again with my account asks for the right site. In memory, small, and only a hint: without it the link's site is used.
     */
    private val askedSites = object : LinkedHashMap<String, String>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > 64
    }

    private fun asked(url: String): String? = synchronized(askedSites) { askedSites[url] }
    private fun remember(url: String, site: String) { synchronized(askedSites) { askedSites[url] = site } }

    /** How long a read answer stays usable for a download: site links expire. */
    const val FRESH_MS = 10 * 60 * 1000L
    /** How often a kill is repeated until the read's `execute` returns. */
    private const val KILL_RETRY_MS = 200L

    const val CANCELLED = "CANCELLED"
    const val STREAM_ONLY = "SITE_STREAM_ONLY"
    const val PROTECTED = "SITE_PROTECTED"
    const val VIDEO_UNAVAILABLE = "SITE_UNAVAILABLE"
    const val UPCOMING = "SITE_UPCOMING"
    const val LIVE = "STREAM_LIVE"
    const val PLAYLIST_EMPTY = "PLAYLIST_EMPTY"
    const val READ_TIMEOUT = "READ_TIMEOUT"
    const val LAN_ADDRESS = "LAN_ADDRESS"
    /** Older queued failures still carry this code. New reads report the specific failure. */
    const val SNAPCHAT_DOWN = "SITE_SNAPCHAT_DOWN"
    private const val SNAPCHAT_DOWN_MESSAGE = "Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later."
    /** A Snapchat story, profile or Discover page: no reader saves these. */
    const val SNAPCHAT_STORY = "SITE_SNAPCHAT_STORY"
    private const val SNAPCHAT_STORY_MESSAGE = "Snapchat stories and profiles can't be saved."

    /** A fresh holder id for a caller that doesn't bring one (`maglev-hold-<n>`). */
    fun newHolder(): String = "maglev-hold-${readSeq.incrementAndGet()}"

    /**
     * Registers [holder] before its read starts on another thread, so a [cancel] in between isn't lost: call it on the
     * caller's thread, before launching the read. The read then refuses to start ([CANCELLED]).
     */
    fun reserve(holder: String) {
        synchronized(readsLock) { reserved += holder }
    }

    /** Reserves an explicit per-video retry from the native card, before its worker can claim the read. */
    internal fun reserveAccountRetry(holder: String, url: String) {
        val clean = runCatching { validateUrl(url) }.getOrNull()
        synchronized(readsLock) {
            reserved += holder
            if (clean != null) cardAccountRequests[holder] = CardAccountRequest(clean, SignInFiles.readCacheGeneration(), SignInGrants.postGeneration())
        }
    }

    /** Capture the read's profile before an account reservation can hand off. */
    internal fun bindPrivateCardRetry(holder: String) = synchronized(readsLock) {
        val request = cardAccountRequests[holder] ?: return@synchronized
        cardAccountRequests[holder] = request.copy(privateRead = true)
    }

    /** [validateUrl], letting go of [holder]'s reservation when the link is refused before any read. */
    private fun validateFor(holder: String, url: String): String = try {
        validateUrl(url)
    } catch (e: VideoSitesException) {
        synchronized(readsLock) {
            cardAccountRequests.remove(holder)
            reserved -= holder
            cancelledEarly -= holder
        }
        throw e
    }

    /** Takes [holder] out of [reserved]. Throws [CANCELLED] when it was cancelled before its read started. Call under [readsLock]. */
    private fun claimLocked(holder: String) {
        reserved -= holder
        if (cancelledEarly.remove(holder)) throw VideoSitesException(CANCELLED, "Stopped.")
    }

    /** A link made safe to read: http(s), a host, no control characters or spaces, not on the local network. */
    private fun validateUrl(url: String): String {
        val clean = url.trim()
        val hasBadChar = clean.any { it.code < 0x20 || it.code == 0x7F || it.isWhitespace() }
        val host = if (!hasBadChar && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(clean)) {
            android.net.Uri.parse(clean).host
        } else {
            null
        }
        if (host.isNullOrBlank()) throw VideoSitesException(FAILED, "Couldn't read this video. Try again.")
        // The same guard the browser uses for a typed address: a page must not make Maglev read a phone on the network.
        if (com.maglev.engine.browser.LocalHost.isLanHost(host)) {
            throw VideoSitesException(LAN_ADDRESS, "Maglev doesn't read media from addresses on your own network.")
        }
        // A VK video opened over a feed (`?z=video-1_2`) is not a page yt-dlp can read: it reads the video's own page.
        // A pin on a country site, or with words in its link, is read at its plain address.
        return VideoHosts.pinterestLink(VideoHosts.vkVideoLink(clean))
    }

    /** [resolve]'s answer as the JSON text only, for callers that don't report how your account was used. */
    fun resolve(
        context: Context, url: String, holder: String = newHolder(), fresh: Boolean = false, takeOver: String? = null,
        signIn: String? = null, queueId: String? = null,
    ): String = read(context, url, holder, fresh, takeOver, signIn, queueId).json

    /**
     * Runs yt-dlp for [url] and returns the trimmed JSON text (see [trim]) with how your account was used. Throws
     * [VideoSitesException]; a read killed by [cancel] throws [CANCELLED]. [holder] names this caller's hold on the read,
     * for [cancel] and [handOver]. An answer read less than [FRESH_MS] ago is returned from the cache, and a read of the
     * same link that is still running is joined, so the card, its background job and Download options never read one link
     * twice. [fresh] skips the cache (a refresh of expired links, or Try again): a running read is still joined, since it
     * is fresh.
     *
     * [signIn] is `auto` (the default: ordinary reads start without your account unless approved for a playlist, and
     * only when the site is listed, or [queueId]'s queue has a grant), `on` (you tapped Try again with my account) or
     * `off`. Whether the account may be used is decided again under the lock where its cookies file is written.
     */
    fun read(
        context: Context, url: String, holder: String = newHolder(), fresh: Boolean = false, takeOver: String? = null,
        signIn: String? = null, queueId: String? = null, privateRead: Boolean = false, retainForOptions: Boolean = false, accountGeneration: String? = null,
        accountRetrySite: String? = null, playlistEntry: Boolean = false,
    ): Answer {
        val completedPrivate = takeOver?.startsWith(COMPLETED_PRIVATE_PREFIX) == true
        val clean = try { validateFor(holder, url) } catch (e: VideoSitesException) {
            if (completedPrivate && takeOver != null) cancel(takeOver)
            throw e
        }
        privateReadAt.remove()
        val began = android.os.SystemClock.elapsedRealtime()
        val mode = if (completedPrivate) SIGN_IN_OFF else modeOf(signIn)
        // A private screen can outlive its tab. Its holder prefix only disables storage, never grants sign-in.
        val memoryOnly = mode == SIGN_IN_OFF || privateRead || holder.startsWith("options-private-") || holder.startsWith("add-private-") ||
            (mode == SIGN_IN_ON && runCatching { LinkSignIn.heldBack(context) }.getOrDefault(true))
        // The source `on` would read from, for the join key only. A failure here is the read's own to report.
        val startSource = if (mode == SIGN_IN_ON) {
            val site = asked(clean) ?: SignInSites.siteOf(clean)
            try { if (site == null) "?" else SignInSources.pick(context, site).wire } catch (t: Throwable) { "?" }
        } else {
            "-"
        }
        val route = routeFor(holder, takeOver)
        val key = route.key(joinKey(clean, mode, queueId, startSource)) + (if (memoryOnly) "\u0000private" else "") +
            (accountGeneration?.let { "\u0000account-$it" } ?: "") +
            (accountRetrySite?.let { "\u0000retry-$it" } ?: "")
        // Only a post's own link: a video in it is read by its place, once.
        val listTicket = queueId?.takeIf { memoryOnly && mode == SIGN_IN_AUTO && VideoHosts.photoPosition(clean) == null }?.let { listAnswers.ticket(it, clean) }
        val read: Read
        val explicitGeneration: Long?
        val starts: Boolean
        val hit: Answer?
        // Never hold up cancellation on a cache sweep or JSON parse. A handover still takes precedence.
        val preferAccount = if (playlistEntry && !memoryOnly && !fresh && mode == SIGN_IN_AUTO && queueId != null) {
            val site = SignInSites.siteOf(clean)
            site != null && PlaylistSignIn.eligible(mode, memoryOnly, false, clean, site) &&
                SignInGrants.allows(context, site, Need.PlaylistFirst)
        } else false
        val diskHit = if (!memoryOnly && !fresh && mode == SIGN_IN_AUTO && !preferAccount && accountRetrySite == null) cachedEntry(context, clean, route) else null
        // One lock for the whole take-over (`YouTapMoreOptions`): claim the reservation, move [takeOver]'s hold here, read
        // the cache and join or start a read. A cancel can only land before this block (the read then refuses to start) or
        // after it (the holder then owns a live read), never in between.
        try {
            synchronized(readsLock) {
                claimLocked(holder)
                if (accountGeneration != null && accountGeneration != SignInGrants.postGeneration()) {
                    cancel(holder)
                    throw VideoSitesException(CANCELLED, "Stopped.")
                }
                val grant = if (completedPrivate && takeOver != null) {
                    completedPrivateAnswers.take(takeOver, clean, !fresh && holder.startsWith("options-private-"), System.currentTimeMillis())
                } else null
                val restartWithAccount = grant != null && grant.answer == null
                // A job may have already acquired its hold, while Options names the old holder here.
                if (mode == SIGN_IN_OFF) {
                    if (takeOver != null) checkPrivateHolder(takeOver, clean)
                    checkPrivateHolder(holder, clean)
                }
                // A hold already on a live read (the card's read handed to a job before the job began) is that read's: a
                // second read would overwrite the holder's entry and leave the first one nobody can cancel.
                var handed = (takeOver != null && handOverLocked(takeOver, holder)) ||
                    readsByHolder[holder]?.let { !it.finished && !it.killing } == true ||
                    readsByHolder[holder]?.let { !it.killing && (it.answer != null || holder in it.explicitHolders) } == true
                // A read taken over is joined as it is; otherwise a fresh cache entry answers before any running read.
                // A read with your account has its own cache (`signin/reads/`), looked in where its source is known.
                if (handed && readsByHolder[holder]?.route !== route) {
                    cancel(holder)
                    handed = false
                }
                val completedAnswer = grant?.answer
                hit = if (completedAnswer != null && completedAnswer.routeId == route.id) {
                    privateReadAt.set(grant.readAt)
                    Answer(completedAnswer.json, completedAnswer.signIn.copy(explicit = true, postGeneration = grant.postGeneration), completedAnswer.keepsCookies, routeId = route.id)
                } else if (!handed && !restartWithAccount && !fresh && mode != SIGN_IN_ON) {
                    if (memoryOnly && mode != SIGN_IN_OFF) {
                        listTicket?.let { listAnswers.find(it, System.currentTimeMillis()) }?.takeIf { it.answer.routeId == route.id }?.let { privateReadAt.set(it.readAt); it.answer }
                    } else cachedAnswer(diskHit, clean, mode, route)
                } else null
                val running = when {
                    handed -> readsByHolder[holder]
                    restartWithAccount -> null
                    else -> readsByKey[key]?.takeIf { !it.killing && !it.finished }
                }
                if (hit != null) {
                    read = Read(route, clean, "maglev-read-cache")
                    starts = false
                } else if (running != null) {
                    read = running
                    starts = false
                } else {
                    val id = "maglev-read-${readSeq.incrementAndGet()}"
                    // A startup grant begins a new private ON read before selecting any account source.
                    // Give it its own key, so an ordinary OFF lookup can never join it.
                    val readKey = if (restartWithAccount) id else key
                    val inherited = when {
                        grant != null && restartWithAccount -> Need.Handoff(grant.postGeneration, grant.generation)
                        accountGeneration != null && mode == SIGN_IN_ON -> Need.Handoff(accountGeneration)
                        else -> null
                    }
                    read = Read(route, clean, id, readKey, if (restartWithAccount) SIGN_IN_ON else mode, queueId, fresh || restartWithAccount,
                        postGeneration = inherited?.postGeneration ?: cardAccountRequests[holder]?.postGeneration ?: SignInGrants.postGeneration(),
                        inheritedAccount = inherited, accountRetrySite = accountRetrySite, playlistEntry = playlistEntry)
                    if (memoryOnly) read.cache.makePrivate()
                    readsByKey[readKey] = read
                    starts = true
                }
                explicitGeneration = if (restartWithAccount) grant?.generation
                    else if (handed && mode == SIGN_IN_OFF) read.explicitHolders[holder] else null
                if (hit == null) {
                    read.holders += holder
                    readsByHolder[holder] = read
                    limitEnds[holder]?.let { read.endsAt = minOf(read.endsAt, it) }
                    if (queueId != null) {
                        read.endsAt = minOf(read.endsAt, android.os.SystemClock.elapsedRealtime() + PlaylistQueue.ENTRY_LIMIT_MS)
                    }
                }
            }
        } catch (e: VideoSitesException) {
            // Cancelled before the take-over: the card's read has no screen to wait for it, so it is let go too.
            if (takeOver != null) cancel(takeOver)
            throw e
        }
        if (hit != null) {
            synchronized(readsLock) { cardAccountRequests.remove(holder) }
            if (!memoryOnly) logReadTime(clean, began, "cache")
            requireCurrent(route)
            return hit
        }
        try {
            // The first caller can leave while a second holder still needs the same answer.
            if (starts) {
                try {
                    val app = context.applicationContext
                    Thread({ run(app, read) }, read.processId).apply { isDaemon = true }.start()
                } catch (t: Throwable) {
                    read.error = VideoSitesException(FAILED, "Couldn't start this read.")
                    completeRead(read)
                }
            }
            val held = try {
                awaitRead(readsLock, read.done) { readsByHolder[holder] === read }
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                synchronized(readsLock) { if (readsByHolder[holder] === read) cancel(holder) }
                false
            }
            if (!held) throw VideoSitesException(CANCELLED, "Stopped.")
            if (read.route !== route) throw routeChanged()
            requireCurrent(read.route)
            read.error?.let { throw it }
            val answer = read.answer ?: throw VideoSitesException(FAILED, "Couldn't read this video. Try again.")
            if (memoryOnly) privateReadAt.set(System.currentTimeMillis())
            val currentAccount = SignInGrants.postGeneration()
            if ((accountGeneration != null && accountGeneration != currentAccount) ||
                ((explicitGeneration != null || read.inheritedAccount != null) &&
                    (read.postGeneration != currentAccount ||
                        explicitGeneration?.let { it != SignInFiles.readCacheGeneration() } == true))) {
                throw VideoSitesException(CANCELLED, "Stopped.")
            }
            listTicket?.let { listAnswers.keep(it, answer, System.currentTimeMillis()) }
            if (answer.signIn.used && (explicitGeneration != null || (memoryOnly && mode == SIGN_IN_ON))) {
                return Answer(answer.json, answer.signIn.copy(explicit = explicitGeneration != null, postGeneration = read.postGeneration), answer.keepsCookies, answer.cachedAt, read.route.id)
            }
            return answer
        } finally {
            if (!memoryOnly && !read.memoryOnly) logReadTime(clean, began, if (starts) (if (read.answer != null) "read" else "failed") else "joined")
            val write = synchronized(readsLock) {
                val requested = cardAccountRequests.remove(holder)
                read.holders -= holder
                read.explicitHolders.remove(holder)
                if (readsByHolder[holder] !== read) return@synchronized null
                readsByHolder.remove(holder)
                val answer = read.answer
                if (requested != null && requested.currentFor(clean)) {
                    if (retainForOptions && fresh && read.mode == SIGN_IN_ON && answer?.signIn?.used == true) {
                        stageCardRetry(holder, requested, answer)
                    } else if (read.error?.let { it.code != CANCELLED } == true) {
                        stageCardRetry(holder, requested, null)
                    }
                }
                read.cache.release(last = read.holders.isEmpty())
            }
            // A handoff to private browsing also discards the pending caption links.
            if (write != null) {
                read.publishCaptions?.invoke()
                write()
            }
        }
    }

    /** The number in `maglev-read-<n>`, to tie a read's timing lines together. */
    private fun readId(read: Read): String = read.processId.removePrefix("maglev-read-")

    /** How long a read took, by host only (never the link, which can name a private video), to compare with the peek. */
    private fun logReadTime(link: String, began: Long, how: String) {
        Log.i(YouTubePeek.TIMING_TAG, "read ${VideoHosts.hostOf(link) ?: "?"} ${android.os.SystemClock.elapsedRealtime() - began} ms $how")
    }

    /** A worker that failed to start must release joiners just like a completed read. */
    private fun completeRead(read: Read) {
        synchronized(readsLock) {
            read.finished = true
            if (readsByKey[read.key] === read) readsByKey.remove(read.key)
            read.done.countDown()
            readsLock.notifyAll()
        }
    }

    /** Unavailable settings have the same recovery action before and during a video read. */
    private inline fun <T> proxySetup(load: () -> T): T = try {
        load()
    } catch (_: java.io.IOException) {
        throw VideoSitesException(NETWORK, "Check your proxy settings and try again.")
    }

    private val routes = VideoRoutes { EngineHost.pageProxy() }

    internal fun currentRouteId(): String? = try {
        routes.current().id
    } catch (_: java.io.IOException) {
        null
    }

    internal fun routeMatches(id: String?) = routes.matches(id)

    private fun routeChanged() = VideoSitesException(NETWORK, "The proxy changed. Try again.")

    private fun routeFor(holder: String, takeOver: String? = null): VideoRoute = try {
        proxySetup { routes.current() }
    } catch (e: VideoSitesException) {
        cancel(holder)
        synchronized(readsLock) { cancelledEarly.remove(holder) }
        if (takeOver != null) cancel(takeOver)
        throw e
    }

    /** Check at network dispatch and delivery, including reads that waited on another holder. */
    private fun requireCurrent(route: VideoRoute) {
        if (proxySetup { routes.current() } !== route) throw routeChanged()
    }

    private fun pageProxy(): String? = proxySetup { routes.current().address }

    /** Records one answer for every remaining holder. */
    private fun run(context: Context, read: Read) {
        try {
            val host = if (read.memoryOnly) null else VideoHosts.hostOf(read.url)
            val id = readId(read)
            val began = ReadTiming.now()
            ensureReadReady(context) { read.killing } // never downloads here: a read must not wait on yt-dlp's download (VideoSitesUpdater does that)
            ReadTiming.mark(id, host, "init", began)
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
            requireCurrent(read.route)
            if (VideoHosts.isSnapchat(read.url) && pageProxy() == null) {
                val page = snapchatPage(read)
                if (page != null) {
                    val text = trim(page).toString()
                    if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                    cacheAnswer(context, read, text)
                    read.answer = Answer(text, SignInUse(false, SignInSites.siteOf(read.url) ?: "", null, false), routeId = read.route.id)
                    return
                }
            }
            read.answer = withPolicy(
                context, read,
                queueEntry = read.playlistEntry && read.queueId != null,
                plain = { photosOr(context, read, signedIn = false) { videoOnce(context, read, null) } },
                account = { site, need -> viaAccount(context, read, site, need) { acct -> photosOr(context, read, signedIn = true) { videoOnce(context, read, acct) } } },
            )
        } catch (e: VideoSitesException) {
            read.error = e
        } catch (t: Throwable) {
            read.error = VideoSitesException(FAILED, "Couldn't read this video. Try again.")
        } finally {
            completeRead(read)
        }
    }

    /** A missing clip, a refused request and a transient failure have different recovery actions. */
    internal fun snapchatFailure(status: Int): VideoSitesException = when (status) {
        404, 410 -> VideoSitesException(VIDEO_UNAVAILABLE, "It may be private, removed or blocked where you are.")
        401, 403, 429 -> VideoSitesException(BLOCKS_READER, BLOCKS_READER_MESSAGE)
        408, 504 -> VideoSitesException(READ_TIMEOUT, "The site didn't answer in time. Try again.")
        else -> VideoSitesException(FAILED, "Couldn't read this video. Try again.")
    }

    /** Public Spotlight pages publish the file in JSON-LD. Explicit account reads still go through withPolicy. */
    private fun snapchatPage(read: Read): JSONObject? {
        fun checkStop() {
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
            if (read.photoStop.over()) throw snapchatFailure(408)
        }

        read.photoStop.begin()
        return try {
            val account: ((String) -> Unit)? = if (read.mode == SIGN_IN_ON) {
                { page -> read.target = page }
            } else null
            SnapchatSpotlight.bounded(::checkStop) {
                fetchSpotlight(read.url, read.photoStop, account, ::checkStop)
            }
        } catch (e: java.io.IOException) {
            checkStop()
            if (e is java.net.SocketTimeoutException) throw snapchatFailure(408)
            if (e is java.net.UnknownHostException) throw VideoSitesException(NETWORK, "Check your connection and try again.")
            throw snapchatFailure(0)
        }
    }

    /** Follow short shares manually so every destination passes the same checks before opening. */
    internal fun fetchSpotlight(
        link: String,
        stop: PhotoReader.Stop,
        account: ((String) -> Unit)?,
        checkStop: () -> Unit,
        local: (java.net.URL) -> Boolean = { OwnNetwork.isOwn(OwnNetwork.hostOf(it), resolve = pageProxy() == null) },
        open: (java.net.URL) -> java.net.HttpURLConnection = { url -> proxySetup { EngineHost.openPage(url) } },
    ): JSONObject? {
        var at = VideoHosts.snapchatSpotlight(link) ?: link
        var expected: String? = null
        repeat(5) { hop ->
            checkStop()
            if (VideoHosts.isSnapchatStory(at)) {
                // A broken redirect is not evidence of a story or a removed clip.
                val profile = VideoHosts.pathOf(at).matches(Regex("^/(?:add/|@)[^/]+/?$"))
                if (hop == 0 || (expected == null && (profile || VideoHosts.hostOf(at) == "story.snapchat.com"))) {
                    throw VideoSitesException(SNAPCHAT_STORY, SNAPCHAT_STORY_MESSAGE)
                }
                throw snapchatFailure(0)
            }
            if (!SnapchatSpotlight.allowed(at, expected)) throw snapchatFailure(0)
            expected = VideoHosts.snapchatSpotlight(at)
            // The account reader receives the canonical page, which may use a different host.
            val target = expected?.takeIf { account != null }
            val url = java.net.URL(target ?: at)
            if (local(url)) throw VideoSitesException(LAN_ADDRESS, "This link goes to a local address.")
            checkStop()
            if (target != null && account != null) {
                account(target)
                return null
            }
            val conn = open(url)
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 8000
                conn.readTimeout = 8000
                stop.track(conn)
                checkStop()
                val status = conn.responseCode
                checkStop()
                if (status in setOf(301, 302, 303, 307, 308)) {
                    val location = conn.getHeaderField("Location")?.trim()?.takeIf { it.isNotEmpty() } ?: throw snapchatFailure(0)
                    at = java.net.URL(url, location).toString()
                } else {
                    if (status != 200) throw snapchatFailure(status)
                    val page = expected ?: throw snapchatFailure(0)
                    val html = conn.inputStream.use { SnapchatSpotlight.readHtml(it, checkStop) }
                    checkStop()
                    return SnapchatSpotlight.parse(page, html)
                        ?: throw VideoSitesException(NO_VIDEO, "Couldn't find this video on the page.")
                }
            } finally {
                stop.untrack(conn)
                conn.disconnect()
            }
        }
        throw snapchatFailure(0)
    }

    /**
     * What a read does about your account, in one place for a video, a playlist page and a subtitles fetch.
     * Explicit choices control the request. For an automatic playlist read, an approved site can go first.
     * The cookie writer rechecks permission. Other ordinary automatic reads start without sign-in.
     */
    private fun <T> withPolicy(
        context: Context, read: Read, plain: () -> T, account: (String, Need) -> T, playlistStart: Int? = null,
        queueEntry: Boolean = false,
    ): T {
        val linkSite = SignInSites.siteOf(read.url)
        if (read.mode == SIGN_IN_ON) {
            val site = asked(read.url) ?: linkSite ?: throw VideoSitesException(SignInCodes.BAD_SITE, SignInCodes.BAD_SITE)
            return account(site, read.inheritedAccount ?: Need.Explicit)
        }
        val retrySite = read.accountRetrySite
        if (read.mode == SIGN_IN_AUTO && !read.accountOut && read.queueId != null && retrySite != null && retrySite == linkSite) {
            // A saved hint is never authority. Recheck this queue's revocable grant for this exact site.
            val need = Need.Grant(read.queueId, grantOnly = true)
            if (SignInGrants.allows(context, retrySite, need)) {
                try {
                    return account(retrySite, need)
                } catch (e: VideoSitesException) {
                    // The cookie writer uses NEEDS_LOGIN if the grant was withdrawn since the first check.
                    if (e.code != SignInCodes.NEEDS_LOGIN || SignInGrants.allows(context, retrySite, need)) throw e
                }
            }
        }
        if ((playlistStart != null || queueEntry) && retrySite == null && linkSite != null &&
            PlaylistSignIn.eligible(read.mode, read.memoryOnly, read.accountOut, read.url, linkSite)) {
            val savedNeed = Need.PlaylistFirst
            if (SignInGrants.allows(context, linkSite, savedNeed)) {
                try {
                    return account(linkSite, savedNeed)
                } catch (error: VideoSitesException) {
                    if (!PlaylistSignIn.canFallback(read.url, playlistStart, error) || read.accountOut || read.killing ||
                        !SignInGrants.allows(context, linkSite, savedNeed)) throw error
                    read.fallbackError = error
                    return try {
                        plain()
                    } catch (anonymous: VideoSitesException) {
                        if (anonymous.code in setOf(NEEDS_LOGIN, MAY_NEED_LOGIN, VIDEO_UNAVAILABLE, PLAYLIST_EMPTY)) throw error
                        throw anonymous
                    }
                }
            }
        }
        try {
            return plain()
        } catch (e: VideoSitesException) {
            if (e.code != NEEDS_LOGIN && e.code != MAY_NEED_LOGIN) throw e
            val site = e.site ?: linkSite ?: throw e
            // A list's page is only ever read with its own site's account. One of its videos may live elsewhere: that
            // site's own listing or this queue's grant for it, checked below, still decides.
            if (playlistStart != null && site != linkSite) throw e
            // Whatever the mode, Try again with my account then asks for the site this error named.
            if (!read.memoryOnly && !read.accountOut) remember(read.url, site)
            if (read.mode != SIGN_IN_AUTO || read.accountOut) throw e
            val need: Need = if (read.queueId != null) Need.Grant(read.queueId, grantOnly = read.memoryOnly) else Need.Listed
            if (!SignInGrants.allows(context, site, need)) throw e
            return account(site, need)
        }
    }

    /** A cookies file for one read: where it is, and what was put in it. */
    private class Account(val use: AccountUse, val path: String)

    private fun fromSignIn(e: SignInException) = VideoSitesException(e.code, e.code, e.site, e.source?.wire)

    private fun unavailable(site: String) = VideoSitesException(SignInCodes.UNAVAILABLE, SignInCodes.UNAVAILABLE, site)

    /** Runs [block] and turns what the sign-in package throws into a [VideoSitesException] that holds only a code. */
    private fun <T> coded(site: String, block: () -> T): T = try {
        block()
    } catch (e: VideoSitesException) {
        throw e
    } catch (e: SignInException) {
        throw fromSignIn(e)
    } catch (t: Throwable) {
        throw unavailable(site)
    }

    /**
     * The read sequence with your account (spec: How a read uses your account), after the policy allowed it: pick the
     * source (no lock), check the private marker (browser), collect the site's cookies (no lock, no `CookieManager` call
     * under `SignInFiles.lock`), reserve, write the file (the lock; it checks the marker's epoch and the need again),
     * [body], and release in `finally`. A cached answer for the picked source comes first, unless the read is fresh.
     * What the read says afterwards (a refusal, YouTube's rotation warning) is recorded before the answer leaves.
     */
    private fun viaAccount(context: Context, read: Read, site: String, need: Need, body: (Account) -> Answer): Answer {
        if (read.killing || read.accountOut) throw VideoSitesException(CANCELLED, "Stopped.")
        val source = pickSource(context, site)
        if (!read.memoryOnly && !read.fresh) {
            cachedAccount(context, read.url, source, site, read.route)?.let { cached ->
                if (read.killing || read.accountOut) throw VideoSitesException(CANCELLED, "Stopped.")
                if (SignInGrants.allows(context, site, need)) return cached
                throw VideoSitesException(SignInCodes.NEEDS_LOGIN, SignInCodes.NEEDS_LOGIN, site)
            }
        }
        val answer = withAccountFile(context, read, site, need, source, body)
        if (!read.killing && !read.accountOut && !read.memoryOnly && !answer.keepsCookies) {
            read.cache.stage { storeAccount(context, read.url, source, site, answer.json, read.route) }
        }
        return answer
    }

    /** [viaAccount] for a playlist page or a subtitles call: no cache of its own. */
    private fun <T> viaAccountUncached(context: Context, read: Read, site: String, need: Need, body: (Account) -> T): T =
        withAccountFile(context, read, site, need, pickSource(context, site), body)

    /** `SignInSources.pick`, with a browser source that has nothing dropping the site's "signed in here" record. */
    private fun pickSource(context: Context, site: String): SignInSource = coded(site) {
        try {
            SignInSources.pick(context, site)
        } catch (e: SignInException) {
            dropHereWhenMissing(context, site, e)
            throw e
        }
    }

    /** From the private-marker check to the file's release, for an already picked [source]. */
    private fun <T> withAccountFile(context: Context, read: Read, site: String, need: Need, source: SignInSource, body: (Account) -> T): T {
        val epoch = coded(site) {
            if (source == SignInSource.BROWSER) {
                val st = PrivateMarker.forRead(context)
                if (st.dirty) throw SignInException(SignInCodes.PRIVATE, site, source)
                st.epoch
            } else {
                0L
            }
        }
        if (read.killing || read.accountOut) throw VideoSitesException(CANCELLED, "Stopped.")
        val cookies = coded(site) {
            try {
                SignInCookies.collect(context, site, source, read.url)
            } catch (e: SignInException) {
                dropHereWhenMissing(context, site, e)
                throw e
            }
        }
        if (read.killing || read.accountOut) throw VideoSitesException(CANCELLED, "Stopped.")
        val name = coded(site) { SignInFiles.reserve(context) }
        try {
            val path = coded(site) {
                SignInFiles.write(context, name, site, cookies.map { SignInCookies.toNetscapeLine(it) }, source, epoch, need)
            }
            return try {
                body(Account(AccountUse(site, source, cookies), path))
            } catch (e: VideoSitesException) {
                afterRefusal(context, site, source, e)
                throw e
            }
        } finally {
            SignInFiles.release(context, name)
        }
    }

    /** A browser read that found nothing for the site: its "signed in here" record is no longer true. */
    private fun dropHereWhenMissing(context: Context, site: String, e: SignInException) {
        if (e.code == SignInCodes.MISSING && e.source == SignInSource.BROWSER) SignInStore.dropHere(context, listOf(site))
    }

    /**
     * A read with your account ended on an error: YouTube's rotation warning sets the stale flag; a refusal sets it for
     * YouTube, and for the browser source drops the site's "signed in here" record and, for a site with a login cookie,
     * sets that site's stale flag, so the next block offers Sign in first.
     */
    private fun afterRefusal(context: Context, site: String, source: SignInSource, e: VideoSitesException) {
        try {
            val refused = e.code == SIGN_IN_REFUSED
            if (site == SignInSites.YOUTUBE && (e.stale || refused)) noteStale(context, true)
            if (refused && source == SignInSource.BROWSER) {
                SignInStore.dropHere(context, listOf(site))
                // A login-cookie site still has its cookie in the jar after a refusal, so the cookie alone can't say "signed in" again.
                if (SignInSites.loginCookieName(site) != null) SignInStore.setLoginStale(context, site, true)
            }
        } catch (_: Throwable) {
            // The flag is a hint for the next block; the read's own error is what matters.
        }
    }

    private fun noteStale(context: Context, stale: Boolean) {
        if (SignInStore.ytStale(context) != stale) SignInStore.setYtStale(context, stale)
    }

    /** True when [err] (yt-dlp's scrubbed stderr) has yt-dlp's `WARNING:` that the account cookies were rotated. */
    internal fun rotated(err: String?): Boolean = linesOf(err, "WARNING:").any { it.lowercase().contains(ROTATED_HINT) }

    private const val ROTATED_HINT = "account cookies are no longer valid"

    /**
     * One yt-dlp run of one request for [read], with [acct]'s cookies file when it is not null. A read without your account
     * keeps `--no-warnings`; one with it leaves it out so the rotation warning reaches stderr. Maps a kill to [CANCELLED]
     * and every failure to a code ([classify] scrubs yt-dlp's text first). [build] adds the request's own options.
     */
    private fun <T> runRequest(
        context: Context, read: Read, acct: Account?, build: (YoutubeDLRequest) -> Unit, finish: (YoutubeDLResponse, Account?) -> T,
        onRunning: (() -> Unit)? = null,
        allClients: Boolean = false,
        thin: (T) -> Boolean = { false },
        flatPlaylist: Boolean = false,
    ): T {
        // A kill that landed before the process started: don't start it. The kill loop covers the gap after this check.
        if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
        val request = YoutubeDLRequest(read.target ?: read.url)
        requireCurrent(read.route)
        val proxy = read.route.address
        if (proxy != null) request.addOption("--proxy", proxy.replaceFirst("socks5://", "socks5h://"))
        build(request)
        if (acct != null) request.addOption("--cookies", acct.path)
        request.addOption("--socket-timeout", 20)
        val youtube = SignInSites.siteOf(read.url) == SignInSites.YOUTUBE
        var logRun = false
        var leftOut = false
        // The one further run a read that left a client out may make, or null when the read's time limit leaves no room for
        // it. The limit lets go of the read exactly as a Stop does, which would lose what the first run found, so this run
        // ends itself before that. It passes no [onRunning]: the caller has had it.
        fun again(): T? {
            val time = secondRunTime(read.endsAt - android.os.SystemClock.elapsedRealtime()) ?: return null
            val outOfTime = java.util.concurrent.atomic.AtomicBoolean()
            // Repeated, like a Stop: a call made before the process started finds nothing to end.
            val end = limitTimer.scheduleWithFixedDelay({
                outOfTime.set(true)
                try { YoutubeDL.destroyProcessById(read.processId) } catch (t: Throwable) { }
            }, time, KILL_RETRY_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
            return try {
                runRequest(context, read, acct, build, finish, allClients = true)
            } catch (e: VideoSitesException) {
                if (read.killing || !outOfTime.get()) throw e
                null
            } finally {
                end.cancel(false)
            }
        }
        val resp = try {
            // The read lock keeps a swap of the yt-dlp file away while this runs, so the version checked for the JavaScript
            // engine is the copy that runs. The library passes the engine itself (`--js-runtimes`, see JsEngine).
            YtDlpInstall.reading(context) {
                if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                val host = if (read.memoryOnly) null else VideoHosts.hostOf(read.url)
                val id = readId(read)
                val engineBegan = ReadTiming.now()
                val engine = youtube && !flatPlaylist && JsEngine.used(context, installedVersion(context))
                if (youtube) ReadTiming.mark(id, host, "engine", engineBegan, "used=$engine")
                YtDlpInstall.pluginDir(context, installedVersion(context))?.let { request.addOption("--plugin-dirs", it.absolutePath) }
                if (!allClients) {
                    playerClientOption(read.url, acct != null, engine)?.let {
                        request.addOption("--extractor-args", it)
                        leftOut = true
                    }
                }
                // The first YouTube read with the engine keeps yt-dlp's warnings, so a failed challenge reaches the log.
                logRun = proxy == null && !read.memoryOnly && engine && JsEngine.claimFirstRunLog()
                if (acct == null && !logRun) request.addOption("--no-warnings")
                // Past the file lock: the process starts now.
                onRunning?.invoke()
                val ranAt = ReadTiming.now()
                try {
                    // Leaving the page can race the swap lock, engine probe or start callback.
                    if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                    // The wrapper enables its extractor cache only when given this option.
                    val dir = if (youtube && acct == null && !read.memoryOnly && proxy == null &&
                        !runCatching { LinkSignIn.heldBack(context) }.getOrDefault(true) && playerCache.acquire()
                    ) playerCacheDir(context) else null
                    try {
                        if (dir != null) request.addOption("--cache-dir", dir.absolutePath)
                        YtDlpCompiled.run(context) {
                            // This can launch a second time, on the checked file, and a Stop or another route counts then too.
                            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                            requireCurrent(read.route)
                            YoutubeDL.execute(request, read.processId, null)
                        }
                    } finally {
                        if (dir != null) playerCache.release(dir)
                    }
                } finally {
                    ReadTiming.mark(id, host, "process", ranAt)
                }
            }
        } catch (e: YtDlpInstall.RestorePending) {
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
            throw VideoSitesException(RESTORE_PENDING, "Restart Maglev to restore the previous video reader. Then open the link again.")
        } catch (e: YoutubeDL.CanceledException) {
            throw VideoSitesException(CANCELLED, "Stopped.")
        } catch (e: VideoSitesException) {
            throw e
        } catch (t: Throwable) {
            if (proxy != null && !read.killing && listOf("socks", "proxy", "connection refused", "unreachable", "timed out")
                    .any { t.message.orEmpty().contains(it, ignoreCase = true) }) {
                throw VideoSitesException(NETWORK, "Couldn’t connect through SOCKS5. Check the address and login.")
            }
            if (logRun) logFirstEngineRun(t.message, acct)
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
            val e = classify(t.message, acct?.use, SignInSites.siteOf(read.url), read.url, VideoHosts.siteOf(VideoHosts.all(context), read.url) != null)
            // No network is the phone's problem, not the site's, and not the age of the built-in copy.
            if (e.code == FAILED && isOffline(context)) throw VideoSitesException(NETWORK, "Connect to the internet, then try again.")
            if (e.code == FAILED) {
                when (readerFailure(t, youtube) { JsEngine.works(context) }) {
                    ReaderFailure.READER -> throw VideoSitesException(READER_FAILED, READER_FAILED_MESSAGE)
                    ReaderFailure.JAVASCRIPT -> throw VideoSitesException(JS_ENGINE_FAILED, JS_ENGINE_FAILED_MESSAGE)
                    null -> Unit
                }
            }
            if (leftOut && retriesWithAllClients(e.code, t.message)) again()?.let { return it }
            // A plain failure on the built-in copy is almost always that copy's age, so say so instead of "Try again".
            // A refusal can be that too: sites turn an old reader away.
            if ((e.code == FAILED || e.code == MAY_NEED_LOGIN) && !YtDlpInstall.runsCheckedDownload(context)) throw VideoSitesException(OUTDATED, OUTDATED_MESSAGE)
            throw e
        }
        if (logRun) logFirstEngineRun(resp.err, acct)
        if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
        requireCurrent(read.route)
        val result = try {
            finish(resp, acct)
        } catch (e: VideoSitesException) {
            if (leftOut && retriesWithAllClients(e.code, resp.err)) again()?.let { return it }
            throw e
        }
        if (!leftOut || !thin(result) || saysLimited(resp.err)) return result
        // The first answer can still be saved from, so only a Stop may take it away.
        return try {
            again() ?: result
        } catch (e: VideoSitesException) {
            if (e.code == CANCELLED || read.killing) throw e
            result
        }
    }

    /** Writes the last lines of the first engine read's yt-dlp stderr to the log (Copy debug log), cookies and links redacted. */
    private fun logFirstEngineRun(err: String?, acct: Account?) {
        val text = if (acct != null) SignInRedact.scrub(err, acct.use.cookies) else (err ?: "")
        val tail = com.maglev.engine.DebugLogRedactor.redact(text).lineSequence().filter { it.isNotBlank() }.toList().takeLast(20)
        Log.i(TAG, "first YouTube read with the JavaScript engine; yt-dlp said: " + if (tail.isEmpty()) "nothing" else "\n" + tail.joinToString("\n"))
    }

    /**
     * The `--extractor-args` value for a read of [url], or null. With a working JavaScript engine ([engine]) yt-dlp's
     * default YouTube clients include `tv_samsung`, which makes a read about three times slower and adds nothing Maglev
     * uses: only the muxed 360p format 18 (the same 360p comes as separate picture and sound), 5.1 sound (the sound list
     * prefers stereo) and dubbed kids audio. A read without your account leaves that client out. A signed-in read keeps
     * yt-dlp's full default, because the account's own formats come through those clients, and so does any read without
     * a working engine, whose client list is a different one. Every YouTube host (music, Shorts, youtu.be, nocookie) is
     * youtube.com here.
     */
    internal fun playerClientOption(url: String, signedIn: Boolean, engine: Boolean): String? =
        if (engine && !signedIn && SignInSites.siteOf(url) == SignInSites.YOUTUBE) "youtube:player_client=default,-tv_samsung" else null

    /**
     * True when a read that left a client out failed in a way the other client may answer: no clear reason, or nothing to
     * save. A sign-in, private, removed, age or region answer would only be repeated, and a site that is limiting this
     * connection must not be asked again, whatever [message] (yt-dlp's own text) was classified as.
     */
    internal fun retriesWithAllClients(code: String, message: String?): Boolean =
        (code == FAILED || code == NO_VIDEO) && !saysLimited(message)

    /** True when yt-dlp's own [text] says the site is limiting this connection, even in a run that gave an answer. */
    internal fun saysLimited(text: String?): Boolean {
        val lower = text.orEmpty().lowercase()
        return LIMIT_HINTS.any { it in lower }
    }

    /**
     * How long the second run may take with [left] ms until the read's time limit, or null when that is too short to be
     * worth starting: it asks more clients than the first run and is the slower of the two.
     */
    internal fun secondRunTime(left: Long): Long? = (left - SECOND_RUN_SPARE_MS).takeIf { it >= SECOND_RUN_MIN_MS }

    /** Kept free before the limit, so the first answer is handed over while the caller still waits for it. */
    private const val SECOND_RUN_SPARE_MS = 5_000L
    private const val SECOND_RUN_MIN_MS = 15_000L

    private val LIMIT_HINTS = listOf(TOO_MANY, "too many requests", "rate-limit", "rate limit")

    /** True when no picture in the read's answer is taller than 360p (the short side, so an upright video counts the same). */
    internal fun nothingAbove360p(answer: JSONObject): Boolean {
        val formats = answer.optJSONArray("formats") ?: return true
        return (0 until formats.length()).none { i ->
            val f = formats.optJSONObject(i) ?: return@none false
            val height = f.optInt("height", 0)
            val width = f.optInt("width", 0)
            f.optString("vcodec") != "none" && (if (width > 0) minOf(height, width) else height) > 360
        }
    }

    /** True when no network reaches the internet (airplane mode, no signal), so a failed read isn't blamed on the site. */
    private fun isOffline(context: Context): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager ?: return false
        val net = cm.activeNetwork ?: return true
        val caps = cm.getNetworkCapabilities(net) ?: return true
        return !caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    /** Sites whose yt-dlp read gives a photo post's own sizes (Instagram, Pinterest): read with no video allowed. */
    private fun keepsPhotos(url: String): Boolean = VideoHosts.isInstagram(url) || VideoHosts.isPinterest(url)

    /** The read's errors that can mean "a post of photos" on a site [PhotoReader] reads. */
    // The independent photo reader needs neither Python nor the JavaScript engine.
    private val PHOTO_FALLBACK = setOf(
        NO_VIDEO, NOT_SUPPORTED, FAILED, OUTDATED, BLOCKS_READER, MAY_NEED_LOGIN, "SITE_NO_FORMAT",
        READER_FAILED, JS_ENGINE_FAILED,
    )

    /**
     * The read on a site with photo posts: yt-dlp first (it reads the videos); when it finds no video, the site's own
     * photo reader. Only then, so a video's cover is never a photo. A tweet with photos and videos gets its photos added
     * to the video read, so All is offered. The photo answer is cached like any read.
     */
    private fun photosOr(context: Context, read: Read, signedIn: Boolean, ytdlp: () -> Answer): Answer {
        requireCurrent(read.route)
        if (pageProxy() != null) return ytdlp()
        val site = PhotoReader.siteOf(read.url) ?: return ytdlp()
        // An explicit gallery is a public photo page. Do not request Reddit's account-only JSON.
        if (site == "Reddit" && VideoHosts.pathOf(read.url).startsWith("/gallery/")) {
            val photos = PhotoReader.read(read.url, read.photoStop)
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
            if (photos == null && read.photoStop.limited) throw tooMany(photoHost(site))
            if (photos == null && read.photoStop.refused) throw VideoSitesException(BLOCKS_READER, BLOCKS_READER_MESSAGE)
            val text = photos?.toString() ?: throw VideoSitesException(NO_VIDEO, "Couldn't read this gallery.")
            cacheAnswer(context, read, text)
            return Answer(text, SignInUse(false, "", null, false), routeId = read.route.id)
        }
        // Tumblr can turn an account away from a post whose photos its public page still shows, so those are looked for too.
        val answer = try {
            ytdlp()
        } catch (e: VideoSitesException) {
            if (e.code !in PHOTO_FALLBACK && !(site == "Tumblr" && e.code == SIGN_IN_REFUSED) || read.killing) throw e
            if (site == "Reddit" && e.code !in setOf(NO_VIDEO, NOT_SUPPORTED, "SITE_NO_FORMAT")) throw e
            val photos = PhotoReader.read(VideoHosts.postLink(read.url), read.photoStop)
            // The lookup is its own request, which a Stop or the time limit can't break: check after it, even when it found nothing.
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
            if (photos == null && read.photoStop.limited) throw tooMany(photoHost(site))
            if (photos == null) throw if (read.photoStop.refused) refusedPhotos(site, e, signedIn) else e
            val text = photos.toString()
            cacheAnswer(context, read, text)
            return Answer(text, SignInUse(false, SignInSites.siteOf(read.url) ?: "", null, false), routeId = read.route.id)
        }
        // A video picked by its place is that video alone.
        if (!PhotoReader.mixes(read.url) || VideoHosts.photoPosition(read.url) != null) return answer
        val photos = PhotoReader.read(VideoHosts.postLink(read.url), read.photoStop)
        if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
        if (photos == null) {
            // The video-only answer was held back from the cache until the photos were looked for.
            if (!answer.signIn.used && !answer.keepsCookies) cacheAnswer(context, read, answer.json)
            return answer
        }
        val text = PhotoReader.mixInto(JSONObject(answer.json), photos).toString()
        if (!answer.signIn.used && !answer.keepsCookies) cacheAnswer(context, read, text)
        return Answer(text, answer.signIn, answer.keepsCookies, answer.cachedAt, read.route.id)
    }

    /**
     * What to say when yt-dlp found no video ([e]) and the site then refused the photo lookup: not "no photos", which
     * nobody knows. An account can help on Tumblr, so it is offered once; X refuses everyone, so only the browser is left.
     */
    internal fun refusedPhotos(site: String, e: VideoSitesException, signedIn: Boolean): VideoSitesException = when {
        site == "X" && e.code in setOf(NO_VIDEO, NOT_SUPPORTED, "SITE_NO_FORMAT") ->
            VideoSitesException(PHOTOS_REFUSED, "There's no video in this post. If it has photos, X doesn't let Maglev read them. Open it in Maglev's browser to see them.", "x.com")
        site == "Tumblr" && e.code in setOf(NO_VIDEO, NOT_SUPPORTED, FAILED, "SITE_NO_FORMAT") ->
            if (signedIn) VideoSitesException(BLOCKS_READER, BLOCKS_READER_MESSAGE)
            else VideoSitesException(MAY_NEED_LOGIN, MAY_NEED_LOGIN_MESSAGE, "tumblr.com")
        else -> e
    }

    /** True when [photosOr] adds photos to this link's video read, so it caches the answer itself. */
    private fun holdsForPhotos(url: String): Boolean =
        PhotoReader.mixes(url) && VideoHosts.photoPosition(url) == null

    /** One video read, without your account ([acct] null) or with it. */
    private fun videoOnce(context: Context, read: Read, acct: Account?): Answer = runRequest(
        context, read, acct,
        build = {
            it.addOption("--dump-single-json")
            if (VideoHosts.isPinterest(read.url)) {
                // One extra entry distinguishes a complete board from a truncated one.
                it.addOption("--playlist-end", (MAX_IMAGES + 1).toString())
            } else it.addOption("--no-playlist")
            // A photo post has no video: without this yt-dlp stops on "There is no video in this post" and its photos are lost.
            if (keepsPhotos(read.url)) it.addOption("--ignore-no-formats-error")
        },
        finish = { resp, a -> finishVideo(context, read, resp, a) },
        thin = { nothingAbove360p(JSONObject(it.json)) },
    )

    private fun finishVideo(context: Context, read: Read, resp: YoutubeDLResponse, acct: Account?): Answer {
        val id = readId(read)
        val host = if (read.memoryOnly) null else VideoHosts.hostOf(read.url)
        val parseBegan = ReadTiming.now()
        val raw = try {
            JSONObject(resp.out.trim())
        } catch (e: Exception) {
            throw VideoSitesException(FAILED, "Couldn't read this video. Try again.")
        }
        read.fallbackError?.let { if (!PlaylistSignIn.confirmPublic(read.url, null, raw)) throw it }
        ReadTiming.mark(id, host, "json", parseBegan, "bytes=${resp.out.length}")
        val use = useOf(context, read.url, acct, resp)
        if (VideoHosts.isPinterest(read.url) && boardTooLarge(raw)) {
            throw VideoSitesException(FAILED, "This board has more than $MAX_IMAGES items. Open a smaller board or a pin.")
        }
        // An Instagram link with `img_index` (a carousel item Maglev saved by its place) reads the video at that place.
        val position = if (keepsPhotos(read.url)) VideoHosts.photoPosition(read.url) else null
        // A queue entry asked for one video; if that one is gone on this read, saving the first video under its name is wrong.
        // Only a queue read is that strict: a link someone pasted with a place that holds a photo still opens the post's choices.
        if (read.queueId != null && requestedVideoMissing(raw, position)) throw VideoSitesException(FAILED, "Couldn't read this video. Try again.")
        val cookies = HashMap<String, String>()
        val trimBegan = ReadTiming.now()
        val trimmed = trim(raw, position, cookies)
        ReadTiming.mark(id, host, "trim", trimBegan)
        // A post with neither a video nor a photo: what yt-dlp would have said without --ignore-no-formats-error.
        if ((trimmed.optJSONArray("formats")?.length() ?: 0) == 0 && !trimmed.has("images") && keepsPhotos(read.url)) {
            throw VideoSitesException(NO_VIDEO, "Maglev couldn't find any photos or videos to save. Open the post in Maglev's browser.")
        }
        checkReadable(trimmed)?.let { throw it }
        // yt-dlp gives only the cover of a pin with several pictures. The answer's own page is asked, so a pin.it link works too.
        if (trimmed.has("images") && (trimmed.optJSONArray("formats")?.length() ?: 0) == 0 && raw.optString("extractor_key") == "Pinterest") {
            VideoHosts.pinId(trimmed.optString("webpage_url"))?.let { PhotoReader.pinPictures(it, read.photoStop) }?.let { trimmed.put("images", it) }
            if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
        }
        // Says the answer came from a read with your account, so nothing from it goes to a lyrics service. Only ever
        // set here, by Maglev: yt-dlp has no such key.
        if (acct != null) trimmed.put(READ_WITH_ACCOUNT, true)
        // Some sites (TikTok) only serve a link with the cookies its page set: the downloader gets them from here. Only a
        // read that is answered takes one of the kept reads, so failed reads never push out a good read's cookies.
        val keepsCookies = ReadCookies.noteRead(cookies, routeId = read.route.id)
        if (acct == null && !read.memoryOnly && !keepsCookies && !read.killing && !raw.has("entries") && VideoHosts.youTubeId(read.url) == null) {
            if (read.route.address == null) read.publishCaptions = captionLinks.stage(read.url, raw)
        }
        val text = trimmed.toString()
        // A tweet's answer is cached by photosOr once its photos are looked for: caching it now would hand a video-only answer to a second reader meanwhile.
        // An answer whose links need the read's cookies is never cached (see [Answer]).
        if (acct == null && !holdsForPhotos(read.url)) cacheAnswer(context, read, text, keepsCookies, raw)
        return Answer(text, use, keepsCookies, routeId = read.route.id)
    }

    /** `signIn` for an answer: unused, or used with the source and YouTube's stale flag (recorded here too). */
    private fun useOf(context: Context, url: String, acct: Account?, resp: YoutubeDLResponse): SignInUse {
        if (acct == null) return SignInUse(false, SignInSites.siteOf(url) ?: "", null, false)
        val site = acct.use.site
        val stale = site == SignInSites.YOUTUBE && rotated(SignInRedact.scrub(resp.err, acct.use.cookies))
        if (site == SignInSites.YOUTUBE) {
            try { noteStale(context, stale) } catch (_: Throwable) { }
        }
        // A read that worked with the browser's account says the login cookie is good again, so an earlier refusal (a rate limit can look like one) no longer holds "Not signed in yet".
        if (acct.use.source == SignInSource.BROWSER && SignInSites.loginCookieName(site) != null) {
            try { SignInStore.setLoginStale(context, site, false) } catch (_: Throwable) { }
        }
        return SignInUse(true, site, acct.use.source.wire, stale)
    }

    internal class CachedRead(val json: String, val at: Long) {
        companion object {
            fun from(entry: JSONObject, url: String, now: Long): CachedRead? {
                val at = entry.optLong("readAt")
                if (entry.optString("url") != url || at <= 0 || now - at !in 0 until FRESH_MS) return null
                val json = entry.optString("json")
                return if (json.isEmpty()) null else CachedRead(json, at)
            }
        }
    }

    /** A read with sign-in off can be private. Keep its short handoff cache separate and in memory only. */
    private val offAnswers = object : LinkedHashMap<String, CachedRead>(4, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CachedRead>?): Boolean = size > 4
    }

    // The bridge asks for the age synchronously on the same worker after read() returns. Keep only the time
    // so even a cache miss never looks up this URL in normal or signed-in history. Each read resets it.
    private val privateReadAt = ThreadLocal<Long>()

    /** Called under readsLock. A handoff keeps the original expiry, even across a second visit to Options. */
    private fun cachedAnswer(diskHit: CachedRead?, url: String, mode: String, route: VideoRoute): Answer? {
        val entry = if (mode == SIGN_IN_OFF) {
            val now = System.currentTimeMillis()
            offAnswers.entries.removeAll { now - it.value.at !in 0 until FRESH_MS }
            (offAnswers[route.key(url)] ?: return null).also { privateReadAt.set(it.at) }
        } else diskHit?.takeIf { System.currentTimeMillis() - it.at in 0 until FRESH_MS } ?: return null
        return Answer(entry.json, SignInUse(false, SignInSites.siteOf(url) ?: "", null, false), cachedAt = entry.at, routeId = route.id)
    }

    /**
     * Lets go of [holder]'s hold on its read. When no other holder waits, the read is killed: `destroyProcessById` is
     * called every [KILL_RETRY_MS] until the read's `execute` returns, because a call made before the process started
     * finds nothing to kill. False when [holder] holds no live read.
     */
    fun cancel(holder: String): Boolean {
        val read: Read
        synchronized(readsLock) {
            cardAccountRequests.remove(holder)
            if (sharedPlaylist?.holder == holder) {
                sharedPlaylist = null
                retireReservation(holder, reserved, cancelledEarly)
                readsLock.notifyAll()
                return true
            }
            if (completedPrivateAnswers.discard(holder)) return true
            val found = readsByHolder.remove(holder)
            readsLock.notifyAll()
            if (found == null) {
                // Reserved but not started yet: mark it, and the read refuses to start.
                return retireReservation(holder, reserved, cancelledEarly)
            }
            read = found
            read.holders -= holder
            read.explicitHolders.remove(holder)
            // A hold handed over before its read was claimed: the claim must refuse (see [handOver] and [resolve]).
            retireReservation(holder, reserved, cancelledEarly)
            if (read.holders.isNotEmpty() || read.finished) return true
            read.killing = true
            read.photoStop.stop()
            read.captionCall?.cancel()
            if (readsByKey[read.key] === read) readsByKey.remove(read.key)
        }
        Thread({
            while (read.done.count > 0) {
                try {
                    YoutubeDL.destroyProcessById(read.processId)
                } catch (t: Throwable) {
                    // The library isn't up yet: the read hasn't started, and the next round tries again.
                }
                try { read.done.await(KILL_RETRY_MS, java.util.concurrent.TimeUnit.MILLISECONDS) } catch (e: InterruptedException) { return@Thread }
            }
        }, "maglev-read-kill").start()
        return true
    }

    /**
     * An automatic retry can already be using cookies. Detach this holder instead of accepting that answer.
     * The card's Try again with my account is a fresh ON read. Mark just that hold before it moves.
     * This entry point is called by the native card and its job, never by a bridge-supplied holder.
     */
    private fun leaveAccountOut(holder: String, url: String) {
        synchronized(readsLock) {
            val clean = runCatching { validateUrl(url) }.getOrNull()
            val read = readsByHolder[holder]
            if (read?.url == clean && read != null && read.mode == SIGN_IN_OFF) return
            val request = cardAccountRequests[holder]
            if (read?.url == clean && read != null && read.memoryOnly && read.mode == SIGN_IN_ON && read.fresh &&
                request?.currentFor(clean) == true
            ) {
                read.cache.makePrivate()
                read.explicitHolders[holder] = request.generation
                return
            }
            if (read != null && read.holders.size == 1) read.accountOut = true
            cancel(holder)
        }
    }

    internal fun eligiblePrivateHandoff(mode: String, marked: Boolean, sameLink: Boolean): Boolean =
        sameLink && (mode == SIGN_IN_OFF || (mode == SIGN_IN_ON && marked))

    /** Under readsLock. A caller can consume an existing grant, never create one by naming a holder. */
    private fun checkPrivateHolder(holder: String, url: String) {
        val read = readsByHolder[holder] ?: return
        if (!eligiblePrivateHandoff(read.mode, read.explicitHolders[holder] == SignInFiles.readCacheGeneration(), read.url == url)) cancel(holder)
    }

    /** Finishes the job handoff only after it has been saved. */
    internal fun handoffToJob(from: String, to: String, url: String, held: Boolean) = synchronized(readsLock) {
        if (held) leaveAccountOut(from, url)
        handOverLocked(from, to)
    }

    /** Moves [from]'s hold on a read to [to] in one step, so the read never has no holder in between. */
    fun handOver(from: String, to: String): Boolean = synchronized(readsLock) { handOverLocked(from, to) }

    /** [handOver] under [readsLock]. */
    private fun handOverLocked(from: String, to: String): Boolean {
        // During startup there may be only a reservation. The destination starts its own read in that case.
        cardAccountRequests.remove(from)
        retireReservation(from, reserved, cancelledEarly)
        readsLock.notifyAll()
        val read = readsByHolder.remove(from) ?: return false
        read.holders -= from
        val explicit = read.explicitHolders.remove(from)
        // The answer may be ready before the job or Options claims it. It is still held in memory,
        // and no disk cache can answer for it until the last holder lets go.
        if (read.killing || (read.finished && read.answer == null && explicit == null)) return false
        if (explicit != null) read.explicitHolders[to] = explicit
        read.holders += to
        readsByHolder[to] = read
        return true
    }

    private val limitTimer = java.util.concurrent.Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "maglev-read-limit").apply { isDaemon = true } }

    /**
     * Kills [holder]'s read at the 3-minute limit ([VideoJobs.READ_LIMIT_MS]) counted from [since] (epoch ms; now when
     * missing or not in the past 3 minutes). A read taken over from the Quick card has already used part of it. A read
     * that has ended by then makes this a no-op, and the caller sees [CANCELLED] when the limit hits.
     */
    fun limitRead(holder: String, since: Long?) {
        val now = System.currentTimeMillis()
        val start = if (since != null && since in (now - VideoJobs.READ_LIMIT_MS)..now) since else now
        val wait = (start + VideoJobs.READ_LIMIT_MS - now).coerceAtLeast(0)
        synchronized(readsLock) { limitEnds[holder] = android.os.SystemClock.elapsedRealtime() + wait }
        limitTimer.schedule({
            synchronized(readsLock) { limitEnds.remove(holder) }
            cancel(holder)
        }, wait, java.util.concurrent.TimeUnit.MILLISECONDS)
    }

    /** True while [url] has a read running that isn't being killed. */
    fun isReading(url: String): Boolean = synchronized(readsLock) {
        val u = url.trim()
        readsByKey.values.any { it.url == u && !it.finished && !it.killing }
    }

    // endregion

    // region read cache

    private fun cacheDir(context: Context) = java.io.File(context.filesDir, "video-reads").also { it.mkdirs() }

    private fun digest(key: String): String {
        val d = java.security.MessageDigest.getInstance("SHA-256").digest(key.toByteArray(Charsets.UTF_8))
        return d.joinToString("") { "%02x".format(it) }.take(32) + ".json"
    }

    private fun cacheFile(context: Context, url: String, route: VideoRoute): java.io.File = java.io.File(cacheDir(context), digest(route.key(url)))

    /**
     * A read with your account is cached apart, in `signin/reads/`, keyed on what was actually used (`url`, the source):
     * `files/video-reads/` holds only reads without it, and never what an account's page showed.
     */
    private fun accountCacheFile(context: Context, url: String, source: SignInSource, route: VideoRoute): java.io.File =
        java.io.File(SignInFiles.readsDir(context), digest(route.key(url + "\u0000" + source.wire)))

    private val playerCache = PlayerCache()
    private fun playerCacheDir(context: Context) = java.io.File(context.cacheDir, "youtube-player")

    private val publicReads = VideoReadCache()
    private val accountReads = VideoReadCache()

    /** The cached read of [url] when it is less than [FRESH_MS] old, else null. Also sweeps entries over 30 minutes old. */
    fun cached(context: Context, url: String): String? = try {
        val route = routes.current()
        cachedEntry(context, url, route)?.json?.takeIf { routes.current() === route }
    } catch (_: java.io.IOException) {
        null
    }

    private fun cachedEntry(context: Context, url: String, route: VideoRoute): CachedRead? = try {
        val now = System.currentTimeMillis()
        publicReads.sweep(cacheDir(context), now)
        val f = cacheFile(context, url, route)
        if (f.isFile) CachedRead.from(JSONObject(f.readText()), url, now) else null
    } catch (t: Throwable) {
        null
    }

    /** The cached read of [url] made with your account from [source], when it is less than [FRESH_MS] old. */
    private fun cachedAccount(context: Context, url: String, source: SignInSource, site: String, route: VideoRoute): Answer? = try {
        val now = System.currentTimeMillis()
        accountReads.sweep(SignInFiles.readsDir(context), now)
        val f = accountCacheFile(context, url, source, route)
        if (!f.isFile) {
            null
        } else {
            val o = JSONObject(f.readText())
            CachedRead.from(o, url, now)?.let {
                Answer(it.json, SignInUse(true, o.optString("site").ifEmpty { site }, source.wire, false), cachedAt = it.at, routeId = route.id)
            }
        }
    } catch (t: Throwable) {
        null
    }

    /** Options needs the answer's original age. A private read supplies its timestamp without opening any disk cache. */
    fun readAt(context: Context, url: String): Long? {
        privateReadAt.get()?.let { privateReadAt.remove(); return it }
        fun at(f: java.io.File): Long? = try {
            if (!f.isFile) null else JSONObject(f.readText()).takeIf { it.optString("url") == url }?.optLong("readAt")?.takeIf { it > 0L }
        } catch (t: Throwable) {
            null
        }
        val files = try {
            val route = routes.current()
            listOf(cacheFile(context, url, route)) + SignInSource.values().map { accountCacheFile(context, url, it, route) }
        } catch (t: Throwable) {
            emptyList()
        }
        return files.mapNotNull { at(it) }.maxOrNull()
    }

    /**
     * Forgets every cached read, with your account or without. Called after a new yt-dlp is installed: answers from the old
     * one may hold links it read wrongly, and the new one should get its chance.
     */
    fun clearReadCache(context: Context) {
        synchronized(readsLock) {
            offAnswers.clear()
            completedPrivateAnswers.clear()
            sharedPlaylist = null
            playlistWindow = null
        }
        listAnswers.clear()
        recentCaptions.clear()
        captionLinks.clear()
        playerCache.clear(playerCacheDir(context))
        try {
            cacheDir(context).listFiles()?.forEach { it.delete() }
        } catch (t: Throwable) {
            // A stale entry only lives 10 minutes anyway.
        }
        SignInFiles.clearReadCache(context)
    }

    /** All plain answers, including photo and Spotlight fallbacks, follow the same storage rule. */
    private fun cacheAnswer(
        context: Context, read: Read, text: String, keepsCookies: Boolean = false, raw: JSONObject? = null,
    ) {
        if (read.killing || read.accountOut) return
        if (read.memoryOnly && read.mode != SIGN_IN_OFF) return
        if (read.mode == SIGN_IN_OFF) {
            synchronized(readsLock) {
                if (keepsCookies) offAnswers.remove(read.route.key(read.url))
                else offAnswers[read.route.key(read.url)] = CachedRead(text, System.currentTimeMillis())
            }
        } else {
            val at = ReadTiming.now()
            val tracks = if (raw == null || keepsCookies || raw.has("entries")) emptyMap()
                else VideoHosts.youTubeId(read.url)?.let { RecentCaptions.tracksOf(raw, it) }.orEmpty()
            read.cache.stage {
                if (!keepsCookies) store(context, read.url, text, read.route)
                if (read.route.address == null && tracks.isNotEmpty()) recentCaptions.keep(read.url, at, tracks)
            }
        }
    }

    private fun store(context: Context, url: String, json: String, route: VideoRoute) {
        try {
            publicReads.write(cacheFile(context, url, route), JSONObject().put("url", url).put("readAt", System.currentTimeMillis()).put("json", json).toString())
        } catch (t: Throwable) {
            // A cache miss only costs a second read.
        }
    }

    private fun storeAccount(context: Context, url: String, source: SignInSource, site: String, json: String, route: VideoRoute) {
        try {
            accountReads.write(
                accountCacheFile(context, url, source, route),
                JSONObject().put("url", url).put("readAt", System.currentTimeMillis()).put("site", site).put("json", json).toString(),
            )
        } catch (t: Throwable) {
            // A cache miss only costs a second read.
        }
    }

    // endregion

    // region errors

    /** A few names hold a dot or a space (`vm.tiktok`, `Bilibili category extractor`). */
    private val EXTRACTOR_TAG = Regex("""\[([A-Za-z0-9:._ -]+)]""")

    /** The lines of [text] that start with [prefix] (yt-dlp's `ERROR:` and `WARNING:` lines), trimmed at the start. */
    private fun linesOf(text: String?, prefix: String): List<String> =
        (text ?: "").lines().map { it.trimStart() }.filter { it.startsWith(prefix) }

    /** The site of the extractor named in the first of [lines] that has a known one, else null (the link decides). */
    private fun extractorSite(lines: List<String>): String? {
        for (line in lines) {
            val tag = EXTRACTOR_TAG.find(line.removePrefix("ERROR:"))?.groupValues?.get(1)
            SignInSites.siteForExtractor(tag)?.let { return it }
        }
        return null
    }

    /**
     * Maps yt-dlp's error text to an app error code (spec: How Kotlin tells them apart). The text is scrubbed of the
     * cookies [use] sent first, then only its `ERROR:` lines are read (the whole text when it has none, a crash with no
     * yt-dlp line); its `WARNING:` lines only say whether YouTube rotated the account cookies. [use] is null for a read
     * without your account; [linkSite] is the link's site, the answer for a sign-in error whose extractor isn't known, and
     * [link] the link itself, which tells its own refusal from that of a page it leads to. [mediaSite] is true when the link
     * is on Maglev's list of media sites.
     *
     * Unavailable is checked before the bare login words ("private video" is not a sign-in), but after yt-dlp's own
     * `--cookies` hint, so a private video offers your sign-in.
     */
    fun classify(message: String?, use: AccountUse? = null, linkSite: String? = null, link: String? = null, mediaSite: Boolean = false): VideoSitesException {
        val text = if (use != null) SignInRedact.scrub(message, use.cookies) else (message ?: "")
        val errorLines = linesOf(text, "ERROR:")
        val errors = if (errorLines.isEmpty()) listOf(text) else errorLines
        val m = errors.joinToString("\n").lowercase()
        val stale = use != null && use.site == SignInSites.YOUTUBE && rotated(text)
        fun failed(code: String, msg: String) = VideoSitesException(code, msg, use?.site, null, stale)
        // A post site's reader hands an outside link on: what that page answers is not the post site refusing.
        val errorSite = extractorSite(errors) ?: linkSite?.takeIf { it !in POSTS_THAT_LINK_OUT || answeredItself(errors, it, link) }
        fun signIn(hint: (String) -> Boolean): VideoSitesException {
            val asking = errors.firstOrNull { hint(it.lowercase()) } ?: errors.first()
            val site = extractorSite(listOf(asking)) ?: extractorSite(errors) ?: linkSite
            if (use == null) {
                return VideoSitesException(
                    NEEDS_LOGIN, "This site only shows the video to signed-in people. Open it in Maglev's browser, sign in and play it.",
                    site,
                )
            }
            val aboutAccount = ACCOUNT_HINTS.any { m.contains(it) }
            val blocked = site == SignInSites.YOUTUBE && SignInCookies.hasYoutubeAuth(use.cookies) && !stale && !aboutAccount
            return if (blocked) {
                VideoSitesException(BLOCKED_WITH_SIGN_IN, "YouTube blocked this video even with your account.", site, null, stale)
            } else {
                VideoSitesException(SIGN_IN_REFUSED, "The site didn't accept your account for this video.", site, null, stale)
            }
        }
        return when {
            m.contains("unsupported url") ->
                failed(NOT_SUPPORTED, "No media Maglev can save here. Open it in Maglev's browser to look there.")
            NO_VIDEO_HINTS.any { m.contains(it) } -> failed(NO_VIDEO, "There's no media Maglev can save here. Open it in Maglev's browser to see it.")
            DRM_HINTS.any { m.contains(it) } -> failed(PROTECTED, "The site locks this video, so Maglev can't save it.")
            m.contains("rate-limited by youtube") ->
                VideoSitesException(RATE_LIMITED, "YouTube is limiting this connection or account for up to an hour.", SignInSites.YOUTUBE, null, stale)
            // The site is limiting this phone or account, which signing in doesn't change. Any page can answer "too many
            // requests", so one that is neither on the list nor named by the reader stays a failed read, with Try again.
            TOO_MANY in m && errorSite != null && (mediaSite || readerNames(errors, errorSite)) -> tooMany(errorSite, stale)
            m.contains("--cookies") -> signIn { it.contains("--cookies") }
            UNAVAILABLE_HINTS.any { m.contains(it) } -> failed(VIDEO_UNAVAILABLE, "It may be private, removed or blocked where you are.")
            UPCOMING_HINTS.any { m.contains(it) } -> failed(UPCOMING, "Try again once it's out.")
            BLOCKS_READER_HINTS.any { m.contains(it) } -> failed(BLOCKS_READER, BLOCKS_READER_MESSAGE)
            // Reddit read with its cookies and still turned away: signing in again won't help.
            m.contains("unable to access the reddit api") -> failed(BLOCKS_READER, BLOCKS_READER_MESSAGE)
            LOGIN_HINTS.any { m.contains(it) } -> signIn { line -> LOGIN_HINTS.any { line.contains(it) } }
            mayNeedAccount(m, errorSite) -> when {
                use == null -> VideoSitesException(MAY_NEED_LOGIN, MAY_NEED_LOGIN_MESSAGE, errorSite)
                // Your account was there, so "not found" is the pin itself, and the account keeps its record.
                errorSite == "pinterest.com" && PIN_GONE.containsMatchIn(m) -> failed(VIDEO_UNAVAILABLE, "It may be private, removed or blocked where you are.")
                // The post is closed to this account. Another account, or the same one later, may open it.
                else -> VideoSitesException(SIGN_IN_REFUSED, "The site didn't accept your account for this post.", errorSite, null, stale)
            }
            else -> failed(FAILED, "Couldn't read this video. Try again.")
        }
    }

    /** Words that say the account itself can't watch this video (a members-only or private one), not that YouTube blocked it. */
    private val ACCOUNT_HINTS = listOf("members-only", "join this channel", "private video", "granted access")

    /**
     * What yt-dlp says when the page is real but holds no video, for example a text or picture post on X
     * ("No video could be found in this tweet", "There's no video in this tweet") or "No video formats found".
     */
    private val NO_VIDEO_HINTS = listOf(
        "no video could be found", "no video in this", "failed to find video data", "no video formats found", "no media found", "there is no video",
        // X on a photo picked by its place ("Media #1 is not a video"), Imgur and Flickr on a photo.
        "is not a video",
    )

    /**
     * What yt-dlp says when a site keeps its reader out with a check page: "The extractor is attempting impersonation, but
     * no impersonate target is available", "Got client challenge webpage response", or a Cloudflare "anti-bot challenge;
     * try again with --extractor-args generic:impersonate". Whole phrases only: a page name such as "the-impersonators"
     * sits in the same `ERROR:` line. Read after the unavailable words, so a removed video stays removed.
     */
    private val BLOCKS_READER_HINTS = listOf("attempting impersonation", "impersonate target", "client challenge webpage", "anti-bot challenge")

    private val DRM_HINTS = listOf("drm protected", "widevine", "is drm", "drm-protected")

    private val UNAVAILABLE_HINTS = listOf(
        "video unavailable", "has been removed", "private video", "not available in your country", "video is private",
        "this video is unavailable", "no longer available", "been terminated", "geo restrict",
        // Not the bare "is not available": yt-dlp also says "Requested format is not available", which isn't this.
        "video is not available", "is not available in your", "this video is not available",
    )

    private val UPCOMING_HINTS = listOf("premieres in", "this live event will begin", "is upcoming")

    /** The bare word "cookies" is not here: a `WARNING:` that mentions them says nothing about this read's error. */
    private val LOGIN_HINTS = listOf(
        "login", "log in", "sign in", "members-only", "join this channel", "confirm your age", "age-restricted",
        // Tumblr's posts that only its signed-in people see.
        "dashboard-only post",
    )

    private const val MAY_NEED_LOGIN_MESSAGE = "This site didn't show this post. It may need an account, or it was removed."

    /** The post sites that answer with a bare refusal, and the refusals that can mean "sign in". Pinterest says "not found" for a pin it hides from signed-out people. */
    private val REFUSED = Regex("http error (?:401|403)\\b")
    private val PIN_HIDDEN = Regex("http error (?:401|403|404)\\b|'nonetype' object")

    private const val TOO_MANY = "http error 429"
    private val PIN_GONE = Regex("http error 404\\b|'nonetype' object")
    private val POSTS_THAT_LINK_OUT = setOf("pinterest.com", "reddit.com", "tumblr.com", "x.com")

    /** The reader named first in [errors], lower case and without its part after `:`, or null when no line names one. */
    private fun tagOf(errors: List<String>): String? =
        errors.firstNotNullOfOrNull { EXTRACTOR_TAG.find(it.removePrefix("ERROR:"))?.groupValues?.get(1) }?.substringBefore(':')?.lowercase()

    /**
     * Whether [errors] is the answer of post site [site] and not of a page its post links to, when no known reader is named.
     * A line that names no reader is a crash, mostly in the post site's own (one in an outside player's reader looks the same). The plain reader (`generic`) opens links the site's own
     * reader doesn't know, such as pin.it, redd.it and Reddit's `/s/` share links, and an outside page too: its line then
     * holds the end of the address it was given, which is [link]'s own only for the first.
     */
    private fun answeredItself(errors: List<String>, site: String, link: String?): Boolean {
        val tag = tagOf(errors) ?: return true
        if (tag != "generic") return SignInSites.readsSite(tag, site)
        val id = plainReaderId(link ?: return false)
        return errors.any { it.startsWith("ERROR: [generic] $id: ") }
    }

    /** Whether a line of [errors] comes from a reader for [site] itself: a known one, or one that carries the site's name. */
    private fun readerNames(errors: List<String>, site: String): Boolean {
        if (extractorSite(errors) != null) return true
        val tag = tagOf(errors) ?: return false
        val name = site.substringBefore('.')
        return SignInSites.readsSite(tag, site) || (name.length > 2 && tag.startsWith(name))
    }

    /** What yt-dlp's plain reader calls [url]: its last part, decoded, without a file ending (`_generic_id`). */
    private fun plainReaderId(url: String): String {
        val last = url.trim().trimEnd('/').substringAfterLast('/')
        val dot = last.lastIndexOf('.')
        val name = if (last.take(maxOf(dot, 0)).any { it != '.' }) last.take(dot) else last
        return try { java.net.URLDecoder.decode(name.replace("+", "%2B"), "UTF-8") } catch (_: IllegalArgumentException) { name }
    }

    /** [RATE_LIMITED] for [site], in yt-dlp's read or a photo lookup. A list stops on it rather than asking for every entry. */
    private fun tooMany(site: String, stale: Boolean = false) = VideoSitesException(
        RATE_LIMITED,
        if (site == SignInSites.YOUTUBE) "YouTube is limiting your account or connection for up to an hour. Try again later."
        else "$site is limiting your account or connection for now. Try again later.",
        site, null, stale,
    )

    /** The site a photo lookup asked, by the name [PhotoReader.siteOf] gives it. */
    private fun photoHost(name: String) = if (name == "Bluesky") "bsky.app" else "${name.lowercase()}.com"

    private fun mayNeedAccount(m: String, site: String?): Boolean = when (site) {
        "pinterest.com" -> PIN_HIDDEN.containsMatchIn(m)
        "reddit.com", "tumblr.com" -> REFUSED.containsMatchIn(m)
        else -> false
    }

    /**
     * A read that answered but holds nothing Maglev can save: a live or upcoming stream, a video locked on every format,
     * or one sent only in small pieces (HLS or DASH) that the stream path can't save. Null when it has a plain file or a
     * stream it can save, or no formats at all (the
     * screen then says what it says for no video). Pure: works on the trimmed JSON.
     */
    fun checkReadable(trimmed: JSONObject): VideoSitesException? {
        val liveStatus = trimmed.optString("live_status", "")
        if (liveStatus == "is_upcoming") return VideoSitesException(UPCOMING, "Try again once it's out.")
        if (trimmed.optBoolean("is_live", false) || liveStatus == "is_live") {
            return VideoSitesException(LIVE, "Maglev can save it once the stream has ended.")
        }
        val formats = trimmed.optJSONArray("formats") ?: return null
        if (formats.length() == 0) return null
        var plain = 0
        var pieces = 0
        var locked = 0
        var savable = 0
        for (i in 0 until formats.length()) {
            val f = formats.optJSONObject(i) ?: continue
            if (f.optBoolean("has_drm", false)) { locked++; continue }
            val p = f.optString("protocol", "")
            if (p == "https" || p == "http") plain++
            else if (p.startsWith("m3u8") || p == "http_dash_segments") {
                pieces++
                if (VideoSiteInfo.streamSavable(f)) savable++
            }
        }
        if (locked == formats.length()) return VideoSitesException(PROTECTED, "The site locks this video, so Maglev can't save it.")
        // Pieces Maglev can save through the stream path are a readable page (SoundCloud); only the rest is stream-only.
        if (plain == 0 && pieces > 0 && savable == 0) {
            return VideoSitesException(
                STREAM_ONLY,
                "This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Found.",
            )
        }
        return null
    }

    // endregion

    // region trim

    private val TOP_KEYS = listOf(
        "id", "title", "uploader", "thumbnail", "duration", "extractor_key", "webpage_url", "is_live", "live_status", "_type",
        "playlist_count",
        // A song's own tags for an M4A, MP3 or Opus save (JioSaavn and music sites list them).
        "album", "artist", "artists", "track_number",
        // The song's name (a music signal for lyrics) and whether the video is public (lyrics are never looked up
        // elsewhere for one that is not).
        "track", "availability",
        // The video's own language: a subtitle track in it is tried as the song's lyrics.
        "language",
        // Written into a saved video: the day it came out. The description and chapters are trimmed in [trim].
        "upload_date",
    )
    /** The key [finishVideo] adds to an answer read with your account. As `READ_WITH_ACCOUNT` in utils/videoSites.ts. */
    const val READ_WITH_ACCOUNT = "maglev_read_with_account"

    /** The description kept for a saved video's tag: the file keeps 255 bytes, so a page of text is never carried. */
    private const val DESCRIPTION_CHARS = 1000

    /** `chpl`, the chapter list a saved video carries, holds at most 255. */
    private const val MAX_CHAPTERS = 255
    private val FORMAT_KEYS = listOf(
        "format_id", "url", "ext", "vcodec", "acodec", "height", "width", "filesize", "filesize_approx",
        "tbr", "abr", "audio_channels", "protocol", "http_headers", "language", "language_preference", "format_note",
        "has_drm", "dynamic_range", "manifest_url",
    )

    /**
     * What one item of yt-dlp's answer can be saved from: its `formats`, or a list of one when the site gave a single
     * address. yt-dlp then lists no `formats` and the file's own fields (address, extension, protocol, codecs, headers,
     * cookies, lock) stand on the item itself. With a `formats` list the item's own address only repeats the format
     * yt-dlp would have picked. An item of type `url` or `url_transparent` names another page, not a file, and a list
     * holds items: neither has an address of its own.
     */
    private fun formatsOf(item: JSONObject?): JSONArray? {
        if (item == null) return null
        if (item.has("formats")) return item.optJSONArray("formats")
        val type = if (item.isNull("_type")) "" else item.optString("_type", "")
        if ((type.isNotEmpty() && type != "video") || item.has("entries")) return null
        val url = if (item.isNull("url")) "" else item.optString("url", "")
        return if (url.isBlank()) null else JSONArray().put(item)
    }

    private fun hasFormats(item: JSONObject?): Boolean = (formatsOf(item)?.length() ?: 0) > 0

    /** Reject a vanished slot or a photo slot that would make [trim] substitute another video. */
    fun requestedVideoMissing(raw: JSONObject, position: Int?): Boolean {
        if (position == null) return false
        if (raw.has("formats") || formatsOf(raw) != null) return position != 1
        val entries = raw.optJSONArray("entries") ?: return true
        fun hasVideo(i: Int) = hasFormats(entries.optJSONObject(i))
        if (position !in 1..entries.length()) return true
        if (hasVideo(position - 1)) return false
        return (0 until entries.length()).any { hasVideo(it) }
    }

    /**
     * The title of a post that has photos and no video. When a page has no title, the reader makes one up as
     * "Pinterest video #123" or "Video by name"; for photos that would name the saved file after a video, so the word
     * becomes "photo".
     */
    internal fun photoTitle(title: String): String =
        title.replace(Regex("^(.+) video (#\\S+)$"), "$1 photo $2").replace(Regex("^Video by "), "Photo by ")

    /** A selected public video cannot vouch for the rest of an Instagram album. */
    private fun publicAlbum(raw: JSONObject, entries: JSONArray?): Boolean {
        fun allowsOriginal(item: JSONObject): Boolean =
            item.isNull("availability") || (item.opt("availability") as? String)?.trim().equals("public", ignoreCase = true)
        if (!allowsOriginal(raw)) return false
        if (entries == null) return true
        for (i in 0 until entries.length()) {
            val entry = entries.optJSONObject(i) ?: return false
            if (!allowsOriginal(entry)) return false
        }
        return true
    }

    /**
     * Keeps only what the app needs: title, thumbnail, duration, site, live state, the formats' addresses, codecs,
     * sizes and headers, and the subtitle languages (`{language: [ext]}`, no links in the saved answer).
     * A page with several videos gives its first one and says how many in `playlist_count`;
     * with [position] (1-based) it gives the video at that place when there is one there. A single plain address becomes a
     * list of one ([formatsOf]). yt-dlp's per-format `cookies`
     * never go into the answer; with [cookies] each kept format's field is put there by its link, for [ReadCookies].
     */
    fun trim(raw: JSONObject, position: Int? = null, cookies: MutableMap<String, String>? = null): JSONObject {
        val entries = raw.optJSONArray("entries")
        val picked = if (!raw.has("formats") && entries != null) {
            var found: JSONObject? = position?.let { entries.optJSONObject(it - 1) }
                ?.takeIf { hasFormats(it) }
            for (i in 0 until entries.length()) {
                if (found != null) break
                val entry = entries.optJSONObject(i) ?: continue
                if (hasFormats(entry)) {
                    found = entry
                    break
                }
            }
            found ?: entries.optJSONObject(0)
        } else {
            null
        }
        val src = picked ?: raw
        val out = JSONObject()
        for (k in TOP_KEYS) {
            if (src.has(k) && !src.isNull(k)) out.put(k, src.get(k))
        }
        src.optString("description", "").takeIf { it.isNotBlank() && !src.isNull("description") }?.let { out.put("description", takeCodePoints(it, DESCRIPTION_CHARS)) }
        src.optJSONArray("chapters")?.let { list ->
            val kept = JSONArray()
            for (i in 0 until minOf(list.length(), MAX_CHAPTERS)) {
                val c = list.optJSONObject(i) ?: continue
                // A JSON number only: put() throws on NaN, and a read must never fail over a chapter.
                val start = c.optDouble("start_time", Double.NaN)
                if (start.isNaN() || start.isInfinite() || start < 0) continue
                kept.put(JSONObject().put("start_time", start).put("title", if (c.isNull("title")) "" else c.optString("title", "")))
            }
            if (kept.length() > 0) out.put("chapters", kept)
        }
        val images = imagesOf(raw, if (picked != null) entries else null)
        if (images == null && picked != null && entries != null) out.put("playlist_count", entries.length())
        if (images != null) {
            out.put("images", images)
            // A carousel entry may not repeat the post's extractor, which determines the preview rules.
            val instagram = raw.optString("extractor_key").startsWith("Instagram", ignoreCase = true)
            if (instagram) {
                out.put("extractor_key", raw.getString("extractor_key"))
                if (publicAlbum(raw, entries)) out.put("maglev_public_album", true)
            }
            if (raw.optString("extractor_key").startsWith("Pinterest") && !raw.isNull("title")) out.put("title", raw.getString("title"))
            // A post of photos and videos: where each video is, so "All" can save every item in its place.
            if (picked != null && entries != null) {
                val videos = JSONArray()
                for (i in 0 until entries.length()) {
                    val entry = entries.optJSONObject(i) ?: continue
                    val savable = hasFormats(entry)
                    val d = entry.optDouble("duration", 0.0)
                    // imagesOf rejects a video's cover even when the site omitted its formats.
                    if (!savable && !(d > 0)) continue
                    val v = JSONObject().put("position", i + 1)
                    if (!savable) v.put("unavailable", true)
                    if (!entry.isNull("id")) v.put("media_id", entry.optString("id"))
                    val thumb = if (instagram) suppliedThumbnail(entry, VideoSiteInfo::isInstagramPreview)
                        else (entry.opt("thumbnail") as? String)?.takeIf { it.startsWith("https://", ignoreCase = true) }
                    if (thumb != null) v.put("thumbnail", thumb)
                    if (d > 0) v.put("duration", d)
                    videos.put(v)
                }
                out.put("playlist_count", videos.length())
                if (videos.length() > 0) out.put("video_items", videos)
            }
            // A post of photos only: the post is the title, and it is one page, not a playlist to pick from.
            if (!hasFormats(src)) {
                if (raw.has("title") && !raw.isNull("title")) out.put("title", photoTitle(raw.optString("title", "")))
                if (out.optString("_type") == "playlist") out.remove("_type")
            }
        }
        val formats = JSONArray()
        val list = formatsOf(src)
        if (list != null) {
            for (i in 0 until list.length()) {
                val f = list.optJSONObject(i) ?: continue
                val keep = JSONObject()
                for (k in FORMAT_KEYS) {
                    if (f.has(k) && !f.isNull(k)) keep.put(k, f.get(k))
                }
                dropSecretHeaders(keep.optJSONObject("http_headers"))
                if (cookies != null) {
                    val link = if (f.isNull("url")) "" else f.optString("url", "")
                    val field = if (f.isNull("cookies")) "" else f.optString("cookies", "")
                    if (link.isNotEmpty() && field.isNotBlank()) cookies[link] = field
                    // A DASH row is saved from its playlist, on the same site as its pieces.
                    val manifest = if (f.isNull("manifest_url")) "" else f.optString("manifest_url", "")
                    if (manifest.isNotEmpty() && field.isNotBlank()) cookies.putIfAbsent(manifest, field)
                }
                formats.put(keep)
            }
        }
        out.put("formats", formats)
        trimSubtitles(src.optJSONObject("subtitles"))?.let { out.put("subtitles", it) }
        trimSubtitles(src.optJSONObject("automatic_captions"))?.let { out.put("automatic_captions", it) }
        return out
    }

    private const val MAX_IMAGES = 500
    private const val MAX_IMAGE_SIZES = 12

    /** One queue must fit the entire board. Do not offer a partial Select all. */
    internal fun boardTooLarge(raw: JSONObject): Boolean =
        (raw.optJSONArray("entries")?.length() ?: 0) > MAX_IMAGES || raw.optInt("playlist_count", 0) > MAX_IMAGES

    /**
     * The photos of an Instagram post, each with its place in the post (1-based) and its picture links with their
     * sizes (`{position, candidates: [{url, width, height}]}`); the info builders pick the largest. A photo is an item
     * with no formats and some pictures: the single post itself, or each such item of a carousel ([entries]). Only
     * https links are kept. Null when there are none, and for every other site (a video there with no formats is not
     * a photo of its own thumbnail).
     */
    internal fun imagesOf(raw: JSONObject, entries: JSONArray?): JSONArray? {
        val key = raw.optString("extractor_key", "")
        if (!key.startsWith("Instagram", ignoreCase = true) && !key.startsWith("Pinterest", ignoreCase = true)) return null
        val out = JSONArray()
        fun add(item: JSONObject, position: Int) {
            if (out.length() >= MAX_IMAGES) return
            if (hasFormats(item)) return
            // A video whose formats didn't come (a refused or partial read) still has a length: its cover is not a photo.
            if (item.optDouble("duration", 0.0) > 0) return
            val list = item.optJSONArray("thumbnails") ?: return
            val sizes = ArrayList<JSONObject>()
            for (i in 0 until list.length()) {
                val t = list.optJSONObject(i) ?: continue
                val u = if (t.isNull("url")) "" else t.optString("url", "").trim()
                if (!u.startsWith("https://", ignoreCase = true)) continue
                val c = JSONObject().put("url", u)
                val w = t.optInt("width", 0)
                val h = t.optInt("height", 0)
                if (w > 0) c.put("width", w)
                if (h > 0) c.put("height", h)
                sizes += c
            }
            if (sizes.isEmpty()) return
            // yt-dlp sorts by preference, width, height, id and URL. A tie needn't mean better quality.
            val image = JSONObject().put("position", position)
            val candidates = if (sizes.size > MAX_IMAGE_SIZES && key.startsWith("Instagram", ignoreCase = true)) {
                VideoSiteInfo.instagramCandidates(sizes, MAX_IMAGE_SIZES)
            } else sizes.takeLast(MAX_IMAGE_SIZES)
            image.put("candidates", JSONArray(candidates))
            val id = if (item.isNull("id")) "" else item.optString("id").trim()
            val provider = if (key.startsWith("Pinterest", ignoreCase = true)) "Pinterest" else "Instagram"
            if (id.isNotEmpty()) image.put("media_id", "$provider:$id")
            out.put(image)
        }
        if (entries != null) {
            for (i in 0 until entries.length()) entries.optJSONObject(i)?.let { add(it, i + 1) }
        } else {
            add(raw, 1)
        }
        return if (out.length() > 0) out else null
    }

    /**
     * An older yt-dlp puts the account's `Cookie` (and sometimes `Authorization`) in each format's `http_headers`. Those
     * would travel to the screen and into a saved add, so they are removed here, case-insensitively; the download adds the
     * account's cookies itself.
     */
    private fun dropSecretHeaders(headers: JSONObject?) {
        if (headers == null) return
        for (k in headers.keys().asSequence().toList()) {
            if (k.equals("Cookie", ignoreCase = true) || k.equals("Authorization", ignoreCase = true)) headers.remove(k)
        }
    }

    private val SUBTITLE_LANG = Regex("[A-Za-z0-9_-]{1,20}")

    /** `{language: [{ext, url, …}]}` → `{language: [ext]}`; live chat and other non-text tracks are left out. */
    private fun trimSubtitles(subs: JSONObject?): JSONObject? {
        if (subs == null) return null
        val out = JSONObject()
        val keys = subs.keys()
        while (keys.hasNext()) {
            val lang = keys.next()
            // A language becomes part of the saved file's name, so only plain code characters pass (never `/` or `..`).
            if (lang == "live_chat" || !SUBTITLE_LANG.matches(lang)) continue
            val tracks = subs.optJSONArray(lang) ?: continue
            val exts = JSONArray()
            val seen = HashSet<String>()
            for (i in 0 until tracks.length()) {
                val ext = tracks.optJSONObject(i)?.optString("ext", "") ?: ""
                if (ext in SUBTITLE_EXTS && seen.add(ext)) exts.put(ext)
            }
            if (exts.length() > 0) out.put(lang, exts)
        }
        return if (out.length() > 0) out else null
    }

    private val SUBTITLE_EXTS = setOf("vtt", "srt", "ttml", "dfxp", "srv1", "srv2", "srv3", "json3")

    // endregion

    // region playlists

    private data class SharedPlaylist(val holder: String, val url: String, val answer: Answer, val at: Long)

    // Only one public playlist window is retained, never the raw extractor response.
    private class PlaylistWindow(val key: String, val at: Long, val pages: Map<Int, Answer>)
    private var playlistWindow: PlaylistWindow? = null

    internal fun playlistPages(raw: JSONObject, start: Int, count: Int): Map<Int, JSONObject> {
        val pages = linkedMapOf<Int, JSONObject>()
        var cursor = start
        // The read asked for one entry more than its pages hold. When all of them came, the list may go on, however
        // many of them a page had to leave out.
        val full = (raw.optJSONArray("entries")?.length() ?: 0) > PLAYLIST_PAGE * count
        repeat(count) {
            val page = trimPlaylist(raw, cursor, cursor - start)
            if (full) page.put("truncated", true)
            pages[cursor] = page
            val next = page.getInt("next")
            if (!page.getBoolean("truncated") || next <= cursor) return pages
            cursor = next
        }
        return pages
    }

    // Quick Share can hand its first anonymous page directly to its picker.
    private var sharedPlaylist: SharedPlaylist? = null

    internal fun playlistHandoffRemaining(readAt: Long): Long =
        (PLAYLIST_HANDOFF_MS - (android.os.SystemClock.elapsedRealtime() - readAt)).coerceIn(0L, PLAYLIST_HANDOFF_MS)

    internal fun holdPlaylistPage(url: String, answer: Answer, readAt: Long): String? {
        if (answer.signIn.used || answer.keepsCookies) return null
        val remaining = playlistHandoffRemaining(readAt)
        if (remaining == 0L) return null
        val holder = "playlist-share-" + java.util.UUID.randomUUID().toString()
        synchronized(readsLock) {
            sharedPlaylist = SharedPlaylist(holder, url.trim(), answer, readAt)
        }
        limitTimer.schedule({
            synchronized(readsLock) {
                if (sharedPlaylist?.holder == holder) sharedPlaylist = null
            }
        }, remaining, java.util.concurrent.TimeUnit.MILLISECONDS)
        return holder
    }

    private const val PLAYLIST_HANDOFF_MS = 60_000L
    private val PLAYLIST_KEYS = listOf("id", "title", "extractor_key", "webpage_url", "playlist_count")
    const val PLAYLIST_PAGE = 100

    /** [readPlaylist]'s answer as the JSON text only. */
    fun resolvePlaylist(
        context: Context, url: String, start: Int = 1, holder: String = newHolder(), signIn: String? = null, queueId: String? = null,
    ): String = readPlaylist(context, url, start, holder, signIn, queueId).json

    /**
     * Lists a playlist's entries flat (no format read per video), [PLAYLIST_PAGE] at a time from [start] (1-based).
     * One more entry than a page is asked for, so `truncated` can say whether there are more. [signIn] works as for [read]:
     * a private playlist asks for your account (`on`, or `auto` for a listed site).
     */
    fun readPlaylist(
        context: Context, url: String, start: Int = 1, holder: String = newHolder(), signIn: String? = null, queueId: String? = null,
    ): Answer {
        val held = queueId == null && runCatching { LinkSignIn.heldBack(context) }.getOrDefault(true)
        val privateRead = held || holder.startsWith("playlist-private-")
        // Snapshot privacy before validation. The picker also needs it on failed pages
        // so that retries and browser actions keep the same privacy settings.
        return try {
            resolvePlaylistPage(context, url, start, holder, signIn, queueId, privateRead)
        } catch (e: Exception) {
            if (!privateRead) throw e
            val failure = when (e) {
                is VideoSitesException -> e
                is SignInException -> fromSignIn(e)
                else -> VideoSitesException(FAILED, "Couldn't read this video. Try again.")
            }
            throw VideoSitesException(failure.code, failure.message ?: failure.code, failure.site,
                failure.source, failure.stale, privateRead = true)
        }
    }

    private fun resolvePlaylistPage(
        context: Context, url: String, start: Int, holder: String, signIn: String?, queueId: String?, privateRead: Boolean,
    ): Answer {
        val clean = validateFor(holder, url)
        val first = start.coerceAtLeast(1)
        val requestedMode = modeOf(signIn)
        val ticket = first == 1 && queueId == null && holder.startsWith("playlist-share-")
        val mode = if (privateRead && requestedMode == SIGN_IN_AUTO) SIGN_IN_OFF else requestedMode
        val share = ticket && !privateRead && mode == SIGN_IN_AUTO &&
            SignInSites.siteOf(clean)?.let { !SignInGrants.allows(context, it, Need.PlaylistFirst) } != false
        val read = Read(routeFor(holder), clean, "maglev-read-${readSeq.incrementAndGet()}", "", mode, queueId, fresh = true)
        if (privateRead) read.cache.makePrivate()
        val generation = SignInFiles.readCacheGeneration()
        val publicPage = first > 1 && !privateRead && queueId == null && mode == SIGN_IN_AUTO &&
            SignInSites.siteOf(clean) == SignInSites.YOUTUBE
        val key = digest(read.route.key(clean)) + ":" + generation
        synchronized(readsLock) {
            claimLocked(holder)
            if (first == 1 && !privateRead) playlistWindow = null
            val cached = sharedPlaylist
            if (ticket && cached?.holder == holder) {
                sharedPlaylist = null
                if (share && cached.url == clean && cached.answer.routeId == read.route.id &&
                    android.os.SystemClock.elapsedRealtime() - cached.at in 0 until PLAYLIST_HANDOFF_MS
                ) {
                    requireCurrent(read.route)
                    return cached.answer
                }
            }
            read.holders += holder
            readsByHolder[holder] = read
        }
        try {
            ensureReadReady(context) { read.killing }
            val once = { acct: Account? ->
                val count = if (publicPage && acct == null && !read.memoryOnly) (1 + first / PLAYLIST_PAGE).coerceAtMost(4) else 1
                runRequest(
                    context, read, acct,
                    flatPlaylist = true,
                    build = {
                        it.addOption("--dump-single-json")
                        it.addOption("--flat-playlist")
                        it.addOption("--yes-playlist")
                        it.addOption("--playlist-items", "$first-${first.toLong() + PLAYLIST_PAGE * count}")
                    },
                    finish = { resp, a ->
                        val raw = try {
                            JSONObject(resp.out.trim())
                        } catch (e: Exception) {
                            throw VideoSitesException(FAILED, "Couldn't read this video. Try again.")
                        }
                        read.fallbackError?.let { if (!PlaylistSignIn.confirmPublic(clean, first, raw)) throw it }
                        val use = useOf(context, clean, a, resp)
                        val pages = playlistPages(raw, first, count)
                        val out = pages.getValue(first)
                        if (privateRead) out.put("private_read", true)
                        if (first == 1 && out.getJSONArray("entries").length() == 0) {
                            // Songs were there but came without an address: "private or removed" would be untrue.
                            if (out.getInt("no_link") > 0) {
                                throw VideoSitesException(NOT_SUPPORTED, "No media Maglev can save here. Open it in Maglev's browser to look there.")
                            }
                            throw VideoSitesException(PLAYLIST_EMPTY, "It's empty, or every video in it is private or removed.")
                        }
                        val choice = if (read.mode == SIGN_IN_ON && use.used) use.copy(postGeneration = read.postGeneration) else use
                        if (pages.size > 1 && !choice.used && read.fallbackError == null) {
                            val more = pages.filterKeys { it != first }.mapValues { Answer(it.value.toString(), choice, routeId = read.route.id) }
                            if (more.values.sumOf { it.json.length } <= 512_000) synchronized(readsLock) {
                                if (!read.killing && generation == SignInFiles.readCacheGeneration()) {
                                    playlistWindow = PlaylistWindow(key, android.os.SystemClock.elapsedRealtime(), more)
                                }
                            }
                        }
                        Answer(out.toString(), choice, routeId = read.route.id)
                    },
                )
            }
            return withPolicy(
                context, read,
                playlistStart = first,
                plain = {
                    val cached = if (!publicPage || read.memoryOnly || read.fallbackError != null) null else synchronized(readsLock) {
                        playlistWindow?.takeIf { !read.killing && it.key == key &&
                            android.os.SystemClock.elapsedRealtime() - it.at in 0L until 30_000L }?.pages?.get(first)
                    }
                    cached ?: once(null)
                },
                account = { site, need -> viaAccountUncached(context, read, site, need) { acct -> once(acct) } },
            ).also { requireCurrent(read.route) }
        } finally {
            synchronized(readsLock) {
                read.finished = true
                read.holders -= holder
                if (readsByHolder[holder] === read) readsByHolder.remove(holder)
                read.done.countDown()
                readsLock.notifyAll()
            }
        }
    }

    /** Entry availabilities that can't be downloaded: shown, never ticked. */
    val UNAVAILABLE_ENTRY = setOf("private", "premium_only", "subscriber_only", "needs_auth", "removed")

    /** Titles yt-dlp gives an entry it can't show when the entry has no availability. */
    internal val UNAVAILABLE_TITLES = setOf("[Private video]", "[Deleted video]", "[Unavailable video]")

    /**
     * One https picture link for a playlist row, or null. Flat reads give either a `thumbnail` or a `thumbnails` list;
     * from a list, the smallest one at least 288 px wide fits the small row best. Only https is
     * kept because the app shows no plain http pictures. A YouTube video with none gets its standard small picture.
     * [link] is the row's own link from [entryLink].
     */
    private fun entryThumbnail(e: JSONObject, id: String, link: String): String? {
        suppliedThumbnail(e)?.let { return it }
        val extractor = if (e.isNull("ie_key")) "" else e.optString("ie_key", "")
        val ytId = VideoHosts.youTubeId(link)
            ?: id.takeIf { extractor.equals("Youtube", ignoreCase = true) && YOUTUBE_ID.matches(it) }
        return ytId?.let { "https://i.ytimg.com/vi/$it/mqdefault.jpg" }
    }

    /** Only this item's own HTTPS thumbnail or list of covers. */
    private fun suppliedThumbnail(e: JSONObject, allowed: (String) -> Boolean = { true }): String? {
        fun https(u: String?): String? = u?.trim()?.takeIf { it.startsWith("https://", ignoreCase = true) && allowed(it) }
        https(if (e.isNull("thumbnail")) null else e.optString("thumbnail", ""))?.let { return it }
        val list = e.optJSONArray("thumbnails")
        if (list != null) {
            // The smallest picture at least 288 px wide fits the row and decodes cheaply; else the largest below that.
            // A list with no widths falls back to its last link.
            var enough: String? = null
            var enoughW = Int.MAX_VALUE
            var under: String? = null
            var underW = 0
            var last: String? = null
            for (i in 0 until list.length()) {
                val t = list.optJSONObject(i) ?: continue
                val u = https(if (t.isNull("url")) null else t.optString("url", "")) ?: continue
                last = u
                val w = t.optInt("width", 0)
                if (w >= 288 && w < enoughW) { enough = u; enoughW = w }
                else if (w in 1..287 && w > underW) { under = u; underW = w }
            }
            (enough ?: under ?: last)?.let { return it }
        }
        return null
    }

    /**
     * An entry link without the data yt-dlp tucks into its fragment for itself (`#__youtubedl_smuggle=…`, which JioSaavn's
     * lists add). The song page reads the same without it, and the link is shown, saved as the page and read again later.
     */
    internal fun plainEntryUrl(url: String): String {
        val at = url.indexOf("#__youtubedl_smuggle=")
        return if (at >= 0) url.substring(0, at) else url
    }

    private val YOUTUBE_ID = Regex("^[A-Za-z0-9_-]{6,32}$")

    /**
     * Where a list entry is downloaded from, or "" when the site gave no address for it. Its link comes first, then its own
     * page. An entry can carry the list's page ([listPage]) as its own, which would add the whole list again, so that one
     * doesn't count. Only YouTube's address can be made from an [id] alone: any other site's id would open an unrelated
     * video there. yt-dlp names the entry's site in `ie_key`; an entry without one belongs to the list's site ([listSite]).
     */
    private fun entryLink(e: JSONObject, id: String, listSite: String, listPage: String): String {
        fun web(key: String): String? = (if (e.isNull(key)) "" else e.optString(key, "").trim())
            .takeIf { it.startsWith("https://", ignoreCase = true) || it.startsWith("http://", ignoreCase = true) }
        val rawUrl = web("url")
        if (rawUrl != null) return plainEntryUrl(rawUrl)
        val page = web("webpage_url")
        if (page != null && page != listPage) return plainEntryUrl(page)
        val site = if (e.isNull("ie_key")) "" else e.optString("ie_key", "")
        val fromYouTube = if (site.isEmpty()) listSite.startsWith("Youtube", ignoreCase = true) else site.equals("Youtube", ignoreCase = true)
        if (fromYouTube && YOUTUBE_ID.matches(id)) return "https://www.youtube.com/watch?v=$id"
        return ""
    }

    /**
     * Keeps playlist metadata and up to [PLAYLIST_PAGE] entries (`id`, `title`, `url`, `duration`, `availability`,
     * `thumbnail`, `live_status`). Private, removed and other unavailable entries are left out before the page is counted, so a page
     * holds up to 100 videos that can be downloaded. Entries the site gave no address for are left out too, and `no_link`
     * says how many this page had. `next` is the 1-based position the next page starts at, and
     * `truncated` says the playlist may go on after it.
     */
    fun trimPlaylist(raw: JSONObject, start: Int = 1, offset: Int = 0): JSONObject {
        val out = JSONObject()
        for (k in PLAYLIST_KEYS) {
            if (raw.has(k) && !raw.isNull(k)) out.put(k, raw.get(k))
        }
        out.put("start", start)
        val list = raw.optJSONArray("entries")
        val kept = JSONArray()
        val listSite = out.optString("extractor_key", "")
        val listPage = out.optString("webpage_url", "")
        val total = ((list?.length() ?: 0) - offset).coerceAtMost(PLAYLIST_PAGE + 1)
        var used = 0
        var noLink = 0
        while (used < total && kept.length() < PLAYLIST_PAGE) {
            val e = list?.optJSONObject(offset + used)
            used++
            if (e == null) continue
            val id = if (e.isNull("id")) "" else e.optString("id", "").trim()
            val title = if (e.isNull("title")) "" else e.optString("title", "").trim()
            val availability = if (e.isNull("availability")) "" else e.optString("availability", "")
            if (availability in UNAVAILABLE_ENTRY || title in UNAVAILABLE_TITLES) continue
            val link = entryLink(e, id, listSite, listPage)
            if (link.isEmpty()) {
                noLink++
                continue
            }
            val row = JSONObject()
            if (id.isNotEmpty()) row.put("id", id)
            if (title.isNotEmpty()) row.put("title", title)
            row.put("url", link)
            if (e.has("duration") && !e.isNull("duration")) row.put("duration", e.get("duration"))
            if (availability.isNotEmpty()) row.put("availability", availability)
            entryThumbnail(e, id, link)?.let { row.put("thumbnail", it) }
            if (e.has("live_status") && !e.isNull("live_status")) row.put("live_status", e.get("live_status"))
            kept.put(row)
        }
        // yt-dlp is asked for one entry more than a page: when it sent that many, the playlist may go on.
        out.put("truncated", used < total || total > PLAYLIST_PAGE)
        out.put("next", start + used)
        out.put("no_link", noLink)
        out.put("entries", kept)
        return out
    }

    // endregion

    // region subtitles

    private val captionLinks = CaptionLinks()

    private val recentCaptions = RecentCaptions(ReadTiming::now)

    /** A miss keeps the existing policy and extractor. A Stop cancels the HTTP call and forbids publication. */
    private fun fetchRecentCaptions(read: Read, languages: List<String>, dir: File, onRunning: (() -> Unit)?): List<File>? {
        val staged = ArrayList<Pair<File, File>>()
        return try {
            val targets = recentCaptions.readTracks(read.url, languages) { language, url, remaining ->
                val call = RecentCaptions.request(url)
                call.timeout().timeout(remaining, java.util.concurrent.TimeUnit.MILLISECONDS)
                synchronized(readsLock) {
                    if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                    read.captionCall = call
                }
                val bytes = try {
                    if (staged.isEmpty()) onRunning?.invoke()
                    RecentCaptions.fetch(call)
                } finally {
                    read.captionCall = null
                } ?: return@readTracks null
                val tmp = File.createTempFile("caption-", ".tmp", dir)
                val target = File(dir, "sub.$language.vtt")
                staged.add(tmp to target)
                tmp.writeBytes(bytes)
                target
            } ?: return null
            synchronized(readsLock) {
                if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                if (targets.any { it.exists() }) return null
                for ((index, pair) in staged.withIndex()) {
                    if (!pair.first.renameTo(pair.second)) {
                        for (i in 0 until index) staged[i].second.delete()
                        return null
                    }
                }
                targets
            }
        } catch (_: java.io.IOException) {
            null
        } finally {
            for ((file, _) in staged) file.delete()
        }
    }

    /**
     * Saves the site's subtitles for [languages] into [dir]. A recent public YouTube read can supply every requested VTT.
     * A miss calls yt-dlp and uses your account only when the site asks and [signIn] permits it. Returns the files
     * written or an empty list when the site gave none. [onRunning] runs right before the direct request or, on the
     * fallback, after yt-dlp is ready and holds its file lock, just before starting its process.
     */
    fun fetchSubtitles(
        context: Context, url: String, languages: List<String>, dir: java.io.File, holder: String = newHolder(), signIn: String? = null,
        onRunning: (() -> Unit)? = null,
    ): List<java.io.File> {
        val clean = validateFor(holder, url)
        if (languages.isEmpty()) {
            synchronized(readsLock) { claimLocked(holder) }
            return emptyList()
        }
        val requestedMode = modeOf(signIn)
        val mode = if (requestedMode == SIGN_IN_ON) SIGN_IN_AUTO else requestedMode
        val read = Read(routeFor(holder), clean, "maglev-read-${readSeq.incrementAndGet()}", "", mode, null, fresh = true)
        synchronized(readsLock) {
            claimLocked(holder)
            read.holders += holder
            readsByHolder[holder] = read
        }
        limitRead(holder, null)
        try {
            synchronized(readsLock) {
                if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                dir.mkdirs()
            }
            // Direct clients cannot route a configured page proxy. Keep private and
            // explicitly signed-in requests on the extractor path as well.
            if (requestedMode == SIGN_IN_AUTO && pageProxy() == null) {
                if (VideoHosts.youTubeId(clean) != null) {
                    fetchRecentCaptions(read, languages, dir, onRunning)?.let { return it }
                } else {
                    val files = captionLinks.save(clean, languages, dir) { url ->
                        onRunning?.invoke()
                        captionLinks.request(url) { call ->
                            read.captionCall = call
                            !read.killing
                        }
                    }
                    read.captionCall = null
                    if (read.killing) throw VideoSitesException(CANCELLED, "Stopped.")
                    if (files != null) return files
                }
            }
            ensureReadReady(context) { read.killing }
            val once = { acct: Account? ->
                runRequest(
                    context, read, acct,
                    build = {
                        it.addOption("--skip-download")
                        it.addOption("--no-playlist")
                        it.addOption("--write-subs")
                        it.addOption("--write-auto-subs")
                        it.addOption("--sub-langs", languages.filter { l -> SUBTITLE_LANG.matches(l) }.joinToString(","))
                        it.addOption("--sub-format", "vtt/srt/ttml/dfxp/best")
                        it.addOption("-o", java.io.File(dir, "sub.%(ext)s").absolutePath)
                    },
                    finish = { _, _ -> dir.listFiles()?.filter { it.isFile && (it.extension in setOf("vtt", "srt", "ttml", "dfxp")) } ?: emptyList() },
                    onRunning = onRunning,
                )
            }
            return withPolicy(
                context, read,
                plain = { once(null) },
                account = { site, need -> viaAccountUncached(context, read, site, need) { acct -> once(acct) } },
            )
        } finally {
            synchronized(readsLock) {
                read.finished = true
                read.holders -= holder
                if (readsByHolder[holder] === read) readsByHolder.remove(holder)
                read.done.countDown()
                readsLock.notifyAll()
            }
        }
    }

    // endregion
}
