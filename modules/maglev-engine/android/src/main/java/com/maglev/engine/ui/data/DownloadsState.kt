package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** utils/prefs/linkDownloads.ts KEY. */
internal const val LINK_DOWNLOADS_KEY = "maglev.linkDownloads.prefs.v1"

/** A saved payload as a map, or null when it is missing or unreadable (the hook's defaults then). */
internal fun prefsObject(raw: String?): Map<String, Any?>? {
    if (raw.isNullOrBlank()) return null
    val parsed = Json.parseObject(raw)
    return if (parsed["ok"] == false) null else parsed
}


/**
 * The settings app/settings/downloads.tsx shows and changes, the Kotlin side of the fields it
 * reads from the one payload: `storage.addWithoutAsking`, `power.autoExitOnComplete`,
 * `power.resumeAfterRestart` and `bandwidth.autoRetry` / `autoRetryDelayMin` / `autoRetryAlways`.
 *
 * The defaults are the schema's (MaglevSettings.types.ts DEFAULT_SETTINGS), so a missing field
 * reads exactly as the React Native hook reads it. The display strings are not made here: this is
 * the data, and DownloadsLogic turns it into rows.
 */
internal data class UiDownloads(
    val addWithoutAsking: Boolean = DEFAULT_ADD_WITHOUT_ASKING,
    val autoExitOnComplete: Boolean = DEFAULT_AUTO_EXIT_ON_COMPLETE,
    val resumeAfterRestart: Boolean = DEFAULT_RESUME_AFTER_RESTART,
    /** `off` or `after`; anything else saved reads as the default, as MaglevSettingsStore normalizes. */
    val autoRetry: String = DEFAULT_AUTO_RETRY,
    val autoRetryDelayMin: Int = DEFAULT_AUTO_RETRY_DELAY_MIN,
    val autoRetryAlways: Boolean = DEFAULT_AUTO_RETRY_ALWAYS,
)

// The schema's defaults (MaglevSettings.types.ts DEFAULT_SETTINGS).
internal const val DEFAULT_ADD_WITHOUT_ASKING = false
internal const val DEFAULT_AUTO_EXIT_ON_COMPLETE = false
internal const val DEFAULT_RESUME_AFTER_RESTART = true
internal const val DEFAULT_AUTO_RETRY = "after"
internal const val DEFAULT_AUTO_RETRY_DELAY_MIN = 5
internal const val DEFAULT_AUTO_RETRY_ALWAYS = false

/** The stops on the retry slider: Off, then AUTO_RETRY_DELAYS. */
internal val AUTO_RETRY_STOPS: List<Int> = listOf(0, 1, 5, 15, 30, 60)

/** One day: the longest wait the typing sheet accepts (AUTO_RETRY_MAX_MIN). */
internal const val AUTO_RETRY_MAX_MIN = 1440

/** A whole number of minutes from 1 to the max is a valid wait (isAutoRetryDelay). */
internal fun isAutoRetryDelay(minutes: Int): Boolean = minutes in 1..AUTO_RETRY_MAX_MIN

/** utils/prefs/linkDownloads.ts PART_CHOICES, in the order the slider offers them. */
internal val PART_CHOICES: List<Int> = listOf(1, 2, 4, 8, 16, 32)

/** utils/prefs/linkDownloads.ts DEFAULT_DOWNLOAD_PARTS. */
internal const val DEFAULT_DOWNLOAD_PARTS = 8

/** utils/prefs/linkDownloads.ts STREAM_CHUNK_CHOICES. */
internal val STREAM_CHUNK_CHOICES: List<Int> = listOf(3, 6, 9, 12)

/** utils/prefs/linkDownloads.ts DEFAULT_STREAM_CHUNKS. */
internal const val DEFAULT_STREAM_CHUNKS = 6

/** utils/prefs/clipboard.ts CATCH_KEY: "0" is off, anything else (or nothing) is on. */
internal const val CLIPBOARD_CATCH_KEY = "maglev.clipboard.catch.v1"

/** The fields the screen reads from the payload. */
internal fun downloadsOf(body: Map<String, Any?>): UiDownloads {
    val storage = body["storage"] as? Map<*, *>
    val power = body["power"] as? Map<*, *>
    val bandwidth = body["bandwidth"] as? Map<*, *>
    val retry = bandwidth?.get("autoRetry") as? String
    val delay = (bandwidth?.get("autoRetryDelayMin") as? Number)?.toInt()
    return UiDownloads(
        addWithoutAsking = storage?.get("addWithoutAsking") as? Boolean ?: DEFAULT_ADD_WITHOUT_ASKING,
        autoExitOnComplete = power?.get("autoExitOnComplete") as? Boolean ?: DEFAULT_AUTO_EXIT_ON_COMPLETE,
        resumeAfterRestart = power?.get("resumeAfterRestart") as? Boolean ?: DEFAULT_RESUME_AFTER_RESTART,
        autoRetry = if (retry == "off" || retry == "after") retry else DEFAULT_AUTO_RETRY,
        autoRetryDelayMin = if (delay != null && isAutoRetryDelay(delay)) delay else DEFAULT_AUTO_RETRY_DELAY_MIN,
        autoRetryAlways = bandwidth?.get("autoRetryAlways") as? Boolean ?: DEFAULT_AUTO_RETRY_ALWAYS,
    )
}

/**
 * The stored payload with [downloads] written into its three sections. A read-modify-write of
 * the one payload: every other field and the schema version stay as they were.
 */
internal fun downloadsJson(raw: String?, downloads: UiDownloads): String =
    editSettingsJson(raw) { body ->
        val storage = body.ensureObject("storage")
        storage["addWithoutAsking"] = downloads.addWithoutAsking
        val power = body.ensureObject("power")
        power["autoExitOnComplete"] = downloads.autoExitOnComplete
        power["resumeAfterRestart"] = downloads.resumeAfterRestart
        val bandwidth = body.ensureObject("bandwidth")
        bandwidth["autoRetry"] = downloads.autoRetry
        bandwidth["autoRetryDelayMin"] = downloads.autoRetryDelayMin
        bandwidth["autoRetryAlways"] = downloads.autoRetryAlways
    }

/** The nested object at [key] as an editable map, keeping every field it already has. */
private fun MutableMap<String, Any?>.ensureObject(key: String): MutableMap<String, Any?> {
    val saved = this[key] as? Map<*, *>
    val out = LinkedHashMap<String, Any?>()
    if (saved != null) for ((k, v) in saved) out[k.toString()] = v
    this[key] = out
    return out
}

/** The two link-download counts, as utils/prefs/linkDownloads.ts keeps them. */
internal data class LinkDownloadPrefs(
    val downloadParts: Int = DEFAULT_DOWNLOAD_PARTS,
    val streamChunks: Int = DEFAULT_STREAM_CHUNKS,
)

/** Anything that is not one of the allowed counts becomes the default (normalizeDownloadParts). */
internal fun normalizeDownloadParts(raw: Int?): Int = if (raw != null && raw in PART_CHOICES) raw else DEFAULT_DOWNLOAD_PARTS

/** Anything that is not one of the allowed counts becomes the default (normalizeStreamChunks). */
internal fun normalizeStreamChunks(raw: Int?): Int = if (raw != null && raw in STREAM_CHUNK_CHOICES) raw else DEFAULT_STREAM_CHUNKS

/** A tolerant parse of the saved JSON: unknown or missing fields fall back to defaults. */
internal fun linkPrefsOf(raw: String?): LinkDownloadPrefs {
    val o = prefsObject(raw) ?: return LinkDownloadPrefs()
    return LinkDownloadPrefs(
        downloadParts = normalizeDownloadParts((o["downloadParts"] as? Number)?.toInt()),
        streamChunks = normalizeStreamChunks((o["streamChunks"] as? Number)?.toInt()),
    )
}

internal fun linkPrefsJson(prefs: LinkDownloadPrefs): String =
    com.maglev.engine.util.Json.toJson(mapOf("downloadParts" to prefs.downloadParts, "streamChunks" to prefs.streamChunks))

/** utils/prefs/clipboard.ts: on unless the saved value is exactly "0". */
internal fun catchCopiedLinksOf(raw: String?): Boolean = raw != "0"

/**
 * The two auxiliary preferences of the screen, in their own kv keys exactly as the RN hooks keep
 * them: the link-download counts and the copied-link prompt. Like [SettingsHubStore], [reload] is
 * what sees a change made by the React Native screens still running.
 */
internal class DownloadsPrefsStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit = { _, _ -> },
) {
    private val _link = MutableStateFlow(LinkDownloadPrefs())
    val link: StateFlow<LinkDownloadPrefs> = _link.asStateFlow()

    private val _catchCopiedLinks = MutableStateFlow(true)
    val catchCopiedLinks: StateFlow<Boolean> = _catchCopiedLinks.asStateFlow()

    fun reload() {
        _link.value = linkPrefsOf(readSafely(LINK_DOWNLOADS_KEY))
        _catchCopiedLinks.value = catchCopiedLinksOf(readSafely(CLIPBOARD_CATCH_KEY))
    }

    /** Changes one link-download count and saves it; the other fields stay. */
    fun updateLink(transform: (LinkDownloadPrefs) -> LinkDownloadPrefs) {
        val cached = _link.value
        val next = transform(cached)
        if (next == cached) return
        // The one-writer rule (handbook/designs/ui-port.md): re-read the kv entry, then overlay only
        // the field this change made, so a count the React Native hook changed meanwhile is not put back.
        val saved =
            try {
                linkPrefsOf(read(LINK_DOWNLOADS_KEY))
            } catch (_: Exception) {
                // Unreadable: keep the last value, as the store's rule says.
                cached
            }
        val merged =
            LinkDownloadPrefs(
                downloadParts = if (next.downloadParts != cached.downloadParts) next.downloadParts else saved.downloadParts,
                streamChunks = if (next.streamChunks != cached.streamChunks) next.streamChunks else saved.streamChunks,
            )
        try {
            write(LINK_DOWNLOADS_KEY, linkPrefsJson(merged))
        } catch (_: Exception) {
            // Kept in memory for this session, as the RN hook keeps its cache.
        }
        _link.value = merged
    }

    fun setCatchCopiedLinks(on: Boolean) {
        if (on == _catchCopiedLinks.value) return
        try {
            write(CLIPBOARD_CATCH_KEY, if (on) "1" else "0")
        } catch (_: Exception) {
            // Kept in memory for this session.
        }
        _catchCopiedLinks.value = on
    }

    private fun readSafely(key: String): String? =
        try {
            read(key)
        } catch (_: Exception) {
            null
        }

    companion object {
        fun open(context: Context): DownloadsPrefsStore {
            val app = context.applicationContext
            return DownloadsPrefsStore(
                read = { key -> KvStore.get(app, key) },
                write = { key, value -> KvStore.set(app, key, value) },
            ).also { it.reload() }
        }
    }
}
