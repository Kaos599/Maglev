package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * `getFreeSpace()`'s answer as the Free up space screen reads it, against `FreeSpace` in
 * MaglevEngine.types.ts: a failed call is no space, and a missing number is unknown, never 0.
 */
class FreeSpaceStateTest {
    @Test
    fun `an ok answer maps every field`() {
        val info =
            freeSpaceOf(
                mapOf<String, Any?>(
                    "ok" to true,
                    "path" to "/storage/emulated/0/Download/Maglev",
                    "freeBytes" to 123L,
                    "totalBytes" to 456L,
                    "mode" to "direct",
                    "targetFreeBytes" to 100L,
                ),
            )
        assertEquals(FreeSpaceInfo("/storage/emulated/0/Download/Maglev", 123L, 456L, "direct", 100L), info)
    }

    @Test
    fun `a failed answer is no space, not zero`() {
        assertNull(freeSpaceOf(null))
        assertNull(freeSpaceOf(mapOf<String, Any?>("ok" to false, "code" to "ENGINE_UNAVAILABLE")))
        // An older engine that did not send ok is a failure too.
        assertNull(freeSpaceOf(mapOf<String, Any?>("freeBytes" to 5L)))
    }

    @Test
    fun `a missing number stays unknown`() {
        val info = freeSpaceOf(mapOf<String, Any?>("ok" to true, "totalBytes" to 10L))!!
        assertNull(info.freeBytes)
        assertNull(info.targetFreeBytes)
        assertEquals(10L, info.totalBytes)
    }

    @Test
    fun `numbers from JSON are read whatever their type`() {
        val info = freeSpaceOf(mapOf<String, Any?>("ok" to true, "freeBytes" to 1.5e9, "totalBytes" to 2.5e9))!!
        assertEquals(1_500_000_000L, info.freeBytes)
        assertEquals(2_500_000_000L, info.totalBytes)
    }
}
