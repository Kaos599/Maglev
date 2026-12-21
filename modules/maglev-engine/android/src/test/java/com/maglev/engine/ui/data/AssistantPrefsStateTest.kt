package com.maglev.engine.ui.data

import com.maglev.engine.util.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Assistant prefs against utils/prefs/assistant.ts: the tolerant parse, and a write that
 * keeps every other field of the one saved payload.
 */
class AssistantPrefsStateTest {
    @Test
    fun `missing or invalid fields fall back to the defaults`() {
        val d = normalizeAssistantPrefs(null)
        assertNull(d.warningAcceptedAt)
        assertNull(d.capabilitiesSeenAt)
        assertFalse(d.enabled)
        assertFalse(d.hasKey)
        assertNull(d.modelName)

        val bad =
            normalizeAssistantPrefs(
                mapOf(
                    "warningAcceptedAt" to -3,
                    "capabilitiesSeenAt" to "soon",
                    "enabled" to "true",
                    "keyRef" to "has spaces",
                    "modelName" to "  ",
                ),
            )
        assertEquals(d, bad)
    }

    @Test
    fun `a saved payload reads its fields`() {
        val prefs =
            normalizeAssistantPrefs(
                mapOf(
                    "warningAcceptedAt" to 1700000000000.0,
                    "capabilitiesSeenAt" to 1700000001000,
                    "enabled" to true,
                    "keyRef" to "assistant.openrouter",
                    "modelName" to " Llama 3.3 70B ",
                ),
            )
        assertEquals(1700000000000L, prefs.warningAcceptedAt)
        assertEquals(1700000001000L, prefs.capabilitiesSeenAt)
        assertTrue(prefs.enabled)
        assertTrue(prefs.hasKey)
        assertEquals("Llama 3.3 70B", prefs.modelName)
    }

    @Test
    fun `accepting the notice writes one field and keeps the rest`() {
        val saved =
            """{"version":1,"presetId":"openrouter","baseUrl":"https://openrouter.ai/api/v1","model":"openrouter/free",""" +
                """"tokensUsed":{"input":12,"output":3},"enabled":true,"warningAcceptedAt":null,"capabilitiesSeenAt":null}"""
        val next = assistantPrefsJson(saved) { it["warningAcceptedAt"] = 42L }
        val parsed = Json.parseObject(next)
        assertEquals(42L, (parsed["warningAcceptedAt"] as Number).toLong())
        assertEquals(1L, (parsed["version"] as Number).toLong())
        assertEquals("openrouter", parsed["presetId"])
        assertEquals("https://openrouter.ai/api/v1", parsed["baseUrl"])
        assertEquals("openrouter/free", parsed["model"])
        assertEquals(12L, ((parsed["tokensUsed"] as Map<*, *>)["input"] as Number).toLong())
        assertEquals(true, parsed["enabled"])
    }

    @Test
    fun `an empty payload gets the schema version, and an unreadable one starts over`() {
        val fresh = Json.parseObject(assistantPrefsJson(null) { it["capabilitiesSeenAt"] = 7L })
        assertEquals(1L, (fresh["version"] as Number).toLong())
        assertEquals(7L, (fresh["capabilitiesSeenAt"] as Number).toLong())
        val broke = Json.parseObject(assistantPrefsJson("{not json") { it["warningAcceptedAt"] = 9L })
        assertEquals(1L, (broke["version"] as Number).toLong())
        assertEquals(9L, (broke["warningAcceptedAt"] as Number).toLong())
    }

    @Test
    fun `the store reads once, updates in memory and writes the same key`() {
        val written = mutableMapOf<String, String>()
        val store = AssistantPrefsStore({ written[ASSISTANT_PREFS_KEY] }, { key, value -> written[key] = value })
        assertNull(store.prefs.value.warningAcceptedAt)
        store.acceptWarning(1234L)
        assertEquals(1234L, store.prefs.value.warningAcceptedAt)
        assertEquals(1234L, normalizeAssistantPrefs(Json.parseObject(written[ASSISTANT_PREFS_KEY])).warningAcceptedAt)
        store.markCapabilitiesSeen(5678L)
        assertEquals(5678L, store.prefs.value.capabilitiesSeenAt)
        // Both writes are in the one payload.
        val saved = normalizeAssistantPrefs(Json.parseObject(written[ASSISTANT_PREFS_KEY]))
        assertEquals(1234L, saved.warningAcceptedAt)
        assertEquals(5678L, saved.capabilitiesSeenAt)
        // A write that fails still updates the screen.
        val failing = AssistantPrefsStore({ null }, { _, _ -> throw IllegalStateException("read-only") })
        failing.acceptWarning(1L)
        assertEquals(1L, failing.prefs.value.warningAcceptedAt)
    }
}
