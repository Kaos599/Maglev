package com.maglev.engine.ui.data

import com.maglev.engine.util.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The onboarding slice of the settings payload against MaglevSettings.types.ts and
 * MaglevSettingsStore.ts: the same tolerant reads, and writes that keep everything else.
 */
class OnboardingStateTest {
    private fun body(raw: String): Map<String, Any?> {
        val parsed = Json.parseObject(raw)
        @Suppress("UNCHECKED_CAST")
        return parsed["settings"] as? Map<String, Any?> ?: parsed
    }

    @Test
    fun `a fresh payload is every default`() {
        val saved = onboardingOf(emptyMap())
        assertNull(saved.folder)
        assertFalse(saved.onboarded)
        assertFalse(saved.wifiOnly)
    }

    @Test
    fun `the folder is read like the RN sanitizer`() {
        assertEquals(
            DownloadFolder("content://tree/1", "Downloads", "staging"),
            onboardingOf(
                mapOf("downloadFolder" to mapOf("uri" to "content://tree/1", "displayName" to "Downloads", "mode" to "staging")),
            ).folder,
        )
        // A missing name is the uri, an unknown mode is direct.
        assertEquals(
            DownloadFolder("content://tree/1", "content://tree/1", "direct"),
            onboardingOf(mapOf("downloadFolder" to mapOf("uri" to "content://tree/1", "mode" to "weird"))).folder,
        )
        // No uri, no folder.
        assertNull(onboardingOf(mapOf("downloadFolder" to mapOf("displayName" to "Downloads"))).folder)
        assertNull(onboardingOf(mapOf("downloadFolder" to mapOf("uri" to ""))).folder)
    }

    @Test
    fun `onboarded and wifiOnly come from their own keys`() {
        val saved =
            onboardingOf(
                mapOf("onboarded" to true, "network" to mapOf("wifiOnly" to true, "vpnOnly" to false)),
            )
        assertTrue(saved.onboarded)
        assertTrue(saved.wifiOnly)
    }

    @Test
    fun `writing onboarded keeps the envelope, the version and every other setting`() {
        val raw = """{"version":5,"settings":{"appearance":{"mode":"dim"},"network":{"vpnOnly":true,"wifiOnly":false},"onboarded":false}}"""
        val written = onboardingJson(raw, onboarded = true)
        val out = body(written)
        assertEquals(true, out["onboarded"])
        assertEquals(5, (Json.parseObject(written)["version"] as Number).toInt())
        assertEquals("dim", (out["appearance"] as Map<*, *>)["mode"])
        assertEquals(true, (out["network"] as Map<*, *>)["vpnOnly"])
        assertEquals(false, (out["network"] as Map<*, *>)["wifiOnly"])
    }

    @Test
    fun `writing wifiOnly keeps the other network fields`() {
        val raw = """{"settings":{"network":{"wifiOnly":false,"vpnOnly":true,"seedOnMobileData":true}}}"""
        val network = body(onboardingJson(raw, wifiOnly = true))["network"] as Map<*, *>
        assertEquals(true, network["wifiOnly"])
        assertEquals(true, network["vpnOnly"])
        assertEquals(true, network["seedOnMobileData"])
    }

    @Test
    fun `writing wifiOnly creates the network object when none was saved`() {
        val network = body(onboardingJson("""{"settings":{}}""", wifiOnly = true))["network"] as Map<*, *>
        assertEquals(mapOf("wifiOnly" to true), network)
    }

    @Test
    fun `writing the folder keeps exactly the three fields the schema keeps`() {
        val raw = """{"settings":{"downloadFolder":{"uri":"old","displayName":"Old","mode":"staging","extra":1}}}"""
        val saved =
            body(onboardingJson(raw, folder = DownloadFolder("content://tree/9", "Maglev", "direct")))["downloadFolder"] as Map<*, *>
        assertEquals(mapOf("uri" to "content://tree/9", "displayName" to "Maglev", "mode" to "direct"), saved)
    }

    @Test
    fun `a legacy body keeps its shape`() {
        val out = Json.parseObject(onboardingJson("""{"onboarded":false}""", onboarded = true))
        assertEquals(true, out["onboarded"])
        assertNull(out["settings"])
    }

    @Test
    fun `an unreadable payload starts over but keeps the write`() {
        val out = body(onboardingJson("not json", onboarded = true))
        assertEquals(true, out["onboarded"])
    }
}
