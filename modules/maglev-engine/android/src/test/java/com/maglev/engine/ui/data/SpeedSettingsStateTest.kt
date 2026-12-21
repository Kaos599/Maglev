package com.maglev.engine.ui.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The speed, queue and Boost settings against MaglevSettings.types.ts and
 * MaglevSettingsStore.ts, the read-modify-write of the one payload, and the engine answers the
 * Speed screen reads.
 */
class SpeedSettingsStateTest {
    @Test
    fun `an empty body reads the schema defaults`() {
        assertEquals(UiBandwidth(), bandwidthOf(emptyMap()))
        assertEquals(UiBoost(), boostOf(emptyMap()))
        assertEquals(UiNetwork(), networkOf(emptyMap()))
        assertEquals(1000, UiBoost().limitMb)
        assertEquals("day", UiBoost().period)
    }

    @Test
    fun `a saved body is read`() {
        val body =
            mapOf(
                "bandwidth" to
                    mapOf(
                        "downloadLimitBytesPerSec" to 2_621_440,
                        "downloadPreset" to "CUSTOM",
                        "maxActiveDownloads" to 5,
                        "seedingRatioLimit" to 2.0,
                        "stopWhenDone" to true,
                        "peerTimeoutMins" to 30,
                    ),
                "network" to
                    mapOf(
                        "wifiOnly" to true,
                        "proxy" to mapOf("enabled" to true),
                        "boost" to mapOf("enabled" to true, "limitMb" to 500, "period" to "month", "monthStartDay" to 15, "chargingOnly" to true),
                    ),
            )
        val b = bandwidthOf(body)
        assertEquals(2_621_440, b.downloadLimitBytesPerSec)
        assertEquals("CUSTOM", b.downloadPreset)
        assertEquals(5, b.maxActiveDownloads)
        assertEquals(2.0, b.seedingRatioLimit, 0.0)
        assertTrue(b.stopWhenDone)
        assertEquals(30, b.peerTimeoutMins)
        assertEquals(UiNetwork(wifiOnly = true, proxyEnabled = true), networkOf(body))
        assertEquals(UiBoost(enabled = true, limitMb = 500, period = "month", monthStartDay = 15, chargingOnly = true), boostOf(body))
    }

    @Test
    fun `a bad value falls back the way the store does`() {
        val body =
            mapOf(
                "bandwidth" to mapOf("downloadPreset" to "FAST", "peerTimeoutMins" to 45, "stopWhenDone" to "yes"),
                "network" to mapOf("boost" to mapOf("limitMb" to 49, "period" to "week", "monthStartDay" to 40)),
            )
        val b = bandwidthOf(body)
        assertEquals("UNLIMITED", b.downloadPreset)
        assertEquals(10, b.peerTimeoutMins)
        assertFalse(b.stopWhenDone)
        // An invalid Boost limit is the 1 GB default; 0 (No limit) is valid.
        assertEquals(1000, boostOf(body).limitMb)
        assertEquals("day", boostOf(body).period)
        assertEquals(1, boostOf(body).monthStartDay)
        assertEquals(0, boostOf(mapOf("network" to mapOf("boost" to mapOf("limitMb" to 0)))).limitMb)
        // A fraction is not a whole number: the schema rejects it, so the default stays.
        assertEquals(1000, boostOf(mapOf("network" to mapOf("boost" to mapOf("limitMb" to 50.5)))).limitMb)
        assertEquals(10, bandwidthOf(mapOf("bandwidth" to mapOf("peerTimeoutMins" to 10.5))).peerTimeoutMins)
        assertTrue(isValidBoostLimitMb(0))
        assertFalse(isValidBoostLimitMb(49))
    }

    @Test
    fun `a bandwidth write keeps every other field and the version`() {
        val saved =
            """{"version":5,"settings":{"onboarded":true,"appearance":{"mode":"dim"},"bandwidth":{"maxActiveDownloads":3,"autoRetry":"after","globalPeerCeiling":200},"network":{"listeningPort":6881}}}"""
        val next = UiBandwidth(downloadLimitBytesPerSec = 2_621_440, downloadPreset = "CUSTOM", maxActiveDownloads = 7)
        val written = bandwidthJson(saved, next)
        assertTrue(written.contains("\"version\":5"))
        assertTrue(written.contains("\"onboarded\":true"))
        assertTrue(written.contains("\"autoRetry\":\"after\""))
        assertTrue(written.contains("\"globalPeerCeiling\":200"))
        assertTrue(written.contains("\"listeningPort\":6881"))
        assertEquals(next, bandwidthOf(settingsBody(written)))
        assertEquals("dim", appearanceOf(settingsBody(written)).mode)
    }

    @Test
    fun `a boost write keeps the rest of the network section`() {
        val saved =
            """{"settings":{"network":{"listeningPort":7000,"proxy":{"enabled":false,"host":"127.0.0.1","port":1080},"boost":{"enabled":false,"limitMb":1000,"extra":"kept"}}}}"""
        val written = networkJson(saved, UiNetwork(wifiOnly = true, proxyEnabled = true), UiBoost(enabled = true, limitMb = 2000, period = "month"))
        val body = settingsBody(written)
        assertEquals(UiNetwork(wifiOnly = true, proxyEnabled = true), networkOf(body))
        assertEquals(UiBoost(enabled = true, limitMb = 2000, period = "month"), boostOf(body))
        assertTrue(written.contains("\"listeningPort\":7000"))
        assertTrue(written.contains("\"host\":\"127.0.0.1\""))
        assertTrue(written.contains("\"extra\":\"kept\""))
    }

    @Test
    fun `the store publishes each section and writes only a change`() {
        val kv = MemoryKv("""{"version":5,"settings":{"bandwidth":{"maxActiveDownloads":4},"network":{"wifiOnly":true}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertEquals(4, store.bandwidth.value.maxActiveDownloads)
        assertTrue(store.network.value.wifiOnly)

        store.updateBandwidth { it.copy(maxActiveDownloads = 6) }
        assertEquals(6, store.bandwidth.value.maxActiveDownloads)
        assertEquals(1, kv.writes)
        assertEquals(6, bandwidthOf(settingsBody(kv.value)).maxActiveDownloads)

        // The same value writes nothing.
        store.updateBandwidth { it }
        assertEquals(1, kv.writes)

        store.updateBoost { it.copy(enabled = true) }
        assertTrue(store.boost.value.enabled)
        assertTrue(boostOf(settingsBody(kv.value)).enabled)
        // The network rule it did not touch is still saved.
        assertTrue(networkOf(settingsBody(kv.value)).wifiOnly)
    }

    @Test
    fun `a speed preset saves no custom bytes`() {
        val kv = MemoryKv("""{"version":5,"settings":{}}""")
        val store = SettingsStore(kv)
        store.reload()
        store.setSpeedPreset(SpeedDirection.DOWNLOAD, "5MB", customBps = 123)
        assertEquals("5MB", store.bandwidth.value.downloadPreset)
        assertEquals(0, store.bandwidth.value.downloadLimitBytesPerSec)
        store.setSpeedPreset(SpeedDirection.UPLOAD, "CUSTOM", customBps = 2_621_440)
        assertEquals("CUSTOM", store.bandwidth.value.uploadPreset)
        assertEquals(2_621_440, store.bandwidth.value.uploadLimitBytesPerSec)
    }

    @Test
    fun `the boost intro is remembered in its own key`() {
        val kv = mutableMapOf<String, String>()
        var writes = 0
        val store = BoostIntroStore({ kv[it] }, { key, value ->
            writes++
            kv[key] = value
        })
        assertFalse(store.seen.value)
        store.markSeen()
        assertTrue(store.seen.value)
        assertEquals("1", kv[BOOST_INTRO_KEY])
        assertEquals(1, writes)
        // A later store sees it.
        assertTrue(BoostIntroStore({ kv[it] }, { _, _ -> }).seen.value)
    }

    @Test
    fun `the engine answers are read tolerantly`() {
        assertEquals(true, networkRestartPending(mapOf("restartPending" to true)))
        assertEquals(false, networkRestartPending(mapOf("restart_pending" to false)))
        assertNull(networkRestartPending(mapOf("restartPending" to "yes")))
        assertNull(networkRestartPending(null))
        assertEquals(42L, boostUsedOf(mapOf("usedBytes" to 42)))
        assertEquals(7L, boostUsedOf(mapOf("used_bytes" to 7.0)))
        assertEquals(0L, boostUsedOf(null))
    }

    @Test
    fun `the engine store refreshes and restarts once`() =
        runBlocking {
            val gateway = FakeGateway(pending = true, ok = true, used = 100L)
            val store = SpeedEngineStore(gateway)
            store.refreshRestartPending()
            assertTrue(store.restartPending.value)
            assertFalse(store.busy.value)

            assertTrue(store.restart())
            assertEquals(1, gateway.restarts)
            assertFalse(store.busy.value)

            store.refreshBoostUsed(enabled = true)
            assertEquals(100L, store.boostUsedBytes.value)
            gateway.used = 250L
            store.resetBoostCount()
            assertEquals(1, gateway.resets)
            assertEquals(250L, store.boostUsedBytes.value)

            // Off means no read of what Boost used.
            gateway.used = 999L
            store.refreshBoostUsed(enabled = false)
            assertEquals(250L, store.boostUsedBytes.value)
        }

    private class FakeGateway(var pending: Boolean?, var ok: Boolean, var used: Long) : SpeedEngineGateway {
        var restarts = 0
        var resets = 0

        override suspend fun restartPending(): Boolean? = pending

        override suspend fun restart(): Boolean {
            restarts++
            return ok
        }

        override suspend fun boostUsedBytes(): Long = used

        override suspend fun resetBoostCount() {
            resets++
        }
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
