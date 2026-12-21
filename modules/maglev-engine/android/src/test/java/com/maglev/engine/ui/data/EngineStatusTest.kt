package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineStatusTest {
    @Test
    fun `no answer yet is starting`() {
        assertEquals(EngineStatus.Starting(), engineStatusOf(null))
    }

    @Test
    fun `a successful start is ready`() {
        assertEquals(EngineStatus.Ready(), engineStatusOf(mapOf("ok" to true)))
    }

    @Test
    fun `a failed start keeps its code and message`() {
        val status = engineStatusOf(mapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE", "message" to "No engine here"))
        assertTrue(status is EngineStatus.Unavailable)
        status as EngineStatus.Unavailable
        assertEquals("ENGINE_UNAVAILABLE", status.code)
        assertEquals("No engine here", status.message)
    }

    @Test
    fun `a failure without a message is not a made-up one`() {
        val status = engineStatusOf(mapOf("ok" to false)) as EngineStatus.Unavailable
        assertEquals("", status.message)
        assertEquals(null, status.code)
    }

    @Test
    fun `the store follows the last result`() {
        val store = EngineStatusStore()
        assertEquals(EngineStatus.Starting(), store.status.value)
        store.onInitResult(mapOf("ok" to true))
        assertEquals(EngineStatus.Ready(), store.status.value)
        store.onInitResult(mapOf("ok" to false, "code" to "NOT_INITIALIZED"))
        assertTrue(store.status.value is EngineStatus.Unavailable)
    }
}
