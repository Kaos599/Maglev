package com.maglev.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackerDefaultsTest {
    @Test fun onlyAnUninitializedInstallUsesBundledTrackers() {
        assertEquals(6, TrackerDefaults.forAdd(null).size)
        assertTrue(TrackerDefaults.forAdd(mapOf("effective" to emptyList<String>())).isEmpty())
        assertTrue(TrackerDefaults.forAdd(mapOf("builtIn" to false)).isEmpty())
        assertTrue(TrackerDefaults.forAdd(mapOf("ok" to false)).isEmpty())
    }

    @Test fun malformedSelectionNeverPartiallyApplies() {
        val partial = listOf("https://example.org/announce", false)
        assertTrue(TrackerDefaults.forAdd(mapOf("effective" to partial)).isEmpty())
    }

    @Test fun savedSelectionReplacesTheFallback() {
        val custom = listOf("https://example.org/announce")
        assertEquals(custom, TrackerDefaults.forAdd(mapOf("effective" to custom)))
    }
}
