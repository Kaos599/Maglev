package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The lists model against utils/lists/machine.ts: the two halves, their kinds and the busy rule. */
class ListsStateTest {
    @Test
    fun `an empty map is idle`() {
        val lists = listsStateOf(emptyMap())
        assertEquals(SourcesState(), lists.sources)
        assertEquals(AdState(), lists.ad)
        assertFalse(sourcesBusy(lists))
        assertFalse(adBusy(lists))
    }

    @Test
    fun `the halves parse from the map`() {
        val lists =
            listsStateOf(
                mapOf(
                    "sources" to mapOf("kind" to "applied", "changed" to 3),
                    "ad" to mapOf("kind" to "failed", "why" to "invalid"),
                ),
            )
        assertEquals(SourcesState("applied", changed = 3), lists.sources)
        assertEquals(AdState("failed", why = "invalid"), lists.ad)
    }

    @Test
    fun `a checking half is busy`() {
        for (kind in listOf("checking", "verifying")) {
            assertTrue(kind, sourcesBusy(ListsUiState(sources = SourcesState(kind))))
        }
        assertTrue(adBusy(ListsUiState(ad = AdState("downloading"))))
    }

    @Test
    fun `a result is not busy`() {
        assertFalse(sourcesBusy(ListsUiState(sources = SourcesState("unchanged"))))
        assertFalse(adBusy(ListsUiState(ad = AdState("notModified"))))
    }
}
