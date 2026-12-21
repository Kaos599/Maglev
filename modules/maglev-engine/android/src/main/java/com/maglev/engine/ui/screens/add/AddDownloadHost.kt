package com.maglev.engine.ui.screens.add

/**
 * What the Add a link screen asks of the running engine and the host, and the small answers it
 * gets back. The screen never calls EngineHost itself: the host implements this in
 * EngineAddDownloadHost.kt with the same engine calls the React Native module makes.
 *
 * The answer types are plain Kotlin so the mapping from the engine's maps can be tested on the
 * JVM (AddDownloadLogicTest), and the screen's Compose can be compiled against the interface
 * alone.
 */

/** One answer from `probeUrl`/`probeStream`: the fields of `UrlProbe` (MaglevEngine.types.ts). */
internal data class ProbeAnswer(
    val ok: Boolean,
    val name: String = "",
    val size: Long? = null,
    val resumable: Boolean = false,
    val urlDisplay: String = "",
    val code: String? = null,
    val message: String? = null,
    val httpStatus: Int? = null,
)

/** One answer from `startDownload`: the new download's id, or the engine's code and words. */
internal data class AddAnswer(
    val ok: Boolean,
    val id: String = "",
    val code: String? = null,
    val message: String? = null,
)

/** One answer from a video-page read: the yt-dlp JSON, or the code and site an error screen reads. */
internal data class SiteReadAnswer(
    val ok: Boolean,
    val json: String? = null,
    val signInUsed: Boolean = false,
    val code: String? = null,
    val message: String? = null,
    val site: String? = null,
    val source: String? = null,
)

/** The picture and title a video page shows while it is read (YouTube's oEmbed page). */
internal data class SitePeek(val title: String, val channel: String?, val thumbnail: String?)

/** The engine's probe map, already camelized (`url_display` is `urlDisplay`), as [ProbeAnswer]. */
internal fun probeAnswerOf(raw: Map<String, Any?>): ProbeAnswer {
    if (raw["ok"] != true) {
        return ProbeAnswer(
            ok = false,
            code = raw["code"] as? String,
            message = raw["message"] as? String,
            httpStatus = (raw["httpStatus"] as? Number)?.toInt(),
        )
    }
    return ProbeAnswer(
        ok = true,
        name = raw["name"] as? String ?: "",
        size = (raw["size"] as? Number)?.toLong(),
        resumable = raw["resumable"] == true,
        urlDisplay = raw["urlDisplay"] as? String ?: "",
    )
}

/** The engine's add map: `{ ok, id }` or the failure envelope. */
internal fun addAnswerOf(raw: Map<String, Any?>): AddAnswer =
    AddAnswer(
        ok = raw["ok"] == true,
        id = raw["id"] as? String ?: "",
        code = raw["code"] as? String,
        message = raw["message"] as? String,
    )

/** The read map the module builds: `{ ok, json, signIn }` or a failure with optional details. */
internal fun siteReadAnswerOf(raw: Map<String, Any?>): SiteReadAnswer {
    val details = raw["details"] as? Map<*, *>
    val signIn = raw["signIn"] as? Map<*, *>
    return SiteReadAnswer(
        ok = raw["ok"] == true,
        json = raw["json"] as? String,
        signInUsed = signIn?.get("used") == true,
        code = raw["code"] as? String,
        message = raw["message"] as? String,
        site = details?.get("site") as? String,
        source = details?.get("source") as? String,
    )
}

/**
 * Everything the screen asks of the outside world. One implementation (the engine) so the
 * screen has no second source of truth, and a stub can stand in while the composable is
 * compiled or previewed without a device.
 */
internal interface AddDownloadHost {
    /** True on mobile data now: the same test Wi-Fi only uses (`EngineHost.networkState`). */
    val onMeteredNetwork: Boolean

    /** Whether an add of [sizeBytes] would not fit on the phone. Unknown sizes fit until known. */
    suspend fun doesntFit(sizeBytes: Long?): Boolean

    suspend fun probeUrl(url: String, options: Map<String, Any?> = emptyMap()): ProbeAnswer

    suspend fun probeStream(url: String, options: Map<String, Any?>): ProbeAnswer

    suspend fun startDownload(url: String, options: Map<String, Any?>): AddAnswer

    /**
     * Reads a video page. [readId] is the screen's own holder (cancel it by the same id);
     * [signIn] is null (the default), "on" (try with the account) or "off".
     */
    suspend fun readSite(url: String, readId: String, fresh: Boolean, signIn: String?): SiteReadAnswer

    /** The title, channel and picture of a video page, while it is read. Null when it has none. */
    suspend fun peekSite(url: String): SitePeek?

    /** Lets go of this screen's hold on the read [readId]. */
    suspend fun cancelRead(readId: String)

    /** Updates the video reader (the person asked, so it may use mobile data). True when it did not fail. */
    suspend fun updateReader(): Boolean

    /** Restarts the stopped engine. True when it came back. */
    suspend fun restartEngine(): Boolean

    /** What is on the clipboard now, or "" when it is empty or unreadable. */
    suspend fun clipboardText(): String

    /** Shows a one-line notice, as the RN `showNotice` does. */
    fun showNotice(title: String)
}
