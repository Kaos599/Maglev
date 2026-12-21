package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The two UI-only preferences of the Backup screen, over the same kv keys the React Native
 * screen writes: whether an export includes stats (utils/backup/statsOption.ts) and when this
 * phone last saved a backup (utils/backup/io.ts LAST_BACKUP_KEY). The engine never sees them.
 *
 * [reload] is what sees a key written by the running React Native screen, and what the screen
 * calls after a successful export, since the export itself writes the last-backup time.
 */
internal const val INCLUDE_STATS_KEY = "maglev.backup.includeStats.v1"
internal const val LAST_BACKUP_KEY = "maglev.backup.lastAt.v1"

/** getIncludeStats: off unless the person switched it on. */
internal fun includeStatsOf(raw: String?): Boolean = raw == "1"

internal fun includeStatsValue(on: Boolean): String = if (on) "1" else "0"

/** getLastBackupAt: the stored milliseconds, or 0 when absent or unreadable. */
internal fun lastBackupAtOf(raw: String?): Long {
    val n = raw?.toDoubleOrNull() ?: return 0
    return if (n.isFinite() && n > 0) n.toLong() else 0
}

internal data class BackupPrefs(
    val includeStats: Boolean = false,
    val lastAt: Long = 0,
)

/** The saved Backup preferences, through the same kv keys the React Native store writes. */
internal class BackupPrefsStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
) {
    private val _prefs = MutableStateFlow(load())
    val prefs: StateFlow<BackupPrefs> = _prefs.asStateFlow()

    private fun load(): BackupPrefs =
        try {
            BackupPrefs(
                includeStats = includeStatsOf(read(INCLUDE_STATS_KEY)),
                lastAt = lastBackupAtOf(read(LAST_BACKUP_KEY)),
            )
        } catch (_: Exception) {
            BackupPrefs()
        }

    /** Reads both keys again: the React Native screen, or a just-finished export, may have changed them. */
    fun reload() {
        _prefs.value = load()
    }

    /** setIncludeStats: the screen shows it at once and the write keeps it. */
    fun setIncludeStats(on: Boolean) {
        _prefs.value = _prefs.value.copy(includeStats = on)
        try {
            write(INCLUDE_STATS_KEY, includeStatsValue(on))
        } catch (_: Exception) {
            // Kept in memory only.
        }
    }

    companion object {
        fun open(context: Context): BackupPrefsStore {
            val app = context.applicationContext
            return BackupPrefsStore({ key -> KvStore.get(app, key) }, { key, value -> KvStore.set(app, key, value) })
        }
    }
}
