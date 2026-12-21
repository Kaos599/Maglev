package com.maglev.engine.ui.screens.choosevideos

/**
 * The data Choose Videos draws, typed once so the screen, its logic and its host agree.
 *
 * These are the shapes the bridge already sends (VideoQueue, VideoPlaylistInfo in
 * modules/maglev-engine/src/MaglevEngine.types.ts and utils/videoPlaylist.ts), read from the same
 * Kotlin sources: no field is invented, and an unknown value keeps its unknown default.
 */

/** One quality chip: `best` is up to 1080p, `audio` saves the sound only. */
internal enum class PlaylistQuality(val wire: String) {
    Best("best"),
    P720("720p"),
    P480("480p"),
    Audio("audio"),
}

/** The qualities in the RN order (PLAYLIST_QUALITIES). */
internal val PLAYLIST_QUALITIES: List<PlaylistQuality> =
    listOf(PlaylistQuality.Best, PlaylistQuality.P720, PlaylistQuality.P480, PlaylistQuality.Audio)

/** One video of a playlist, as buildVideoPlaylistInfo makes it. */
internal data class PlaylistEntry(
    val id: String,
    val title: String,
    val url: String,
    val durationSec: Int?,
    val thumbnail: String?,
    val unavailable: Boolean,
)

/** A playlist page and its summary. `next` is null when Kotlin did not say where the next page starts. */
internal data class PlaylistInfo(
    val id: String,
    val title: String,
    val url: String,
    val truncated: Boolean,
    val next: Int?,
    val total: Int?,
    val entries: List<PlaylistEntry>,
)

/** What an entry's result says, for the results list. */
internal data class QueueEntry(
    val id: String,
    val title: String,
    val url: String,
    /** In a batch, what the link is: file, torrent, stream, link or video. */
    val kind: String?,
    val result: String,
    val code: String?,
    /** The playlist position ("01") the file name starts with. */
    val number: String? = null,
    /** The entry's place in the whole list and the list's size, kept on a Try again. */
    val trackNumber: Int? = null,
    val totalTracks: Int? = null,
)

/** A batch's counts by result (LinkQueueCounts). Absent for a playlist queue. */
internal data class QueueCounts(
    val added: Int = 0,
    val duplicate: Int = 0,
    val failed: Int = 0,
    val timeout: Int = 0,
    val noSpace: Int = 0,
    val stopped: Int = 0,
    val listStopped: Int = 0,
    val removed: Int = 0,
    val waiting: Int = 0,
)

/** The Audio settings a queue was started with, kept so Try again keeps them. */
internal data class AudioSnapshot(val audioFormat: String, val audioQuality: String, val mp3Bitrate: String)

/** One queue (or link batch) as `videoWorkList` / `linkQueueGet` send it. */
internal data class VideoQueueModel(
    val id: String,
    val title: String,
    val pageUrl: String,
    val state: String,
    val batch: Boolean = false,
    val counts: QueueCounts? = null,
    val stoppedSites: Map<String, String> = emptyMap(),
    val total: Int = 0,
    val done: Int = 0,
    val entries: List<QueueEntry> = emptyList(),
    val listStoppedBy: String? = null,
    val listStoppedSite: String? = null,
    val stoppedWhy: String? = null,
    val usedSite: String? = null,
    val usesAccount: Boolean = false,
    val quality: String? = null,
    val signIn: String? = null,
    val folder: String? = null,
    val subfolder: String? = null,
    val noSite: Boolean = false,
    val audio: AudioSnapshot? = null,
) {
    /** A batch is also live while it waits for Wi-Fi and while it removes what Undo took back. */
    val running: Boolean
        get() = state == "running" || state == "waitingNetwork" || state == "undoing"

    val settled: Boolean
        get() = !running
}

/** A failed read's details: the site, and where the account would have come from. */
internal data class VideoSiteErrorDetails(val site: String? = null, val source: String? = null)

/** One playlist read's answer, the bridge envelope typed. */
internal data class PlaylistRead(
    val ok: Boolean,
    val json: String? = null,
    val code: String? = null,
    val details: VideoSiteErrorDetails? = null,
    val signInUsed: Boolean = false,
    val signInSite: String? = null,
)

/** signInStatus, narrowed to what this screen reads. */
internal data class SignInAnswer(
    val ok: Boolean = false,
    val listed: Boolean = false,
    val declined: Boolean = false,
    val known: Boolean = false,
    val browserAvailable: Boolean = true,
    val fileCovers: Boolean = false,
)

/** videoQueueStart / videoQueueRetryFailed / linkQueueGet and the rest: ok, or the code that refused it. */
internal data class EngineAnswer(
    val ok: Boolean,
    val id: String = "",
    val code: String? = null,
    val details: VideoSiteErrorDetails? = null,
    val queue: VideoQueueModel? = null,
    val queues: List<VideoQueueModel> = emptyList(),
)

/** The browser prefs this screen reads (utils/prefs/browser.ts BrowserPrefs, with its defaults). */
internal data class VideoPrefs(
    val videoType: String = "video",
    val streamQuality: String = "1080",
    val audioQuality: String = "best",
    val audioFormat: String = "best",
    val mp3Bitrate: String = "variable",
    val playlistFolders: Boolean = true,
    val playlistNumbering: Boolean = true,
    val privateBrowsing: Boolean = false,
)
