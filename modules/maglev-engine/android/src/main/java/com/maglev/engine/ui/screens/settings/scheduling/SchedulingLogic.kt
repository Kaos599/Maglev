package com.maglev.engine.ui.screens.settings.scheduling

import com.maglev.engine.ui.data.ScheduleRule
import com.maglev.engine.ui.data.ScheduleStatus
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * The pure decisions of Settings › Scheduling, kept out of the composable so JUnit can check
 * them: the words for a rule and for the engine status, the day toggles, and the fallbacks the
 * React Native screen (app/settings/scheduling.tsx) and utils/prefs/schedule.ts use.
 */

/** Every day, Monday first, as pauseRule() defaults. */
internal val ALL_DAYS: List<Int> = listOf(0, 1, 2, 3, 4, 5, 6)

private const val MB = 1_048_576L

/** True when the window runs past midnight (end before start), compared as the strings the store keeps. */
internal fun isOvernight(rule: ScheduleRule): Boolean = rule.end < rule.start

/** True when start and end are the same, which the evaluator reads as the whole day. */
internal fun isAllDay(rule: ScheduleRule): Boolean = rule.start == rule.end

/** A speed as one line: the preset's own label, "1.5 MB/s", "512 KB/s", or "No limit" for 0. */
internal fun speedLabel(bps: Long): String {
    if (bps <= 0) return "No limit"
    SchedulingCopy.limitPresets.firstOrNull { it.bps == bps }?.let { return it.label }
    if (bps >= MB) {
        val mb = bps.toDouble() / MB
        // `+${(mb).toFixed(1)}`: one decimal, no trailing zero.
        val text = String.format(Locale.US, "%.1f", mb).trimEnd('0').trimEnd('.')
        return "$text MB/s"
    }
    return "${Math.round(bps / 1024.0)} KB/s"
}

/** "Limit 1 MB/s down, 256 KB/s up", or "Pause". */
internal fun actionLabel(rule: ScheduleRule): String {
    if (rule.action == "pause") return SchedulingCopy.pause
    val parts = ArrayList<String>()
    if (rule.downBps > 0) parts += speedLabel(rule.downBps) + " down"
    if (rule.upBps > 0) parts += speedLabel(rule.upBps) + " up"
    return "Limit " + (parts.joinToString(", ").ifEmpty { "none" })
}

/** "Every day", "Weekdays", "Weekends", "No days", or "Mon Wed". */
internal fun daysLabel(days: List<Int>): String =
    when {
        days.size == 7 -> "Every day"
        days.isEmpty() -> "No days"
        // Array.join() in the TypeScript store: a plain comma, no spaces.
        days.joinToString(",") == "0,1,2,3,4" -> "Weekdays"
        days.joinToString(",") == "5,6" -> "Weekends"
        else -> days.mapNotNull { SchedulingCopy.dayLabels.getOrNull(it) }.joinToString(" ")
    }

/** "HH:MM" in the phone's zone, as formatClock() does with a Date. */
internal fun formatClock(epochMs: Long, timeZone: TimeZone = TimeZone.getDefault()): String {
    val calendar = Calendar.getInstance(timeZone).apply { timeInMillis = epochMs }
    return String.format(
        Locale.US,
        "%02d:%02d",
        calendar.get(Calendar.HOUR_OF_DAY),
        calendar.get(Calendar.MINUTE),
    )
}

/** The line under the toggle: off, checking, paused until, the active limit, or nothing active. */
internal fun statusLine(
    status: ScheduleStatus?,
    rules: List<ScheduleRule>,
    enabled: Boolean,
    timeZone: TimeZone = TimeZone.getDefault(),
): String {
    if (!enabled) return SchedulingCopy.statusOff
    if (status == null) return SchedulingCopy.statusChecking
    val until = status.nextBoundary?.let { formatClock(it, timeZone) }
    if (status.paused) return if (until != null) SchedulingCopy.pausedResumes(until) else SchedulingCopy.pausedNow
    val active = rules.filter { status.activeRuleIds.contains(it.id) }
    val limit = active.firstOrNull { it.action == "limit" }
    if (limit != null) return SchedulingCopy.activeRule(actionLabel(limit), until)
    return SchedulingCopy.noRuleActive
}

/** The night preset is in place: an every-day pause from 07:00 to 01:00 (downloads only 01:00-07:00). */
internal fun hasNightRule(rules: List<ScheduleRule>): Boolean =
    rules.any {
        it.action == "pause" &&
            it.start == SchedulingCopy.nightEnd &&
            it.end == SchedulingCopy.nightStart &&
            it.days.size == 7
    }

/** Adds a day, or removes it again; the result is sorted as the store keeps days. */
internal fun toggleDay(days: List<Int>, day: Int): List<Int> =
    if (days.contains(day)) days.filterNot { it == day } else (days + day).distinct().sorted()

/**
 * The rule with another action. Pause drops the limits; Limit gives a missing download limit the
 * 1 MB/s preset, as the React Native sheet does.
 */
internal fun withAction(rule: ScheduleRule, action: String): ScheduleRule =
    if (action == "pause") {
        rule.copy(action = "pause", downBps = 0, upBps = 0)
    } else {
        rule.copy(
            action = "limit",
            downBps = if (rule.downBps > 0) rule.downBps else SchedulingCopy.limitPresets[2].bps,
            upBps = rule.upBps,
        )
    }

/** The line under the time buttons for an all-day or overnight window, or null. */
internal fun ruleNote(rule: ScheduleRule): String? =
    when {
        isAllDay(rule) -> SchedulingCopy.allDayNote
        isOvernight(rule) -> SchedulingCopy.overnightNote(rule.start, rule.end)
        else -> null
    }

/** The rule row's first line: "01:00–07:00 · Pause". */
internal fun ruleTitle(rule: ScheduleRule): String = "${rule.start}–${rule.end} · ${actionLabel(rule)}"

/** The rule row's second line: "Every day · Overnight". */
internal fun ruleSubtitle(rule: ScheduleRule): String {
    val extra = if (isAllDay(rule)) " · All day" else if (isOvernight(rule)) " · Overnight" else ""
    return daysLabel(rule.days) + extra
}

internal fun ruleHasNoDays(rule: ScheduleRule): Boolean = rule.days.isEmpty()

internal fun ruleHasNoLimit(rule: ScheduleRule): Boolean = rule.action == "limit" && rule.downBps <= 0 && rule.upBps <= 0

/** Save is off while there is no day or no limit to run. */
internal fun canSave(rule: ScheduleRule): Boolean = !ruleHasNoDays(rule) && !ruleHasNoLimit(rule)

/** A pause rule over [start] to [end], every day unless [days] says otherwise. */
internal fun pauseRule(id: String, start: String, end: String, days: List<Int> = ALL_DAYS): ScheduleRule =
    ScheduleRule(id = id, days = days, start = start, end = end, action = "pause")

/** The stored id shape: "rule_" + the time in base 36 + four random base-36 characters. */
internal fun newRuleId(nowMs: Long, suffix: String): String = "rule_${nowMs.toString(36)}$suffix"

/** A fresh id for a new rule; the suffix is four base-36 characters, like Math.random().toString(36).slice(2, 6). */
internal fun freshRuleId(nowMs: Long = System.currentTimeMillis(), random: () -> Double = Math::random): String {
    val suffix = (random() * 0x100000).toInt().toString(36).padStart(4, '0')
    return newRuleId(nowMs, suffix)
}

/** The minute chips: the quarter-hour grid, plus an off-grid saved minute so it stays selectable. */
internal fun minuteChoices(minute: String): List<String> =
    if (minute in SchedulingCopy.minutes) SchedulingCopy.minutes else (SchedulingCopy.minutes + minute).sorted()

/** The hour and minute of an "HH:MM" value, as the time picker's two chips read it. */
internal fun timeParts(value: String): Pair<String, String> = value.take(2) to value.drop(3).take(2)

/** The rule after the picker's Set: the start or the end time changed, the rest kept. */
internal fun withPickedTime(rule: ScheduleRule, pickingEnd: Boolean, value: String): ScheduleRule =
    if (pickingEnd) rule.copy(end = value) else rule.copy(start = value)
