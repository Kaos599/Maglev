package com.maglev.engine.ui.screens.download.options

import com.maglev.engine.ui.data.DownloadPrefs
import com.maglev.engine.videosites.AudioLadder
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoSiteInfo
import kotlin.math.roundToLong

/**
 * The pure decisions of Download options, ported from utils/downloadOptions.ts, utils/videoSites.ts
 * and utils/audioLadder.ts: what the switch offers, which rows show, the "You'll get" line, the
 * file name, the subtitle picks and the read's freshness. The tests in DownloadOptionsLogicTest
 * pin them; the screen only draws their answers.
 *
 * The sound ladder itself is [AudioLadder], the same object the Quick card's background work
 * uses, so the two can never pick a different file.
 */
internal object DownloadOptionsLogic {
    /** A read is usable for a download for this long (the native read cache's own 10 minutes). */
    const val OPTIONS_FRESH_MS: Long = 10 * 60 * 1000

    /** A read never runs longer than this (the card's background job's limit). */
    const val OPTIONS_HARD_LIMIT_MS: Long = 3 * 60 * 1000

    /** The height at or under which a joined video may default to Small sound. */
    private const val SMALL_SOUND_MAX_HEIGHT = 240

    // --- the read's clock ---------------------------------------------------------------

    /** How long a read may still run, counted from [since] (the card began it) or the whole limit. */
    fun msLeftOfReadLimit(since: Long?, now: Long): Long {
        if (since == null || since > now || now - since >= OPTIONS_HARD_LIMIT_MS) return OPTIONS_HARD_LIMIT_MS
        return OPTIONS_HARD_LIMIT_MS - (now - since)
    }

    /** True while an answer read at [readAt] is less than 10 minutes old. */
    fun answerIsFresh(readAt: Long, now: Long): Boolean {
        val age = now - readAt
        return age >= 0 && age < OPTIONS_FRESH_MS
    }

    /** How long until an answer read at [readAt] goes stale; 0 when it already has. */
    fun msUntilStale(readAt: Long, now: Long): Long = maxOf(0, readAt + OPTIONS_FRESH_MS - now)

    // --- the kinds the read has ---------------------------------------------------------

    fun modeChoices(options: List<DownloadOption>, photoCount: Int = 0, videoItemCount: Int = 0): ModeChoices {
        val hasVideo = options.any { !it.row.audioOnly }
        return ModeChoices(
            hasVideo = hasVideo,
            hasAudio = options.any { it.row.audioOnly },
            hasPhoto = photoCount > 0,
            hasAll = hasVideo && photoCount > 0 && videoItemCount > 0,
        )
    }

    /**
     * The kind the screen is on: the pick when the read has it, Photo for a photos-only post, else the one
     * kind there is. A post with photos and videos opens on All until the switch is touched.
     */
    fun activeModeOf(mode: DownloadMode, choices: ModeChoices, picked: Boolean = true): DownloadMode {
        if (!choices.hasVideo && !choices.hasAudio) return DownloadMode.Photo
        if (choices.hasAll && (!picked || mode == DownloadMode.All)) return DownloadMode.All
        return when (mode) {
            DownloadMode.Photo -> if (choices.hasPhoto) DownloadMode.Photo else if (choices.hasVideo) DownloadMode.Video else DownloadMode.Audio
            DownloadMode.All -> if (choices.hasVideo) DownloadMode.Video else DownloadMode.Audio
            else -> if (!choices.hasAudio) DownloadMode.Video else if (!choices.hasVideo) DownloadMode.Audio else mode
        }
    }

    /** The switch's halves in their order: only the kinds the read has. */
    fun modeOptions(choices: ModeChoices): List<DownloadMode> =
        buildList {
            if (choices.hasAll) add(DownloadMode.All)
            if (choices.hasVideo) add(DownloadMode.Video)
            if (choices.hasAudio) add(DownloadMode.Audio)
            if (choices.hasPhoto) add(DownloadMode.Photo)
        }

    /** A row's identity across reads and language changes: its height (HDR its own), or "audio". */
    fun optionKey(option: DownloadOption): String =
        if (option.row.audioOnly) "audio" else "${option.row.height}${if (option.hdr) "hdr" else ""}"

    fun optionKey(row: VideoSiteInfo.Option, hdr: Boolean = false): String =
        if (row.audioOnly) "audio" else "${row.height}${if (hdr) "hdr" else ""}"

    // --- picking the row ----------------------------------------------------------------

    /**
     * The row the Video quality setting starts on: the tallest at or below it, else the smallest there is.
     * A setting never starts on an HDR row, nor on a row this phone can't play while another plays.
     */
    fun defaultVideoOption(options: List<DownloadOption>, quality: String): DownloadOption? {
        val allPictures = options.filter { !it.row.audioOnly }
        val pictures = if (allPictures.any { !it.row.wontPlay }) allPictures.filter { !it.row.wontPlay } else allPictures
        val videos = if (pictures.any { !it.hdr }) pictures.filter { !it.hdr } else pictures
        if (videos.isEmpty()) return null
        val cap = quality.toIntOrNull()
        val tall = videos.filter { it.row.height != null }
        if (cap == null || tall.isEmpty()) return videos.first()
        val under = tall.filter { (it.row.height ?: 0) <= cap }
        if (under.isNotEmpty()) return under.reduce { a, b -> if ((b.row.height ?: 0) > (a.row.height ?: 0)) b else a }
        return tall.reduce { a, b -> if ((b.row.height ?: 0) < (a.row.height ?: 0)) b else a }
    }

    /** Small at 144p and 240p when the track has one, else Normal. */
    fun defaultSoundQuality(option: DownloadOption?, audioOptions: List<DownloadAudioQuality>): SoundQuality {
        val height = option?.row?.height
        if (option != null && !option.row.audioOnly && height != null && height <= SMALL_SOUND_MAX_HEIGHT && audioOptions.any { it.tier == SoundQuality.Small }) {
            return SoundQuality.Small
        }
        return SoundQuality.Normal
    }

    /** The rows with the separate sound switched to [tier], keeping row ids stable. */
    fun applySoundQuality(info: DownloadInfo, tier: SoundQuality): List<DownloadOption> {
        val picked = info.audioOptions.firstOrNull { it.tier == tier } ?: info.audioOptions.firstOrNull() ?: return info.options
        return info.options.map { o ->
            val row = o.row
            when {
                row.audio != null -> {
                    val est = if (o.videoEstBytes != null && picked.estBytes != null) o.videoEstBytes + picked.estBytes else null
                    val exact = est != null && o.videoSizeExact && picked.sizeExact
                    val prefix = row.height?.let { "${it}p${if (o.hdr) " HDR" else ""}" } ?: "Video"
                    o.copy(
                        row = row.copy(audio = picked.part, estBytes = est, sizeExact = exact),
                        label = labelFor(prefix, est, exact),
                        sound = picked.tier,
                    )
                }
                row.audioOnly && !row.extractAudio ->
                    o.copy(
                        row = row.copy(video = picked.part, estBytes = picked.estBytes, sizeExact = picked.sizeExact),
                        label = labelFor("Audio only", picked.estBytes, picked.sizeExact),
                        sound = picked.tier,
                    )
                else -> o
            }
        }
    }

    /** The sound level to keep when the language changes: the same when the new language has it, else Normal before Small. */
    fun soundAfterLanguageChange(track: DownloadTrack?, current: SoundQuality): SoundQuality {
        val has = { q: SoundQuality -> track?.tiers?.contains(q) == true }
        if (has(current)) return current
        return if (has(SoundQuality.Normal)) SoundQuality.Normal else SoundQuality.Small
    }

    /** The track "Phone's language" picks: the first non-description in that language. Null with one track. */
    fun phoneTrackKey(tracks: List<DownloadTrack>, phoneLanguage: String?): String? {
        if (tracks.size < 2) return null
        val mine = phoneLanguage?.trim()?.lowercase()?.substringBefore('-') ?: "en"
        return tracks.firstOrNull { !it.isDescription && (it.language ?: "").lowercase().substringBefore('-') == mine }?.key
    }

    /** Original first, then the phone's language, then A to Z, then audio description last (the sheet's order). */
    fun orderTracks(tracks: List<DownloadTrack>, phoneLanguage: String?): List<DownloadTrack> {
        val mine = phoneLanguage?.trim()?.lowercase()?.substringBefore('-') ?: "en"
        fun group(t: DownloadTrack): Int =
            when {
                t.isDescription -> 3
                t.isOriginal -> 0
                (t.language ?: "").lowercase().substringBefore('-') == mine -> 1
                else -> 2
            }
        return tracks.sortedWith(compareBy<DownloadTrack> { group(it) }.thenBy { soundLanguageName(it) }.thenBy { it.position })
    }

    // --- the sound's words --------------------------------------------------------------

    fun soundLanguageName(t: DownloadTrack): String {
        val name = VideoSiteInfo.languageName(t.language)
        return if (name.isNotEmpty()) name else "Track ${t.position + 1}"
    }

    fun soundLanguageLabel(t: DownloadTrack): String {
        val name = soundLanguageName(t)
        return when {
            t.isDescription -> "$name · Audio description"
            t.isOriginal -> "$name (original)"
            else -> name
        }
    }

    /** The tag a row shows in the language sheet: Original at rank 10, Dubbed for other ranked tracks. */
    fun soundLanguageTag(t: DownloadTrack): String? =
        when {
            t.isDescription -> "Audio description"
            t.isOriginal -> "Original"
            t.rank != null && t.rank < 5 -> "Dubbed"
            else -> null
        }

    // --- subtitles ----------------------------------------------------------------------

    fun splitSubtitles(all: List<DownloadSubtitle>): Pair<List<DownloadSubtitle>, List<DownloadSubtitle>> =
        all.filter { !it.auto } to all.filter { it.auto }

    /** The Languages row's value: the picked names, or "None". */
    fun subtitleSummary(picked: List<String>): String =
        if (picked.isEmpty()) "None" else picked.map { VideoSiteInfo.languageName(it).ifEmpty { it } }.joinToString(", ")

    /** The languages a read starts with: the original's language, then the saved ones, own tracks only. */
    fun defaultSubtitlePicks(info: DownloadInfo, userLanguages: List<String>): List<String> {
        fun base(l: String): String = l.lowercase().substringBefore('-')
        val original = info.audioTracks.firstOrNull { it.isOriginal }?.language
        val want = (listOfNotNull(original) + userLanguages).filter { it.isNotEmpty() }.map(::base)
        val out = ArrayList<String>()
        for (w in want) {
            val hit = info.subtitles.firstOrNull { !it.auto && base(it.language) == w && it.language !in out }
            if (hit != null) out += hit.language
        }
        return out
    }

    // --- the file name ------------------------------------------------------------------

    /** Why a file name can't be used, or null when it can. */
    fun baseNameProblem(name: String): String? {
        if (name.trim().isEmpty()) return "empty"
        return if (name.contains('/') || name.contains('\\')) "slash" else null
    }

    fun nameError(problem: String?): String? =
        when (problem) {
            "empty" -> DownloadOptionsCopy.nameEmpty
            "slash" -> DownloadOptionsCopy.nameSlash
            else -> null
        }

    /** A page title made safe as a file name (the RN's cleanTitle, rule for rule). */
    fun cleanTitle(title: String): String {
        val steps =
            title
                .replace(Regex("https?://\\S+", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("[\\u0000-\\u001f\\u007f\\\\/:*?\"<>|]"), "_")
                .replace(Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]"), "")
                .replace(Regex("[ _]{2,}")) { run -> if (run.value.contains(' ')) " " else "_" }
        return steps.trim { it.isWhitespace() || it == '.' || it == '_' }
    }

    /** The name without its extension: the cleaned title, then the height ("Title 1080p"). A sound has none. */
    fun suggestedBaseName(info: DownloadInfo, option: DownloadOption): String {
        val site = cleanTitle(info.site)
        val fallback = cleanTitle(if (site.isNotEmpty() && info.base.id.isNotEmpty()) "$site ${info.base.id}" else site.ifEmpty { info.base.id }).ifEmpty { "Video" }
        val title = cleanTitle(info.title)
        val base = if (title.isNotEmpty() && baseNameProblem(title) == null) title else fallback
        val height = option.row.height
        return if (height != null && !option.row.audioOnly) "$base ${height}p${if (option.hdr) " HDR" else ""}" else base
    }

    /** A photo's name without its extension: the post's title, else the site, else "Photo". */
    fun photoBaseName(info: DownloadInfo): String {
        val title = cleanTitle(info.title)
        if (title.isNotEmpty() && baseNameProblem(title) == null) return title
        return cleanTitle(info.site).ifEmpty { "Photo" }
    }

    // --- the "You'll get" line ----------------------------------------------------------

    data class PickedSummary(val height: Int?, val estBytes: Long?, val sizeExact: Boolean, val hdr: Boolean = false, val extractAudio: Boolean = false)

    data class AudioSummary(val format: String, val rate: String?, val container: String? = null)

    data class YoullGetInput(
        val mode: DownloadMode,
        val picked: PickedSummary,
        val soundLanguage: String? = null,
        val soundQuality: SoundQuality? = null,
        val subtitleCount: Int = 0,
        /** The old MP3 quality; null unless the sound is a plain MP3 with no ladder. */
        val mp3Small: Boolean? = null,
        val audio: AudioSummary? = null,
    )

    fun pickedSummary(option: DownloadOption): PickedSummary =
        PickedSummary(option.row.height, option.row.estBytes, option.row.sizeExact, option.hdr, option.row.extractAudio)

    private val AUDIO_FORMAT_NAME = mapOf("best" to "Best", "original" to "Original", "opus" to "Opus", "m4a" to "M4A", "mp3" to "MP3")

    /** The name of an extension for "Original audio (WebM)"; the extension in capitals when unknown. */
    fun containerName(ext: String): String {
        val known = mapOf("webm" to "WebM", "m4a" to "M4A", "mp4" to "M4A", "mp3" to "MP3", "opus" to "Opus", "ogg" to "Ogg", "flac" to "FLAC", "wav" to "WAV")
        return known[ext.lowercase()] ?: ext.uppercase()
    }

    fun youllGet(p: YoullGetInput): String {
        val parts = ArrayList<String>()
        val audio = p.audio
        when {
            p.mode == DownloadMode.Audio && audio != null -> {
                parts +=
                    if (audio.format == "original") {
                        "Original audio" + (audio.container?.let { " ($it)" } ?: "")
                    } else {
                        "${AUDIO_FORMAT_NAME[audio.format] ?: audio.format} audio"
                    }
                audio.rate?.let { parts += it }
            }
            p.mode == DownloadMode.Audio && p.mp3Small != null -> {
                parts += "MP3 audio"
                parts += if (p.mp3Small) "Small quality" else "Normal quality"
            }
            p.mode == DownloadMode.Audio -> {
                parts += "M4A audio"
                p.soundQuality?.let { parts += if (it == SoundQuality.Small) "Small quality" else "Normal quality" }
            }
            else -> {
                parts += if (p.picked.height != null) "${p.picked.height}p${if (p.picked.hdr) " HDR" else ""} video" else "Video"
                p.soundLanguage?.let { parts += "$it sound" }
                if (p.subtitleCount > 0) parts += "${p.subtitleCount} ${if (p.subtitleCount == 1) "subtitle" else "subtitles"}"
            }
        }
        val est = p.picked.estBytes
        val converted = if (audio != null) audio.format == "mp3" || audio.format == "opus" else p.mp3Small != null
        val takenOut = p.mode == DownloadMode.Audio && !converted && p.picked.extractAudio
        val size =
            when {
                est == null -> "size unknown"
                takenOut -> "downloads ${VideoSiteInfo.sizeLabel(est, false)}"
                else -> VideoSiteInfo.sizeLabel(est, p.picked.sizeExact)
            }
        return "${parts.joinToString(", ")} · $size"
    }

    /** The Audio card's title when the sound is saved as MP3: the estimate with "~", or "—" when the length is unknown. */
    fun mp3RowLabel(estBytes: Long?): String =
        if (estBytes != null && estBytes > 0) "Audio only · ${VideoSiteInfo.sizeLabel(estBytes, false)}" else "Audio only · —"

    // --- the sound rung -----------------------------------------------------------------

    data class Estimate(val bytes: Long?, val exact: Boolean)

    /** The size a rung's pick writes: the source's own for a kept file, always an estimate for an MP3. */
    fun rungEstimate(rung: AudioLadder.Rung, format: String, mp3: String, durationSec: Double?): Estimate {
        if (format != "mp3") {
            val s = rung.sources.firstOrNull()
            return Estimate(s?.estBytes, s?.estBytes != null && s.sizeExact)
        }
        val fixed = AudioLadder.mp3Kbps(mp3)
        val kbps = if (fixed > 0) fixed else minOf(190, rung.sources.firstOrNull()?.kbps ?: rung.kbps ?: 190)
        val bytes = if (durationSec != null && durationSec > 0) (kbps * 1000 * durationSec / 8).roundToLong() else null
        return Estimate(bytes, false)
    }

    /** The source's kbps when a fixed MP3 bitrate is above it (a bigger file, not a better one). */
    fun mp3AboveSource(rung: AudioLadder.Rung, mp3: String): Int? {
        val fixed = AudioLadder.mp3Kbps(mp3)
        val kbps = rung.kbps
        return if (fixed > 0 && !rung.lossless && kbps != null && fixed > kbps) kbps else null
    }

    /** About how big an MP3 comes out, the old two-level quality, when the length is known. */
    fun mp3EstBytes(small: Boolean, durationSec: Double?): Long? {
        if (durationSec == null || durationSec <= 0) return null
        val kbps = if (small) 130 else 190
        return (kbps * 1000.0 / 8 * durationSec).roundToLong()
    }

    // --- the download's kind and name ---------------------------------------------------

    /** The queue quality All saves a post's videos at: the setting when the queue has it, else best (up to 1080p). */
    fun allQueueQuality(setting: String): String {
        val q = if (setting.endsWith("p")) setting else "${setting}p"
        return if (q in setOf("1080p", "720p", "480p", "360p")) q else "best"
    }

    /** The extension the saved file has, by mode: the sound ladder's, the plain MP3's, or the row's own. */
    fun outExt(mode: DownloadMode, save: AudioLadder.Save?, audioFormat: String, pickedExt: String): String =
        when {
            mode == DownloadMode.Audio && save != null -> save.ext
            mode == DownloadMode.Audio && audioFormat == "mp3" -> "mp3"
            else -> pickedExt
        }

    /** Save subtitles is on but no language is picked: Download waits and says why. */
    fun needsLanguage(mode: DownloadMode, subsOn: Boolean, subtitleCount: Int, subLangs: List<String>): Boolean =
        mode == DownloadMode.Video && subsOn && subtitleCount > 0 && subLangs.isEmpty()

    /** The duration as "4:12" or "1:02:03". */
    fun clock(sec: Double): String {
        val whole = sec.toLong()
        val h = whole / 3600
        val m = (whole % 3600) / 60
        val s = whole % 60
        fun two(n: Long): String = n.toString().padStart(2, '0')
        return if (h > 0) "$h:${two(m)}:${two(s)}" else "$m:${two(s)}"
    }

    // ---- items of a post ---------------------------------------------------------------

    /** One row of the item list: a photo, or a video of the post. */
    data class ItemRow(val position: Int, val photo: DownloadPhoto?, val video: DownloadVideoItem?)

    /** Every photo, and on All every video too, in the post's order. */
    fun itemRows(photos: List<DownloadPhoto>, videos: List<DownloadVideoItem>, all: Boolean): List<ItemRow> =
        (photos.map { ItemRow(it.position, it, null) } + if (all) videos.map { ItemRow(it.position, null, it) } else emptyList())
            .sortedBy { it.position }

    /** The ticked photos and videos: a single photo on Photo is always saved, even if it was unticked on All. */
    fun itemPicks(photos: List<DownloadPhoto>, videos: List<DownloadVideoItem>, mode: DownloadMode, itemOff: List<Int>): Pair<List<DownloadPhoto>, List<DownloadVideoItem>> {
        val photoPicks = if (photos.size == 1 && mode == DownloadMode.Photo) photos else photos.filter { it.position !in itemOff }
        val videoPicks = if (mode == DownloadMode.All) videos.filter { it.position !in itemOff } else emptyList()
        return photoPicks to videoPicks
    }

    fun itemSummary(single: Boolean, all: Boolean, photoPicks: Int, videoPicks: Int, photos: List<DownloadPhoto>): String =
        when {
            single -> DownloadPhotoCopy.youllGetOne(photos.firstOrNull()?.width, photos.firstOrNull()?.height)
            all -> DownloadPhotoCopy.youllGetItems(photoPicks, videoPicks)
            else -> DownloadPhotoCopy.youllGetSome(photoPicks)
        }

    /** "Site · 2 photos, 1 video" for the item list's head; a single photo names no counts. */
    fun itemMeta(siteName: String, single: Boolean, photoCount: Int, videoCount: Int): String {
        val counts =
            listOfNotNull(
                DownloadPhotoCopy.countPhotos(photoCount),
                if (videoCount > 0) DownloadPhotoCopy.countVideos(videoCount) else null,
            )
        return listOfNotNull(siteName.takeIf { it.isNotEmpty() }, if (single) null else counts.joinToString(", ")).joinToString(" · ")
    }

    // --- the save ---------------------------------------------------------------

    /** The folder choice as a start call says it. */
    fun saveTarget(choice: SaveChoice, detectedId: String?): SaveTarget =
        when (choice) {
            SaveChoice.Default -> SaveTarget(sort = false)
            SaveChoice.Auto -> if (detectedId != null && detectedId != "other") SaveTarget(sort = true, category = detectedId) else SaveTarget(sort = true)
            is SaveChoice.Type -> SaveTarget(sort = true, category = choice.id)
            is SaveChoice.Folder -> SaveTarget(sort = false, folder = choice.path)
        }

    /** The path and the line under it on the Save to card, as far as the Kotlin host knows the folders. */
    fun savePreview(choice: SaveChoice, root: String?, folders: Map<String, String>, detectedFolder: String?, batch: Boolean): Pair<String, String?> {
        val folder = root?.trimEnd('/') ?: ""
        return when (choice) {
            SaveChoice.Default -> folder to DownloadSaveCopy.noteDefault
            is SaveChoice.Folder -> choice.path to DownloadSaveCopy.noteOnlyThis
            is SaveChoice.Type -> "$folder/${folders[choice.id] ?: choice.id}" to null
            SaveChoice.Auto ->
                if (batch) folder to DownloadSaveCopy.noteBatchByType
                else (if (detectedFolder != null) "$folder/$detectedFolder" else folder) to null
        }
    }

    /** The folder chips: the first three saved folders, and the chosen one when it is further down. */
    fun chipsShown(saved: List<String>, choice: SaveChoice): List<String> {
        val first = saved.take(3).toMutableList()
        val path = (choice as? SaveChoice.Folder)?.path
        if (path != null && path !in first) first += path
        return first
    }

    // --- the mobile-data line -----------------------------------------------------------

    fun mobileDataLine(onMetered: Boolean, wifiOnly: Boolean, sizeBytes: Long?, exact: Boolean = true): String? {
        if (!onMetered) return null
        if (wifiOnly) return "This waits for Wi-Fi."
        if (sizeBytes == null || sizeBytes <= 0) return null
        return "You're on mobile data. This is ${VideoSiteInfo.sizeLabel(sizeBytes, exact)}."
    }

    private fun labelFor(prefix: String, est: Long?, exact: Boolean): String =
        if (est != null && est > 0) "$prefix · ${VideoSiteInfo.sizeLabel(est, exact)}" else "$prefix · —"
}

/** One download the screen starts: the link, the engine options and the stream kind when it is a playlist. */
internal data class DownloadAddPlan(val url: String, val options: Map<String, Any?>, val stream: String? = null)

/** The add-side decisions, ported from the download() body and saveChoice.ts. */
internal object DownloadAddLogic {
    /** The cleaned file name (a path is cut to its last part), or "download" when nothing is left. */
    fun sanitizeFileName(raw: String): String {
        val last = raw.split('/', '\\').lastOrNull() ?: ""
        val cleaned =
            last
                .replace(Regex("[\\u0000-\\u001f\\u007f:*?\"<>|]"), "_")
                .replace(Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]"), "")
                .trim { it == ' ' || it == '.' }
        return cleaned.ifEmpty { "download" }
    }

    /** The choice in force: the pick, or what no pick would give; a pick of "by type" is void when sorting is off. */
    fun effectiveChoice(choice: SaveChoice, sortEnabled: Boolean): SaveChoice =
        when {
            choice == SaveChoice.Auto && !sortEnabled -> SaveChoice.Default
            else -> choice
        }

    fun saveTargetFor(choice: SaveChoice, sortEnabled: Boolean, detectedId: String?): SaveTarget =
        DownloadOptionsLogic.saveTarget(effectiveChoice(choice, sortEnabled), detectedId)

    /** `{ sort, category?, folder? }`, the keys a start call reads. */
    fun saveOptions(target: SaveTarget): Map<String, Any?> =
        buildMap {
            put("sort", target.sort)
            target.category?.let { put("category", it) }
            target.folder?.let { put("folder", it) }
        }

    /** The page link of an item: the post with its place when the post has more than one item or it isn't the first. */
    fun photoPage(url: String, position: Int, count: Int): String =
        if (count > 1 || position > 1) VideoHosts.photoLink(url, position) else VideoHosts.postLink(url)

    /** `1080p` for a height, null for none (utils/stats/tag.ts videoFormat). */
    fun videoFormat(height: Int?): String? = height?.takeIf { it > 0 }?.let { "${it}p" }

    /** The Stats format of a sound save (utils/stats/tag.ts audioFormatOf). */
    fun audioFormatOf(convertTo: String?, keepsSource: Boolean, ext: String): String =
        when {
            convertTo != null -> convertTo
            keepsSource -> "original"
            ext == "opus" -> "opus"
            else -> "m4a"
        }

    /** The photo format from a file name, or null (utils/stats/media.ts photoFormatOf). */
    fun photoFormatOf(name: String): String? {
        val dot = name.lastIndexOf('.')
        if (dot < 0 || dot == name.length - 1) return null
        val ext = name.substring(dot + 1).lowercase()
        if (!Regex("^[a-z0-9]{1,5}$").matches(ext)) return null
        val f = if (ext == "jpg") "jpeg" else ext
        return f.takeIf { it in setOf("jpeg", "png", "webp", "gif") }
    }

    /** True when an add failed because the engine is stopped (utils/addErrorNotice.ts isEngineStopped). */
    fun isEngineStopped(code: String?, stopped: Boolean): Boolean = stopped || code == "NOT_INITIALIZED"

    /** The body of a stopped-engine banner: the engine's reason, or a plain fallback. */
    fun engineStoppedBody(message: String?): String {
        val m = message?.trim().orEmpty()
        if (m.isEmpty() || m.contains("isn't running")) return DownloadQueueCopy.engineStoppedNoReason
        return m
    }

    /** The line under a failed add: a sign-in code keeps its own words, everything else is the plain failure. */
    fun startFailureText(code: String?, details: DownloadErrorDetails? = null): String =
        if (DownloadErrorCopy.isSignInCode(code)) DownloadErrorCopy.body(code, details) else DownloadQueueCopy.startFailed

    /**
     * The one-file add: the engine options for the picked row, with the typed name, the folder choice,
     * the queue flags and the sound conversion's tags. Null when the screen has no row to add.
     */
    fun addPlan(ui: DownloadOptionsUi, view: DownloadOptionsView, save: DownloadSaveState, segments: Int): DownloadAddPlan? {
        val info = ui.info ?: return null
        val picked = view.picked ?: return null
        val row = picked.row
        val joined = row.audio != null
        val audioMode = view.activeMode == DownloadMode.Audio
        val audioSave = view.audioSave
        val rowM4a = row.extractAudio || row.stream != null || row.ext.lowercase() == "m4a"
        val savedConversion = audioSave?.audioFormat ?: if (view.audioFormat == "mp3") "mp3" else if (rowM4a) "m4a" else null
        val convertTo = if (audioMode && !joined) savedConversion else null
        val keepsSource = !(view.audioFormat == "m4a" || audioSave?.extractAudio == true || row.extractAudio)
        val format = if (audioMode) audioFormatOf(convertTo, keepsSource, view.outExtShown) else videoFormat(row.height)
        val target = saveTargetFor(save.choice, sortEnabled = true, detectedId = save.detectedId)
        val options = LinkedHashMap(VideoSiteInfo.addOptions(info.base, row, ui.url, null, format = format, noSite = ui.privateOpen))
        options["name"] = "${sanitizeFileName(ui.baseName.trim())}.${view.outExtShown}"
        options.putAll(saveOptions(target))
        if (ui.queuedAdd) {
            options["paused"] = true
            options["queued"] = true
        }
        if (convertTo != null) {
            options["audioFormat"] = convertTo
            if (convertTo == "mp3") options["mp3Bitrate"] = audioSave?.mp3Bitrate ?: AudioLadder.mp3Kbps(view.mp3Rate)
            options.putAll(AudioLadder.tagOptions(info.base, null))
        }
        if (!joined) {
            if (row.extractAudio && (convertTo == null || convertTo == "m4a")) options["extractAudio"] = true
            options["segments"] = segments
        }
        return DownloadAddPlan(row.video.url, options, row.stream)
    }

    /** One photo as a plain file: its own page link, the typed name and the folder. */
    fun photoPlan(ui: DownloadOptionsUi, photo: DownloadPhoto, photos: Int, save: DownloadSaveState): DownloadAddPlan? {
        val base = sanitizeFileName(ui.baseName.trim())
        val page = photoPage(ui.url, photo.position, photos)
        val target = saveTargetFor(save.choice, sortEnabled = true, detectedId = null)
        val options = LinkedHashMap(VideoSiteInfo.photoAddOptions(photo.toBase(), page, "$base.${photo.ext}", null, noSite = ui.privateOpen))
        options["stats"] = VideoSiteInfo.statsTag(photoFormatOf("x.${photo.ext}"), null, null, ui.privateOpen)
        options.putAll(saveOptions(target))
        return DownloadAddPlan(photo.url, options)
    }

    /** A post's photos (and on All its videos) through the queue. */
    fun queuePlan(
        ui: DownloadOptionsUi,
        view: DownloadOptionsView,
        prefs: DownloadPrefs,
        save: DownloadSaveState,
        signIn: SignInMode?,
    ): DownloadQueueRequest? {
        val info = ui.info ?: return null
        val all = view.activeMode == DownloadMode.All
        val base = sanitizeFileName(ui.baseName.trim())
        val target = saveTargetFor(save.choice, sortEnabled = true, detectedId = null)
        val total = view.photos.size + if (all) view.videoItems.size else 0
        val items =
            (view.photoPicks.map { it.position to true } + view.videoPicks.map { it.position to false })
                .sortedBy { it.first }
        return DownloadQueueRequest(
            title = info.title.ifEmpty { base },
            pageUrl = VideoHosts.postLink(ui.url),
            quality = if (all) DownloadOptionsLogic.allQueueQuality(prefs.streamQuality) else "photo",
            folder = target.folder,
            signIn = if (signIn == SignInMode.Off) "off" else "auto",
            usedSite = if (ui.accountSite != null && ui.accountOn) ui.accountSite else null,
            useAccount = ui.accountSite != null && ui.accountOn,
            noSite = ui.privateOpen,
            entries =
                items.map { (position, photo) ->
                    DownloadQueueEntry(
                        id = "${if (photo) "photo" else "video"}-$position",
                        title = "$base $position",
                        url = photoPage(ui.url, position, total),
                        kind = if (all) (if (photo) "photo" else "video") else null,
                    )
                },
        )
    }

    /** The photo row as the engine's own shape, for the shared add helpers. */
    private fun DownloadPhoto.toBase(): VideoSiteInfo.Photo = VideoSiteInfo.Photo(url, width, height, ext, position, preview)
}
