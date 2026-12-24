package com.maglev.engine.ui.data

import android.content.Context
import android.content.res.Configuration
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

/** True when the phone's theme is light. Only an explicit light counts, like React Native's `useColorScheme() === 'light'`. */
internal fun isSystemLight(configuration: Configuration): Boolean = isSystemLightUiMode(configuration.uiMode)

/** The night-mode bit of a Configuration uiMode. Split out so a plain JVM test can pass the constants. */
internal fun isSystemLightUiMode(uiMode: Int): Boolean =
    (uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_NO

/**
 * The settings a Compose screen collects. It reads the payload the app already saved (no second
 * copy of the schema: [appearanceOf] is the same fallback rule as ThemeContext, [powerOf] the
 * screen's own reads) and writes a change back into that same payload.
 *
 * The Kotlin host owns [appearance], [power], the onboarding slice ([onboarding]), the notices
 * and the downloads settings; a screen only collects them and calls [updateAppearance],
 * [updatePower], [updateOnboarding], [updateNotifications] or [updateDownloads] with what a
 * person picked.
 *
 * One payload, two in-memory caches while the React Native screens still run (this one and
 * MaglevSettingsStore.ts). Every write here re-reads the payload from disk under [lock] and
 * merges onto it, and the React Native store re-reads before it merges too, so a field one wrote
 * is not overwritten with the other's stale copy. [lock] orders Compose writes only: it cannot
 * exclude the JavaScript writer, so two writes that read the same payload and then both save can
 * still lose one. A choice therefore belongs to the Compose screen or to the React Native one,
 * never both.
 *
 * [reload] is what sees a change made by the React Native screens: the module reloads on every
 * return to the foreground, and [onSystemThemeChanged] re-resolves a `system` mode when the
 * phone's theme changes.
 */
internal class SettingsStore(
    private val kv: SettingsKv,
    /** Whether the phone is in light mode. Re-read on every [reload], never cached across a configuration change. */
    private val systemLight: () -> Boolean = { false },
    /**
     * Runs after a notifications change is saved. The foreground service reads the notice
     * settings from its own SharedPreferences with no JS running, so the host hands the same
     * values there (NoticePrefs) instead of leaving the screen's write unreachable.
     */
    private val onNotificationsSaved: (UiNotifications) -> Unit = {},
) {
    private val lock = Any()
    private val _appearance = MutableStateFlow(UiAppearance())
    val appearance: StateFlow<UiAppearance> = _appearance.asStateFlow()

    private val _downloads = MutableStateFlow(UiDownloads())
    val downloads: StateFlow<UiDownloads> = _downloads.asStateFlow()

    private val _onboarding = MutableStateFlow(OnboardingSettings())
    val onboarding: StateFlow<OnboardingSettings> = _onboarding.asStateFlow()

    private val _notifications = MutableStateFlow(UiNotifications())
    val notifications: StateFlow<UiNotifications> = _notifications.asStateFlow()

    private val _power = MutableStateFlow(UiPower())
    val power: StateFlow<UiPower> = _power.asStateFlow()

    private val _bandwidth = MutableStateFlow(UiBandwidth())
    val bandwidth: StateFlow<UiBandwidth> = _bandwidth.asStateFlow()

    private val _network = MutableStateFlow(UiNetwork())
    val network: StateFlow<UiNetwork> = _network.asStateFlow()

    private val _boost = MutableStateFlow(UiBoost())
    val boost: StateFlow<UiBoost> = _boost.asStateFlow()

    private val _storage = MutableStateFlow(UiStorage())
    val storage: StateFlow<UiStorage> = _storage.asStateFlow()

    /** Re-reads the saved payload. Never throws: unreadable storage keeps the last value. */
    fun reload() {
        synchronized(lock) {
            val raw = try {
                kv.read()
            } catch (e: Exception) {
                return
            }
            val body = settingsBody(raw)
            _appearance.value = appearanceOf(body, systemLight())
            _downloads.value = downloadsOf(body)
            _onboarding.value = onboardingOf(body)
            _notifications.value = notificationsOf(body)
            _power.value = powerOf(body)
            _bandwidth.value = bandwidthOf(body)
            _network.value = networkOf(body)
            _boost.value = boostOf(body)
            _storage.value = storageOf(body)
        }
    }

    /** The phone switched between light and dark: a `system` choice draws the new mode. */
    fun onSystemThemeChanged() {
        synchronized(lock) {
            val current = _appearance.value
            _appearance.value = current.copy(mode = resolvedMode(current.modeChoice, systemLight()))
        }
    }

    /**
     * Changes what a person can see in Settings › Appearance and saves it. A no-op change writes
     * nothing. The other settings in the payload, and the fields this transform did not change,
     * are kept as they are on disk.
     *
     * The transform runs on the appearance read fresh from disk, never on the cached copy.
     */
    fun updateAppearance(transform: (UiAppearance) -> UiAppearance) {
        synchronized(lock) {
            val raw = try {
                kv.read()
            } catch (e: Exception) {
                // Storage is unreadable: change the session's copy only, like the React Native store.
                _appearance.value = transform(_appearance.value)
                return
            }
            val current = appearanceOf(settingsBody(raw), systemLight())
            val next = transform(current)
            if (next == current) return
            val json = settingsJson(raw, next, current)
            try {
                kv.write(json)
            } catch (e: Exception) {
                // The write is lost on disk, but this session keeps it, like the React Native store.
            }
            _appearance.value = next
        }
    }

    /**
     * Changes the downloads settings (power, storage and retry) and saves them into the same
     * payload. A no-op change writes nothing. The other settings stay as they are.
     */
    fun updateDownloads(transform: (UiDownloads) -> UiDownloads) {
        synchronized(lock) {
            val current = _downloads.value
            val next = transform(current)
            if (next == current) return
            kv.write(downloadsJson(kv.read(), next))
            _downloads.value = next
        }
    }

    /**
     * Changes an onboarding field and saves it. Like [updateAppearance] it keeps every other
     * setting and the schema version, and writes only the fields that actually changed.
     */
    fun updateOnboarding(transform: (OnboardingSettings) -> OnboardingSettings) {
        synchronized(lock) {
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
    }

    /**
     * Changes what a person can see in Settings › Notifications and saves it. A no-op change
     * writes nothing. Only the notifications section is written, so the other settings in the
     * payload are kept as they are.
     */
    fun updateNotifications(transform: (UiNotifications) -> UiNotifications) {
        synchronized(lock) {
            val current = _notifications.value
            val next = transform(current)
            if (next == current) return
            kv.write(settingsJson(kv.read(), notifications = next))
            _notifications.value = next
            onNotificationsSaved(next)
        }
    }

    /**
     * Changes the power settings and saves them into the same payload. A no-op change writes
     * nothing, and only the power object is rewritten: the appearance and every other field
     * stay exactly as they are on disk.
     */
    fun updatePower(transform: (UiPower) -> UiPower) {
        synchronized(lock) {
            val current = _power.value
            val next = transform(current)
            if (next == current) return
            kv.write(powerJson(kv.read(), next))
            _power.value = next
        }
    }

    /** Changes the bandwidth settings the Speed screen shows and saves them in the one payload. */
    fun updateBandwidth(transform: (UiBandwidth) -> UiBandwidth) {
        synchronized(lock) {
            val current = _bandwidth.value
            val next = transform(current)
            if (next == current) return
            kv.write(bandwidthJson(kv.read(), next))
            _bandwidth.value = next
        }
    }

    /** Changes the network rules Boost reads; the rest of the network section is kept. */
    fun updateNetwork(transform: (UiNetwork) -> UiNetwork) {
        synchronized(lock) {
            val current = _network.value
            val next = transform(current)
            if (next == current) return
            kv.write(networkJson(kv.read(), next, _boost.value))
            _network.value = next
        }
    }

    /** Changes the Boost card's settings; the rest of the network section is kept. */
    fun updateBoost(transform: (UiBoost) -> UiBoost) {
        synchronized(lock) {
            val current = _boost.value
            val next = transform(current)
            if (next == current) return
            kv.write(networkJson(kv.read(), _network.value, next))
            _boost.value = next
        }
    }

    /**
     * The same write as SettingsContext.tsx `setSpeedPreset`: a named preset saves no custom
     * bytes (the engine reads SPEED_PRESET_MAP), Custom saves the typed value. It takes the
     * lock through [updateBandwidth] (synchronized is reentrant), so it has none of its own.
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

    /**
     * Changes a storage choice Settings › Storage shows and saves it in the same payload. The
     * folder and the two switches are the fields this screen owns; every other setting stays as
     * it was. A no-op change writes nothing.
     */
    fun updateStorage(transform: (UiStorage) -> UiStorage) {
        synchronized(lock) {
            val current = _storage.value
            val next = transform(current)
            if (next == current) return
            // The payload is read fresh: a write here must not put back a value another writer changed meanwhile.
            kv.write(storageJson(kv.read(), next))
            _storage.value = next
        }
    }

    companion object {
        fun open(context: Context, onNotificationsSaved: (UiNotifications) -> Unit = {}): SettingsStore =
            SettingsStore(
                kv = PersistedSettingsKv(context),
                onNotificationsSaved = onNotificationsSaved,
                systemLight = { isSystemLight(context.resources.configuration) },
            )
    }
}
