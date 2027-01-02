package com.maglev.engine

import android.os.PowerManager
import com.maglev.engine.network.BoostHeat
import com.maglev.engine.network.BoostInputs
import com.maglev.engine.network.BoostPolicy
import com.maglev.engine.network.BoostPrefs
import com.maglev.engine.network.DefaultNetworkTracker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DefaultNetworkTrackerTest : WithEnglishTexts() {
    @Test fun firstNetworkIsNotASwitch() {
        val t = DefaultNetworkTracker<String>()
        assertFalse(t.available("wifi"))
    }

    @Test fun sameNetworkAgainIsNotASwitch() {
        val t = DefaultNetworkTracker<String>()
        t.available("wifi")
        assertFalse(t.available("wifi"))
    }

    @Test fun wifiToMobileIsASwitch() {
        val t = DefaultNetworkTracker<String>()
        t.available("wifi")
        assertTrue(t.available("cell"))
    }

    @Test fun lossOfTheDefaultClearsEverything() {
        val t = DefaultNetworkTracker<String>()
        t.available("wifi")
        assertTrue(t.lost("wifi"))
        // Back after a full loss: nothing was transferring, so not a switch.
        assertFalse(t.available("wifi"))
    }

    @Test fun lateLossOfTheOldNetworkIsIgnored() {
        val t = DefaultNetworkTracker<String>()
        t.available("wifi")
        t.available("cell")
        assertFalse(t.lost("wifi"))
        assertTrue(t.lost("cell"))
    }

    @Test fun resetForgetsTheNetwork() {
        val t = DefaultNetworkTracker<String>()
        t.available("wifi")
        t.reset()
        assertFalse(t.available("cell"))
    }

    private val running = BoostInputs(enabled = true, wanted = true, onWifi = true)

    @Test fun boostDiagnosticsDistinguishZeroTrafficFromUnavailableAndNeverCopyRawFields() {
        val stats = mapOf(
            "ok" to true, "handle_set" to true, "mobile_attempts" to 4L, "mobile_failures" to 3L,
            "mobile_connected" to 1L, "mobile_bytes" to 5_000_000_000L, "mobile_received_bytes" to 0L,
            "message" to "private", "handle" to 1234, "mobile_bps" to "private",
        )
        val result = BoostPolicy.diagnostics("boosting", BoostPolicy.nativeDiagnostics(stats))
        assertEquals("boosting", result["state"])
        assertEquals("none", result["blocker"])
        for (key in listOf("handle_set", "mobile_attempts", "mobile_failures", "mobile_connected", "mobile_received_bytes")) {
            assertEquals(stats[key], result[key])
        }
        assertEquals(5_000_000_000L, result["relay_read_bytes"])
        assertFalse(result.containsKey("mobile_bytes"))
        assertFalse(result.containsKey("handle"))
        assertFalse(result.toString().contains("private"))
        val missing = BoostPolicy.diagnostics("vpn", BoostPolicy.nativeDiagnostics(stats + ("ok" to false)))
        assertEquals("vpn", missing["blocker"])
        assertEquals(false, missing["nativeAvailable"])
        assertFalse(missing.containsKey("relay_read_bytes"))
    }

    @Test fun boostRunsWhenNothingBlocksIt() {
        assertTrue(BoostPolicy.wants(running))
        assertEquals("waiting", BoostPolicy.state(running, handleSet = false, unavailable = false))
        assertEquals("boosting", BoostPolicy.state(running, handleSet = true, unavailable = false))
        assertEquals("unavailable", BoostPolicy.state(running, handleSet = false, unavailable = true))
        assertEquals("mobileFailing", BoostPolicy.state(running, handleSet = true, unavailable = false, mobileFailing = true))
        assertEquals("waiting", BoostPolicy.state(running, handleSet = false, unavailable = false, mobileFailing = true))
    }

    @Test fun precedenceFollowsTheList() {
        val all = running.copy(wifiOnly = true, vpnOnly = true, proxySet = true, vpn = true, roaming = true, dataSaver = true,
            batterySaver = true, hot = true, chargingOnly = true, charging = false, capHit = true, stopped = true)
        assertEquals("wifiOnly", BoostPolicy.blocker(all))
        assertEquals("vpnOnly", BoostPolicy.blocker(all.copy(wifiOnly = false)))
        assertEquals("vpn", BoostPolicy.blocker(all.copy(wifiOnly = false, vpnOnly = false, proxySet = false)))
        assertEquals("limit", BoostPolicy.blocker(running.copy(capHit = true, stopped = true)))
        assertEquals("stopped", BoostPolicy.blocker(running.copy(stopped = true)))
        assertEquals("off", BoostPolicy.blocker(all.copy(enabled = false)))
    }

    @Test fun idleWithoutWorkOrWifi() {
        assertEquals("idle", BoostPolicy.state(running.copy(wanted = false), handleSet = false, unavailable = false))
        assertEquals("idle", BoostPolicy.state(running.copy(onWifi = false), handleSet = false, unavailable = false))
    }

    private fun heat(tenths: Int = 0, status: Int = PowerManager.THERMAL_STATUS_NONE) = BoostHeat().apply {
        thermal(status)
        battery(tenths)
    }

    @Test fun thermalNumbersAreAndroids() {
        assertEquals(PowerManager.THERMAL_STATUS_MODERATE, BoostHeat.THERMAL_MODERATE)
        assertEquals(PowerManager.THERMAL_STATUS_SEVERE, BoostHeat.THERMAL_SEVERE)
        assertEquals(PowerManager.THERMAL_STATUS_CRITICAL, BoostHeat.THERMAL_CRITICAL)
    }

    @Test fun aWarmPhoneKeepsBoost() {
        assertFalse(heat(390, PowerManager.THERMAL_STATUS_MODERATE).hot)
        assertFalse(heat(390, PowerManager.THERMAL_STATUS_SEVERE).hot)
        assertFalse(heat(420, PowerManager.THERMAL_STATUS_SEVERE).hot)
        assertFalse(heat(-50, PowerManager.THERMAL_STATUS_SEVERE).hot)
    }

    @Test fun aHotBatteryPausesUntilItHasCooled() {
        val h = heat(420)
        assertFalse(h.hot)
        h.battery(421)
        assertTrue(h.hot)
        h.battery(410)
        assertTrue(h.hot)
        h.battery(401)
        assertTrue(h.hot)
        h.battery(400)
        assertFalse(h.hot)
        // Going up again, 41 is only warm.
        h.battery(410)
        assertFalse(h.hot)
    }

    @Test fun criticalPausesWhateverTheBatterySays() {
        val h = heat(300, PowerManager.THERMAL_STATUS_CRITICAL)
        assertTrue(h.hot)
        assertTrue(heat(300, PowerManager.THERMAL_STATUS_SHUTDOWN).hot)
        h.thermal(PowerManager.THERMAL_STATUS_SEVERE)
        assertFalse(h.hot)
        // Android calming down does not end a pause the battery asked for.
        h.battery(430)
        h.thermal(PowerManager.THERMAL_STATUS_NONE)
        assertTrue(h.hot)
    }

    @Test fun aReadingThatGoesMissingDoesNotEndAPause() {
        val h = heat(450)
        h.battery(0)
        assertTrue(h.hot)
        // There is no number to show then.
        assertNull(h.celsius)
        h.battery(400)
        assertFalse(h.hot)
        h.battery(0)
        assertFalse(h.hot)
    }

    @Test fun withoutAReadingAndroidsStatusDecides() {
        for (none in intArrayOf(0, 1001, -401, Int.MIN_VALUE, Int.MAX_VALUE)) {
            val h = heat(none, PowerManager.THERMAL_STATUS_MODERATE)
            assertFalse("$none", h.hot)
            h.thermal(PowerManager.THERMAL_STATUS_SEVERE)
            assertTrue("$none", h.hot)
            h.thermal(PowerManager.THERMAL_STATUS_MODERATE)
            assertTrue("$none", h.hot)
            assertNull("$none", h.celsius)
            h.thermal(PowerManager.THERMAL_STATUS_LIGHT)
            assertFalse("$none", h.hot)
        }
    }

    @Test fun theFirstReadingDecidesAtStartUp() {
        // Before the first pass of the rules Boost does not know of a Wi-Fi either, so it asks for nothing.
        assertFalse(BoostPolicy.wants(BoostInputs(enabled = true, wanted = true)))
        // Android's status is read first. It must not leave a pause behind that a warm battery would then keep.
        val warm = BoostHeat()
        warm.thermal(PowerManager.THERMAL_STATUS_SEVERE)
        warm.battery(410)
        assertTrue(BoostPolicy.wants(running.copy(hot = warm.hot)))
        val hot = BoostHeat()
        hot.battery(430)
        assertFalse(BoostPolicy.wants(running.copy(hot = hot.hot)))
        assertEquals("hot", BoostPolicy.state(running.copy(hot = hot.hot), handleSet = false, unavailable = false))
    }

    @Test fun theNumberIsShownOnlyWhenTheBatteryIsTheReason() {
        assertEquals(43, heat(430).celsius)
        assertEquals(43, heat(434).celsius)
        assertEquals(44, heat(435).celsius)
        assertNull(heat(390).celsius)
        assertNull(heat(300, PowerManager.THERMAL_STATUS_CRITICAL).celsius)
        assertEquals("Boost mode paused \u00B7 phone is hot (43\u00B0C)", BoostPolicy.subText("hot", true, 0L, 1L, "day", 43))
        assertEquals("Boost mode paused \u00B7 phone is hot", BoostPolicy.subText("hot", true, 0L, 1L, "day"))
    }

    @Test fun notificationTextUsesDecimalSizes() {
        assertEquals("Boost mode \u00B7 312 MB of 1 GB today", BoostPolicy.subText("boosting", true, 312_400_000L, 1_000_000_000L, "day"))
        assertEquals("Boost mode \u00B7 1.5 GB of 2 GB this month", BoostPolicy.subText("boosting", true, 1_500_000_000L, 2_000_000_000L, "month"))
        assertEquals("Boost mode \u00B7 312 MB today", BoostPolicy.subText("boosting", true, 312_400_000L, 0L, "day"))
        assertEquals("Boost mode \u00B7 1.5 GB this month", BoostPolicy.subText("boosting", true, 1_500_000_000L, 0L, "month"))
        assertEquals(0L, BoostPrefs.fromRules(mapOf("limitMb" to 0)).limitBytes)
        assertEquals(1000, BoostPrefs.fromRules(mapOf("limitMb" to -5)).limitMb)
        assertEquals(1000, BoostPrefs.fromRules(mapOf("limitMb" to 10)).limitMb)
        assertEquals(1000, BoostPrefs.fromRules(mapOf("limitMb" to 2_000_000)).limitMb)
        assertEquals(750, BoostPrefs.fromRules(mapOf("limitMb" to 750)).limitMb)
        assertEquals(null, BoostPolicy.subText("boosting", false, 0L, 1L, "day"))
        assertEquals(null, BoostPolicy.subText("stopped", true, 0L, 1L, "day"))
    }
}
