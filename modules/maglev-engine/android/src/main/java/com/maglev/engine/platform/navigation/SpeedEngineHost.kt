package com.maglev.engine.platform.navigation

import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.ui.data.ComposeData
import com.maglev.engine.ui.data.SpeedEngineGateway
import com.maglev.engine.ui.data.boostUsedOf
import com.maglev.engine.ui.data.networkRestartPending
import com.maglev.engine.util.Json
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The Speed screen's engine calls, on the one engine: the same functions the React Native bridge
 * calls (MaglevEngineModule getEffectiveConfig, restartEngine, getBoostStatus, resetBoostCount).
 * They run off the main thread, as every engine call does.
 */
internal class HostSpeedEngine : SpeedEngineGateway {
    override suspend fun restartPending(): Boolean? =
        withContext(Dispatchers.IO) {
            try {
                networkRestartPending(Json.parseObject(NativeCore.nativeGetEffectiveConfig()))
            } catch (_: Throwable) {
                null
            }
        }

    override suspend fun restart(): Boolean =
        withContext(Dispatchers.IO) {
            val result = EngineHost.restartEngine()
            // The status a screen shows follows a restart, exactly as the bridge reports it.
            ComposeData.onInitResult(result)
            result["ok"] == true
        }

    override suspend fun boostUsedBytes(): Long =
        withContext(Dispatchers.IO) {
            boostUsedOf(EngineHost.boostStatus())
        }

    override suspend fun resetBoostCount() {
        withContext(Dispatchers.IO) { EngineHost.resetBoostCount() }
    }
}
