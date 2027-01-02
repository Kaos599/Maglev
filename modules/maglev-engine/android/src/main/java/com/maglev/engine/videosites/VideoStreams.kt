package com.maglev.engine.videosites

import com.maglev.engine.EngineHost
import com.maglev.engine.share.QuickSharePrefs

/**
 * Adds a video-site row that is a playlist (a site that only streams, such as SoundCloud) through the stream download
 * the browser's stream sheet uses: the playlist is read once (`probeStream`), then `addDownload` gets the variant as
 * `options.stream`. The work with no screen (the Quick card's background job and the playlist queue) calls this where
 * it would call `EngineHost.addDownload` for a file. The choice of variant mirrors `chooseStreamSelection` in
 * utils/videoSiteStream.ts.
 */
object VideoStreams {
    /** How long the playlist read may take, as the stream sheet's. */
    private const val PROBE_MS = 15_000L

    private fun d(v: Any?): Double = (v as? Number)?.toDouble() ?: 0.0

    /** A sound-only variant: no height and codecs that name no picture. As `isAudioOnly` in components/browser/streamChoice.ts. */
    private fun isAudioOnly(v: Map<String, Any?>): Boolean {
        val codecs = (v["codecs"] as? String)?.trim().orEmpty()
        return v["height"] == null && codecs.isNotEmpty() && !VIDEO_CODEC.containsMatchIn(codecs)
    }

    private val VIDEO_CODEC = Regex("(^|,)\\s*(avc[1-4]|hvc1|hev1|vp0?[89]|av01|dv[ah][1e]|mp4v|theora)", RegexOption.IGNORE_CASE)

    private fun tallest(list: List<Map<String, Any?>>): Map<String, Any?>? =
        list.maxWithOrNull(compareBy<Map<String, Any?>>({ d(it["height"]) }, { d(it["bandwidth"]) }))

    /** A fully specified codec must keep its profile. A generic AV1 row was ranked as 8-bit. */
    private fun codecMatches(reader: String, probe: String): Boolean {
        if (reader == probe) return true
        if ('.' in reader) return false
        val parts = probe.split('.')
        return when (reader) {
            "h264", "avc1", "avc3" -> parts[0] == "avc1" || parts[0] == "avc3" || probe == "h264"
            "av1", "av01" -> probe == "av1" || (parts[0] == "av01" && (parts.size == 1 || parts.getOrNull(3) == "08"))
            else -> probe.startsWith(reader + ".")
        }
    }

    /** A media playlist has no choices. A master must identify the reader's picture unambiguously. */
    private fun matchedPicture(variants: List<Map<String, Any?>>, picture: VideoSiteInfo.StreamPicture): Map<String, Any?>? {
        val only = variants.singleOrNull()
        if (picture.kind == "hls" && only != null && only["audio"] == "muxed" && only["height"] == null && only["codecs"] == null && d(only["bandwidth"]) == 0.0) return only
        val matches = variants.filter { v ->
            if (v["audio"] == "none") return@filter false
            if (picture.height != null && d(v["height"]) != picture.height.toDouble()) return@filter false
            if (picture.width != null && v["width"] != null && d(v["width"]) != picture.width.toDouble()) return@filter false
            if (picture.codec.isEmpty()) return@filter !isAudioOnly(v)
            (v["codecs"] as? String)?.lowercase()?.split(',')?.any { codecMatches(picture.codec, it.trim()) } == true
        }
        return matches.singleOrNull() ?: matches.singleOrNull { d(it["bandwidth"]).toLong() == picture.bandwidth }
    }

    /**
     * The `options.stream` for a probe's answer, or null when no variant or required audio track matches.
     * Match the reader picture and named audio on [part]. Without a reader picture, use [height] as
     * a preference. For [audioOnly], prefer sound-only variants and pick the highest bandwidth.
     * Without a language, mixed groups require a verified default and ordinary groups use probe order.
     */
    internal fun selection(
        probe: Map<String, Any?>,
        height: Int?,
        audioOnly: Boolean,
        part: VideoSiteInfo.Part? = null,
    ): Map<String, Any?>? {
        @Suppress("UNCHECKED_CAST")
        val variants = (probe["variants"] as? List<Map<String, Any?>>).orEmpty()
        if (variants.isEmpty()) return null
        val picture = part?.streamPicture
        val picked = (if (audioOnly) {
            val eligible = variants.filter { it["audio"] != "none" && selectionWithSound(probe, it, part) != null }
            val sounds = eligible.filter { isAudioOnly(it) }
            (if (sounds.isNotEmpty()) sounds else eligible).maxByOrNull { d(it["bandwidth"]) }
        } else if (picture != null) {
            if (picture.kind != probe["kind"]) return null
            val eligible = variants.filter { selectionWithSound(probe, it, part) != null }
            matchedPicture(eligible, picture)
        } else {
            // A sound-only rendition cannot replace a picture whose sound group is unavailable.
            val pictures = variants.filterNot(::isAudioOnly).ifEmpty { variants }
            val eligible = pictures.filter { selectionWithSound(probe, it, part) != null }
            val sized = eligible.filter { it["height"] != null }
            val preferred = if (height == null || sized.isEmpty()) {
                tallest(eligible)
            } else {
                val under = sized.filter { d(it["height"]) <= height }
                if (under.isNotEmpty()) tallest(under) else sized.minByOrNull { d(it["height"]) }
            } ?: return null
            if (preferred["audio"] == "none") {
                tallest(eligible.filter { it["height"] == preferred["height"] && it["audio"] != "none" }) ?: preferred
            } else preferred
        }) ?: return null
        if (variants.count { it["id"] == picked["id"] } != 1) return null
        return selectionWithSound(probe, picked, part)
    }

    /** Check each picture's audio group before breaking a tie on bitrate. */
    private fun selectionWithSound(
        probe: Map<String, Any?>,
        picked: Map<String, Any?>,
        part: VideoSiteInfo.Part?,
    ): Map<String, Any?>? {
        val soundConflict = part?.streamSoundConflict
        val variantId = (picked["id"] as? String)?.takeIf { it.isNotBlank() } ?: return null
        val sel = linkedMapOf<String, Any?>("kind" to probe["kind"], "variantId" to variantId)
        if (soundConflict != null && picked["audio"] != "separate") return null
        if (picked["audio"] == "separate") {
            @Suppress("UNCHECKED_CAST")
            val tracks = (probe["audio_tracks"] as? List<Map<String, Any?>>) ?: (probe["audioTracks"] as? List<Map<String, Any?>>).orEmpty()
            if (soundConflict != null || part?.language != null) {
                val language = soundConflict?.selectedLanguage ?: part?.language ?: return null
                val ids = (picked["audio_track_ids"] ?: picked["audioTrackIds"]) as? List<*>
                if (probe["kind"] == "hls" && ids == null) return null
                val scoped = ids?.toHashSet()
                // A default or a track from another variant cannot prove the reader's selected language.
                val track = tracks.singleOrNull { (scoped == null || it["id"] in scoped) && VideoSiteInfo.identifiedLanguage(it["lang"]) == language }
                val id = (track?.get("id") as? String)?.takeIf { it.isNotBlank() } ?: return null
                if ((ids != null && ids.count { it == id } != 1) || tracks.count { it["id"] == id } != 1) return null
                return sel + ("audioId" to id)
            }
            if (probe["kind"] == "hls" && ("mixed_audio" in picked || "mixedAudio" in picked)) {
                val mixed = (picked["mixed_audio"] ?: picked["mixedAudio"]) as? Map<*, *> ?: return null
                val id = (mixed["default_id"] ?: mixed["defaultId"]) as? String ?: return null
                val ids = (picked["audio_track_ids"] ?: picked["audioTrackIds"]) as? List<*> ?: return null
                if (id.isBlank() || ids.count { it == id } != 1 || tracks.count { it["id"] == id } != 1) return null
                // No language was pressed. Leave audioId absent so the engine rechecks its recorded default.
                return sel
            }
            sel["audioId"] = if (probe["kind"] == "hls" && ("audio_track_ids" in picked || "audioTrackIds" in picked)) {
                val ids = (picked["audio_track_ids"] ?: picked["audioTrackIds"]) as? List<*> ?: return null
                val group = ids.toHashSet()
                tracks.firstNotNullOfOrNull { track -> (track["id"] as? String)?.takeIf { it.isNotBlank() && it in group } } ?: return null
            } else {
                (tracks.firstOrNull()?.get("id") as? String)?.takeIf { it.isNotBlank() } ?: return null
            }
        }
        return sel
    }

    /** Resolve a network playlist before taking the work lock. Direct files need no request. */
    internal inline fun probe(audio: AudioAdd.Choice?, option: VideoSiteInfo.Option?, beforeRequest: () -> Unit): Map<String, Any?>? {
        val part = when {
            audio?.plan != null -> audio.plan.source.takeIf { it.stream != null }?.part
            audio != null -> audio.row?.takeIf { it.stream != null }?.video
            else -> option?.takeIf { it.stream != null }?.video
        } ?: return null
        beforeRequest()
        return EngineHost.probeStream(part.url, mapOf("headers" to VideoSiteInfo.engineHeaders(part)), PROBE_MS)
    }

    /**
     * Reads the row's playlist and adds the stream download with [options] (what `VideoSiteInfo.addOptions` builds, which
     * already holds the headers, page address, name and folder). Returns the engine's answer, or the probe's own error
     * (a locked playlist comes back as `SITE_PROTECTED`, an unreadable one as `SITE_NO_FORMAT`, a live one as `STREAM_LIVE`).
     * [extra] goes into the options after them (an MP3's format, bitrate, title, artist and cover).
     */
    fun add(info: VideoSiteInfo.Info, option: VideoSiteInfo.Option, pageUrl: String, folder: String?, extra: Map<String, Any?> = emptyMap(), batch: String? = null, format: String? = null, noSite: Boolean = false, account: Boolean = false, probe: Map<String, Any?>?): Map<String, Any?> =
        addStream(VideoSiteInfo.addOptions(info, option, pageUrl, folder, batch, format, noSite = noSite, account = account) + extra, option.video.url, option.height, option.audioOnly, option.video, probe)

    /**
     * The same for a playlist at [streamUrl] with the finished [opts]: the Audio plan's stream source comes in here, since
     * it is not one of the info's rows. [height] picks the picture of a master playlist; [audioOnly] takes its sound.
     */
    fun addStream(
        opts: Map<String, Any?>,
        streamUrl: String,
        height: Int?,
        audioOnly: Boolean,
        part: VideoSiteInfo.Part?,
        probe: Map<String, Any?>?,
    ): Map<String, Any?> {
        if (probe == null) return mapOf("ok" to false, "code" to "SITE_NO_FORMAT")
        // The background job and the queue word a failure by its read code, so a locked or unreadable playlist takes the
        // site codes' wording ("This video is locked", "Maglev can't save this video"); a live one keeps `STREAM_LIVE`.
        if (probe["ok"] != true) {
            return when (probe["code"]) {
                "STREAM_PROTECTED" -> probe + ("code" to VideoSites.PROTECTED)
                "STREAM_UNSUPPORTED" -> probe + ("code" to "SITE_NO_FORMAT")
                else -> probe
            }
        }
        val stream = selection(probe, height, audioOnly, part)
            ?: return mapOf("ok" to false, "code" to "SITE_NO_FORMAT", "message" to "Maglev can't save this kind of stream yet.")
        // A sound row is saved as an `.m4a`: the engine copies the sound out of the saved stream (as `startVideoSiteStream` asks).
        val withSound = if (audioOnly) opts + ("extractAudio" to true) else opts
        return EngineHost.addDownload(streamUrl, withSound + ("stream" to stream))
    }
}

/**
 * How the work with no screen (the Quick card's job and the playlist queue) adds Audio: the sound the Audio settings ask
 * for, picked by [AudioLadder.plan], or the read's own Audio only row when the plan has none. One place, so the two paths
 * can't drift apart.
 */
internal object AudioAdd {
    /** What one read will save as Audio: the planned source, or the Audio only row of the read. */
    class Choice(val prefs: QuickSharePrefs.AudioPrefs, val plan: AudioLadder.Plan?, val row: VideoSiteInfo.Option?) {
        /** The size the download itself takes, for the space check; null when the site states none. */
        val needBytes: Long? get() = plan?.source?.estBytes ?: row?.estBytes

        /** An original sound file keeps its length. Tags and conversions change it. */
        val outputBytes: Long? get() = when {
            wantsCover -> null
            plan != null -> plan.source.takeIf { it.sizeExact && it.stream == null && !plan.save.extractAudio }?.estBytes
            else -> row?.outputBytes
        }

        /** Opus, MP3 and M4A carry a title, an artist and a cover; an original file is saved exactly as it comes. */
        val wantsCover: Boolean get() = plan?.save?.audioFormat != null || (plan == null && (prefs.format == "mp3" || (row != null && AudioAdd.tagsM4a(row))))
    }

    /**
     * True when the Audio only row ends as an M4A Maglev writes (the sound taken out of a video, or a playlist's AAC
     * copied out), which then carries tags. A plain sound file of another kind is kept as it is.
     */
    internal fun tagsM4a(row: VideoSiteInfo.Option): Boolean = row.stream != null || row.extractAudio || row.ext.equals("m4a", ignoreCase = true)

    /** Null when the read has nothing Maglev can save as Audio. */
    fun choose(info: VideoSiteInfo.Info, prefs: QuickSharePrefs.AudioPrefs): Choice? {
        val plan = AudioLadder.plan(info, prefs.format, prefs.quality, prefs.mp3)
        val row = if (plan == null) VideoSiteInfo.pick(info, "audio") else null
        return if (plan == null && row == null) null else Choice(prefs, plan, row)
    }

    /**
     * Adds the download for [choice]. [coverPath] is a picture in app storage (see [CoverFetch]) or null. The caller
     * deletes the picture afterwards, whatever this returns. [extra] is merged into the add's options last (a batch's
     * `paused` and `origin`).
     */
    fun add(info: VideoSiteInfo.Info, choice: Choice, pageUrl: String, folder: String?, coverPath: String?, batch: String? = null, extra: Map<String, Any?> = emptyMap(), noSite: Boolean = false, account: Boolean = false, probe: Map<String, Any?>?): Map<String, Any?> {
        val plan = choice.plan
        if (plan != null) {
            val opts = AudioLadder.addOptions(info, plan, pageUrl, folder, coverPath, batch, noSite, account) + extra
            val source = plan.source
            return if (source.stream != null) VideoStreams.addStream(opts, source.part.url, null, true, source.part, probe)
            else EngineHost.addDownload(source.part.url, opts)
        }
        val row = choice.row ?: return mapOf("ok" to false, "code" to "SITE_NO_FORMAT")
        // No sound-only file to choose between: today's Audio only row. An M4A it ends as carries the video's title, its
        // channel and its picture as tags; an MP3 setting makes it an MP3 that carries them.
        if (choice.prefs.format != "mp3") {
            val tags: Map<String, Any?> = if (tagsM4a(row)) AudioLadder.tagOptions(info, coverPath) + ("audioFormat" to "m4a") else emptyMap()
            return if (row.stream != null) VideoStreams.add(info, row, pageUrl, folder, tags + extra, batch = batch, noSite = noSite, account = account, probe = probe)
            else EngineHost.addDownload(row.video.url, VideoSiteInfo.addOptions(info, row, pageUrl, folder, batch, noSite = noSite, account = account) + tags + extra)
        }
        val base = LinkedHashMap(VideoSiteInfo.addOptions(info, row, pageUrl, folder, batch, "mp3", noSite = noSite, account = account))
        // The converter implies the extraction, as the Download options screen sends it.
        base.remove("extractAudio")
        base["name"] = VideoSiteInfo.fileName(info, row).substringBeforeLast('.') + ".mp3"
        val mp3 = LinkedHashMap<String, Any?>()
        mp3["audioFormat"] = "mp3"
        mp3["mp3Bitrate"] = AudioLadder.mp3Kbps(choice.prefs.mp3)
        mp3.putAll(AudioLadder.tagOptions(info, coverPath))
        // The caller's options go last, as on the other routes (a playlist's track number is only sent when the read has none).
        mp3.putAll(extra)
        return if (row.stream != null) VideoStreams.addStream(base + mp3, row.video.url, row.height, true, row.video, probe)
        else EngineHost.addDownload(row.video.url, base + mp3)
    }
}
