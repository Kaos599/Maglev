package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Sort by type merge onto the running config: one field changes, nothing else does. */
class SortConfigTest {
    @Test
    fun `only sort by type is replaced`() {
        val effective =
            mapOf(
                "ok" to true,
                "listen_port" to 6881,
                "download_limit_bps" to 1000,
                "sort_by_type" to mapOf("enabled" to false, "folders" to mapOf("videos" to "Old")),
                "restart_pending" to false,
                "blocklist" to mapOf("rules" to 3),
            )
        val merged = mergeSortByType(effective, enabled = true, folders = mapOf("videos" to "Films"))
        assertEquals(6881, merged["listen_port"])
        assertEquals(1000, merged["download_limit_bps"])
        val sort = merged["sort_by_type"] as Map<*, *>
        assertEquals(true, sort["enabled"])
        assertEquals(mapOf("videos" to "Films"), sort["folders"])
        // The answer's envelope is not config.
        assertFalse(merged.containsKey("ok"))
        assertFalse(merged.containsKey("restart_pending"))
        assertFalse(merged.containsKey("blocklist"))
        // The input is not changed.
        assertTrue((effective["sort_by_type"] as Map<*, *>)["enabled"] == false)
    }
}
