package com.maglev.engine.ui.screens.settings.downloads

import com.maglev.engine.ui.data.UiDownloads
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The retry decisions against RetrySection.tsx and the SliderSetting it feeds. */
class DownloadsLogicTest {
    @Test
    fun `the slider value is the wait, or zero when retry is off`() {
        assertEquals(0, retryValue(UiDownloads(autoRetry = "off", autoRetryDelayMin = 5)))
        assertEquals(5, retryValue(UiDownloads(autoRetry = "after", autoRetryDelayMin = 5)))
        assertEquals(90, retryValue(UiDownloads(autoRetry = "after", autoRetryDelayMin = 90)))
    }

    @Test
    fun `a wait reads as minutes, or hours when it is whole hours`() {
        assertEquals("Off", retryWaitText(0))
        assertEquals("5 min", retryWaitText(5))
        assertEquals("1 h", retryWaitText(60))
        assertEquals("90 min", retryWaitText(90))
        assertEquals("24 h", retryWaitText(1440))
    }

    @Test
    fun `zero turns retry off and a valid wait turns it on`() {
        val on = UiDownloads(autoRetry = "after", autoRetryDelayMin = 5)
        assertEquals("off", retryUpdate(on, 0).autoRetry)
        // Off keeps the last wait, so turning it back on starts where it was.
        assertEquals(5, retryUpdate(on, 0).autoRetryDelayMin)
        assertEquals(UiDownloads(autoRetry = "after", autoRetryDelayMin = 30), retryUpdate(on, 30))
        // Not a stop, but a valid typed wait: it is kept exactly.
        assertEquals(90, retryUpdate(on, 90).autoRetryDelayMin)
        // Outside 1 to 1440 nothing changes.
        assertEquals(on, retryUpdate(on, 1441))
        assertEquals(on, retryUpdate(on, -1))
    }

    @Test
    fun `typed minutes are zero to one day`() {
        assertEquals(0, parseRetryMinutes("0"))
        assertEquals(1440, parseRetryMinutes("1440"))
        assertEquals(30, parseRetryMinutes("30"))
        assertNull(parseRetryMinutes("1441"))
        assertNull(parseRetryMinutes("2.5"))
        assertNull(parseRetryMinutes(""))
    }
}
