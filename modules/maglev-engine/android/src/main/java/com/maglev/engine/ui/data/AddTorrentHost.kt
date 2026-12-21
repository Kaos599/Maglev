package com.maglev.engine.ui.data

import com.maglev.engine.EngineHost
import com.maglev.engine.ui.screens.add.torrent.AddTorrentEngine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The Add Torrent screen's engine calls, over the one EngineHost the React Native module drives:
 * no second engine and no second copy of its answers. The module's own wrappers run on its IO
 * scope; these do the same, so a resolve that waits for peers never blocks the UI thread.
 *
 * The results are the raw snake_case envelopes EngineHost returns (`info_hash`, `peers_found`,
 * `debug_message`); the JS bridge camelizes them for JavaScript, the Compose screen reads them
 * as they are.
 */
internal object AddTorrentHost : AddTorrentEngine {
    override suspend fun resolveMetadata(source: String, timeoutMs: Long): Map<String, Any?> =
        withContext(Dispatchers.IO) { EngineHost.resolveMetadata(source, timeoutMs) }

    override suspend fun resolveActivity(infoHash: String): Map<String, Any?> =
        withContext(Dispatchers.IO) { EngineHost.resolveActivity(infoHash) }

    override suspend fun cancelResolve(infoHash: String): Map<String, Any?> =
        withContext(Dispatchers.IO) { EngineHost.cancelResolve(infoHash) }

    override suspend fun addTorrent(source: String, options: Map<String, Any?>): Map<String, Any?> =
        withContext(Dispatchers.IO) { EngineHost.addTorrent(source, options) }

    override suspend fun freeSpace(folder: String?): Map<String, Any?> =
        withContext(Dispatchers.IO) { EngineHost.freeSpace(folder) }

    override suspend fun restartEngine(): Boolean =
        withContext(Dispatchers.IO) { EngineHost.restartEngine()["ok"] == true }
}
