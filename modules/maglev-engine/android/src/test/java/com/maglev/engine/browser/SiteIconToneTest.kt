package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same numbers are fed to the screen's decision in scripts/test-bookmarks-screen.js. */
class SiteIconToneTest {
    private val black = 0xFF000000.toInt()
    private val white = 0xFFFFFFFF.toInt()
    private val red = 0xFFFF0000.toInt()

    private fun icon(vararg parts: Pair<Int, Int>) = parts.flatMap { (color, count) -> List(count) { color } }.toIntArray()

    @Test fun plainIcons() {
        assertEquals("0-0", SiteIconTone.measure(icon(black to 100)))
        assertEquals("1000-1000", SiteIconTone.measure(icon(white to 100)))
        assertEquals("213-213", SiteIconTone.measure(icon(red to 100)))
    }

    @Test fun transparentAndFaintEdgesDoNotCount() {
        // Fully and mostly transparent white around a black shape.
        assertEquals("0-0", SiteIconTone.measure(icon(0x00FFFFFF to 60, 0x40FFFFFF to 20, black to 20)))
    }

    @Test fun mixedIconKeepsBothEnds() {
        assertEquals("0-1000", SiteIconTone.measure(icon(black to 60, white to 40)))
    }

    @Test fun aFewStrayPixelsDoNotCount() {
        assertEquals("0-0", SiteIconTone.measure(icon(black to 95, white to 5)))
    }

    @Test fun nothingVisible() {
        assertNull(SiteIconTone.measure(icon(0 to 100)))
        assertNull(SiteIconTone.measure(IntArray(0)))
    }
}
