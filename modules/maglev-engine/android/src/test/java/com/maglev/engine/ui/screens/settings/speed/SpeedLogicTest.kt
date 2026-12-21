package com.maglev.engine.ui.screens.settings.speed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The pure decisions of Settings › Speed and sharing: the same words and numbers as
 * utils/speedLimits.ts, utils/sliderStops.ts, utils/boost.ts and the RN sections.
 */
class SpeedLogicTest {
    @Test
    fun `speed limits read in the RN words`() {
        assertEquals("Unlimited", formatLimit(0))
        assertEquals("512 KB/s", formatLimit(512 * 1024))
        assertEquals("1 MB/s", formatLimit(BYTES_PER_MB))
        assertEquals("2.5 MB/s", formatLimit((2.5 * BYTES_PER_MB).toInt()))
        assertEquals("7.5 MB/s", formatLimit((7.5 * BYTES_PER_MB).toInt()))
        // The slider's own words: Infinity is No limit.
        assertEquals("No limit", formatLimitMb(Double.POSITIVE_INFINITY))
        assertEquals("No limit", formatMb(Double.POSITIVE_INFINITY))
        assertEquals("5 MB/s", formatMb(5.0))
    }

    @Test
    fun `a typed speed is 0_1 to 1000`() {
        assertEquals(0.1, parseMb("0.1")!!, 0.0)
        assertEquals(1000.0, parseMb("1000")!!, 0.0)
        assertEquals(1.5, parseMb(" 1,5 ")!!, 0.0)
        assertEquals(0.5, parseMb(".5")!!, 0.0)
        assertNull(parseMb("0"))
        assertNull(parseMb("1001"))
        assertNull(parseMb("abc"))
        assertNull(parseMb(""))
        assertNull(parseMb("1.5.2"))
    }

    @Test
    fun `bytes and megabytes convert both ways`() {
        assertEquals(Double.POSITIVE_INFINITY, bpsToMb(0), 0.0)
        assertEquals(1.0, bpsToMb(BYTES_PER_MB), 0.0)
        assertEquals(0, mbToBps(Double.POSITIVE_INFINITY))
        assertEquals(0, mbToBps(0.0))
        assertEquals(2_621_440, mbToBps(2.5))
    }

    @Test
    fun `a saved preset keeps its number`() {
        assertEquals(Double.POSITIVE_INFINITY, sliderMbOf("UNLIMITED", 0), 0.0)
        assertEquals(5.0, sliderMbOf("5MB", 0), 0.0)
        // Only Custom stores its bytes itself.
        assertEquals(2.5, sliderMbOf("CUSTOM", 2_621_440), 0.0)
        // No saved bytes is No limit, even under Custom.
        assertEquals(Double.POSITIVE_INFINITY, sliderMbOf("CUSTOM", 0), 0.0)
        assertEquals("UNLIMITED" to 0, presetForSave(Double.POSITIVE_INFINITY))
        assertEquals("CUSTOM" to 2_621_440, presetForSave(2.5))
    }

    @Test
    fun `a slider value sits on or between its stops`() {
        assertEquals(6, nearestStop(SPEED_STOPS, 7.0))
        assertEquals(14, nearestStop(SPEED_STOPS, Double.POSITIVE_INFINITY))
        // Past the last finite stop, the nearest is that stop, not No limit.
        assertEquals(13, nearestStop(SPEED_STOPS, 1000.0))
        assertEquals(5.8, stopPosition(SPEED_STOPS, 7.0), 1e-9)
        assertEquals(14.0, stopPosition(SPEED_STOPS, Double.POSITIVE_INFINITY), 0.0)
    }

    @Test
    fun `whole numbers in a range`() {
        assertEquals(10, parseIntIn("10", 10, 500))
        assertEquals(500, parseIntIn("500", 10, 500))
        assertNull(parseIntIn("9", 10, 500))
        assertNull(parseIntIn("501", 10, 500))
        assertNull(parseIntIn("-1", 10, 500))
        assertNull(parseIntIn("1.5", 10, 500))
    }

    @Test
    fun `a month day is ordinal`() {
        assertEquals("1st", ordinalDay(1))
        assertEquals("2nd", ordinalDay(2))
        assertEquals("3rd", ordinalDay(3))
        assertEquals("4th", ordinalDay(4))
        assertEquals("11th", ordinalDay(11))
        assertEquals("12th", ordinalDay(12))
        assertEquals("13th", ordinalDay(13))
        assertEquals("21st", ordinalDay(21))
        assertEquals("22nd", ordinalDay(22))
        assertEquals("23rd", ordinalDay(23))
        assertEquals("31st", ordinalDay(31))
    }

    @Test
    fun `boost checks its rules in order`() {
        assertEquals(SpeedCopy.boostDisabledWifiOnly, boostBlockedReason(wifiOnly = true, vpnOnly = true, proxyEnabled = true))
        assertEquals(SpeedCopy.boostDisabledVpnOnly, boostBlockedReason(wifiOnly = false, vpnOnly = true, proxyEnabled = true))
        assertEquals(SpeedCopy.boostDisabledProxy, boostBlockedReason(wifiOnly = false, vpnOnly = false, proxyEnabled = true))
        assertNull(boostBlockedReason(wifiOnly = false, vpnOnly = false, proxyEnabled = false))
    }

    @Test
    fun `boost used reads in decimal units`() {
        assertEquals("0 B", formatDecimalBytes(0))
        assertEquals("312 MB", formatDecimalBytes(312_000_000))
        assertEquals("1 GB", formatDecimalBytes(1_000_000_000))
        assertEquals("4.6 GB", formatDecimalBytes(4_600_000_000))
        assertEquals("312 MB of 1 GB", boostUsedLine(capped = true, usedBytes = 312_000_000, limitMb = 1000))
        assertEquals("312 MB", boostUsedLine(capped = false, usedBytes = 312_000_000, limitMb = 1000))
        assertEquals(50.0, boostPercent(capped = true, usedBytes = 500_000_000, limitMb = 1000), 1e-9)
        // Over the limit reads 100, and no limit reads 0.
        assertEquals(100.0, boostPercent(capped = true, usedBytes = 2_000_000_000, limitMb = 1000), 1e-9)
        assertEquals(0.0, boostPercent(capped = false, usedBytes = 500_000_000, limitMb = 1000), 1e-9)
    }

    @Test
    fun `the boost limit picker tidies and parses`() {
        assertEquals(BoostLimitValue("1", "GB"), tidyBoostLimit(1000))
        assertEquals(BoostLimitValue("1.5", "GB"), tidyBoostLimit(1500))
        assertEquals(BoostLimitValue("50", "MB"), tidyBoostLimit(50))
        assertEquals(BoostLimitValue("1", "TB"), tidyBoostLimit(1_000_000))
        assertEquals(1500, boostMbFrom("1.5", "GB"))
        assertEquals(1_000_000, boostMbFrom("1", "TB"))
        assertNull(boostMbFrom("49", "MB"))
        assertNull(boostMbFrom("1.1", "TB"))
        assertNull(boostMbFrom("abc", "MB"))
        assertEquals("GB", nextBoostUnit("MB"))
        assertEquals("TB", nextBoostUnit("GB"))
        assertEquals("MB", nextBoostUnit("TB"))
    }
}
