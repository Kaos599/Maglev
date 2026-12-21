package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore

/**
 * The host-owned data a Compose screen collects: the transfers list, the engine status, the
 * saved settings and the update state. One instance per process; the Kotlin host
 * (MaglevEngineModule) feeds it and the Compose layer only reads the flows.
 *
 * The engine events arrive here from the same emitter that sends them to JavaScript, so the two
 * UIs see one answer, not two reads. The settings and the update preferences come from the one
 * payloads both stores share.
 */
internal object ComposeData {
    val transfers: TransfersStore = TransfersStore()
    val engineStatus: EngineStatusStore = EngineStatusStore()

    @Volatile
    private var settingsHolder: SettingsStore? = null

    @Volatile
    private var updatesHolder: UpdatesStore? = null

    /** The app context [attach] saw, for the phone's light/dark scheme on every reload. */
    @Volatile
    private var appContext: Context? = null

    /** The settings holder, or null before [attach] ran (no host, no settings). */
    val settings: SettingsStore?
        get() = settingsHolder

    /** The update holder, or null before [attach] ran. The updater's state is published into it. */
    val updates: UpdatesStore?
        get() = updatesHolder

    /** Opens the holders on the app context and reads the saved payloads. Safe to call twice. */
    fun attach(context: Context) {
        appContext = context.applicationContext
        if (settingsHolder == null || updatesHolder == null) {
            synchronized(this) {
                if (settingsHolder == null) settingsHolder = SettingsStore.open(context)
                if (updatesHolder == null) updatesHolder = UpdatesStore(KvUpdateKv(context.applicationContext)).also { it.reload() }
            }
        }
        settingsHolder?.reload(systemLight())
        updatesHolder?.reload()
    }

    /** Back in the foreground: the React Native screens may have changed a setting meanwhile. */
    fun onForeground() {
        settingsHolder?.reload(systemLight())
        updatesHolder?.reload()
    }

    /** The phone's scheme now, or dark before [attach] (no context). */
    private fun systemLight(): Boolean = appContext?.let { isSystemLight(it.resources.configuration.uiMode) } ?: false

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

/** The update prefs through the same SQLite kv store the React Native store writes. */
private class KvUpdateKv(context: Context) : UpdateKv {
    private val app: Context = context.applicationContext

    override fun read(key: String): String? = KvStore.get(app, key)

    override fun write(key: String, value: String) {
        KvStore.set(app, key, value)
    }
}
