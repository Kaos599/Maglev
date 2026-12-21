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
 *
 * The same answers carry the folder and permission facts the Settings hub shows: [storage]
 * (the `storage` body of a start, or an `onStorageStatus` event), [permissions] (the
 * getPermissionStatus answer) and [configWarning] (a start's `config_warning`).
 */
internal class EngineStatusStore {
    private val _status = MutableStateFlow<EngineStatus>(EngineStatus.Starting())
    val status: StateFlow<EngineStatus> = _status.asStateFlow()

    private val _storage = MutableStateFlow<EngineStorage?>(null)
    val storage: StateFlow<EngineStorage?> = _storage.asStateFlow()

    private val _permissions = MutableStateFlow<EnginePermissions?>(null)
    val permissions: StateFlow<EnginePermissions?> = _permissions.asStateFlow()

    private val _configWarning = MutableStateFlow<String?>(null)
    val configWarning: StateFlow<String?> = _configWarning.asStateFlow()

    fun onInitResult(result: Map<String, Any?>?) {
        _status.value = engineStatusOf(result)
        if (result == null) return
        @Suppress("UNCHECKED_CAST")
        (result["storage"] as? Map<String, Any?>)?.let { engineStorageOf(it) }?.let { _storage.value = it }
        @Suppress("UNCHECKED_CAST")
        (result["permissions"] as? Map<String, Any?>)?.let { enginePermissionsOf(it) }?.let { _permissions.value = it }
        val warning = (result["config_warning"] ?: result["configWarning"]) as? String
        _configWarning.value = warning?.takeIf { it.isNotEmpty() }
    }

    /** An onStorageStatus event: the folder moved, was lost, or fell back. */
    fun onStorageStatus(raw: Map<String, Any?>?) {
        engineStorageOf(raw)?.let { _storage.value = it }
    }

    /** The getPermissionStatus answer, the same one JavaScript gets. */
    fun onPermissionStatus(raw: Map<String, Any?>?) {
        enginePermissionsOf(raw)?.let { _permissions.value = it }
    }

    fun set(next: EngineStatus) {
        _status.value = next
    }
}
