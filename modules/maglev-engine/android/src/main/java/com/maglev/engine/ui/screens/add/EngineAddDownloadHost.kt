package com.maglev.engine.ui.screens.add

import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import com.maglev.engine.EngineHost
import com.maglev.engine.share.QuickShareAdd
import com.maglev.engine.util.Json
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.YouTubePeek
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Add a link's host, over the running engine: the same EngineHost and VideoSites calls the React
 * Native module makes (probeUrl, probeStream, addDownload, VideoSites.read/peek/cancel/update,
 * restartEngine), so the Compose screen and the RN screens get one answer, never a second read.
 *
 * Blocking engine work runs on the IO dispatcher; the clipboard and the notice run where the
 * screen calls them (the main thread).
 */
internal class EngineAddDownloadHost(context: Context) : AddDownloadHost {
    private val app = context.applicationContext

    override val onMeteredNetwork: Boolean
        get() = EngineHost.networkState()["metered"] == true

    /** The same admission rule the quick share card uses, so "not enough space" means one thing. */
    override suspend fun doesntFit(sizeBytes: Long?): Boolean =
        if (sizeBytes == null) {
            false
        } else {
            withContext(Dispatchers.IO) { QuickShareAdd.lowSpace(sizeBytes) != null }
        }

    override suspend fun probeUrl(url: String, options: Map<String, Any?>): ProbeAnswer =
        withContext(Dispatchers.IO) {
            probeAnswerOf(Json.camelize(EngineHost.probeUrl(url, options, PROBE_MS)) as Map<String, Any?>)
        }

    override suspend fun probeStream(url: String, options: Map<String, Any?>): ProbeAnswer =
        withContext(Dispatchers.IO) {
            probeAnswerOf(Json.camelize(EngineHost.probeStream(url, options, PROBE_MS)) as Map<String, Any?>)
        }

    override suspend fun startDownload(url: String, options: Map<String, Any?>): AddAnswer =
        withContext(Dispatchers.IO) {
            addAnswerOf(Json.camelize(EngineHost.addDownload(url, options)) as Map<String, Any?>)
        }

    /**
     * The answer the RN module builds around VideoSites.read: the read's JSON, or the failure
     * envelope with its code and details. The error codes are VideoSites' own constants.
     */
    override suspend fun readSite(url: String, readId: String, fresh: Boolean, signIn: String?): SiteReadAnswer =
        withContext(Dispatchers.IO) {
            VideoSites.reserve(readId)
            val raw: Map<String, Any?> = try {
                val answer = VideoSites.read(app, url, readId, fresh, null, signIn)
                linkedMapOf("ok" to true, "json" to answer.json, "signIn" to answer.signIn.toMap())
            } catch (e: VideoSites.VideoSitesException) {
                Json.failure(e.code, e.message ?: e.code, e.details())
            } catch (t: Throwable) {
                Json.failure(VideoSites.FAILED, "Couldn't read this video. Try again.")
            }
            siteReadAnswerOf(raw)
        }

    override suspend fun peekSite(url: String): SitePeek? =
        withContext(Dispatchers.IO) {
            try {
                YouTubePeek.peek(url)?.let { SitePeek(it.title, it.channel, it.thumbnail) }
            } catch (t: Throwable) {
                null
            }
        }

    override suspend fun cancelRead(readId: String) {
        withContext(Dispatchers.IO) { VideoSites.cancel(readId) }
    }

    override suspend fun updateReader(): Boolean =
        withContext(Dispatchers.IO) {
            try {
                VideoSites.update(app, true).status != VideoSites.UPDATE_FAILED
            } catch (t: Throwable) {
                false
            }
        }

    override suspend fun restartEngine(): Boolean =
        withContext(Dispatchers.IO) { EngineHost.restartEngine()["ok"] == true }

    override suspend fun clipboardText(): String {
        val manager = app.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return ""
        return manager.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(app)?.toString().orEmpty()
    }

    override fun showNotice(title: String) {
        Toast.makeText(app, title, Toast.LENGTH_SHORT).show()
    }

    private companion object {
        /** The bridge's default probe timeout (MaglevNativeBridge.probeUrl). */
        const val PROBE_MS = 15_000L
    }
}
