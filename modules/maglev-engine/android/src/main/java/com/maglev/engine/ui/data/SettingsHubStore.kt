package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.debrid.DebridAccounts
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Reads every payload the Settings hub shows, once, from the same kv file the React Native
 * hooks use. [reload] is what sees a change made by the React Native screens still running:
 * the module reloads on every return to the foreground, like [SettingsStore].
 *
 * The parsing rules live in HubValues.kt (pure, tested); this is only the holder and the reads.
 */
internal class SettingsHubStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit = { _, _ -> },
    private val systemLight: () -> Boolean = { false },
    private val debridAccounts: () -> List<Map<String, Any?>> = { emptyList() },
    private val appVersion: () -> String = { "" },
) {
    private val _data = MutableStateFlow(HubData())
    val data: StateFlow<HubData> = _data.asStateFlow()

    /** Re-reads every key. Never throws: an unreadable payload keeps that field's default. */
    fun reload() {
        val debrid = debridRowOf(debridAccounts())
        var next = hubPayload(HubData(), settingsBody(read(SETTINGS_KEY)), systemLight())
        next = hubBrowserPrefs(next, read(BROWSER_PREFS_KEY))
        next = hubSearchPrefs(next, read(SEARCH_PREFS_KEY))
        next = hubFeedPrefs(next, read(FEEDS_AUTOMATION_KEY))
        next = hubSchedulePrefs(next, read(SCHEDULE_KEY))
        next = hubWatchPrefs(next, read(WATCHES_KEY))
        next = hubUpdatePrefs(next, read(UPDATE_PREFS_KEY))
        next = hubStatsPrefs(next, read(STATS_PREFS_KEY))
        next = hubLinkPrefs(next, read(LINK_DOWNLOADS_KEY))
        next = hubMoreHint(next, read(MORE_HINT_KEY))
        _data.value = next.copy(debridServices = debrid.first, debridSignIn = debrid.second, appVersion = appVersion())
    }

    /** The pill was tapped or the end was reached: remember it, in memory first, then on disk. */
    fun markMoreHintSeen() {
        _data.value = _data.value.copy(moreHintSeen = true)
        try {
            write(MORE_HINT_KEY, "1")
        } catch (_: Exception) {
            // Kept in memory only.
        }
    }

    companion object {
        fun open(context: Context): SettingsHubStore {
            val app = context.applicationContext
            return SettingsHubStore(
                read = { key -> com.maglev.engine.platform.kv.KvStore.get(app, key) },
                write = { key, value -> com.maglev.engine.platform.kv.KvStore.set(app, key, value) },
                systemLight = { isSystemLight(app.resources.configuration.uiMode) },
                debridAccounts = { DebridAccounts.accounts(app) },
                appVersion =
                    {
                        try {
                            app.packageManager.getPackageInfo(app.packageName, 0).versionName.orEmpty()
                        } catch (_: Exception) {
                            ""
                        }
                    },
            ).also { it.reload() }
        }
    }
}
