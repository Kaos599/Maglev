package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The key-value surface the settings holder needs. The app uses the same SQLite kv-store the
 * React Native settings store writes (platform/kv/KvStore.kt); a test uses memory.
 */
internal interface SettingsKv {
    fun read(): String?
    fun write(value: String)
}

/** The one persisted payload, through expo-sqlite's database file. */
private class PersistedSettingsKv(context: Context) : SettingsKv {
    private val app: Context = context.applicationContext

    override fun read(): String? = KvStore.get(app, SETTINGS_KEY)

    override fun write(value: String) {
        KvStore.set(app, SETTINGS_KEY, value)
    }
}

/**
 * The settings a Compose screen collects. It reads the payload the app already saved (no second
 * copy of the schema: [appearanceOf] is the same fallback rule as ThemeContext) and writes a change
 * back into that same payload.
 *
 * The Kotlin host owns [appearance]; a screen only collects it and calls [updateAppearance] with
 * what a person picked. [reload] is what sees a change made by the React Native screens still
 * running: the module reloads on every return to the foreground.
 */
internal class SettingsStore(private val kv: SettingsKv) {
    private val _appearance = MutableStateFlow(UiAppearance())
    val appearance: StateFlow<UiAppearance> = _appearance.asStateFlow()

    private val _bandwidth = MutableStateFlow(UiBandwidth())
    val bandwidth: StateFlow<UiBandwidth> = _bandwidth.asStateFlow()

    private val _network = MutableStateFlow(UiNetwork())
    val network: StateFlow<UiNetwork> = _network.asStateFlow()

    private val _boost = MutableStateFlow(UiBoost())
    val boost: StateFlow<UiBoost> = _boost.asStateFlow()

    /**
     * Re-reads the saved payload. Never throws: an unreadable payload keeps every default.
     * [systemLight] is the phone's current scheme, so a saved `system` mode resolves the way
     * ThemeContext resolves it (the caller has the context; this store has no window).
     */
    fun reload(systemLight: Boolean = false) {
        val body = settingsBody(kv.read())
        _appearance.value = appearanceOf(body, systemLight)
        _bandwidth.value = bandwidthOf(body)
        _network.value = networkOf(body)
        _boost.value = boostOf(body)
    }

    /**
     * Changes what a person can see in Settings › Appearance and saves it. A no-op change writes
     * nothing. The other settings in the payload are kept as they are.
     */
    fun updateAppearance(transform: (UiAppearance) -> UiAppearance) {
        val current = _appearance.value
        val next = transform(current)
        if (next == current) return
        kv.write(settingsJson(kv.read(), next))
        _appearance.value = next
    }

    /** Changes the bandwidth settings the Speed screen shows and saves them in the one payload. */
    fun updateBandwidth(transform: (UiBandwidth) -> UiBandwidth) {
        val current = _bandwidth.value
        val next = transform(current)
        if (next == current) return
        kv.write(bandwidthJson(kv.read(), next))
        _bandwidth.value = next
    }

    /** Changes the network rules Boost reads; the rest of the network section is kept. */
    fun updateNetwork(transform: (UiNetwork) -> UiNetwork) {
        val current = _network.value
        val next = transform(current)
        if (next == current) return
        kv.write(networkJson(kv.read(), next, _boost.value))
        _network.value = next
    }

    /** Changes the Boost card's settings; the rest of the network section is kept. */
    fun updateBoost(transform: (UiBoost) -> UiBoost) {
        val current = _boost.value
        val next = transform(current)
        if (next == current) return
        kv.write(networkJson(kv.read(), _network.value, next))
        _boost.value = next
    }

    /**
     * The same write as SettingsContext.tsx `setSpeedPreset`: a named preset saves no custom
     * bytes (the engine reads SPEED_PRESET_MAP), Custom saves the typed value.
     */
    fun setSpeedPreset(direction: SpeedDirection, preset: String, customBps: Int = 0) {
        updateBandwidth {
            when (direction) {
                SpeedDirection.DOWNLOAD ->
                    it.copy(downloadPreset = preset, downloadLimitBytesPerSec = if (preset == "CUSTOM") customBps else 0)
                SpeedDirection.UPLOAD ->
                    it.copy(uploadPreset = preset, uploadLimitBytesPerSec = if (preset == "CUSTOM") customBps else 0)
            }
        }
    }

    companion object {
        fun open(context: Context): SettingsStore = SettingsStore(PersistedSettingsKv(context))
    }
}
