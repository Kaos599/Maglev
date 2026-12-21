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
 * copy of the schema: [appearanceOf] is the same fallback rule as ThemeContext, [powerOf] the
 * screen's own reads) and writes a change back into that same payload.
 *
 * The Kotlin host owns [appearance] and [power]; a screen only collects them and calls
 * [updateAppearance] or [updatePower] with what a person picked. [reload] is what sees a change
 * made by the React Native screens still running: the module reloads on every return to the
 * foreground.
 */
internal class SettingsStore(private val kv: SettingsKv) {
    private val _appearance = MutableStateFlow(UiAppearance())
    val appearance: StateFlow<UiAppearance> = _appearance.asStateFlow()

    private val _power = MutableStateFlow(UiPower())
    val power: StateFlow<UiPower> = _power.asStateFlow()

    /**
     * Re-reads the saved payload. Never throws: an unreadable payload keeps every default.
     * [systemLight] is the phone's current scheme, so a saved `system` mode resolves the way
     * ThemeContext resolves it (the caller has the context; this store has no window).
     */
    fun reload(systemLight: Boolean = false) {
        val body = settingsBody(kv.read())
        _appearance.value = appearanceOf(body, systemLight)
        _power.value = powerOf(body)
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

    /**
     * Changes the power settings and saves them into the same payload. A no-op change writes
     * nothing, and the appearance object is passed along unchanged so a read-modify-write never
     * drops it.
     */
    fun updatePower(transform: (UiPower) -> UiPower) {
        val current = _power.value
        val next = transform(current)
        if (next == current) return
        kv.write(settingsJson(kv.read(), _appearance.value, next))
        _power.value = next
    }

    companion object {
        fun open(context: Context): SettingsStore = SettingsStore(PersistedSettingsKv(context))
    }
}
