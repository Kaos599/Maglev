package com.maglev.engine.ui.screens.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The pure slider decisions against utils/sliderStops.ts and `parseIntIn` in
 * components/settings/SettingsParts.tsx.
 */
class SliderLogicTest {
    private val retry = listOf(0, 1, 5, 15, 30, 60)

    @Test
    fun `nearest stop finds an exact match first`() {
        assertEquals(0, nearestStop(retry, 0))
        assertEquals(4, nearestStop(retry, 30))
        assertEquals(0, nearestStop(listOf(0, 10), 0))
    }

    @Test
    fun `nearest stop clamps beyond either end and rounds a value between`() {
        assertEquals(5, nearestStop(retry, 999))
        assertEquals(0, nearestStop(retry, -4))
        // 8 is nearer 5 (index 2) than 15 (index 3); a tie goes to the lower stop.
        assertEquals(2, nearestStop(retry, 8))
        assertEquals(2, nearestStop(retry, 10))
    }

    @Test
    fun `a value between two stops rests the thumb in proportion`() {
        assertEquals(0.0, stopPosition(retry, 0), 0.0)
        assertEquals(2.0, stopPosition(retry, 5), 0.0)
        // 10 sits halfway between 5 and 15.
        assertEquals(2.5, stopPosition(retry, 10), 0.0)
        // 8 is a third of the way from 5 to 15.
        assertEquals(2.3, stopPosition(retry, 8), 1e-9)
        // Outside the stops the thumb sits on the nearest one.
        assertEquals(5.0, stopPosition(retry, 90), 0.0)
        assertEquals(0.0, stopPosition(retry, -1), 0.0)
    }

    @Test
    fun `typed values are whole numbers inside the range only`() {
        assertEquals(0, parseIntIn("0", 0, 1440))
        assertEquals(1440, parseIntIn("1440", 0, 1440))
        assertEquals(90, parseIntIn("90", 0, 1440))
        assertNull(parseIntIn("1441", 0, 1440))
        assertNull(parseIntIn("-1", 0, 1440))
        assertNull(parseIntIn("1.5", 0, 1440))
        assertNull(parseIntIn("", 0, 1440))
        assertNull(parseIntIn("5 min", 0, 1440))
        assertNull(parseIntIn("99999999999999999999", 0, 1440))
    }
}
