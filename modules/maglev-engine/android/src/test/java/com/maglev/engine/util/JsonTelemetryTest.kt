package com.maglev.engine.util

import java.util.concurrent.Executors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class JsonTelemetryTest {
    @Test
    fun telemetryPreservesOrderAndValuesWithoutMutatingTheSnapshot() {
        val row = linkedMapOf("transferInstance" to 1, "down_bps" to 200, "url_display" to "a_b", "error" to null)
        val raw = linkedMapOf("downloads" to listOf(row), "debrid_jobs" to emptyList<Any>())
        val body = Json.camelMap(raw)
        body["seq"] = 3.0
        assertEquals(listOf("downloads", "debridJobs", "seq"), body.keys.toList())
        assertEquals(listOf(mapOf("transferInstance" to 1, "downBps" to 200, "urlDisplay" to "a_b", "error" to null)), body["downloads"])
        assertFalse(raw.containsKey("seq"))
        assertEquals(listOf("transferInstance", "down_bps", "url_display", "error"), row.keys.toList())
    }

    @Test
    fun concurrentRowsStillConvertWhenTheCacheFills() {
        val threads = Executors.newFixedThreadPool(4)
        try {
            val jobs = List(4) { worker ->
                threads.submit {
                    repeat(600) { i ->
                        val key = "field_${worker}_${i}_name"
                        val fields = listOf(key, "plain", "with__separator", "long_".repeat(12), "same_key")
                        val row = fields.associateWith { it }
                        assertEquals(row.mapKeys { Json.snakeToCamel(it.key) }, Json.camelize(row))
                    }
                }
            }
            jobs.forEach { it.get() }
        } finally {
            threads.shutdownNow()
        }
    }
}
