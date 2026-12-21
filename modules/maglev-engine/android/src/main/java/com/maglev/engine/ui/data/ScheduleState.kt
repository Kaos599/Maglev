package com.maglev.engine.ui.data

import com.maglev.engine.util.Json

/**
 * The saved download schedule: the Kotlin side of utils/prefs/schedule.ts, over the same
 * payload the React Native store writes (`maglev.schedule.v1`).
 *
 * The parsing rules are the TypeScript `normalize()` ones: a rule without an id and two valid
 * times is dropped, days are kept only as whole numbers 0 (Monday) to 6, sorted and without
 * repeats, an unknown action is Pause, and limits are kept only for a Limit rule, floored and
 * never below zero. The screen edits through [ScheduleStore]; nothing here talks to the engine.
 */

/** utils/prefs/schedule.ts KEY. The Settings hub reads the same key. */
internal const val SCHEDULE_KEY = "maglev.schedule.v1"

/** "HH:MM", 24 hours: the shape the TypeScript store keeps (`TIME`). */
private val TIME = Regex("^([01]\\d|2[0-3]):([0-5]\\d)$")

/** One rule, days 0 = Monday through 6 = Sunday, the same shape as the TypeScript `ScheduleRule`. */
internal data class ScheduleRule(
    val id: String,
    val days: List<Int> = emptyList(),
    val start: String = "00:00",
    val end: String = "00:00",
    val action: String = "pause",
    val downBps: Long = 0,
    val upBps: Long = 0,
)

/** The whole saved schedule (`ScheduleConfig` in MaglevEngine.types.ts). */
internal data class ScheduleConfig(val enabled: Boolean = false, val rules: List<ScheduleRule> = emptyList())

/** What the engine answers about the running schedule (`ScheduleStatus` in MaglevEngine.types.ts). */
internal data class ScheduleStatus(
    val enabled: Boolean,
    val paused: Boolean,
    val activeRuleIds: List<String>,
    /** Epoch milliseconds of the next rule start or end, or null. */
    val nextBoundary: Long?,
)

/** The saved schedule in a payload, with the TypeScript normalize() fallbacks. */
internal fun scheduleOf(payload: Map<String, Any?>?): ScheduleConfig {
    if (payload == null) return ScheduleConfig()
    val rules = (payload["rules"] as? List<*>).orEmpty().mapNotNull { ruleOf(it as? Map<*, *>) }
    return ScheduleConfig(enabled = payload["enabled"] == true, rules = rules)
}

/** The saved schedule from its raw kv value; unreadable or missing gives the defaults, never a throw. */
internal fun normalizeSchedule(raw: String?): ScheduleConfig = scheduleOf(prefsObject(raw))

/** normalize() again over an edited value, so an edit can never save what a read would drop. */
internal fun normalizeConfig(config: ScheduleConfig): ScheduleConfig =
    ScheduleConfig(
        enabled = config.enabled,
        rules = config.rules.mapNotNull { normalizeRule(it.id, it.days, it.start, it.end, it.action, it.downBps, it.upBps) },
    )

private fun ruleOf(m: Map<*, *>?): ScheduleRule? {
    if (m == null) return null
    val id = m["id"] as? String ?: return null
    val start = m["start"] as? String ?: return null
    val end = m["end"] as? String ?: return null
    return normalizeRule(id, m["days"] as? List<*>, start, end, m["action"] as? String, m["downBps"] as? Number, m["upBps"] as? Number)
}

/** One rule as normalize() keeps it, or null when the id or a time is unusable. */
private fun normalizeRule(
    id: String,
    days: List<*>?,
    start: String,
    end: String,
    action: String?,
    downBps: Number?,
    upBps: Number?,
): ScheduleRule? {
    if (!TIME.matches(start) || !TIME.matches(end)) return null
    val cleanDays =
        days.orEmpty().mapNotNull { day ->
            val n = day as? Number ?: return@mapNotNull null
            val value = n.toDouble()
            // Number.isInteger(d) && d >= 0 && d <= 6.
            if (value != Math.floor(value) || value < 0 || value > 6) return@mapNotNull null
            value.toInt()
        }.distinct().sorted()
    val kind = if (action == "limit") "limit" else "pause"
    return ScheduleRule(
        id = id,
        days = cleanDays,
        start = start,
        end = end,
        action = kind,
        downBps = if (kind == "limit") positiveFloor(downBps) else 0,
        upBps = if (kind == "limit") positiveFloor(upBps) else 0,
    )
}

/** `typeof n === 'number' && n > 0 ? Math.floor(n) : 0`. */
private fun positiveFloor(n: Number?): Long {
    if (n == null) return 0
    val value = n.toDouble()
    return if (value > 0) Math.floor(value).toLong() else 0
}

/**
 * The schedule as the payload the app saves and the native scheduler reads. A Pause rule
 * carries no limits, exactly as normalize() writes it.
 */
internal fun scheduleMap(config: ScheduleConfig): Map<String, Any?> =
    linkedMapOf(
        "enabled" to config.enabled,
        "rules" to
            config.rules.map { rule ->
                val m = linkedMapOf<String, Any?>("id" to rule.id, "days" to rule.days, "start" to rule.start, "end" to rule.end, "action" to rule.action)
                if (rule.action == "limit") {
                    m["downBps"] = rule.downBps
                    m["upBps"] = rule.upBps
                }
                m
            },
    )

/** The kv value: JSON.stringify of the normalized config. */
internal fun scheduleJson(config: ScheduleConfig): String = Json.toJson(scheduleMap(config))

/**
 * The engine's status answer. It is the same map getScheduleStatus resolves: a failure
 * envelope reads as the disabled default the TypeScript bridge returns, a missing answer is
 * no answer yet.
 */
internal fun scheduleStatusFrom(raw: Map<String, Any?>?): ScheduleStatus? {
    if (raw == null) return null
    if (raw["ok"] == false) return ScheduleStatus(enabled = false, paused = false, activeRuleIds = emptyList(), nextBoundary = null)
    return ScheduleStatus(
        enabled = raw["enabled"] == true,
        paused = raw["paused"] == true,
        activeRuleIds = (raw["activeRuleIds"] as? List<*>)?.filterIsInstance<String>() ?: emptyList(),
        nextBoundary = (raw["nextBoundary"] as? Number)?.toLong(),
    )
}
