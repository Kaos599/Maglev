package com.maglev.engine

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * The host surface the Compose UI tree calls into, at the signatures it uses.
 *
 * scripts/test-compose-ui-compile.js compiles the whole ui/ tree in one
 * invocation. The engine classes the tree only reads from (the module host, the
 * service, permissions, the playlist queue, the link share) are not part of
 * that compile: they pull in the React Native module and the whole engine. The
 * files in this folder stand in for them, in their own packages, with the exact
 * members the tree uses, so the compile reports real errors in the tree and not
 * missing host classes.
 *
 * When the tree starts using a new host member, the compile fails with an
 * unresolved reference here: add that member with the real declaration's
 * signature (the real class is beside it in the engine tree).
 */
internal object EngineHost {
    val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    fun call(block: () -> String): Map<String, Any?> = emptyMap()
    fun init(config: Map<String, Any?>): Map<String, Any?> = emptyMap()
    fun restartEngine(): Map<String, Any?> = emptyMap()
    fun pollNow() {}
    fun shutdownFromNotification() {}
    fun activeBlocksList(): List<Map<String, Any?>> = emptyList()
    fun exportDebugLog(): Map<String, Any?> = emptyMap()
    fun shareDebugLog(uri: String): Map<String, Any?> = emptyMap()
    fun scanFileHealth(): Map<String, Any?> = emptyMap()
    fun setFeedAutomation(cfg: Map<String, Any?>): Map<String, Any?> = emptyMap()
    fun pauseDownload(id: String): Map<String, Any?> = emptyMap()
    fun resumeDownload(id: String): Map<String, Any?> = emptyMap()
    fun resumeDownloadAnyway(id: String): Map<String, Any?> = emptyMap()
    fun retryDownload(id: String): Map<String, Any?> = emptyMap()
    fun removeDownload(id: String, deleteFiles: Boolean): Map<String, Any?> = emptyMap()
    fun refreshDownloadUrl(id: String, url: String, options: Map<String, Any?>): Map<String, Any?> = emptyMap()
    fun allowLanHost(id: String): Map<String, Any?> = emptyMap()
    fun resolveExistingDownload(id: String, action: String): Map<String, Any?> = emptyMap()
    fun setDownloadLimits(id: String, limits: Map<String, Any?>): Map<String, Any?> = emptyMap()
    fun storageStatus(probeTypes: Boolean = true): Map<String, Any?> = emptyMap()
    fun emitStorageStatus(probeTypes: Boolean = false) {}
    fun openDownload(id: String): Map<String, Any?> = emptyMap()
    fun shareDownload(id: String): Map<String, Any?> = emptyMap()
    fun openDownloadFolder(id: String): Map<String, Any?> = emptyMap()
    fun addTorrent(source: String, options: Map<String, Any?>): Map<String, Any?> = emptyMap()
    fun resumeTorrent(id: String): Map<String, Any?> = emptyMap()
    fun deleteTorrent(id: String, deleteFiles: Boolean): Map<String, Any?> = emptyMap()
    fun pauseAll(byYou: Boolean = true): Map<String, Any?> = emptyMap()
    fun resumeAll(onlyPausedByAll: Boolean = false): Map<String, Any?> = emptyMap()
    fun openDefaultFolder(): Map<String, Any?> = emptyMap()
    fun startQueued(rows: List<Map<String, Any?>>, pauseAllsBefore: Long): Map<String, Any?> = emptyMap()
    fun pauseAllsSoFar(): Long = 0
    fun boostStatus(): Map<String, Any?> = emptyMap()
    fun resetBoostCount(): Map<String, Any?> = emptyMap()
    fun applySortByType(enabled: Boolean, folders: Map<String, String>): Boolean = true
    fun networkState(): Map<String, Any?> = emptyMap()
}

/** The generated resource ids the tree reads (only the ones it uses). */
internal object R {
    object drawable {
        const val maglev_mark = 1
    }
}
