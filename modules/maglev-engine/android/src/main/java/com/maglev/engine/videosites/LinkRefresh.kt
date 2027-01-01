package com.maglev.engine.videosites

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.maglev.engine.CodecProbe
import com.maglev.engine.EngineHost
import com.maglev.engine.service.DownloadNoticeModel
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.util.Json
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/**
 * Fresh links for a video-site download whose link was refused or ran out, with no screen open: reads the page again and
 * gives the download the same quality's new link. It runs only under the foreground service, which it never starts: a
 * download that was running when the site refused its link keeps that service up for one try ([RefreshHolds]), and a
 * later try waits until the service runs for other work or the app opens. While the app is in front the screen does the
 * reading (components/transfers/useVideoSiteRefresh.ts) and asks here first, so one download never has two readers and
 * both count the same tries. Model: specs/link-refresh.
 */
object LinkRefresh {
    private const val TAG = "MaglevLinkRefresh"
    private const val PREFS = "maglev_link_refresh"
    private const val KEY_BOOK = "book"

    /** How the screen names its reads: what follows is the download's id, a colon and a number that makes it unique. */
    private const val SCREEN_AUTO = "refresh-auto:"
    private const val SCREEN_TAP = "refresh-tap:"

    /** The screen's answer when it may not read now: the service is at it, or the next try isn't due. */
    const val WAITS = "BUSY"

    /** Each look reads the whole download list, so the poll that calls it every second only gets through this often. */
    private const val LOOK_MS = 30_000L

    private val lock = Any()
    private val claims = RefreshClaims(SystemClock::elapsedRealtime)
    private val holds = RefreshHolds(SystemClock::elapsedRealtime)
    private val runner = Executors.newSingleThreadExecutor { r -> Thread(r, "maglev-link-refresh").apply { isDaemon = true } }
    private var ladder: RefreshLadder? = null
    private var lookedAt = 0L
    private var looking = false
    private var reads = 0L

    /** True while the app is in front: the screen then does the reading. */
    @Volatile private var screenOpen = false

    fun onScreen(open: Boolean) {
        screenOpen = open
    }

    // region the service

    /**
     * Called by every poll with the engine's [rows], before it decides whether the service goes on. Returns what the
     * service stays up to read. Empty while no service runs: Android 12 and later refuse to start one from the
     * background, so this only ever keeps one that is there.
     */
    fun onPoll(c: Context, rows: List<Map<String, Any?>>): List<DownloadNoticeModel.Reading> {
        // The rest of a read would go over mobile data.
        if (EngineHost.wifiOnlyBlocked()) stopReads()
        val free = serviceUp() && !rulesHold()
        val hosts = VideoHosts.all(c)
        return synchronized(lock) {
            val held = holds.look(rows, free, { RefreshRules.serviceMayRead(it, hosts) }) { d ->
                val id = d["id"] as String
                claims.serviceHas(id) || (!screenOpen && !claims.taken(id) && mayBegin(c, hosts, d))
            }
            // The service waits for these, so the look at them can't wait for its usual time.
            if (held.any { !claims.serviceHas(it["id"] as String) }) lookedAt = 0L
            held.map { DownloadNoticeModel.Reading(it["id"] as String, VideoWork.hostOf(it["page_url"] as String), Json.long(it["added_at"])) }
        }
    }

    /** True while the service reads a page or is about to: no transfer runs then that would keep the phone awake. */
    fun working(): Boolean = synchronized(lock) { holds.any() || claims.serviceReads() }

    /** Called on every poll the foreground service gets. Returns at once; the work runs on a thread of its own. */
    fun onServicePoll(c: Context) {
        if (screenOpen) return
        synchronized(lock) {
            val now = SystemClock.elapsedRealtime()
            if (looking || (lookedAt != 0L && now - lookedAt < LOOK_MS)) return
            lookedAt = now
            looking = true
        }
        val app = c.applicationContext
        runner.execute {
            try {
                // Each pass starts a try, which is then not due again, so this ends.
                while (true) if (!refreshNext(app)) break
            } catch (t: Throwable) {
                Log.w(TAG, "look failed: ${t.javaClass.simpleName}")
            } finally {
                synchronized(lock) { looking = false }
            }
        }
    }

    /** The service ends: a read still running would go on with nothing keeping the phone awake for it. */
    fun onServiceStopped() {
        synchronized(lock) { holds.clear() }
        stopReads()
    }

    private fun stopReads() {
        val holders = synchronized(lock) { claims.dropServiceReads() }
        holders.forEach { VideoSites.cancel(it) }
    }

    private fun serviceUp(): Boolean = MaglevTorrentService.instance?.isForeground == true

    /** Any rule that holds downloads holds this too: a link read now would only age until the rule ends. */
    private fun rulesHold(): Boolean =
        EngineHost.wifiOnlyBlocked() || EngineHost.activeBlocksList().any { it["tag"] != "seed_metered" }

    /** Whether the next try of [d] may start now. Call under [lock]. */
    private fun mayBegin(c: Context, hosts: List<VideoHosts.Host>, d: Map<String, Any?>): Boolean = ladderOf(c).due(
        d["id"] as String, instanceOf(d), Json.long(d["downloaded"]), RefreshRules.siteKey(hosts, d["page_url"] as String), keep = true,
    )

    /** Null when the engine didn't answer, which says nothing about the downloads. */
    private fun downloads(): List<Map<String, Any?>>? {
        val res = EngineHost.listTorrents()
        return if (res["ok"] == true && res.containsKey("downloads")) Json.list(res["downloads"]) else null
    }

    /** Refreshes the first download that is due. False when none is, or when the service may not read now. */
    private fun refreshNext(c: Context): Boolean {
        if (screenOpen || !serviceUp() || rulesHold()) return false
        val hosts = VideoHosts.all(c)
        val rows = downloads() ?: return false
        var holder = ""
        val row = synchronized(lock) {
            val book = ladderOf(c)
            book.observe(rows)
            rows.firstOrNull { d ->
                val id = d["id"] as? String ?: return@firstOrNull false
                if (!RefreshRules.serviceMayRead(d, hosts)) return@firstOrNull false
                holder = "refresh-service:$id:${++reads}"
                if (!claims.take(id, holder, service = true)) return@firstOrNull false
                // The try is on disk before the read starts, so Android closing Maglev in between can't repeat it early.
                val started = book.begin(id, instanceOf(d), Json.long(d["downloaded"]), RefreshRules.siteKey(hosts, d["page_url"] as String), keep = true)
                if (started) holds.begin(id) else claims.drop(id, holder)
                started
            }
        } ?: return false
        val id = row["id"] as String
        var took = false
        try {
            took = refresh(c, hosts, id, row, holder)
        } catch (e: VideoSites.VideoSitesException) {
            noteRefusal(c, hosts, row["page_url"] as? String, e)
        } catch (t: Throwable) {
            Log.w(TAG, "refresh failed: ${t.javaClass.simpleName}")
        } finally {
            synchronized(lock) {
                claims.drop(id, holder)
                holds.end(id, took)
            }
        }
        return true
    }

    /** True when the download took a new link. */
    private fun refresh(c: Context, hosts: List<VideoHosts.Host>, id: String, row: Map<String, Any?>, holder: String): Boolean {
        val page = row["page_url"] as String
        VideoSites.reserve(holder)
        VideoSites.limitRead(holder, null)
        // Gone between the claim and the reservation: the cancel found nothing to stop.
        if (!synchronized(lock) { claims.holds(id, holder) }) {
            VideoSites.cancel(holder)
            return false
        }
        // Fresh: a cached read would hand back the links that just ran out. The default sign-in mode follows the same
        // rule as the download's first read: your account only for a site on your sign-in list that asks for it.
        val raw = JSONObject(VideoSites.read(c, RefreshRules.readUrl(row), holder, fresh = true).json)
        val listed = { url: String -> VideoHosts.siteOf(hosts, url) != null }
        val info = VideoSiteInfo.build(raw, null, CodecProbe.get(c), listed)
        // You may have paused or removed it, pasted a link, renamed it, or left Wi-Fi while the page was read.
        val now = downloads()?.firstOrNull { it["id"] == id } ?: return false
        if (!RefreshRules.serviceMayRead(now, hosts) || instanceOf(now) != instanceOf(row) || now["page_url"] != page) return false
        // The row as it is now says which quality is wanted.
        val offer = RefreshRules.offer(now, raw, info, hosts) ?: return false
        if (!serviceUp() || rulesHold()) return false
        if (!synchronized(lock) { claims.offer(id, holder) }) return false
        return EngineHost.refreshDownloadUrl(id, offer.url, offer.options)["ok"] == true
    }

    // endregion

    // region the screen

    /** True for a read the screen makes for a waiting download. Nobody cancels such a read, so it needs no reservation. */
    fun isScreenRead(holder: String?): Boolean =
        holder != null && (holder.startsWith(SCREEN_AUTO) || holder.startsWith(SCREEN_TAP))

    /**
     * Runs the screen's [read] once the download is the screen's. Its automatic try waits its turn like the service's;
     * your tap doesn't, and takes over from a service read. Throws [WAITS] when the screen may not read now.
     */
    fun <T> screenRead(c: Context, holder: String, read: () -> T): T {
        if (!isScreenRead(holder)) return read()
        val id = holder.substringAfter(':').substringBeforeLast(':')
        val tap = holder.startsWith(SCREEN_TAP)
        val hosts = VideoHosts.all(c)
        val row = downloads()?.firstOrNull { it["id"] == id }
        val page = row?.get("page_url") as? String
        var stopped: String? = null
        val mine = synchronized(lock) {
            if (tap) {
                stopped = claims.serviceRead(id)
                claims.takeOver(id, holder)
            } else if (row == null || page == null || !RefreshRules.waitsForLink(row, hosts) || !claims.take(id, holder, service = false)) {
                false
            } else {
                // A private tab's download leaves no trace of its tries on disk.
                val started = ladderOf(c).begin(
                    id, instanceOf(row), Json.long(row["downloaded"]), RefreshRules.siteKey(hosts, page), keep = !RefreshRules.isPrivate(row),
                )
                if (!started) claims.drop(id, holder)
                started
            }
        }
        if (!mine) throw VideoSites.VideoSitesException(WAITS, "Maglev looks for a new link later.")
        stopped?.let { VideoSites.cancel(it) }
        try {
            val answer = read()
            synchronized(lock) { claims.answered(id, holder) }
            return answer
        } catch (t: Throwable) {
            synchronized(lock) { claims.drop(id, holder) }
            if (t is VideoSites.VideoSitesException) noteRefusal(c, hosts, page, t, keep = row != null && !RefreshRules.isPrivate(row))
            throw t
        }
    }

    /** Runs [give], a link from the screen (read again or pasted), after stopping a service read for the same download. */
    fun <T> screenGives(id: String, give: () -> T): T {
        var stopped: String? = null
        val holder = synchronized(lock) {
            val name = "refresh-given:$id:${++reads}"
            stopped = claims.serviceRead(id)
            // A link the service already handed over is the engine's to settle: it takes one and refuses the other.
            name.takeIf { claims.takeOver(id, name) }
        }
        stopped?.let { VideoSites.cancel(it) }
        try {
            return give()
        } finally {
            if (holder != null) synchronized(lock) { claims.drop(id, holder) }
        }
    }

    // endregion

    private fun instanceOf(d: Map<String, Any?>): String = d["transferInstance"] as? String ?: ""

    /** A site that says "too many" is left alone for an hour, whichever of its downloads is next. */
    private fun noteRefusal(c: Context, hosts: List<VideoHosts.Host>, page: String?, e: VideoSites.VideoSitesException, keep: Boolean = true) {
        if (e.code != VideoSites.RATE_LIMITED || page == null) return
        synchronized(lock) { ladderOf(c).rest(RefreshRules.siteKey(hosts, page), keep) }
    }

    /** Call under [lock]. */
    private fun ladderOf(c: Context): RefreshLadder = ladder ?: run {
        val prefs = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        RefreshLadder(
            load = { prefs.getString(KEY_BOOK, null) },
            save = { prefs.edit().putString(KEY_BOOK, it).commit() },
            now = System::currentTimeMillis,
        ).also { ladder = it }
    }
}

/** Who refreshes each download now. One claim per download; a claim is named by its read's holder. Call under one lock. */
internal class RefreshClaims(private val now: () -> Long) {
    private class Claim(val holder: String, val service: Boolean, val until: Long, val offering: Boolean = false)

    private val claims = HashMap<String, Claim>()

    private fun live(id: String): Claim? = claims[id]?.takeIf { now() < it.until }

    /** False while anyone else has the download. */
    fun take(id: String, holder: String, service: Boolean): Boolean {
        if (live(id) != null) return false
        claims[id] = Claim(holder, service, if (service) Long.MAX_VALUE else now() + SCREEN_READ_MS)
        return true
    }

    /** What you do on the screen goes first, except over a link the engine is already checking. */
    fun takeOver(id: String, holder: String): Boolean {
        if (live(id)?.offering == true) return false
        claims[id] = Claim(holder, false, now() + SCREEN_READ_MS)
        return true
    }

    fun holds(id: String, holder: String): Boolean = live(id)?.holder == holder

    /** The last look before the service gives its link. From here on nobody takes the download over. */
    fun offer(id: String, holder: String): Boolean {
        if (!holds(id, holder)) return false
        claims[id] = Claim(holder, true, Long.MAX_VALUE, offering = true)
        return true
    }

    /** The screen's read ended with an answer. It says nothing when that answer held no fitting link, so the claim ends by itself. */
    fun answered(id: String, holder: String) {
        if (holds(id, holder)) claims[id] = Claim(holder, false, now() + SCREEN_PICK_MS)
    }

    fun taken(id: String): Boolean = live(id) != null

    /** True from the start of the service's read of [id] until the engine has settled its link. */
    fun serviceHas(id: String): Boolean = live(id)?.service == true

    fun serviceReads(): Boolean = claims.values.any { it.service }

    /** The holder of the service's read of [id], or null when it isn't reading or already gives its link. */
    fun serviceRead(id: String): String? = live(id)?.takeIf { it.service && !it.offering }?.holder

    fun drop(id: String, holder: String) {
        if (claims[id]?.holder == holder) claims.remove(id)
    }

    /** Ends every claim of a service read and returns their holders. */
    fun dropServiceReads(): List<String> {
        val reading = claims.filterValues { it.service && !it.offering }
        reading.keys.forEach { claims.remove(it) }
        return reading.values.map { it.holder }
    }

    companion object {
        /** A screen that went away mid-read never says so. */
        const val SCREEN_READ_MS = 5 * 60_000L
        const val SCREEN_PICK_MS = 60_000L
    }
}

/**
 * Which refused downloads the foreground service stays up for when nothing else needs it: those that were running when
 * the site refused their link. Each try holds it once and for [HOLD_MS] at most, and the wait before the next try holds
 * nothing. All of it is gone with the process: a restart comes back with no download seen running, so it holds nothing
 * for the ones that wait. Call under one lock.
 */
internal class RefreshHolds(private val now: () -> Long) {
    private val running = HashSet<String>()

    /** Refused while running, and waiting for a link since. */
    private val refused = HashSet<String>()
    private val until = HashMap<String, Long>()

    /** Took a new link, which the rows of a poll may not show yet. */
    private val took = HashSet<String>()

    /**
     * Takes a poll's [rows] and returns the held ones. [free] is false while a rule holds downloads or no service runs;
     * [serves] says whether the service may ever read a row's page, and [active] whether it reads that page now or may
     * start to.
     */
    fun look(
        rows: List<Map<String, Any?>>, free: Boolean, serves: (Map<String, Any?>) -> Boolean, active: (Map<String, Any?>) -> Boolean,
    ): List<Map<String, Any?>> {
        val seen = HashSet<String>()
        val held = ArrayList<Map<String, Any?>>()
        for (d in rows) {
            val id = d["id"] as? String ?: continue
            seen.add(id)
            val runs = d["state"] in RUNNING
            val stopped = running.remove(id)
            if (runs) running.add(id)
            if (runs || !serves(d)) {
                forget(id)
                continue
            }
            if (stopped) refused.add(id)
            val wanted = free && (stopped || id in until) && (id in took || active(d))
            if (stopped && wanted) until[id] = now() + HOLD_MS
            if (wanted && now() < (until[id] ?: 0L)) held.add(d) else release(id)
        }
        running.retainAll(seen)
        (refused - seen).forEach { forget(it) }
        return held
    }

    private fun release(id: String) {
        until.remove(id)
        took.remove(id)
    }

    private fun forget(id: String) {
        refused.remove(id)
        release(id)
    }

    /** A try of [id] starts: it gets the whole time, however long it waited for its turn behind other downloads. */
    fun begin(id: String) {
        if (id in refused) until[id] = now() + HOLD_MS
    }

    /**
     * The try of [id] ended. When the download [tookLink], a poll that listed the downloads just before still shows it
     * waiting. Ending the service on that list would leave the download running without one, and Android 12 and later
     * refuse a new start from the background, so the hold lasts a few polls more.
     */
    fun end(id: String, tookLink: Boolean) {
        if (id !in until) return
        if (!tookLink) return release(id)
        until[id] = now() + SETTLE_MS
        took.add(id)
    }

    fun any(): Boolean = until.isNotEmpty()

    fun clear() {
        running.clear()
        refused.clear()
        until.clear()
        took.clear()
    }

    companion object {
        /** The read's own limit, and a minute for the engine to check the link. */
        const val HOLD_MS = VideoJobs.READ_LIMIT_MS + 60_000L
        const val SETTLE_MS = 10_000L
        private val RUNNING = setOf("downloading", "resolving", "verifying")
    }
}

/**
 * When a download's page may be read again: at once for the first try, then 2, 10 and 60 minutes after the try before it,
 * and every 60 minutes from there. New bytes start the count again. At most [SITE_TRIES] tries an hour go to one site.
 * Call under one lock.
 */
internal class RefreshLadder(private val load: () -> String?, private val save: (String) -> Boolean, private val now: () -> Long) {
    private class Try(val instance: String, val count: Int, val at: Long, val bytes: Long)

    private class Book {
        val tries = HashMap<String, Try>()
        val sites = HashMap<String, List<Long>>()
        val resting = HashMap<String, Long>()
    }

    /** [kept] is written to disk; [memory] is for private downloads and is gone with the process. */
    private val kept = Book().also { read(it) }
    private val memory = Book()

    /**
     * Counts a try and says whether it may start. False when it isn't due, when the site had enough, and when the count
     * couldn't be saved: an uncounted try would be made again after every restart.
     */
    fun begin(id: String, instance: String, bytes: Long, site: String, keep: Boolean): Boolean {
        if (!due(id, instance, bytes, site, keep)) return false
        val at = now()
        val book = if (keep) kept else memory
        val last = lastTry(book, id, instance, bytes)
        val before = book.tries[id]
        val sitesBefore = book.sites[site]
        book.tries[id] = Try(instance, (last?.count ?: 0) + 1, at, bytes)
        book.sites[site] = recent(book, site, at) + at
        if (!keep || write()) return true
        if (before == null) book.tries.remove(id) else book.tries[id] = before
        if (sitesBefore == null) book.sites.remove(site) else book.sites[site] = sitesBefore
        return false
    }

    /** True when a try may start now. Counts nothing. */
    fun due(id: String, instance: String, bytes: Long, site: String, keep: Boolean): Boolean {
        val at = now()
        val last = lastTry(if (keep) kept else memory, id, instance, bytes)
        if (last != null && at - last.at in 0 until WAITS_MS[minOf(last.count, WAITS_MS.size - 1)]) return false
        if (listOf(kept, memory).any { b -> b.resting[site]?.let { at - it in 0 until HOUR_MS } == true }) return false
        return listOf(kept, memory).sumOf { recent(it, site, at).size } < SITE_TRIES
    }

    /** The last try since the last new byte. */
    private fun lastTry(book: Book, id: String, instance: String, bytes: Long): Try? =
        book.tries[id]?.takeIf { it.instance == instance && bytes <= it.bytes }

    /** Starts an hour in which [site] is not read. */
    fun rest(site: String, keep: Boolean) {
        (if (keep) kept else memory).resting[site] = now()
        if (keep) write()
    }

    /**
     * Forgets downloads that left the list. A download that holds fewer bytes than at its last try (Start over, or a
     * restart that lost the last ones) is measured from there, so bytes that come after it count as new.
     */
    fun observe(rows: List<Map<String, Any?>>) {
        // An empty list can be the engine still reading its saved downloads.
        if (rows.isEmpty()) return
        val byId = rows.associateBy { it["id"] as? String }
        var changed = false
        for (book in listOf(kept, memory)) {
            for ((id, t) in book.tries.toList()) {
                val row = byId[id]
                val bytes = (row?.get("downloaded") as? Number)?.toLong()
                if (row == null || (row["transferInstance"] as? String ?: "") != t.instance) {
                    book.tries.remove(id)
                } else if (bytes != null && bytes < t.bytes) {
                    book.tries[id] = Try(t.instance, t.count, t.at, bytes)
                } else {
                    continue
                }
                if (book === kept) changed = true
            }
        }
        if (changed) write()
    }

    /** A time ahead of the clock means that the clock was set back: it says nothing any more. */
    private fun recent(book: Book, site: String, at: Long): List<Long> = book.sites[site].orEmpty().filter { at - it in 0 until HOUR_MS }

    private fun write(): Boolean {
        val at = now()
        val tries = JSONObject()
        for ((id, t) in kept.tries) tries.put(id, JSONObject().put("instance", t.instance).put("count", t.count).put("at", t.at).put("bytes", t.bytes))
        val sites = JSONObject()
        for (site in kept.sites.keys) recent(kept, site, at).takeIf { it.isNotEmpty() }?.let { sites.put(site, JSONArray(it)) }
        val resting = JSONObject()
        for ((site, since) in kept.resting) if (at - since in 0 until HOUR_MS) resting.put(site, since)
        return save(JSONObject().put("tries", tries).put("sites", sites).put("resting", resting).toString())
    }

    private fun read(into: Book) {
        try {
            val saved = JSONObject(load() ?: return)
            saved.optJSONObject("tries")?.let { all ->
                for (id in all.keys()) {
                    val t = all.getJSONObject(id)
                    into.tries[id] = Try(t.getString("instance"), t.getInt("count"), t.getLong("at"), t.getLong("bytes"))
                }
            }
            saved.optJSONObject("sites")?.let { all ->
                for (site in all.keys()) all.getJSONArray(site).let { a -> into.sites[site] = (0 until a.length()).map { a.getLong(it) } }
            }
            saved.optJSONObject("resting")?.let { all -> for (site in all.keys()) into.resting[site] = all.getLong(site) }
        } catch (e: org.json.JSONException) {
            // Unreadable: the count starts again, and the site's hourly limit still bounds what follows.
        }
    }

    companion object {
        private const val MINUTE_MS = 60_000L
        private const val HOUR_MS = 60 * MINUTE_MS

        /** The wait before a try, by how many were made since the last new byte. */
        val WAITS_MS = longArrayOf(0, 2 * MINUTE_MS, 10 * MINUTE_MS, HOUR_MS)
        const val SITE_TRIES = 12
    }
}

/** Which downloads are read again and which row of the read is theirs, as utils/videoSiteRefresh.ts decides it. */
internal object RefreshRules {
    class Offer(val url: String, val options: Map<String, Any?>)

    /** What a fresh link carries. The rest of an add's options (name, folder, tags) stay as the download has them. */
    private val LINK_OPTIONS = setOf("headers", "pageUrl", "fromRead", "audioLanguage", "parts", "extractAudio")

    private class Quality(val height: Int?, val audioOnly: Boolean, val hdr: Boolean)
    private class Sound(val codec: String?, val format: String)

    private val PHOTO_NAME = Regex("\\.(jpe?g|png|webp|heic|heif|avif)$", RegexOption.IGNORE_CASE)
    private val SOUND_NAME = Regex("\\.(m4a|aac|mp3|opus|ogg|flac|wav)$", RegexOption.IGNORE_CASE)
    private val EXTENSION = Regex("\\.([A-Za-z0-9]+)$")
    private val NAME_END = Regex("\\.[A-Za-z0-9]{1,5}$")
    private val COPY_NUMBER = Regex(" \\(\\d+\\)$")
    private val HEIGHT = Regex("(?:^|\\s)(\\d{3,4})p( HDR)?$")
    private val VIDEO_MARK = Regex("(?:^|:)video-\\d+(?:@|$)")
    private val PHOTO_MARK = Regex("(?:^|:)photo-\\d+(?:@|$)")
    private val VIDEO_ID = Regex("(?:^|:)video-\\d+@([a-f0-9]{64})$")
    private val PHOTO_ID = Regex("(?:^|:)photo-\\d+@([a-f0-9]{64})$")

    /** What the saved extension says about the sound: the codec it came from (null for MP3, which any source makes) and the format that writes it. */
    private val SOUNDS = mapOf(
        "opus" to Sound("opus", "opus"), "webm" to Sound("opus", "original"), "ogg" to Sound("opus", "original"),
        "flac" to Sound("flac", "original"), "wav" to Sound("wav", "original"),
        "m4a" to Sound("aac", "m4a"), "aac" to Sound("aac", "m4a"), "mp3" to Sound(null, "mp3"),
    )

    private fun stats(d: Map<String, Any?>): Map<*, *>? = d["stats"] as? Map<*, *>
    private fun nameOf(d: Map<String, Any?>): String = (d["name"] as? String ?: "").trim()
    private fun originOf(d: Map<String, Any?>): String = d["origin"] as? String ?: ""
    private fun streamKind(d: Map<String, Any?>): String? = (d["stream"] as? Map<*, *>)?.get("kind") as? String

    fun isPrivate(d: Map<String, Any?>): Boolean = d["private_tab"] == true || stats(d)?.get("no_site") == true

    /** The site a page counts for: its name on the video-site list, else its host. */
    fun siteKey(hosts: List<VideoHosts.Host>, page: String): String = VideoHosts.siteOf(hosts, page)?.name ?: VideoHosts.hostOf(page) ?: page

    /** As `isReadableSiteUrl`: VK also holds walls and profiles, so only a video's own link there can be read. */
    private fun readable(hosts: List<VideoHosts.Host>, page: String): Boolean {
        val site = VideoHosts.siteOf(hosts, page) ?: return false
        return site.name != "VK" || VideoHosts.videoPage(hosts, page) != null
    }

    /** As `shouldRefresh`: waits for a link because the site refused or expired it, on a page that can be read again. */
    fun waitsForLink(d: Map<String, Any?>, hosts: List<VideoHosts.Host>): Boolean {
        val code = (d["error"] as? Map<*, *>)?.get("code")
        if (d["state"] != "needs_link" || (code != "LINK_REFUSED" && code != "LINK_EXPIRED")) return false
        val page = (d["page_url"] as? String)?.takeIf { it.isNotEmpty() } ?: return false
        return d["from_read"] == true || readable(hosts, page)
    }

    /**
     * With no screen open: never a private tab's download, one you paused or haven't started, a debrid file, whose job
     * asks its own service, or an HDR video. Only the screen lists HDR rows, so a read here would find no link and use up
     * the try the screen needs.
     */
    fun serviceMayRead(d: Map<String, Any?>, hosts: List<VideoHosts.Host>): Boolean =
        waitsForLink(d, hosts) && !isPrivate(d) && d["keeps_pause"] != true && d["not_started"] != true &&
            d["debrid_job_id"] == null && d["secret_link"] != true && (isPhoto(d) || !qualityOf(nameOf(d)).hdr)

    private fun isPhoto(d: Map<String, Any?>): Boolean {
        val origin = originOf(d)
        if (VIDEO_MARK.containsMatchIn(origin) || streamKind(d) != null) return false
        return PHOTO_MARK.containsMatchIn(origin) || PHOTO_NAME.containsMatchIn(nameOf(d))
    }

    /** A photo is read from its post: a link with its place asks for the video there, which a mixed post refuses for a photo. */
    fun readUrl(d: Map<String, Any?>): String {
        val page = d["page_url"] as String
        return if (isPhoto(d)) VideoHosts.postLink(page) else page
    }

    /** The link for [d] in the read [info], or null when the page no longer has the same video, quality and kind. */
    fun offer(d: Map<String, Any?>, raw: JSONObject, info: VideoSiteInfo.Info, hosts: List<VideoHosts.Host>): Offer? {
        val page = d["page_url"] as String
        val site = VideoHosts.siteOf(hosts, page)
        // A page off the list that now holds a playlist has no one video to pick.
        if (site == null && (raw.optString("_type") == "playlist" || raw.optInt("playlist_count", 0) > 1)) return null
        if (VIDEO_MARK.containsMatchIn(originOf(d))) {
            if (!readBy(site?.name, info.site)) return null
            val id = VIDEO_ID.find(originOf(d))?.groupValues?.get(1)
            if (info.id.isBlank() || id != digest(info.id.trim())) return null
        }
        if (isPhoto(d)) return photoOffer(d, page, info)
        val kind = streamKind(d)
        val option = pick(info, nameOf(d), (d["size"] as? Number)?.toLong(), stream = kind != null && kind != "parts") ?: return null
        // The engine reads a new link as the kind it saved, so another kind can't stand in.
        if (kindOf(kind) != kindOf(option)) return null
        val options = LinkedHashMap(VideoSiteInfo.addOptions(info, option, page, null).filterKeys { it in LINK_OPTIONS })
        if (option.video.streamSoundConflict != null) options.remove("audioLanguage")
        if (option.stream != null) options.remove("extractAudio")
        // Which video the read is, so the engine tells another one apart however its page is spelled.
        if (info.site.isNotEmpty() && info.id.isNotEmpty()) options["video"] = mapOf("origin" to "${info.site}:${info.id}", "key" to "")
        return Offer(option.video.url, options)
    }

    /** The ids in a mixed post belong to one reader, so another one's can't be compared with them. */
    private fun readBy(provider: String?, site: String): Boolean = when (provider) {
        "X" -> site == "Twitter" || site == "X"
        "Instagram" -> site == "Instagram" || site == "InstagramStory"
        "Pinterest" -> site == "Pinterest" || site == "PinterestCollection"
        else -> false
    }

    private fun digest(identity: String): String = VideoSiteInfo.postId(1, true, identity).substringAfter('@')

    private fun photoOffer(d: Map<String, Any?>, page: String, info: VideoSiteInfo.Info): Offer? {
        val marked = PHOTO_MARK.containsMatchIn(originOf(d))
        val id = PHOTO_ID.find(originOf(d))?.groupValues?.get(1)
        val position = VideoHosts.photoPosition(page) ?: 1
        // A mark that names no photo can't be matched, and its place alone may hold another one by now.
        val matches = info.photos.filter { if (marked) id != null && digest(it.identity) == id else it.position == position }
        val photo = matches.singleOrNull() ?: return null
        // The engine compares page links before it goes on from saved bytes, so a marked photo that moved keeps its first one.
        val key = when {
            marked && Json.long(d["downloaded"]) > 0 -> page
            info.photos.size > 1 || photo.position > 1 -> VideoHosts.photoLink(page, photo.position)
            else -> VideoHosts.postLink(page)
        }
        return Offer(photo.url, mapOf("pageUrl" to key, "fromRead" to true))
    }

    private fun kindOf(streamKind: String?): String = when (streamKind) {
        null -> "file"
        "parts" -> "parts"
        else -> "playlist"
    }

    private fun kindOf(o: VideoSiteInfo.Option): String = if (o.stream != null) "playlist" else if (o.audio != null) "parts" else "file"

    private fun qualityOf(name: String): Quality {
        val m = HEIGHT.find(name.replace(NAME_END, "").replace(COPY_NUMBER, ""))
        val audioOnly = SOUND_NAME.containsMatchIn(name) || (name.endsWith(".webm", ignoreCase = true) && m == null)
        if (audioOnly || m == null) return Quality(null, audioOnly, false)
        return Quality(m.groupValues[1].toInt(), false, m.groupValues[2].isNotEmpty())
    }

    /** As `pickSameOption`: the row with the saved name's height, or its sound. */
    internal fun pick(info: VideoSiteInfo.Info, name: String, bytes: Long?, stream: Boolean): VideoSiteInfo.Option? {
        val q = qualityOf(name)
        val ext = EXTENSION.find(name)?.groupValues?.get(1)?.lowercase()
        if (q.audioOnly) {
            val sound = SOUNDS[ext]
            val plain = info.options.firstOrNull { it.ext == "m4a" && it.height == null }
            if (sound == null || (sound.format == "mp3" && stream && plain?.stream != null)) return plain
            val pool = info.audioSources.filter { sound.codec == null || it.codec == sound.codec }.sortedByDescending { it.kbps ?: -1 }
            val source = (if (bytes != null && bytes > 0) pool.firstOrNull { it.estBytes == bytes } else null) ?: pool.firstOrNull() ?: return plain
            return AudioLadder.optionOf(source, AudioLadder.saveOf(source, sound.format, "variable"))
        }
        // These rows never include HDR, and its SDR row is another picture, so an HDR download waits for the screen.
        if (q.hdr) return null
        val rows = info.options.filter { it.height == q.height && it.ext != "m4a" }
        if (q.height == null) return rows.singleOrNull()
        return rows.firstOrNull { it.ext.lowercase() == ext } ?: rows.firstOrNull()
    }
}
