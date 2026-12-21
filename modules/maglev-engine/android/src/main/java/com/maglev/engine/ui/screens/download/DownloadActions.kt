package com.maglev.engine.ui.screens.download

import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * What the download page's controls do, as one interface so the screen never reaches into the
 * engine itself. [EngineDownloadActions] calls the same EngineHost methods the React Native
 * module exposes (never a second implementation), on the IO dispatcher because they block.
 */
internal data class LinkAnswer(val ok: Boolean, val code: String?)

internal interface DownloadPageActions {
    suspend fun pause(id: String): Boolean

    suspend fun resume(id: String): Boolean

    suspend fun retry(id: String): Boolean

    suspend fun resumeAnyway(id: String): Boolean

    /** Allows the LAN address, then retries when it was allowed. */
    suspend fun allowDevice(id: String): Boolean

    suspend fun remove(id: String, deleteFiles: Boolean): Boolean

    suspend fun setLimit(id: String, downBps: Long): Boolean

    suspend fun newLink(id: String, url: String, restart: Boolean): LinkAnswer

    /** A debrid file's fresh link, from its job (the same native call the debrid module makes). */
    suspend fun freshDebridLink(jobId: String): Boolean

    /** The answer for a file already in the folder: keep, again, continue or start_over. */
    suspend fun resolveExisting(id: String, answer: String): Boolean

    suspend fun open(id: String): Boolean

    suspend fun openFolder(id: String): Boolean

    suspend fun share(id: String): Boolean

    suspend fun scanFileHealth()
}

private fun Map<String, Any?>?.ok(): Boolean = this?.get("ok") == true

private fun Map<String, Any?>?.code(): String? = this?.get("code") as? String

/** The engine's own methods, off the main thread. */
internal class EngineDownloadActions : DownloadPageActions {
    override suspend fun pause(id: String): Boolean = io { EngineHost.pauseDownload(id).ok() }

    override suspend fun resume(id: String): Boolean = io { EngineHost.resumeDownload(id).ok() }

    override suspend fun retry(id: String): Boolean = io { EngineHost.retryDownload(id).ok() }

    override suspend fun resumeAnyway(id: String): Boolean = io { EngineHost.resumeDownloadAnyway(id).ok() }

    override suspend fun allowDevice(id: String): Boolean = io {
        val allowed = EngineHost.allowLanHost(id).ok()
        if (allowed) EngineHost.retryDownload(id) else null
    }.ok()

    override suspend fun remove(id: String, deleteFiles: Boolean): Boolean = io { EngineHost.removeDownload(id, deleteFiles).ok() }

    override suspend fun setLimit(id: String, downBps: Long): Boolean = io {
        EngineHost.setDownloadLimits(id, mapOf("downBps" to downBps, "upBps" to 0)).ok()
    }

    override suspend fun newLink(id: String, url: String, restart: Boolean): LinkAnswer = io {
        val options = if (restart) mapOf<String, Any?>("restart" to true) else emptyMap()
        val res = EngineHost.refreshDownloadUrl(id, url, options)
        LinkAnswer(res.ok(), res.code())
    }

    override suspend fun freshDebridLink(jobId: String): Boolean = io {
        EngineHost.call { NativeCore.nativeDebridRefreshLink(jobId) }.also { EngineHost.pollNow() }.ok()
    }

    override suspend fun resolveExisting(id: String, answer: String): Boolean = io { EngineHost.resolveExistingDownload(id, answer).ok() }

    override suspend fun open(id: String): Boolean = io { EngineHost.openDownload(id).ok() }

    override suspend fun openFolder(id: String): Boolean = io { EngineHost.openDownloadFolder(id).ok() }

    override suspend fun share(id: String): Boolean = io { EngineHost.shareDownload(id).ok() }

    override suspend fun scanFileHealth() {
        io { EngineHost.scanFileHealth() }
    }

    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }
}
