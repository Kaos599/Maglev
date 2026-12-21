package com.maglev.engine.ui.screens.settings.scheduling

/**
 * Every string Settings › Scheduling shows, ported 1:1 from app/settings/scheduling.tsx and
 * the shared parts it reads (utils/prefs/schedule.ts, components/schedule/RuleSheet.tsx,
 * components/schedule/TimePickerSheet.tsx and constants/copy.ts's settingsScheduleRules).
 * scripts/test-compose-scheduling.js checks each one against the TypeScript source.
 */

/** One speed preset: bytes per second (0 = no limit in that direction) and its label. */
internal data class LimitPreset(val bps: Long, val label: String)

internal object SchedulingCopy {
    const val title = "Scheduling"

    // The page (app/settings/scheduling.tsx).
    const val useSchedule = "Use a schedule"
    const val useScheduleSubtitle = "Pause or slow downloads at set times."
    const val statusOff = "Schedule is off"
    const val statusChecking = "Checking the schedule"
    const val pausedNow = "Paused now"
    const val noRuleActive = "No rule active"
    const val rules = "Rules"
    const val addRule = "Add rule"

    // constants/copy.ts empty.settingsScheduleRules.
    const val emptyTitle = "No rules yet"
    const val emptyBody = "Add one to pause or limit speed at certain times."

    // The rule sheet (components/schedule/RuleSheet.tsx).
    const val newRule = "New rule"
    const val editRule = "Edit rule"
    const val days = "Days"
    const val time = "Time"
    const val from = "From"
    const val until = "Until"
    const val allDayNote = "Start and end are the same, so this runs all day."
    const val whatHappens = "What happens"
    const val ruleAction = "Rule action"
    const val pause = "Pause"
    const val limitSpeed = "Limit speed"
    const val downloadLimit = "Download limit"
    const val uploadLimit = "Upload limit"
    const val pickLimit = "Pick a download or upload limit."
    const val pickDay = "Pick at least one day."
    const val delete = "Delete"
    const val cancel = "Cancel"
    const val save = "Save"

    // The time picker (components/schedule/TimePickerSheet.tsx).
    const val hour = "Hour"
    const val minute = "Minute"
    const val startTime = "Start time"
    const val endTime = "End time"

    /** utils/prefs/schedule.ts DAY_LABELS, Monday first. */
    val dayLabels: List<String> = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

    /** utils/prefs/schedule.ts LIMIT_PRESETS. 0 means no limit in that direction. */
    val limitPresets: List<LimitPreset> =
        listOf(
            LimitPreset(0, "No limit"),
            LimitPreset(256L * 1024, "256 KB/s"),
            LimitPreset(1_048_576, "1 MB/s"),
            LimitPreset(5L * 1_048_576, "5 MB/s"),
            LimitPreset(10L * 1_048_576, "10 MB/s"),
        )

    /** utils/prefs/schedule.ts NIGHT_PRESET: the quiet hours a night rule protects. */
    const val nightStart = "01:00"
    const val nightEnd = "07:00"

    /** The hours the time picker offers, 00 to 23. */
    val hours: List<String> = (0..23).map { it.toString().padStart(2, '0') }

    /** The 15-minute grid; an off-grid saved minute is added by the picker. */
    val minutes: List<String> = listOf("00", "15", "30", "45")

    fun nightButton(start: String = nightStart, end: String = nightEnd): String = "Only download at night ($start–$end)"

    fun pausedResumes(until: String): String = "Paused now · resumes $until"

    fun activeRule(label: String, until: String?): String = "Active rule: $label" + (until?.let { " until $it" } ?: "")

    fun overnightNote(start: String, end: String): String = "Runs overnight, from $start until $end the next morning. Days mean the day it starts."

    /** The two time buttons' spoken labels: "From time 09:00". */
    fun timeButtonLabel(label: String, value: String): String = "$label time $value"

    fun setTime(hour: String, minute: String): String = "Set $hour:$minute"
}
