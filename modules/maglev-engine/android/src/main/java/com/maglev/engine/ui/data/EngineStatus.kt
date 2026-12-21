package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The engine's start state, the Kotlin side of `EngineStatus` in MaglevEngine.types.ts.
 *
 * `simulated` has no counterpart: the simulator engine is a JavaScript development fallback and
 * never runs in the Android host, so a ready engine here is always the real one.
 */
internal sealed interface EngineStatus {
    val message: String

    /** Before the first answer, and after a start that never finished. */
    data class Starting(override val message: String = "Starting…") : EngineStatus

    /** The native engine answers calls. */
    data class Ready(override val message: String = "Native engine running.") : EngineStatus

    /**
     * The engine could not start. [code] is the engine error code when there is one; a screen turns
     * it into its own plain-English copy and action (app/engine-error.tsx does on the React Native
     * side), and [message] is the last resort.
     */
    data class Unavailable(override val message: String, val code: String? = null) : EngineStatus
}

/**
 * Maps the answer of `EngineHost.init` or `EngineHost.restartEngine` to the state a screen shows.
 * `null` is "nothing answered yet", never a made-up failure.
 */
internal fun engineStatusOf(result: Map<String, Any?>?): EngineStatus = when {
    result == null -> EngineStatus.Starting()
    result["ok"] == true -> EngineStatus.Ready()
    else -> EngineStatus.Unavailable(
        message = result["message"] as? String ?: "",
        code = result["code"] as? String,
    )
}

/**
 * Holds the engine status for the Compose layer. The host reports each start or restart result;
 * a screen only collects [status]. It follows the React Native bridge, which changes its status
 * on a start or a restart and leaves it alone on a shutdown (the app closes after one).
 */
internal class EngineStatusStore {
    private val _status = MutableStateFlow<EngineStatus>(EngineStatus.Starting())
    val status: StateFlow<EngineStatus> = _status.asStateFlow()

    fun onInitResult(result: Map<String, Any?>?) {
        _status.value = engineStatusOf(result)
    }

    fun set(next: EngineStatus) {
        _status.value = next
    }
}
