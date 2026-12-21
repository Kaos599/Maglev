package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The downloader state Settings › Speed and sharing asks for: whether a saved network change
 * waits for a restart, and what Boost used. The host implements [SpeedEngineGateway] on the one
 * engine (the same calls the React Native bridge makes); the screen only collects [SpeedEngineStore].
 */

/** What Boost used in its period, from `getBoostStatus` (BoostStatus in MaglevEngine.types.ts). */
internal data class BoostUsage(val usedBytes: Long)

/**
 * `restartPending` from a getEffectiveConfig result; both casings are accepted because the
 * bridge may snake_case the keys (utils/networkStatus.ts readNetworkStatus). Null when the
 * downloader did not say, which the banner reads as nothing waits.
 */
internal fun networkRestartPending(config: Map<String, Any?>?): Boolean? {
    if (config == null) return null
    val pending = config["restartPending"] ?: config["restart_pending"]
    return pending as? Boolean
}

/** The mobile data Boost used, from a getBoostStatus body; 0 when it did not say. */
internal fun boostUsedOf(status: Map<String, Any?>?): Long =
    ((status?.get("usedBytes") ?: status?.get("used_bytes")) as? Number)?.toLong() ?: 0L

/** The engine calls the Speed screen makes, as the RN bridge exposes them. */
internal interface SpeedEngineGateway {
    /** Reads restartPending from the effective config; null when it could not read it. */
    suspend fun restartPending(): Boolean?

    /** Applies the saved changes; true when the downloader came back. */
    suspend fun restart(): Boolean

    /** Reads usedBytes from the Boost status. */
    suspend fun boostUsedBytes(): Long

    /** Clears the Boost counter. */
    suspend fun resetBoostCount()
}

/**
 * Holds what the Speed screen shows from the engine. The host supplies the gateway; the screen
 * collects the flows and calls the refresh methods from its effects.
 *
 * The React Native banner also falls back to the bridge's in-memory `restartRequired` flag.
 * That flag lives in JavaScript, so here no answer reads as nothing pending.
 */
internal class SpeedEngineStore(private val gateway: SpeedEngineGateway) {
    private val _restartPending = MutableStateFlow(false)
    val restartPending: StateFlow<Boolean> = _restartPending.asStateFlow()

    private val _busy = MutableStateFlow(false)
    val busy: StateFlow<Boolean> = _busy.asStateFlow()

    private val _boostUsedBytes = MutableStateFlow(0L)
    val boostUsedBytes: StateFlow<Long> = _boostUsedBytes.asStateFlow()

    /** A read that fails keeps the last answer, as the RN hook keeps its last status on a failed read. */
    suspend fun refreshRestartPending() {
        _restartPending.value = try { gateway.restartPending() ?: false } catch (_: Exception) { _restartPending.value }
    }

    /** Restarts the downloader; true when it came back. Never two at once. */
    suspend fun restart(): Boolean {
        if (_busy.value) return false
        _busy.value = true
        var ok = false
        try {
            ok = gateway.restart()
        } catch (_: Exception) {
            ok = false
        } finally {
            // The RN hook refreshes after every attempt, failed or not.
            try {
                _restartPending.value = gateway.restartPending() ?: false
            } catch (_: Exception) {
                // Keep the last answer.
            }
            _busy.value = false
        }
        return ok
    }

    /** Reads what Boost used, only while the card is shown and Boost is on. */
    suspend fun refreshBoostUsed(enabled: Boolean) {
        if (!enabled) return
        _boostUsedBytes.value = try { gateway.boostUsedBytes() } catch (_: Exception) { _boostUsedBytes.value }
    }

    /** Resets the count, then reads it again (the RN card does `then(read, read)`). */
    suspend fun resetBoostCount() {
        try {
            gateway.resetBoostCount()
        } catch (_: Exception) {
            // The read below still updates the line.
        }
        _boostUsedBytes.value = try { gateway.boostUsedBytes() } catch (_: Exception) { _boostUsedBytes.value }
    }
}
