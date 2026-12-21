package com.maglev.engine.ui.data

import android.content.Context

/**
 * The host-owned data a Compose screen collects: the transfers list, the engine status and the
 * saved settings. One instance per process; the Kotlin host (MaglevEngineModule) feeds it and the
 * Compose layer only reads the flows.
 *
 * The engine events arrive here from the same emitter that sends them to JavaScript, so the two
 * UIs see one answer, not two reads. The settings come from the one payload both stores share.
 */
internal object ComposeData {
    val transfers: TransfersStore = TransfersStore()
    val engineStatus: EngineStatusStore = EngineStatusStore()

    @Volatile
    private var settingsHolder: SettingsStore? = null

    /** The settings holder, or null before [attach] ran (no host, no settings). */
    val settings: SettingsStore?
        get() = settingsHolder

    /** Opens the settings holder on the app context and reads the saved payload. Safe to call twice. */
    fun attach(context: Context) {
        if (settingsHolder == null) {
            synchronized(this) {
                if (settingsHolder == null) settingsHolder = SettingsStore.open(context)
            }
        }
        settingsHolder?.reload()
    }

    /** Back in the foreground: the React Native screens may have changed a setting meanwhile. */
    fun onForeground() {
        settingsHolder?.reload()
    }

    /** One event from EngineHost, the same body JavaScript gets. */
    fun onEngineEvent(name: String, body: Map<String, Any?>) {
        when (name) {
            "onTelemetry" -> transfers.onTelemetry(body)
        }
    }

    /** The answer of an engine start or restart, for the status a screen shows. */
    fun onInitResult(result: Map<String, Any?>?) {
        engineStatus.onInitResult(result)
    }
}
