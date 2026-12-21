package com.maglev.engine.ui.screens.settings.scheduling

import com.maglev.engine.ui.data.ScheduleRule
import com.maglev.engine.ui.data.ScheduleStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

/**
 * The pure decisions of Settings › Scheduling: the same words and the same fallbacks as
 * app/settings/scheduling.tsx, utils/prefs/schedule.ts and the two sheets.
 */
class SchedulingLogicTest {
    private val utc: TimeZone = TimeZone.getTimeZone("UTC")

    @Test
    fun `a rule reads as its times, action and days`() {
        val rule = ScheduleRule("a", listOf(0, 1, 2, 3, 4), "01:00", "07:00", "pause")
        assertEquals("01:00–07:00 · Pause", ruleTitle(rule))
        assertEquals("Weekdays", ruleSubtitle(rule))
        assertEquals("Every day · Overnight", ruleSubtitle(rule.copy(days = ALL_DAYS, start = "22:00", end = "02:00")))
        assertEquals("Every day · All day", ruleSubtitle(rule.copy(days = ALL_DAYS, start = "09:00", end = "09:00")))
    }

    @Test
    fun `an action is Pause or the limits it runs`() {
        assertEquals("Pause", actionLabel(ScheduleRule("a")))
        assertEquals("Limit none", actionLabel(ScheduleRule("a", action = "limit")))
        assertEquals(
            "Limit 1 MB/s down, 256 KB/s up",
            actionLabel(ScheduleRule("a", action = "limit", downBps = 1_048_576, upBps = 262_144)),
        )
        assertEquals("Limit 1.5 MB/s down", actionLabel(ScheduleRule("a", action = "limit", downBps = 1_572_864)))
        assertEquals("Limit 512 KB/s down", actionLabel(ScheduleRule("a", action = "limit", downBps = 524_288)))
    }

    @Test
    fun `a speed uses the preset label or a short number`() {
        assertEquals("No limit", speedLabel(0))
        assertEquals("256 KB/s", speedLabel(262_144))
        assertEquals("1 MB/s", speedLabel(1_048_576))
        assertEquals("1.5 MB/s", speedLabel(1_572_864))
        assertEquals("1.4 MB/s", speedLabel(1_500_000))
        assertEquals("2 KB/s", speedLabel(1_536))
    }

    @Test
    fun `days read as Every day, Weekdays, Weekends or their names`() {
        assertEquals("Every day", daysLabel(ALL_DAYS))
        assertEquals("No days", daysLabel(emptyList()))
        assertEquals("Weekdays", daysLabel(listOf(0, 1, 2, 3, 4)))
        assertEquals("Weekends", daysLabel(listOf(5, 6)))
        assertEquals("Mon Wed", daysLabel(listOf(0, 2)))
    }

    @Test
    fun `all day and overnight come from the two times`() {
        assertTrue(isAllDay(ScheduleRule("a", start = "09:00", end = "09:00")))
        assertFalse(isAllDay(ScheduleRule("a", start = "09:00", end = "10:00")))
        assertTrue(isOvernight(ScheduleRule("a", start = "22:00", end = "02:00")))
        assertFalse(isOvernight(ScheduleRule("a", start = "01:00", end = "07:00")))
    }

    @Test
    fun `the status line names off, checking, paused, the active limit or nothing`() {
        val rule = ScheduleRule("a", ALL_DAYS, "01:00", "07:00", "limit", downBps = 1_048_576)
        assertEquals("Schedule is off", statusLine(ScheduleStatus(true, true, emptyList(), null), listOf(rule), enabled = false))
        assertEquals("Checking the schedule", statusLine(null, listOf(rule), enabled = true))
        val paused = ScheduleStatus(true, true, emptyList(), 3 * 3_600_000L + 30 * 60_000L)
        assertEquals("Paused now · resumes 03:30", statusLine(paused, listOf(rule), true, utc))
        assertEquals("Paused now", statusLine(paused.copy(nextBoundary = null), listOf(rule), true, utc))
        val active = ScheduleStatus(true, false, listOf("a"), null)
        assertEquals("Active rule: Limit 1 MB/s down", statusLine(active, listOf(rule), true, utc))
        assertEquals(
            "Active rule: Limit 1 MB/s down until 03:30",
            statusLine(active.copy(nextBoundary = 3 * 3_600_000L + 30 * 60_000L), listOf(rule), true, utc),
        )
        assertEquals("No rule active", statusLine(active.copy(activeRuleIds = emptyList()), listOf(rule), true, utc))
    }

    @Test
    fun `the clock is HH MM in the given zone`() {
        assertEquals("00:00", formatClock(0, utc))
        assertEquals("03:30", formatClock(3 * 3_600_000L + 30 * 60_000L, utc))
    }

    @Test
    fun `the night preset is an every-day pause from 07 to 01`() {
        assertTrue(hasNightRule(listOf(pauseRule("x", "07:00", "01:00"))))
        assertFalse(hasNightRule(listOf(pauseRule("x", "07:00", "01:00", days = listOf(0, 1)))))
        assertFalse(hasNightRule(listOf(pauseRule("x", "01:00", "07:00"))))
        assertFalse(hasNightRule(listOf(ScheduleRule("x", ALL_DAYS, "07:00", "01:00", "limit"))))
    }

    @Test
    fun `a day toggles on and off and stays sorted`() {
        assertEquals(listOf(0, 2), toggleDay(listOf(0), 2))
        assertEquals(listOf(0), toggleDay(listOf(0, 2), 2))
        assertEquals(emptyList<Int>(), toggleDay(listOf(3), 3))
    }

    @Test
    fun `Limit fills a missing download limit and Pause drops both`() {
        val pause = ScheduleRule("a", listOf(0), "01:00", "07:00", "pause")
        val limit = withAction(pause, "limit")
        assertEquals("limit", limit.action)
        assertEquals(SchedulingCopy.limitPresets[2].bps, limit.downBps)
        assertEquals(0L, limit.upBps)
        val kept = withAction(pause.copy(downBps = 100, upBps = 200), "limit")
        assertEquals(100L, kept.downBps)
        assertEquals(200L, kept.upBps)
        val back = withAction(kept, "pause")
        assertEquals(0L, back.downBps)
        assertEquals(0L, back.upBps)
    }

    @Test
    fun `the note explains all day and overnight windows`() {
        assertEquals(SchedulingCopy.allDayNote, ruleNote(ScheduleRule("a", ALL_DAYS, "09:00", "09:00")))
        assertEquals(SchedulingCopy.overnightNote("22:00", "02:00"), ruleNote(ScheduleRule("a", ALL_DAYS, "22:00", "02:00")))
        assertNull(ruleNote(ScheduleRule("a", ALL_DAYS, "01:00", "07:00")))
    }

    @Test
    fun `Save waits for a day and, for Limit, a limit`() {
        assertFalse(canSave(ScheduleRule("a")))
        assertFalse(canSave(ScheduleRule("a", listOf(0), action = "limit")))
        assertTrue(canSave(ScheduleRule("a", listOf(0))))
        assertTrue(canSave(ScheduleRule("a", listOf(0), action = "limit", downBps = 1)))
    }

    @Test
    fun `the time picker keeps an off-grid minute`() {
        assertEquals(listOf("00", "15", "30", "45"), minuteChoices("15"))
        assertEquals(listOf("00", "05", "15", "30", "45"), minuteChoices("05"))
        assertEquals("09" to "30", timeParts("09:30"))
        val rule = ScheduleRule("a")
        assertEquals("10:00", withPickedTime(rule, pickingEnd = false, "10:00").start)
        assertEquals("10:00", withPickedTime(rule, pickingEnd = true, "10:00").end)
    }

    @Test
    fun `a new id is the time in base 36 and four random characters`() {
        assertEquals("rule_100abcd", newRuleId(1296, "abcd"))
        val id = freshRuleId(nowMs = 1_700_000_000_000, random = { 0.5 })
        assertTrue(id.startsWith("rule_" + 1_700_000_000_000L.toString(36)))
        assertEquals(4, id.removePrefix("rule_" + 1_700_000_000_000L.toString(36)).length)
        assertTrue(id.matches(Regex("^rule_[0-9a-z]+$")))
    }
}
