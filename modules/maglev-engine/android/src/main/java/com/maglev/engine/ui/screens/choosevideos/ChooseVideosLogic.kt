package com.maglev.engine.ui.screens.choosevideos

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI

/**
 * The pure decisions of Choose Videos, kept out of the composable so JUnit can check them:
 * reading a playlist page, the picker's lines and range, the queue's counts and summary, and
 * the sign-in error block's words and buttons. Each one mirrors its TS function in
 * utils/videoPlaylist.ts, utils/videoSites.ts or utils/signIn.ts; the parity check names them.
 */

// ---------------------------------------------------------------------------------------------
// The picker
// ---------------------------------------------------------------------------------------------

/** The qualities in the RN order, with their chip labels. */
internal fun qualityOptions(copy: PlaylistCopy): List<Pair<PlaylistQuality, String>> =
    PLAYLIST_QUALITIES.map { q ->
        q to
            when (q) {
                PlaylistQuality.Best -> copy.qualities.best
                PlaylistQuality.P720 -> copy.qualities.p720
                PlaylistQuality.P480 -> copy.qualities.p480
                PlaylistQuality.Audio -> copy.qualities.audio
            }
    }

/**
 * The Video quality setting and the default type as the starting chip. A music site's list is
 * songs: it starts on Audio. "Best" is up to 1080p, so a higher setting starts there too.
 */
internal fun defaultPlaylistQuality(setting: String?, type: String?, music: Boolean): PlaylistQuality {
    if (type == "audio" || music) return PlaylistQuality.Audio
    if (setting == "ask" || setting == "720") return PlaylistQuality.P720
    if (setting == "480" || setting == "360") return PlaylistQuality.P480
    return PlaylistQuality.Best
}

/** Plain duration (`3:45` or `1:02:03`), or an empty string when unknown. */
internal fun formatPlaylistDuration(sec: Int?): String {
    if (sec == null || sec <= 0) return ""
    val h = sec / 3600
    val m = (sec % 3600) / 60
    val s = sec % 60
    fun pad(n: Int) = n.toString().padStart(2, '0')
    return if (h > 0) "$h:${pad(m)}:${pad(s)}" else "$m:${pad(s)}"
}

/** A playlist position as the digits a file name starts with: two digits at least, as wide as the list. */
internal fun playlistNumber(position: Int, total: Int): String {
    val width = maxOf(2, maxOf(total, position).toString().length)
    return position.toString().padStart(width, '0')
}

/** The 1-based range `from`..`to` as entry indexes (0-based), or null when it isn't a valid range of [count]. */
internal fun rangeIndexes(fromText: String, toText: String, count: Int): List<Int>? {
    val from = fromText.trim().toIntOrNull() ?: return null
    val to = toText.trim().toIntOrNull() ?: return null
    if (from < 1 || to < from || to > count) return null
    return (from - 1 until to).toList()
}

/** The range sheet's error: shown once either field has something in it and the range isn't valid. */
internal fun rangeError(fromText: String, toText: String, count: Int, copy: PlaylistCopy): String? {
    if (fromText.trim().isEmpty() && toText.trim().isEmpty()) return null
    return if (rangeIndexes(fromText, toText, count) == null) copy.rangeError(count) else null
}

/** `Showing the first {shown} of {total}`, only when more pages exist and the total is known. */
internal fun showingFirst(shown: Int, more: Boolean, total: Int?, copy: PlaylistCopy): String? =
    if (more && total != null) copy.showingFirst(shown, total) else null

/** `{n} of {total} picked`. */
internal fun pickedLine(count: Int, total: Int, copy: PlaylistCopy): String = copy.picked(count, total)

/** The big button's words: the pick prompt, or the capped count. */
internal fun downloadLabel(count: Int, copy: PlaylistCopy): String =
    if (count == 0) copy.pickAtLeastOne else copy.download(minOf(count, copy.addLimit))

/** The line under the picks when more than one add takes: null while they all fit. */
internal fun capNote(count: Int, copy: PlaylistCopy): String? = if (count > copy.addLimit) copy.capNote(copy.addLimit, count) else null

/**
 * A readable name for an entry the flat read gave no title, as fallbackEntryTitle: a site whose
 * addresses end in the track's own name spells that name out; everywhere else the row says
 * "Song 3" or "Video 3" and never a raw id.
 */
internal fun fallbackEntryTitle(entryUrl: String, position: Int, music: Boolean): String {
    val uri = try {
        URI(entryUrl)
    } catch (_: Exception) {
        null
    }
    val host = uri?.host?.lowercase().orEmpty()
    var slug = ""
    if (TITLE_SLUG_HOST.matches(host)) {
        val path = uri?.path.orEmpty().trimEnd('/')
        slug = path.substringAfterLast('/')
        slug = try {
            // decodeURIComponent keeps "+" as is (it is split below); URLDecoder would turn it into a space.
            java.net.URLDecoder.decode(slug.replace("+", "%2B"), "UTF-8")
        } catch (_: Exception) {
            slug
        }
    }
    if (slug.isNotEmpty() && !slug.all { it.isDigit() } && slug.any { it.isLetter() } && slug.lowercase() !in GENERIC_SLUG) {
        return slug.split('-', '_', '+').filter { it.isNotEmpty() }
            .joinToString(" ") { w -> w.replaceFirstChar { it.titlecase() } }
    }
    return if (music) "Song $position" else "Video $position"
}

private val TITLE_SLUG_HOST = Regex("(^|\\.)(soundcloud\\.com|bandcamp\\.com)$", RegexOption.IGNORE_CASE)
private val GENERIC_SLUG =
    setOf("watch", "embed", "shorts", "live", "playlist", "video", "videos", "v", "track", "tracks", "sets", "albums", "album", "song", "songs", "player")

/** Entry availabilities that can't be downloaded (VideoSites.UNAVAILABLE_ENTRY). */
private val UNAVAILABLE_ENTRY = setOf("private", "needs_auth", "subscriber_only", "premium_only", "removed")

/** Titles yt-dlp gives an entry it can't show (VideoSites.UNAVAILABLE_TITLES). */
private val UNAVAILABLE_TITLES = setOf("[Private video]", "[Deleted video]", "[Unavailable video]")

/**
 * A clean playlist summary and entry list from the `videoSitesResolvePlaylist` JSON, as
 * buildVideoPlaylistInfo. [isMusic] names a music link (the host has the site table); it picks the
 * "Song 3" fallback title. Null when the text isn't a JSON object.
 */
internal fun buildPlaylistInfo(json: String?, isMusic: (String) -> Boolean = { false }): PlaylistInfo? {
    val r = try {
        JSONObject(json.orEmpty())
    } catch (_: Exception) {
        return null
    }
    val id = scalar(r, "id").trim()
    val rawTitle = if (r.opt("title") is String) r.optString("title").trim() else ""
    val title = cleanPlaylistTitle(rawTitle).ifEmpty { if (id.isNotEmpty()) "Playlist $id" else "Playlist" }
    val url = if (r.opt("webpage_url") is String) r.optString("webpage_url").trim() else ""
    val truncated = r.opt("truncated") == true
    val next =
        (r.opt("next") as? Number)?.toDouble()?.let { n ->
            if (n == Math.floor(n) && n > 0 && !n.isInfinite()) n.toInt() else null
        }
    val total =
        (r.opt("playlist_count") as? Number)?.toDouble()?.let { n ->
            if (n.isFinite() && n > 0) Math.round(n).toInt() else null
        }
    val rawEntries = r.optJSONArray("entries") ?: JSONArray()
    val seen = HashSet<String>()
    val entries = ArrayList<PlaylistEntry>()
    for (i in 0 until rawEntries.length()) {
        val e = rawEntries.optJSONObject(i) ?: continue
        val eid = scalar(e, "id").trim()
        val entryUrl = if (e.opt("url") is String) e.optString("url").trim() else ""
        if (!WEB_URL.containsMatchIn(entryUrl)) continue
        if (!seen.add(entryUrl)) continue
        val rawTitle = if (e.opt("title") is String) e.optString("title").trim() else ""
        val dur =
            (e.opt("duration") as? Number)?.toDouble()?.let { n ->
                if (n.isFinite() && n > 0) Math.round(n).toInt() else null
            }
        val availability = if (e.opt("availability") is String) e.optString("availability") else ""
        if (availability in UNAVAILABLE_ENTRY || rawTitle in UNAVAILABLE_TITLES) continue
        val thumb = if (e.opt("thumbnail") is String) e.optString("thumbnail").trim() else ""
        entries +=
            PlaylistEntry(
                id = eid.ifEmpty { "entry-$i" },
                title = rawTitle.ifEmpty { fallbackEntryTitle(entryUrl, entries.size + 1, isMusic(entryUrl) || isMusic(url)) },
                url = entryUrl,
                durationSec = dur,
                thumbnail = thumb.takeIf { it.startsWith("https://", ignoreCase = true) },
                unavailable = false,
            )
    }
    return PlaylistInfo(id = id, title = title, url = url, truncated = truncated, next = next, total = total, entries = entries)
}

private val WEB_URL = Regex("^https?://", RegexOption.IGNORE_CASE)

/** id and similar fields: a string as it is, a number as its digits, anything else empty. */
private fun scalar(o: JSONObject, key: String): String {
    val v = o.opt(key) ?: return ""
    return when (v) {
        is String -> v
        is Number -> v.toString()
        else -> ""
    }
}

/**
 * A title made safe for a line (as `cleanTitle` in utils/videoSites.ts and
 * `VideoSiteInfo.cleanTitle`). Kept here because VideoSiteInfo.kt needs media3, and this file
 * must stay pure for the JVM suite; the parity check compares the two regex chains.
 */
internal fun cleanPlaylistTitle(title: String): String =
    title
        .replace(Regex("https?://\\S+", RegexOption.IGNORE_CASE), " ")
        .replace(Regex("[\\u0000-\\u001f\\u007f\\\\/:*?\"<>|]"), "_")
        .replace(Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]"), "")
        .replace(Regex("[ _]{2,}")) { if (it.value.contains(' ')) " " else "_" }
        .replace(Regex("^[\\s._]+|[\\s._]+$"), "")

// ---------------------------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------------------------

@Suppress("UNCHECKED_CAST")
internal fun asStringMap(value: Any?): Map<String, Any?>? =
    (value as? Map<*, *>)?.entries?.associate { (k, v) -> k.toString() to v }

private fun asList(value: Any?): List<Any?> = (value as? List<*>)?.map { it } ?: emptyList()

private fun Map<String, Any?>.str(key: String): String? = this[key] as? String

private fun Map<String, Any?>.num(key: String): Int = (this[key] as? Number)?.toInt() ?: 0

private fun Map<String, Any?>.flag(key: String): Boolean = this[key] == true

/** One queue map (videoWorkList, linkQueueGet) as the screen reads it. */
internal fun queueOf(raw: Map<String, Any?>): VideoQueueModel {
    val counts = asStringMap(raw["counts"])?.let { c ->
        QueueCounts(
            added = c.num("added"),
            duplicate = c.num("duplicate"),
            failed = c.num("failed"),
            timeout = c.num("timeout"),
            noSpace = c.num("noSpace"),
            stopped = c.num("stopped"),
            listStopped = c.num("listStopped"),
            removed = c.num("removed"),
            waiting = c.num("waiting"),
        )
    }
    val stoppedSites = asStringMap(raw["stoppedSites"])?.mapValues { (_, v) -> v?.toString().orEmpty() } ?: emptyMap()
    val entries =
        asList(raw["entries"]).mapNotNull { item ->
            val e = asStringMap(item) ?: return@mapNotNull null
            QueueEntry(
                id = e.str("id").orEmpty(),
                title = e.str("title").orEmpty(),
                url = e.str("url").orEmpty(),
                kind = e.str("kind"),
                result = e.str("result").orEmpty(),
                code = e.str("code"),
                number = e.str("number"),
                trackNumber = (e["trackNumber"] as? Number)?.toInt(),
                totalTracks = (e["totalTracks"] as? Number)?.toInt(),
            )
        }
    val audio = asStringMap(raw["audio"])?.let { a ->
        AudioSnapshot(
            audioFormat = a.str("audioFormat").orEmpty(),
            audioQuality = a.str("audioQuality").orEmpty(),
            mp3Bitrate = a.str("mp3Bitrate").orEmpty(),
        )
    }
    return VideoQueueModel(
        id = raw.str("id").orEmpty(),
        title = raw.str("title").orEmpty(),
        pageUrl = raw.str("pageUrl").orEmpty(),
        state = raw.str("state").orEmpty(),
        batch = raw.flag("batch"),
        counts = counts,
        stoppedSites = stoppedSites,
        total = raw.num("total"),
        done = raw.num("done"),
        entries = entries,
        listStoppedBy = raw.str("listStoppedBy"),
        listStoppedSite = raw.str("listStoppedSite"),
        stoppedWhy = raw.str("stoppedWhy"),
        usedSite = raw.str("usedSite"),
        usesAccount = raw.flag("usesAccount"),
        quality = raw.str("quality"),
        signIn = raw.str("signIn"),
        folder = raw.str("folder"),
        subfolder = raw.str("subfolder"),
        noSite = raw.flag("noSite"),
        audio = audio,
    )
}

/** How many entries this queue really added. */
internal fun addedCount(entries: List<QueueEntry>): Int = entries.count { it.result == "added" }

/** How many were already in Maglev, so the queue left them alone. */
internal fun alreadyCount(entries: List<QueueEntry>): Int = entries.count { it.result == "duplicate" }

/** How many entries a finished list didn't add (retryable or not). */
internal fun notAddedCount(entries: List<QueueEntry>): Int =
    entries.count { it.result == "failed" || it.result == "timeout" || it.result == "listStopped" }

/** A failure a second read can't fix: the site blocks Maglev's reader. */
internal fun blocksRetry(code: String?): Boolean = code == "SITE_BLOCKS_READER"

/**
 * Entries that Try again starts over: the failed or timed-out ones, and the ones the list
 * stopped itself before reaching. A stopped queue retries every entry that wasn't added.
 */
internal fun retryableEntries(entries: List<QueueEntry>, queueState: String?): List<QueueEntry> =
    if (queueState == "stopped") {
        entries.filter { it.result != "added" && it.result != "duplicate" && !blocksRetry(it.code) }
    } else {
        entries.filter { (it.result == "failed" || it.result == "timeout" || it.result == "listStopped") && !blocksRetry(it.code) }
    }

/** Entries that ended asking for an account. */
internal fun needAccountCount(queue: VideoQueueModel): Int =
    queue.entries.count { it.result == "failed" && (it.code == "SITE_NEEDS_LOGIN" || it.code == "SIGN_IN_MISSING") }

/**
 * Try these with my account shows only when nothing but a missing account stopped the list
 * (or the list didn't stop itself).
 */
internal fun canTryWithAccount(queue: VideoQueueModel): Boolean {
    // The RN rule is `state === 'running'` exactly (the button is only drawn on a settled queue anyway).
    if (queue.state == "running" || needAccountCount(queue) == 0) return false
    return queue.listStoppedBy == null || queue.stoppedWhy == "account"
}

/** The results list's words by entry result, for [entryResultLabel]. */
internal fun playlistResultLabels(copy: PlaylistCopy): Map<String, String> =
    mapOf(
        "added" to copy.results.added,
        "duplicate" to copy.results.duplicate,
        "timeout" to copy.results.timeout,
        "no_space" to copy.results.noSpace,
        "stopped" to copy.results.stopped,
        "listStopped" to copy.results.listStopped,
        "waiting" to copy.results.waiting,
        "reading" to copy.results.reading,
        "adding" to copy.results.adding,
    )

/** What a queue entry's result says: the labels, or the read's own error words. */
internal fun entryResultLabel(e: QueueEntry, labels: Map<String, String>, failedByKind: Map<String, String>? = null): String {
    if (e.result == "failed") {
        val code = e.code.orEmpty()
        val ownWords = code != "SITE_FAILED" && VIDEO_SITE_MESSAGES.containsKey(code)
        val byKind = e.kind?.let { failedByKind?.get(it) }
        if (byKind != null && !ownWords) return byKind
        return VIDEO_SITE_MESSAGES[code] ?: VIDEO_SITE_MESSAGES.getValue("SITE_FAILED")
    }
    return labels[e.result].orEmpty()
}

/** What a failed link in a batch says: its check's own reason, or null to fall back to the one-link message. */
internal fun batchFailureLabel(code: String?): String? {
    if (code == "NOT_A_FILE" || code == "NOT_A_FILE_NO_VIDEO") return linkBatchCopy.notAFile
    if (code == null) return null
    return linkBatchCopy.failures[code]
}

/** The video being added in a batch: its counts say how many wait, the rest are done. */
internal fun batchDone(queue: VideoQueueModel): Int {
    val counts = queue.counts ?: return queue.done
    return maxOf(0, queue.total - counts.waiting)
}

/** The line under the headline when the list stopped itself, as listStoppedLine. */
internal fun listStoppedLine(q: VideoQueueModel): String? {
    val by = q.listStoppedBy ?: return null
    val reason =
        when (by) {
            "SIGN_IN_MISSING" -> q.listStoppedSite?.let { signInCopy.listStoppedNotSignedIn(it) }
            "SITE_RATE_LIMITED" -> signInCopy.listStoppedRateLimited(q.listStoppedSite)
            else -> signInCopy.listStoppedReasons[by]
        }
    return if (reason != null) signInCopy.queueListStoppedLine(reason) else signInCopy.queueListStopped
}

/** A batch names each site that stopped, one after another; a playlist says its one reason. */
internal fun queueStoppedLine(queue: VideoQueueModel): String? =
    if (queue.batch) {
        val sites = queue.stoppedSites.keys
        if (sites.isEmpty()) null else sites.joinToString(" ") { linkBatchCopy.siteStopped(it) }
    } else {
        listStoppedLine(queue)
    }

/** The results list's headline: a running queue counts, a finished one summarizes. */
internal fun queueHeadline(queue: VideoQueueModel, copy: PlaylistCopy): String {
    val added = if (queue.batch) queue.counts?.added ?: addedCount(queue.entries) else addedCount(queue.entries)
    val already = if (queue.batch) 0 else alreadyCount(queue.entries)
    val failed = (queue.counts?.failed ?: 0) + (queue.counts?.timeout ?: 0)
    if (!queue.batch) {
        return when {
            queue.running -> copy.adding(minOf(queue.done + 1, queue.total), queue.total)
            queue.state == "full" -> copy.summary.full(added, queue.total, already)
            queue.state == "stopped" -> copy.summary.stopped(added, queue.total, already)
            else -> copy.summary.done(added, queue.total, notAddedCount(queue.entries), already)
        }
    }
    return when {
        queue.state == "undone" -> linkBatchCopy.summaryUndone
        queue.state == "undoing" -> linkBatchCopy.removing
        queue.running -> linkBatchCopy.adding(batchDone(queue), queue.total)
        else -> linkBatchCopy.summary(added, queue.total, failed)
    }
}

/** How many entries Try again would run again (a batch offers none: it would start a playlist queue). */
internal fun retryableCount(queue: VideoQueueModel): Int = if (queue.batch) 0 else retryableEntries(queue.entries, queue.state).size

/** A settled queue's Try again label: the failed count on a done list, the plain words otherwise. */
internal fun queueRetryLabel(queue: VideoQueueModel, copy: PlaylistCopy): String? {
    val n = retryableCount(queue)
    if (n == 0) return null
    return if (queue.state == "done") copy.tryAgainFailed(n) else copy.tryAgain
}

/** One failed video can run again by itself once the list has ended. */
internal fun canRetryOne(queue: VideoQueueModel, e: QueueEntry): Boolean =
    !queue.batch && queue.settled && queue.state == "done" && (e.result == "failed" || e.result == "timeout") && !blocksRetry(e.code)

/**
 * The videoQueueStart request the picker builds: only the picked entries, the first
 * `addLimit`, each with its place in the whole list, the playlist number when the setting is
 * on and the track number (the size only when it is known).
 */
internal fun queueRequest(
    title: String,
    pageUrl: String,
    quality: PlaylistQuality,
    entries: List<PlaylistEntry>,
    picked: Set<String>,
    total: Int?,
    more: Boolean,
    prefs: VideoPrefs,
    accountSite: String?,
    useAccount: Boolean,
    copy: PlaylistCopy,
): Map<String, Any?> {
    val width = maxOf(total ?: 0, entries.size)
    val size = if (total != null) width else if (more) null else entries.size
    val list =
        entries.mapIndexedNotNull { i, e ->
            if (e.url !in picked) return@mapIndexedNotNull null
            val position = i + 1
            buildMap<String, Any?> {
                put("id", e.id)
                put("title", e.title)
                put("url", e.url)
                if (prefs.playlistNumbering) put("number", playlistNumber(position, width))
                put("trackNumber", position)
                if (size != null && size > 0) put("totalTracks", size)
            }
        }.take(copy.addLimit)
    return buildMap {
        put("title", title)
        put("pageUrl", pageUrl)
        put("quality", quality.wire)
        if (prefs.playlistFolders && title.trim().isNotEmpty()) put("subfolder", title.trim())
        if (quality == PlaylistQuality.Audio) {
            put(
                "audio",
                mapOf("audioFormat" to prefs.audioFormat, "audioQuality" to prefs.audioQuality, "mp3Bitrate" to prefs.mp3Bitrate),
            )
        }
        put("entries", list)
        // useAccount only ever travels with the site it is for.
        if (accountSite != null) {
            put("usedSite", accountSite)
            put("useAccount", useAccount)
        }
    }
}

/** The queue screen's Try again request: the entries that can run again, with what the queue started with. */
internal fun retryRequest(queue: VideoQueueModel, prefs: VideoPrefs, music: Boolean): Map<String, Any?>? {
    val again =
        retryableEntries(queue.entries, queue.state).map { e ->
            buildMap<String, Any?> {
                put("id", e.id)
                put("title", e.title)
                put("url", e.url)
                if (e.kind == "photo" || e.kind == "video") put("kind", e.kind)
                e.number?.takeIf { it.isNotEmpty() }?.let { put("number", it) }
                e.trackNumber?.takeIf { it > 0 }?.let { put("trackNumber", it) }
                e.totalTracks?.takeIf { it > 0 }?.let { put("totalTracks", it) }
            }
        }
    if (again.isEmpty()) return null
    val quality = queue.quality?.let { wire -> PLAYLIST_QUALITIES.firstOrNull { it.wire == wire } }
        ?: defaultPlaylistQuality(prefs.streamQuality, prefs.videoType, music)
    return buildMap {
        put("title", queue.title)
        put("pageUrl", queue.pageUrl)
        put("quality", quality.wire)
        queue.audio?.let { put("audio", mapOf("audioFormat" to it.audioFormat, "audioQuality" to it.audioQuality, "mp3Bitrate" to it.mp3Bitrate)) }
        queue.folder?.let { put("folder", it) }
        queue.subfolder?.let { put("subfolder", it) }
        put("signIn", queue.signIn ?: "auto")
        put("usedSite", queue.usedSite)
        if (queue.noSite) put("noSite", true)
        put("entries", again)
    }
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/** What an error screen offers. */
internal enum class VideoSiteErrorStep { Browser, Retry, Close, Update, Open }

internal data class VideoSiteErrorActions(val primary: VideoSiteErrorStep, val secondary: VideoSiteErrorStep?)

/** The main action and the second one for each read error (videoSiteErrorAction). */
internal fun videoSiteErrorAction(code: String?): VideoSiteErrorActions =
    when (code) {
        "SITE_NEEDS_LOGIN", "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SIGN_IN_PRIVATE",
        "SIGN_IN_MISSING", "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_UNAVAILABLE",
        -> VideoSiteErrorActions(VideoSiteErrorStep.Open, VideoSiteErrorStep.Close)
        "SITE_RATE_LIMITED" -> VideoSiteErrorActions(VideoSiteErrorStep.Close, null)
        "SITE_NOT_SUPPORTED", "SITE_NO_FORMAT", "SITE_STREAM_ONLY", "SITE_UNAVAILABLE", "SITE_NO_VIDEO", "PLAYLIST_EMPTY",
        -> VideoSiteErrorActions(VideoSiteErrorStep.Browser, VideoSiteErrorStep.Close)
        "SITE_PROTECTED", "SITE_UPCOMING", "SITE_SNAPCHAT_DOWN", "SITE_SNAPCHAT_STORY", "LAN_ADDRESS", "VIDEO_SITES_UNAVAILABLE",
        -> VideoSiteErrorActions(VideoSiteErrorStep.Close, null)
        "STREAM_LIVE", "SITE_JS_ENGINE_FAILED", "SITE_BLOCKS_READER",
        -> VideoSiteErrorActions(VideoSiteErrorStep.Close, VideoSiteErrorStep.Browser)
        "VIDEO_SITES_OUTDATED" -> VideoSiteErrorActions(VideoSiteErrorStep.Update, VideoSiteErrorStep.Close)
        "NETWORK" -> VideoSiteErrorActions(VideoSiteErrorStep.Retry, VideoSiteErrorStep.Close)
        else -> VideoSiteErrorActions(VideoSiteErrorStep.Retry, VideoSiteErrorStep.Browser)
    }

/** What a person reads for an error: Maglev's own copy for the code, the site named where it needs one. */
internal fun videoSiteErrorMessage(code: String?, details: VideoSiteErrorDetails? = null, post: Boolean = false): String {
    val site = details?.site?.trim()?.takeIf { it.isNotEmpty() }
    val kind = if (post) "post" else "video"
    return when (code) {
        "SITE_NEEDS_LOGIN" -> "${site ?: "This site"} only shows this $kind to people who are signed in."
        "SITE_SIGN_IN_REFUSED" ->
            if (post) {
                "Your ${site?.plus(" ") ?: ""}account can't see this post. It may be for members only or private."
            } else {
                "Your ${site?.plus(" ") ?: ""}account can't watch this video. It may be for members only or private."
            }
        "SIGN_IN_MISSING" ->
            if (details?.source == "file") {
                "The cookies file you imported has nothing for ${site ?: "this site"}."
            } else {
                "${site ?: "This site"} only shows this $kind to people who are signed in."
            }
        "SITE_RATE_LIMITED" ->
            if (site != null && site != "youtube.com") {
                "$site is limiting your account or connection for now. Try again later."
            } else {
                VIDEO_SITE_MESSAGES.getValue("SITE_RATE_LIMITED")
            }
        else -> {
            val text = VIDEO_SITE_MESSAGES[code.orEmpty()] ?: VIDEO_SITE_MESSAGES.getValue("SITE_FAILED")
            if (post && text == VIDEO_SITE_MESSAGES.getValue("SITE_FAILED")) "Couldn't read this post. Try again." else text
        }
    }
}

/** The error card's title, by what went wrong (videoReadErrorTitle). */
internal fun videoReadErrorTitle(code: String?, post: Boolean = false): String =
    when (code) {
        "NETWORK" -> "You're offline"
        "READ_TIMEOUT" -> "The site took too long"
        "SITE_UNAVAILABLE" -> "This video isn't available"
        "SITE_NEEDS_LOGIN" -> signInCopy.needsTitle
        "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SITE_RATE_LIMITED", "SIGN_IN_PRIVATE",
        "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_UNAVAILABLE",
        -> signInCopy.titles[code].orEmpty()
        "SIGN_IN_MISSING" -> signInCopy.needsTitle
        "SITE_PROTECTED" -> "Maglev can't save this video"
        "SITE_UPCOMING", "STREAM_LIVE" -> "This video isn't ready yet"
        "SITE_NO_VIDEO" -> "No video here"
        "SITE_SNAPCHAT_DOWN" -> SNAPCHAT_DOWN_TITLE
        "SITE_SNAPCHAT_STORY" -> SNAPCHAT_STORY_TITLE
        "SITE_NO_FORMAT", "SITE_STREAM_ONLY", "SITE_NOT_SUPPORTED" -> "Maglev can't save this one yet"
        "VIDEO_SITES_OUTDATED", "OUTDATED" -> "Video support needs an update"
        "VIDEO_SITES_UNAVAILABLE" -> "Video sites aren't available"
        "SITE_JS_ENGINE_FAILED" -> "Can't read YouTube on this phone"
        "SITE_BLOCKS_READER" -> "This site is blocking Maglev"
        "LAN_ADDRESS" -> "Couldn't use this link"
        else -> if (post) "Couldn't read this post" else "Couldn't read this video"
    }

/** True for the codes that carry sign-in rules. */
internal fun isSignInCode(code: String?): Boolean =
    code in
        setOf(
            "SITE_NEEDS_LOGIN", "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SITE_RATE_LIMITED",
            "SIGN_IN_PRIVATE", "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_MISSING", "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_UNAVAILABLE",
        )

// ---------------------------------------------------------------------------------------------
// The sign-in error block
// ---------------------------------------------------------------------------------------------

internal enum class SignInIcon { Lock, Clock, Warning }

internal enum class SignInButtonId {
    SignIn,
    TryWithAccount,
    AnotherAccount,
    OtherWays,
    OpenCookiesFile,
    OpenSettings,
    Retry,
    Close,
}

internal data class SignInButton(val id: SignInButtonId, val label: String, val primary: Boolean, val caption: String? = null)

/** What the block knows about your account: signInStatus, narrowed. Null when it couldn't be read. */
internal data class SignInBlockStatus(val known: Boolean, val browserAvailable: Boolean, val fileCovers: Boolean)

internal data class SignInBlockInput(
    val code: String,
    val details: VideoSiteErrorDetails? = null,
    val post: Boolean = false,
    val status: SignInBlockStatus? = null,
    val privateOnFallback: Boolean = false,
)

internal data class SignInBlockModel(
    val icon: SignInIcon,
    val title: String,
    val body: String,
    val signedInLine: String?,
    val buttons: List<SignInButton>,
    val askPrivateFirst: Boolean,
    val a11yLabel: String,
)

/** The title a sign-in code shows: SIGN_IN_MISSING from the file names the file. */
internal fun signInTitle(code: String, details: VideoSiteErrorDetails?): String =
    if (code == "SIGN_IN_MISSING" && details?.source == "file") signInCopy.notInCookiesFile else signInCopy.titles[code] ?: signInCopy.needsTitle

private fun iconFor(code: String): SignInIcon =
    when (code) {
        "SITE_RATE_LIMITED", "SITE_BLOCKED_WITH_SIGN_IN" -> SignInIcon.Clock
        "SIGN_IN_BROWSER_UNSUPPORTED" -> SignInIcon.Warning
        else -> SignInIcon.Lock
    }

private fun needsAccountButtons(site: String, status: SignInBlockStatus?): Pair<String?, List<SignInButton>> {
    val canSignIn = status?.browserAvailable ?: true
    val known = status?.known == true
    val fileCovers = status?.fileCovers == true
    val signIn = SignInButton(SignInButtonId.SignIn, signInCopy.signInTo(site), true, signInCopy.signInToCaption)
    fun tryWith(primary: Boolean) = SignInButton(SignInButtonId.TryWithAccount, signInCopy.tryWithAccount, primary)
    if (!canSignIn) {
        val other = SignInButton(SignInButtonId.OtherWays, signInCopy.otherWays, true, signInCopy.otherWaysCaption)
        return null to if (fileCovers) listOf(other, tryWith(false)) else listOf(other)
    }
    if (known) {
        return signInCopy.signedInTo(site) to
            listOf(tryWith(true), SignInButton(SignInButtonId.AnotherAccount, signInCopy.anotherAccount, false))
    }
    return null to listOf(signIn, tryWith(false))
}

/** The error block for a read that ended on a sign-in code, as signInBlock. */
internal fun signInBlock(input: SignInBlockInput): SignInBlockModel {
    val code = input.code
    val details = input.details
    val status = input.status
    val site = details?.site?.trim()?.takeIf { it.isNotEmpty() } ?: "this site"
    val title = signInTitle(code, details).let { if (input.post) it.replace(Regex("\\bvideo\\b"), "post") else it }
    val body = videoSiteErrorMessage(code, details, input.post)
    var line: String? = null
    var buttons: List<SignInButton>
    var askPrivateFirst = false
    fun close(primary: Boolean) = SignInButton(SignInButtonId.Close, signInCopy.close, primary)
    when (code) {
        "SITE_NEEDS_LOGIN", "SIGN_IN_MISSING" ->
            if (code == "SIGN_IN_MISSING" && details?.source == "file") {
                buttons = listOf(SignInButton(SignInButtonId.OpenCookiesFile, signInCopy.openCookiesFile, true), close(false))
            } else {
                val (l, b) = needsAccountButtons(site, if (code == "SIGN_IN_MISSING" && status != null) status.copy(known = false) else status)
                line = l
                buttons = b
                askPrivateFirst = input.privateOnFallback && buttons.any { it.id == SignInButtonId.SignIn || it.id == SignInButtonId.AnotherAccount }
            }
        "SITE_SIGN_IN_REFUSED" -> {
            val canSignIn = status?.browserAvailable ?: true
            buttons =
                listOf(
                    close(true),
                    if (canSignIn) {
                        SignInButton(SignInButtonId.AnotherAccount, signInCopy.anotherAccount, false)
                    } else {
                        SignInButton(SignInButtonId.OtherWays, signInCopy.otherWays, false)
                    },
                )
            askPrivateFirst = input.privateOnFallback && canSignIn
        }
        "SITE_BLOCKED_WITH_SIGN_IN" -> buttons = listOf(close(true), SignInButton(SignInButtonId.Retry, signInCopy.tryAgain, false))
        "SITE_RATE_LIMITED" -> buttons = listOf(close(true))
        "SIGN_IN_PRIVATE" -> buttons = listOf(SignInButton(SignInButtonId.OpenSettings, signInCopy.openSettings, true), close(false))
        "SIGN_IN_BROWSER_UNSUPPORTED" -> buttons = listOf(SignInButton(SignInButtonId.OtherWays, signInCopy.otherWays, true), close(false))
        "SIGN_IN_FILE_UNREADABLE" -> buttons = listOf(SignInButton(SignInButtonId.OpenCookiesFile, signInCopy.openCookiesFile, true), close(false))
        else -> buttons = listOf(SignInButton(SignInButtonId.Retry, signInCopy.tryAgain, true), close(false))
    }
    val a11yLabel = listOfNotNull(title, body, line).joinToString(". ").replace("..", ".")
    return SignInBlockModel(
        icon = iconFor(code),
        title = title,
        body = body,
        signedInLine = line,
        buttons = buttons,
        askPrivateFirst = askPrivateFirst,
        a11yLabel = a11yLabel,
    )
}

// ---------------------------------------------------------------------------------------------
// The sign-in tab and the read id
// ---------------------------------------------------------------------------------------------

/** The page the sign-in tab opens first: YouTube's own. */
internal const val YOUTUBE_SIGN_IN_PAGE =
    "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F"

/** The page the sign-in tab opens: YouTube's own, else the video's page when it belongs to the site, else the site's home. */
internal fun signInPageFor(site: String, pageUrl: String?): String {
    if (site == "youtube.com") return YOUTUBE_SIGN_IN_PAGE
    if (pageUrl != null && WEB_URL.containsMatchIn(pageUrl)) {
        val host =
            try {
                URI(pageUrl).host?.lowercase()
            } catch (_: Exception) {
                null
            }
        if (host != null && (host == site || host.endsWith(".$site"))) return pageUrl
    }
    return "https://$site/"
}

/**
 * The native read this screen is waiting on, so leaving the screen or starting another read can
 * stop it. The same shape the RN makes: `playlist-<time base36>-<six random base36 chars>`.
 */
internal fun newReadId(nowMs: Long, random: String): String = "playlist-${nowMs.toString(36)}-${random.take(6)}"
