package com.maglev.engine.ui.data

/**
 * The saved defaults Download options starts from. It reads the same payloads the React
 * Native hooks read, with their tolerant defaults (utils/prefs/browser.ts,
 * MaglevSettings.types.ts, utils/prefs/linkDownloads.ts): nothing is invented, an unknown
 * value falls back to the hook's default.
 *
 * This is a read of the one kv store, not a second copy: the store around it is the same
 * SettingsHubStore payload and the same browser and link-download keys.
 */
internal data class DownloadPrefs(
    val videoType: String = "video",
    val streamQuality: String = "1080",
    val soundLanguage: String = "original",
    val audioQuality: String = "best",
    val audioFormat: String = "best",
    val mp3Bitrate: String = "variable",
    val embedInVideo: Boolean = true,
    val subtitleLanguages: List<String> = emptyList(),
    val wifiOnly: Boolean = false,
    val sortByType: Boolean = true,
    val typeFolders: Map<String, String> = DEFAULT_TYPE_FOLDERS,
    val downloadFolder: String? = null,
    val downloadParts: Int = 8,
    /** The phone's language, for the "Phone's language" sound pick. */
    val phoneLanguage: String? = null,
)

/** modules/maglev-engine/src/sortFolders.ts DEFAULT_SORT_FOLDERS, by its keys. */
internal val DEFAULT_TYPE_FOLDERS: Map<String, String> =
    mapOf(
        "videos" to "Videos",
        "music" to "Music",
        "documents" to "Documents",
        "archives" to "Archives",
        "apps" to "Apps",
        "images" to "Images",
        "other" to "Other",
    )

/** utils/prefs/browser.ts STREAM_QUALITIES. */
internal val STREAM_QUALITIES: Set<String> = setOf("2160", "1440", "1080", "720", "480", "360", "ask")

/** utils/prefs/browser.ts VIDEO_TYPES. */
internal val VIDEO_TYPES: Set<String> = setOf("video", "audio")

/** utils/prefs/browser.ts SOUND_LANGUAGES. */
internal val SOUND_LANGUAGES: Set<String> = setOf("original", "phone")

/** utils/audioLadder.ts AUDIO_FORMATS. */
internal val AUDIO_FORMATS: Set<String> = setOf("best", "original", "opus", "m4a", "mp3")

/** utils/audioLadder.ts AUDIO_QUALITIES. */
internal val AUDIO_QUALITIES: Set<String> = setOf("best", "160", "128", "96", "64", "smallest")

/** utils/audioLadder.ts MP3_BITRATES. */
internal val MP3_BITRATES: Set<String> = setOf("variable", "320", "256", "192", "128", "96")

/** utils/prefs/linkDownloads.ts PART_CHOICES. */
internal val DOWNLOAD_PART_CHOICES: Set<Int> = setOf(1, 2, 4, 8, 16, 32)

/**
 * Every field of [DownloadPrefs] from the raw saved strings, one read each:
 * [settings] is the one settings payload, [browser] the browser prefs key and [link] the
 * link-download prefs key. A missing or unreadable payload keeps that field's default.
 */
internal fun downloadPrefs(
    settings: Map<String, Any?>,
    browser: String?,
    link: String?,
    phoneLanguage: String? = null,
): DownloadPrefs {
    val defaults = DownloadPrefs(phoneLanguage = phoneLanguage)
    val b = prefsObject(browser) ?: emptyMap()
    val l = prefsObject(link) ?: emptyMap()
    val network = settings["network"] as? Map<*, *>
    val subtitles = settings["subtitles"] as? Map<*, *>
    val storage = settings["storage"] as? Map<*, *>
    val sort = storage?.get("sortByType") as? Map<*, *>
    val folder = settings["downloadFolder"] as? Map<*, *>
    val savedFolders = sort?.get("folders") as? Map<*, *>
    val folders =
        if (savedFolders == null) {
            defaults.typeFolders
        } else {
            defaults.typeFolders.mapValues { (key, fallback) -> (savedFolders[key] as? String)?.takeIf { it.isNotBlank() } ?: fallback }
        }
    val langs = (subtitles?.get("languages") as? List<*>)?.filterIsInstance<String>().orEmpty()
    val parts = (l["downloadParts"] as? Number)?.toInt()
    return DownloadPrefs(
        videoType = (b["videoType"] as? String)?.takeIf { it in VIDEO_TYPES } ?: defaults.videoType,
        streamQuality = (b["streamQuality"] as? String)?.takeIf { it in STREAM_QUALITIES } ?: defaults.streamQuality,
        soundLanguage = (b["soundLanguage"] as? String)?.takeIf { it in SOUND_LANGUAGES } ?: defaults.soundLanguage,
        audioQuality = (b["audioQuality"] as? String)?.takeIf { it in AUDIO_QUALITIES } ?: defaults.audioQuality,
        audioFormat = (b["audioFormat"] as? String)?.takeIf { it in AUDIO_FORMATS } ?: defaults.audioFormat,
        mp3Bitrate = (b["mp3Bitrate"] as? String)?.takeIf { it in MP3_BITRATES } ?: defaults.mp3Bitrate,
        // `o.embedInVideo !== false`: missing means on.
        embedInVideo = b["embedInVideo"] != false,
        subtitleLanguages = langs,
        wifiOnly = network?.get("wifiOnly") as? Boolean ?: defaults.wifiOnly,
        // MaglevSettingsStore sanitizes a saved payload: `enabled` is true only when saved true, so
        // an older payload loads sorting off. With no payload at all the fresh default is on.
        sortByType = if (settings.isEmpty()) defaults.sortByType else sort?.get("enabled") as? Boolean ?: false,
        typeFolders = folders,
        downloadFolder = (folder?.get("displayName") as? String)?.takeIf { it.isNotBlank() },
        downloadParts = parts?.takeIf { it in DOWNLOAD_PART_CHOICES } ?: defaults.downloadParts,
        phoneLanguage = phoneLanguage,
    )
}
