package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The network switches against MaglevSettings.types.ts (its defaults) and the read-modify-write
 * of the one saved payload, plus the store's write and its engine hand-off.
 */
class NetworkSettingsTest {
    @Test
    fun `an empty body reads the schema defaults`() {
        assertEquals(UiNetwork(), networkOf(emptyMap()))
        assertFalse(networkOf(emptyMap()).wifiOnly)
        assertFalse(networkOf(emptyMap()).seedOnMobileData)
        assertFalse(networkOf(emptyMap()).vpnOnly)
    }

    @Test
    fun `the saved switches are read and an odd value is absent`() {
        val saved = networkOf(mapOf("network" to mapOf("wifiOnly" to true, "seedOnMobileData" to "yes", "vpnOnly" to true)))
        assertTrue(saved.wifiOnly)
        assertFalse(saved.seedOnMobileData)
        assertTrue(saved.vpnOnly)
    }

    @Test
    fun `a network write keeps every other field and section`() {
        val saved =
            """{"version":4,"settings":{"appearance":{"mode":"dim"},"network":{"listeningPort":6881,"wifiOnly":false,"boost":{"enabled":true}}}}"""
        val written = settingsJson(saved, network = UiNetwork(wifiOnly = true, seedOnMobileData = true, vpnOnly = true))
        val body = settingsBody(written)
        assertEquals(UiNetwork(wifiOnly = true, seedOnMobileData = true, vpnOnly = true), networkOf(body))
        assertEquals("dim", appearanceOf(body).mode)
        val network = body["network"] as Map<*, *>
        assertEquals(6881, (network["listeningPort"] as Number).toInt())
        assertEquals(mapOf("enabled" to true), network["boost"])
        assertTrue(written.contains("\"version\":4"))
    }

    @Test
    fun `an appearance write leaves the network alone`() {
        val saved = """{"settings":{"network":{"wifiOnly":true,"listeningPort":6881},"appearance":{"mode":"dim"}}}"""
        val written = settingsJson(saved, appearance = UiAppearance(mode = "light", modeChoice = "light"))
        assertTrue(networkOf(settingsBody(written)).wifiOnly)
        assertEquals(6881, ((settingsBody(written)["network"] as Map<*, *>)["listeningPort"] as Number).toInt())
    }

    @Test
    fun `a write with no section changes nothing it was given`() {
        val saved = """{"version":5,"settings":{"network":{"wifiOnly":true,"vpnOnly":true}}}"""
        val written = settingsJson(saved)
        assertEquals(UiNetwork(wifiOnly = true, vpnOnly = true), networkOf(settingsBody(written)))
        assertTrue(written.contains("\"version\":5"))
    }

    @Test
    fun `the store reloads and writes the network through its kv`() {
        val kv = MemoryKv("""{"version":5,"settings":{"network":{"wifiOnly":false,"listeningPort":6881}}}""")
        val applied = mutableListOf<UiNetwork>()
        val store = SettingsStore(kv) { applied += it }
        store.reload()
        assertFalse(store.network.value.wifiOnly)

        store.updateNetwork { it.copy(wifiOnly = true) }
        assertTrue(store.network.value.wifiOnly)
        assertEquals(listOf(UiNetwork(wifiOnly = true)), applied)
        assertEquals(1, kv.writes)
        assertTrue(networkOf(settingsBody(kv.value)).wifiOnly)
        assertEquals(6881, ((settingsBody(kv.value)["network"] as Map<*, *>)["listeningPort"] as Number).toInt())

        // The same value writes nothing and applies nothing.
        store.updateNetwork { it }
        assertEquals(1, kv.writes)
        assertEquals(1, applied.size)
    }

    private class MemoryKv(var value: String?) : SettingsKv {
        var writes = 0
            private set

        override fun read(): String? = value

        override fun write(value: String) {
            this.value = value
            writes++
        }
    }
}
