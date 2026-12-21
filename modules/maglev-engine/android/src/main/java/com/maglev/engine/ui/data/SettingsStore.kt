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
 * The Kotlin host owns [appearance] and the onboarding slice ([onboarding]); a screen only
 * collects them and calls [updateAppearance] or [updateOnboarding] with what a person picked.
 * [reload] is what sees a change made by the React Native screens still running: the module
 * reloads on every return to the foreground.
 */
internal class SettingsStore(private val kv: SettingsKv) {
    private val _appearance = MutableStateFlow(UiAppearance())
    val appearance: StateFlow<UiAppearance> = _appearance.asStateFlow()

    private val _onboarding = MutableStateFlow(OnboardingSettings())
    val onboarding: StateFlow<OnboardingSettings> = _onboarding.asStateFlow()

    /**
     * Re-reads the saved payload. Never throws: an unreadable payload keeps every default.
     * [systemLight] is the phone's current scheme, so a saved `system` mode resolves the way
     * ThemeContext resolves it (the caller has the context; this store has no window).
     */
    fun reload(systemLight: Boolean = false) {
        val body = settingsBody(kv.read())
        _appearance.value = appearanceOf(body, systemLight)
        _onboarding.value = onboardingOf(body)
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
     * Changes an onboarding field and saves it. Like [updateAppearance] it keeps every other
     * setting and the schema version, and writes only the fields that actually changed.
     */
    fun updateOnboarding(transform: (OnboardingSettings) -> OnboardingSettings) {
        val current = _onboarding.value
        val next = transform(current)
        if (next == current) return
        kv.write(
            onboardingJson(
                kv.read(),
                onboarded = next.onboarded.takeIf { it != current.onboarded },
                wifiOnly = next.wifiOnly.takeIf { it != current.wifiOnly },
                folder = next.folder.takeIf { it != current.folder },
            ),
        )
        _onboarding.value = next
    }

    companion object {
        fun open(context: Context): SettingsStore = SettingsStore(PersistedSettingsKv(context))
    }
}
