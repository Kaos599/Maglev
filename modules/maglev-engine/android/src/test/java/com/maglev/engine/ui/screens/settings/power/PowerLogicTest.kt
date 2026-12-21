package com.maglev.engine.ui.screens.settings.power

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The Power screen's pure decisions against the TypeScript they were ported from:
 * CUTOFF_STOPS in app/settings/power.tsx, nearestStop and stopPosition in utils/sliderStops.ts,
 * SliderSetting's label rule, and parseIntIn in components/settings/SettingsParts.tsx.
 */
class PowerLogicTest {
    @Test
    fun `the stops are every 5 percent from 0 to 100`() {
        assertEquals(21, CUTOFF_STOPS.size)
        assertEquals(0, CUTOFF_STOPS.first())
        assertEquals(100, CUTOFF_STOPS.last())
        assertEquals(listOf(0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100), CUTOFF_STOPS)
    }

    @Test
    fun `the nearest stop is an exact match first, then the nearest`() {
        assertEquals(0, nearestStop(CUTOFF_STOPS, 0))
        assertEquals(4, nearestStop(CUTOFF_STOPS, 20))
        assertEquals(4, nearestStop(CUTOFF_STOPS, 22))
        assertEquals(5, nearestStop(CUTOFF_STOPS, 23))
        assertEquals(8, nearestStop(CUTOFF_STOPS, 42))
        assertEquals(0, nearestStop(CUTOFF_STOPS, 2))
        // A tie keeps the lower stop: only a strictly nearer stop replaces the best.
        assertEquals(0, nearestStop(listOf(0, 10), 5))
        // Past the ends it sits on the end stop.
        assertEquals(20, nearestStop(CUTOFF_STOPS, 1000))
        assertEquals(0, nearestStop(CUTOFF_STOPS, -1000))
    }

    @Test
    fun `a value between stops keeps its exact position`() {
        assertEquals(8.0, stopPosition(CUTOFF_STOPS, 40), 0.0)
        assertEquals(8.4, stopPosition(CUTOFF_STOPS, 42), 0.0001)
        assertEquals(7.6, stopPosition(CUTOFF_STOPS, 38), 0.0001)
        // Outside the track, on the nearest stop.
        assertEquals(20.0, stopPosition(CUTOFF_STOPS, 120), 0.0)
        assertEquals(0.0, stopPosition(CUTOFF_STOPS, -20), 0.0)
    }

    @Test
    fun `the label is Off at zero and a percent otherwise`() {
        assertEquals("Off", cutoffLabel(0))
        assertEquals("5%", cutoffLabel(5))
        assertEquals("20%", cutoffLabel(20))
        assertEquals("100%", cutoffLabel(100))
    }

    @Test
    fun `the slider rests on the nearest stop for a saved value`() {
        assertEquals(8, cutoffIndex(42))
        assertEquals(0, cutoffIndex(0))
        assertEquals(20, cutoffIndex(100))
        assertEquals(20, cutoffIndex(250))
    }

    @Test
    fun `only a short track names its stops`() {
        assertNull(stopLabels(CUTOFF_STOPS))
        assertEquals(listOf("Off", "50%", "100%"), stopLabels(listOf(0, 50, 100)))
        assertEquals(7, MAX_LABELLED_STOPS)
    }

    @Test
    fun `a typed level is a whole number from 0 to 100`() {
        assertEquals(0, parsePercent("0"))
        assertEquals(42, parsePercent("42"))
        assertEquals(100, parsePercent("100"))
        // Leading zeros are digits; parseInt reads them as the number.
        assertEquals(7, parsePercent("007"))
        assertNull(parsePercent(""))
        assertNull(parsePercent("101"))
        assertNull(parsePercent("-1"))
        assertNull(parsePercent("4.5"))
        assertNull(parsePercent("42%"))
        assertNull(parsePercent("abc"))
        // A space is not a digit: the caller trims first, as InputSheet does.
        assertNull(parsePercent(" 42"))
        // Too large for an Int is out of range too.
        assertNull(parsePercent("999999999999999999999"))
    }
}
