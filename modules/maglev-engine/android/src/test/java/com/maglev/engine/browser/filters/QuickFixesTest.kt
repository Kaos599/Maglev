package com.maglev.engine.browser.filters

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class QuickFixesTest {
    private val hour = 60 * 60 * 1000L
    private val now = 1_000_000 * hour

    @Test fun dueOnceTheCopyIsEightHoursOld() {
        assertFalse(QuickFixes.due(now, updatedAt = now - 8 * hour + 1, answeredAt = 0L))
        assertTrue(QuickFixes.due(now, updatedAt = now - 8 * hour, answeredAt = 0L))
        assertTrue(QuickFixes.due(now, updatedAt = null, answeredAt = 0L))
    }

    @Test fun anAnswerThatChangedNothingCountsToo() {
        // The list was current, or its new text was held: the copy's own time doesn't move.
        assertFalse(QuickFixes.due(now, updatedAt = now - 90 * hour, answeredAt = now - hour))
        assertTrue(QuickFixes.due(now, updatedAt = now - 90 * hour, answeredAt = now - 8 * hour))
    }

    @Test fun aTimeInTheFutureNeitherStopsTheChecksNorRepeatsThem() {
        // The phone's clock was wrong when the time was written, or is behind the time in the APK.
        assertTrue(QuickFixes.due(now, updatedAt = now + 900 * hour, answeredAt = 0L))
        assertTrue(QuickFixes.due(now, updatedAt = now - 9 * hour, answeredAt = now + 900 * hour))
        assertFalse(QuickFixes.due(now, updatedAt = now + 900 * hour, answeredAt = now - hour))
    }

    @Test fun aLowBatteryWaitsForTheCharger() {
        assertTrue(QuickFixes.batteryLow(level = 15, scale = 100, plugged = false))
        assertFalse(QuickFixes.batteryLow(level = 16, scale = 100, plugged = false))
        assertTrue(QuickFixes.batteryLow(level = 20, scale = 200, plugged = false))
        assertFalse(QuickFixes.batteryLow(level = 3, scale = 100, plugged = true))
        // A phone that doesn't say is not called low.
        assertFalse(QuickFixes.batteryLow(level = -1, scale = -1, plugged = false))
    }
}
