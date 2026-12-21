package com.maglev.engine.ui.screens.download.options

import com.maglev.engine.videosites.AudioLadder
import com.maglev.engine.videosites.VideoSiteInfo

/**
 * The shapes the Download options screen reads and writes.
 *
 * The engine's own types are reused, never copied: a quality row is [VideoSiteInfo.Option], a
 * sound file is [AudioLadder.Source] and a sound rung is [AudioLadder.Rung]. What is added here
 * is what the React Native screen's read answer carries and [VideoSiteInfo.Info] does not: the
 * sound tracks, the subtitles, the sound-quality tiers and the site's sign-in answer.
 */

/** Where the screen is: waiting for a tap, reading, showing the choices, or ending on an error. */
internal enum class DownloadPhase { Ask, Reading, Open, Error }

/** What one download saves: the picture and sound, the sound alone, a post's photos, or every item of a post. */
internal enum class DownloadMode(val wire: String) {
    All("all"),
    Video("video"),
    Audio("audio"),
    Photo("photo"),
    ;

    companion object {
        /** The saved browser setting (`video` or `audio`); anything else reads as Video. */
        fun fromWire(value: String?): DownloadMode = if (value == "audio") Audio else Video
    }
}

/** The old two-level sound choice of a joined video, kept for the Small/Normal chips. */
internal enum class SoundQuality(val wire: String) {
    Small("small"),
    Normal("normal"),
}

/** One sound-quality chip of the track in use (#352): its file, size and spoken label. */
internal data class DownloadAudioQuality(
    val tier: SoundQuality,
    val label: String,
    val estBytes: Long?,
    val sizeExact: Boolean,
    val part: VideoSiteInfo.Part,
)

/** One sound language. [tiers] are the qualities that language offers. */
internal data class DownloadTrack(
    val key: String,
    val language: String?,
    val position: Int,
    val isOriginal: Boolean,
    val isDescription: Boolean,
    val rank: Int?,
    val tiers: List<SoundQuality> = emptyList(),
)

/** One subtitle track: the site's own ([auto] false) or one it made automatically. */
internal data class DownloadSubtitle(val language: String, val auto: Boolean)

/** One photo of a post, in the post's order (1-based, counting the videos too). */
internal data class DownloadPhoto(
    val url: String,
    val width: Int?,
    val height: Int?,
    val ext: String,
    val position: Int,
    val preview: String,
)

/** Where a post's video sits: its place in the post and what the row shows. */
internal data class DownloadVideoItem(val position: Int, val thumbnail: String?, val durationSec: Double?)

/** One row of the quality list: the engine's option plus what the screen shows about it. */
internal data class DownloadOption(
    val row: VideoSiteInfo.Option,
    val label: String,
    val hdr: Boolean = false,
    /** The sound tier this row uses, when the sound is its own file. */
    val sound: SoundQuality? = null,
    /** The row's size when the sound tier is switched (its picture plus that sound), or null. */
    val videoEstBytes: Long? = null,
    val videoSizeExact: Boolean = false,
)

/** A read answer the choices are built from: the engine's [base] info plus the lists the screen shows. */
internal data class DownloadInfo(
    val base: VideoSiteInfo.Info,
    val options: List<DownloadOption>,
    val audioTracks: List<DownloadTrack> = emptyList(),
    val trackKey: String? = null,
    val subtitles: List<DownloadSubtitle> = emptyList(),
    val audioOptions: List<DownloadAudioQuality> = emptyList(),
    /** The site's name for the head, from the host's list ("YouTube"); null to name it from the link. */
    val siteName: String? = null,
) {
    val title: String get() = base.title
    val site: String get() = base.site
    val durationSec: Double? get() = base.durationSec
    val thumbnail: String? get() = base.thumbnail
    val photos: List<DownloadPhoto> get() = base.photos.map { DownloadPhoto(it.url, it.width, it.height, it.ext, it.position, it.preview) }
    val videoItems: List<DownloadVideoItem> get() = base.videoItems.map { DownloadVideoItem(it.position, it.thumbnail, it.durationSec) }
    val audioSources: List<AudioLadder.Source> get() = base.audioSources

    /** The track the rows use. */
    val track: DownloadTrack? get() = audioTracks.firstOrNull { it.key == trackKey }
}

/** A failed read's details: the site, and where an account would have come from. */
internal data class DownloadErrorDetails(val site: String? = null, val source: String? = null)

/** The account the read used, as the engine reports it. */
internal data class SignInUse(val used: Boolean, val site: String?)

/** One read answer: the parsed info, or the code and details of the failure. [readAt] is when the engine read it. */
internal data class ReadAnswer(
    val ok: Boolean,
    val info: DownloadInfo? = null,
    val readAt: Long = 0,
    val code: String? = null,
    val details: DownloadErrorDetails? = null,
    val signIn: SignInUse? = null,
)

/** One add answer: a started download's id, or the code and message of the failure. */
internal data class AddAnswer(
    val ok: Boolean,
    val id: String? = null,
    val code: String? = null,
    val message: String? = null,
    /** The engine is stopped, so the add failed for that reason (its banner offers Start the downloader). */
    val engineStopped: Boolean = false,
)

/** Where a download goes, as the Save to card offers it. */
internal sealed interface SaveChoice {
    data object Default : SaveChoice

    data object Auto : SaveChoice

    data class Type(val id: String) : SaveChoice

    data class Folder(val path: String) : SaveChoice
}

/** What a start call receives for the folder. */
internal data class SaveTarget(val sort: Boolean, val category: String? = null, val folder: String? = null)

/** Where this download goes, as the Save to card keeps it: the pick, the folders it offers and whether the pick is gone. */
internal data class DownloadSaveState(
    val choice: SaveChoice = SaveChoice.Auto,
    val savedFolders: List<String> = emptyList(),
    val savedLabels: List<String> = emptyList(),
    val root: String? = null,
    /** The type Maglev read from the file, for "by type" (`videos`, `music`...). */
    val detectedId: String? = null,
    val detectedFolder: String? = null,
    /** The picked folder can no longer be written (moved, deleted, access removed). */
    val blocked: Boolean = false,
    val offerDefault: Boolean = true,
    /** Sort by type is on, so a type choice can be said. */
    val sortEnabled: Boolean = true,
    val typeFolders: Map<String, String> = emptyMap(),
)

/** Free space for the folder, from the host. */
internal data class FreeSpace(val freeBytes: Long, val totalBytes: Long)

/** The admission answer the space banner reads. */
internal data class Admission(
    val doesntFit: Boolean = false,
    val line: String? = null,
    val holderName: String? = null,
    val holderId: String? = null,
)

/** The sign-in choice for this read: on, off, or automatic (the engine decides). */
internal enum class SignInMode(val wire: String) {
    Auto("auto"),
    On("on"),
    Off("off"),
    ;

    companion object {
        /** The route's saved value; anything else is automatic. */
        fun fromWire(value: String?): SignInMode = when (value) {
            "on" -> On
            "off" -> Off
            else -> Auto
        }
    }
}

/** Everything the screen keeps between two changes, the Compose shape of the RN screen's useState set. */
internal data class DownloadOptionsUi(
    val url: String = "",
    val holder: String? = null,
    val since: Long? = null,
    val handoff: Boolean = false,
    val account: SignInMode? = null,
    val fresh: Boolean = false,
    val privateOpen: Boolean = false,
    val phase: DownloadPhase = DownloadPhase.Ask,
    val errorCode: String? = null,
    val errorText: String? = null,
    val errorDetails: DownloadErrorDetails? = null,
    val info: DownloadInfo? = null,
    val readAt: Long = 0,
    val trackKey: String? = null,
    val tier: SoundQuality? = null,
    val pickKey: String? = null,
    val mode: DownloadMode = DownloadMode.Video,
    val formatPick: String? = null,
    val rungPick: RungPick? = null,
    val mp3Pick: String? = null,
    val itemOff: List<Int> = emptyList(),
    val modeTouched: Boolean = false,
    val baseName: String = "",
    val nameTouched: Boolean = false,
    val subsOn: Boolean = false,
    val subLangs: List<String> = emptyList(),
    val langOpen: Boolean = false,
    val subsOpen: Boolean = false,
    val adding: Boolean = false,
    val addError: String? = null,
    val addStopped: Boolean = false,
    val queuedAdd: Boolean = false,
    val refresh: Boolean = false,
    val signInUse: SignInUse? = null,
    val accountSite: String? = null,
    val accountOn: Boolean = false,
    val startAfterRead: Boolean = false,
    val startTick: Int = 0,
    val queuedAfterRead: Boolean = false,
    /** The link is a post on a photo site, so its errors say "post". */
    val post: Boolean = false,
)

/** A rung pick: the bitrate and whether it is lossless, so the rung is found again after a rebuild. */
internal data class RungPick(val kbps: Int?, val lossless: Boolean)

/** One entry of a playlist queue: a photo or a video of a post. */
internal data class DownloadQueueEntry(val id: String, val title: String, val url: String, val kind: String?)

/** A post's photos (and videos) saved through the playlist queue. */
internal data class DownloadQueueRequest(
    val title: String,
    val pageUrl: String,
    val quality: String,
    val folder: String? = null,
    val signIn: String = "auto",
    val usedSite: String? = null,
    val useAccount: Boolean = false,
    val noSite: Boolean = false,
    val entries: List<DownloadQueueEntry> = emptyList(),
)

/** What the switch offers for this read. */
internal data class ModeChoices(
    val hasVideo: Boolean,
    val hasAudio: Boolean,
    val hasPhoto: Boolean,
    val hasAll: Boolean,
)
