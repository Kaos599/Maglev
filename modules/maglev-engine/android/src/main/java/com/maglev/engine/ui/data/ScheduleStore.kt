package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The one saved schedule, through the same kv key the React Native store writes
 * (utils/prefs/schedule.ts). The Scheduling screen edits it and the Settings hub reads its
 * summary from the same key; [onChanged] is how the hub's read is refreshed after an edit, so
 * the two never show different schedules.
 *
 * The engine is not called from here: the host that owns this store wires the same
 * EngineHost.setSchedule call the React Native module makes, off the main thread.
 */
internal class ScheduleStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
    private val onChanged: () -> Unit = {},
) {
    private val _config = MutableStateFlow(normalizeSchedule(read(SCHEDULE_KEY)))
    val config: StateFlow<ScheduleConfig> = _config.asStateFlow()

    /** Re-reads the key: the React Native screens may have changed it while this one was not shown. */
    fun reload() {
        _config.value = normalizeSchedule(read(SCHEDULE_KEY))
    }

    /**
     * Applies an edit the way updateSchedule() does: normalize, keep in memory, save, then tell
     * the listeners. An edit that changes nothing writes nothing. Returns the saved config, so
     * the caller can push exactly it to the engine.
     */
    fun update(change: (ScheduleConfig) -> ScheduleConfig): ScheduleConfig {
        val next = normalizeConfig(change(_config.value))
        if (next == _config.value) return next
        _config.value = next
        try {
            write(SCHEDULE_KEY, scheduleJson(next))
        } catch (_: Exception) {
            // Kept in memory only, as the TypeScript store does.
        }
        onChanged()
        return next
    }

    fun setEnabled(enabled: Boolean): ScheduleConfig = update { it.copy(enabled = enabled) }

    /** Replaces the rule with the same id, or appends a new one (the screen's saveRule). */
    fun saveRule(rule: ScheduleRule): ScheduleConfig =
        update { config ->
            config.copy(rules = if (config.rules.any { it.id == rule.id }) config.rules.map { if (it.id == rule.id) rule else it } else config.rules + rule)
        }

    fun deleteRule(id: String): ScheduleConfig = update { config -> config.copy(rules = config.rules.filterNot { it.id == id }) }

    companion object {
        fun open(context: Context, onChanged: () -> Unit = {}): ScheduleStore {
            val app = context.applicationContext
            return ScheduleStore(
                read = { key -> KvStore.get(app, key) },
                write = { key, value -> KvStore.set(app, key, value) },
                onChanged = onChanged,
            )
        }
    }
}
