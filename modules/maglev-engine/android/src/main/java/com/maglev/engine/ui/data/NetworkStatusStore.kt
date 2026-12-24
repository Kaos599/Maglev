package com.maglev.engine.ui.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The Network page's downloader state, the Kotlin side of `useNetworkStatus` in
 * components/settings/NetworkRestartBanner.tsx: what the effective config says, whether a
 * restart runs, and how the last one ended.
 *
 * [readStatus] and [restartEngine] are the host's calls (the same native reads and the same
 * restart the React Native bridge makes), injected so this holder has no engine of its own. The
 * caller runs them on a background dispatcher: both block.
 */
internal class NetworkStatusStore(
    private val readStatus: suspend () -> Map<String, Any?>?,
    private val restartEngine: suspend () -> Map<String, Any?>,
) {
    private val _status = MutableStateFlow(UNKNOWN_NETWORK_STATUS)
    val status: StateFlow<NetworkStatus> = _status.asStateFlow()

    private val _busy = MutableStateFlow(false)
    val busy: StateFlow<Boolean> = _busy.asStateFlow()

    private val _notice = MutableStateFlow<NetworkNotice?>(null)
    val notice: StateFlow<NetworkNotice?> = _notice.asStateFlow()

    /** Reads the downloader's answer again. A failed read is an unknown answer, not an error. */
    suspend fun refresh() {
        _status.value = readNetworkStatus(attempt { readStatus() })
    }

    /**
     * Restarts the downloader, then reads the answer again. One restart at a time: a second call
     * while busy does nothing, as the React Native hook's guard did.
     */
    suspend fun restart() {
        if (_busy.value) return
        _busy.value = true
        try {
            _notice.value = restartOutcome(attempt { restartEngine() })
        } finally {
            _busy.value = false
            refresh()
        }
    }

    /** The notice was read (or its time ran out): clear it. */
    fun clearNotice() {
        _notice.value = null
    }

    /**
     * [block]'s answer, or null when it failed. Leaving the screen cancels the caller, and that
     * must stay a cancellation: it is not a restart failure to show.
     */
    private suspend fun <T> attempt(block: suspend () -> T): T? =
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
}
