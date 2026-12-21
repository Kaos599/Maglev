package com.maglev.engine.ui.screens.debrid

import org.junit.Assert.assertEquals
import org.junit.Test

/** The three formatters against the TypeScript outputs (constants/format.ts, utils/rates.ts). */
class DebridFormatTest {
    @Test
    fun `bytes use 1024s with one decimal below 100`() {
        assertEquals("0 B", formatBytes(0))
        assertEquals("0 B", formatBytes(-5))
        assertEquals("512 B", formatBytes(512))
        assertEquals("1.0 KB", formatBytes(1024))
        assertEquals("1.5 KB", formatBytes(1536))
        assertEquals("1.0 MB", formatBytes(1024L * 1024))
        assertEquals("412 MB", formatBytes((412.0 * 1024 * 1024).toLong()))
    }

    @Test
    fun `a value that would read 1024 of a unit moves up`() {
        assertEquals("1.0 MB", formatBytes(1023.6 * 1024))
    }

    @Test
    fun `speeds keep three significant digits and move up at 1000`() {
        assertEquals("0 B/s", formatSpeed(0))
        assertEquals("512 B/s", formatSpeed(512))
        assertEquals("1.00 KB/s", formatSpeed(1024))
        assertEquals("2.00 KB/s", formatSpeed(2048))
        assertEquals("125 KB/s", formatSpeed(125L * 1024))
        // 1000 B/s is 0.98 KB/s: the unit moves up at 1000, never "1000 B/s".
        assertEquals("0.98 KB/s", formatSpeed(1000))
    }

    @Test
    fun `time left is coarse, and unknown is a dash`() {
        assertEquals("—", formatEta(-1))
        assertEquals("<1 min", formatEta(0))
        assertEquals("<1 min", formatEta(59))
        assertEquals("1 min", formatEta(60))
        assertEquals("2 min", formatEta(90))
        assertEquals("1 h", formatEta(3600))
        assertEquals("1 h 5 min", formatEta(3900))
        assertEquals("over a day", formatEta(86_400))
    }
}
