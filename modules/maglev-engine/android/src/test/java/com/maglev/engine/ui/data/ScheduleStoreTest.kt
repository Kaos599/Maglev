package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The one schedule store: it reads the React Native key, keeps an edit only under that key,
 * and never throws when the disk does.
 */
class ScheduleStoreTest {
    private class MemoryKv(var value: String? = null) {
        val writes = ArrayList<Pair<String, String>>()

        fun read(key: String): String? = if (key == SCHEDULE_KEY) value else null

        fun write(key: String, saved: String) {
            writes += key to saved
            if (key == SCHEDULE_KEY) value = saved
        }
    }

    @Test
    fun `an edit is saved under the RN key and the listeners hear it`() {
        val kv = MemoryKv()
        var changed = 0
        val store = ScheduleStore(kv::read, kv::write) { changed++ }
        val next =
            store.update {
                it.copy(
                    enabled = true,
                    rules = listOf(ScheduleRule("a", listOf(2, 0, 0), "01:00", "07:00", "pause")),
                )
            }
        assertEquals(listOf(0, 2), next.rules[0].days)
        assertEquals(next, store.config.value)
        assertEquals(1, changed)
        assertEquals(listOf(SCHEDULE_KEY to scheduleJson(next)), kv.writes)
        // What was written reads back as the same schedule.
        assertEquals(next, normalizeSchedule(kv.value))
    }

    @Test
    fun `an edit with no change writes nothing`() {
        val kv = MemoryKv()
        val store = ScheduleStore(kv::read, kv::write)
        store.update { it }
        assertTrue(kv.writes.isEmpty())
    }

    @Test
    fun `a rule is replaced by id or appended, and deleted by id`() {
        val store = ScheduleStore({ null }, { _, _ -> })
        store.saveRule(ScheduleRule("a", listOf(0), "01:00", "02:00"))
        store.saveRule(ScheduleRule("b", listOf(1), "03:00", "04:00"))
        store.saveRule(ScheduleRule("a", listOf(5), "05:00", "06:00"))
        assertEquals(listOf("a", "b"), store.config.value.rules.map { it.id })
        assertEquals("05:00", store.config.value.rules[0].start)
        store.deleteRule("a")
        assertEquals(listOf("b"), store.config.value.rules.map { it.id })
    }

    @Test
    fun `setEnabled changes only the switch`() {
        val store = ScheduleStore({ """{"enabled":false,"rules":[{"id":"a","start":"01:00","end":"07:00"}]}""" }, { _, _ -> })
        assertEquals(1, store.config.value.rules.size)
        assertTrue(store.setEnabled(true).enabled)
    }

    @Test
    fun `a failed write keeps the change in memory`() {
        val store = ScheduleStore({ null }, { _, _ -> throw IllegalStateException("no disk") })
        assertTrue(store.update { it.copy(enabled = true) }.enabled)
        assertTrue(store.config.value.enabled)
    }

    @Test
    fun `reload sees a change made elsewhere`() {
        var raw: String? = null
        val store = ScheduleStore({ raw }, { _, _ -> })
        assertEquals(false, store.config.value.enabled)
        raw = """{"enabled":true,"rules":[{"id":"a","days":[0],"start":"01:00","end":"07:00","action":"limit","downBps":10}]}"""
        store.reload()
        assertTrue(store.config.value.enabled)
        assertEquals(1, store.config.value.rules.size)
    }
}
