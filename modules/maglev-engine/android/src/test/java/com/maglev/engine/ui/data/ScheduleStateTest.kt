package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The saved schedule's parsing and writing, against the rules of utils/prefs/schedule.ts:
 * the same normalize() fallbacks, the same payload shape, and the same status fields as
 * ScheduleStatus in MaglevEngine.types.ts.
 */
class ScheduleStateTest {
    @Test
    fun `normalize keeps the rules the TypeScript store keeps`() {
        val raw =
            """{"enabled":true,"rules":[
              {"id":"a","days":[2,0,0,9,-1,1.5],"start":"01:00","end":"07:00","action":"pause"},
              {"id":"b","days":[0],"start":"8:00","end":"07:00","action":"limit"},
              {"id":"c","days":[0],"start":"01:00","end":"07:00","action":"nonsense","downBps":10,"upBps":20},
              {"start":"01:00","end":"07:00"},
              {"id":"d","days":[5],"start":"22:00","end":"02:00","action":"limit","downBps":1048576.9,"upBps":-4}
            ]}"""
        val config = normalizeSchedule(raw)
        assertTrue(config.enabled)
        assertEquals(listOf("a", "c", "d"), config.rules.map { it.id })
        // Days are whole numbers 0..6 only, sorted and without repeats.
        assertEquals(listOf(0, 2), config.rules[0].days)
        // An unknown action is Pause, and a Pause rule keeps no limits.
        assertEquals("pause", config.rules[1].action)
        assertEquals(0L, config.rules[1].downBps)
        // Limits are floored and a negative one is zero.
        assertEquals(1_048_576L, config.rules[2].downBps)
        assertEquals(0L, config.rules[2].upBps)
    }

    @Test
    fun `a missing or unreadable payload is the default schedule`() {
        assertEquals(ScheduleConfig(), normalizeSchedule(null))
        assertEquals(ScheduleConfig(), normalizeSchedule(""))
        assertEquals(ScheduleConfig(), normalizeSchedule("{"))
        // enabled is true only when it is the boolean true.
        assertFalse(normalizeSchedule("""{"enabled":"yes"}""").enabled)
    }

    @Test
    fun `the saved JSON round-trips through the same normalize`() {
        val config =
            ScheduleConfig(
                enabled = true,
                rules =
                    listOf(
                        ScheduleRule("a", listOf(0, 2), "01:00", "07:00", "pause"),
                        ScheduleRule("b", listOf(5), "22:00", "02:00", "limit", downBps = 1_048_576, upBps = 262_144),
                    ),
            )
        assertEquals(config, normalizeSchedule(scheduleJson(config)))
    }

    @Test
    fun `a pause rule is written without limits, a limit rule with them`() {
        val pause = scheduleMap(ScheduleConfig(rules = listOf(ScheduleRule("a", listOf(0), "01:00", "07:00", "pause", downBps = 5))))
        @Suppress("UNCHECKED_CAST")
        val pauseRule = (pause["rules"] as List<Map<String, Any?>>)[0]
        assertEquals(listOf("id", "days", "start", "end", "action"), pauseRule.keys.toList())
        val limit = scheduleMap(ScheduleConfig(rules = listOf(ScheduleRule("b", listOf(1), "01:00", "07:00", "limit", 10, 20))))
        @Suppress("UNCHECKED_CAST")
        val limitRule = (limit["rules"] as List<Map<String, Any?>>)[0]
        assertEquals(listOf("id", "days", "start", "end", "action", "downBps", "upBps"), limitRule.keys.toList())
        assertEquals(10L, limitRule["downBps"])
    }

    @Test
    fun `the status answer has the fields of ScheduleStatus`() {
        val status =
            scheduleStatusFrom(
                mapOf("ok" to true, "enabled" to true, "paused" to true, "activeRuleIds" to listOf("a", "b"), "nextBoundary" to 1_700_000_000_000L),
            )
        assertEquals(ScheduleStatus(enabled = true, paused = true, activeRuleIds = listOf("a", "b"), nextBoundary = 1_700_000_000_000L), status)
        // No answer yet.
        assertNull(scheduleStatusFrom(null))
        // A failure envelope reads as the disabled default the TypeScript bridge returns.
        assertEquals(ScheduleStatus(false, false, emptyList(), null), scheduleStatusFrom(mapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE")))
        // A JSON number arrives as an Int, a Long or a Double; all read as epoch millis.
        assertEquals(1234L, scheduleStatusFrom(mapOf("nextBoundary" to 1234))?.nextBoundary)
        assertEquals(1234L, scheduleStatusFrom(mapOf("nextBoundary" to 1234.0))?.nextBoundary)
        assertNull(scheduleStatusFrom(mapOf("nextBoundary" to null))?.nextBoundary)
    }

    @Test
    fun `an edit is normalized before it is kept`() {
        val config = normalizeConfig(ScheduleConfig(enabled = true, rules = listOf(ScheduleRule("a", listOf(4, 4, 1), "01:00", "07:00", "limit", -1, 5))))
        assertEquals(listOf(1, 4), config.rules[0].days)
        assertEquals(0L, config.rules[0].downBps)
        assertEquals(5L, config.rules[0].upBps)
        // A rule with an unusable time is dropped, as a read would drop it.
        assertEquals(emptyList<ScheduleRule>(), normalizeConfig(ScheduleConfig(rules = listOf(ScheduleRule("b", start = "25:00")))).rules)
    }

    @Test
    fun `the hub summary reads the same normalized rules`() {
        val data = hubSchedulePrefs(HubData(), """{"enabled":true,"rules":[{"id":"a","days":[0],"start":"01:00","end":"07:00","action":"pause"}]}""")
        assertTrue(data.scheduleEnabled)
        assertEquals(listOf(ScheduleRuleValue("pause", "01:00", "07:00")), data.scheduleRules)
        // An unreadable payload keeps what the hub had, as before.
        assertEquals(HubData(), hubSchedulePrefs(HubData(), "{"))
    }
}
