package com.maglev.engine.ui.screens.search

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The size filter's pure rules against components/search/sizeRange.ts. */
class SearchSizeRangeTest {
    private val MB = 1024L * 1024
    private val GB = MB * 1024
    private val TB = GB * 1024

    @Test
    fun `stops label the ends Any`() {
        assertEquals("Any", stopLabel(0))
        assertEquals("Any", stopLabel(SIZE_STOPS.size - 1))
        assertEquals("50 MB", stopLabel(1))
        assertEquals("1 GB", stopLabel(5))
        assertEquals("64 GB", stopLabel(SIZE_STOPS.size - 2))
    }

    @Test
    fun `the range stays ordered and inside the stops`() {
        assertEquals(0 to SIZE_STOPS.size - 1, clampRange(0, SIZE_STOPS.size - 1))
        assertEquals(5 to 6, clampRange(5, 5))
        assertEquals(0 to SIZE_STOPS.size - 1, clampRange(-5, 100))
        assertEquals(SIZE_STOPS.size - 2 to SIZE_STOPS.size - 1, clampRange(SIZE_STOPS.size - 1, SIZE_STOPS.size - 1))
    }

    @Test
    fun `the ends of the range mean no limit`() {
        assertEquals(SizeFilter(), toFilter(0, SIZE_STOPS.size - 1))
        assertEquals(SizeFilter(minBytes = GB), toFilter(5, SIZE_STOPS.size - 1))
        assertEquals(SizeFilter(maxBytes = 4 * GB), toFilter(0, 7))
        assertEquals(SizeFilter(minBytes = 50 * MB, maxBytes = 4 * GB), toFilter(1, 7))
    }

    @Test
    fun `a filter has a limit only when a side is set`() {
        assertFalse(hasSizeFilter(SizeFilter()))
        assertFalse(hasSizeFilter(SizeFilter(minBytes = 0)))
        assertTrue(hasSizeFilter(SizeFilter(minBytes = 1)))
        assertTrue(hasSizeFilter(SizeFilter(maxBytes = 1)))
    }

    @Test
    fun `the label reads one or two sides`() {
        assertEquals("Any size", sizeLabel(SizeFilter()))
        assertEquals("Over 700 MB", sizeLabel(SizeFilter(minBytes = 700 * MB)))
        assertEquals("Under 2 GB", sizeLabel(SizeFilter(maxBytes = 2 * GB)))
        assertEquals("1.5–4 GB", sizeLabel(SizeFilter(minBytes = GB + GB / 2, maxBytes = 4 * GB)))
        assertEquals("700 MB–1.5 TB", sizeLabel(SizeFilter(minBytes = 700 * MB, maxBytes = TB + TB / 2)))
    }

    @Test
    fun `the thumbs sit on the nearest stops`() {
        assertEquals(0 to SIZE_STOPS.size - 1, stopsFor(SizeFilter()))
        assertEquals(4 to SIZE_STOPS.size - 1, stopsFor(SizeFilter(minBytes = 700 * MB)))
        assertEquals(0 to 5, stopsFor(SizeFilter(maxBytes = 900 * MB)))
    }

    @Test
    fun `a typed size reads in its unit`() {
        assertEquals(FieldRead.Empty, readSize("", "MB"))
        assertEquals(FieldRead.Bytes(GB + GB / 2), readSize("1.5", "GB"))
        assertEquals(FieldRead.Bytes(GB + GB / 2), readSize("1,5", "GB"))
        assertEquals(FieldRead.Bytes(2048), readSize("2", "KB"))
        assertEquals(FieldRead.Bad, readSize("abc", "MB"))
        assertEquals(FieldRead.Bad, readSize("1.2.3", "MB"))
        assertEquals(FieldRead.Bad, readSize("-1", "MB"))
        assertEquals(FieldRead.Over, readSize("1025", "TB"))
    }

    @Test
    fun `the two fields make a filter or an error`() {
        val empty = checkCustomSize(FieldRead.Empty, FieldRead.Empty)
        assertEquals(SizeFilter(), empty.filter)
        assertNull(empty.minError)
        assertNull(empty.maxError)
        val range = checkCustomSize(FieldRead.Bytes(GB), FieldRead.Bytes(2 * GB))
        assertEquals(SizeFilter(minBytes = GB, maxBytes = 2 * GB), range.filter)
        assertEquals(SizeFieldError.ORDER, checkCustomSize(FieldRead.Bytes(2 * GB), FieldRead.Bytes(GB)).maxError)
        assertEquals(SizeFieldError.ZERO, checkCustomSize(FieldRead.Empty, FieldRead.Bytes(0)).maxError)
        assertEquals(SizeFieldError.BAD, checkCustomSize(FieldRead.Bad, FieldRead.Empty).minError)
        assertEquals(SizeFieldError.OVER, checkCustomSize(FieldRead.Empty, FieldRead.Over).maxError)
        // A smallest of 0 is no minimum, not an error.
        assertEquals(SizeFilter(maxBytes = GB), checkCustomSize(FieldRead.Bytes(0), FieldRead.Bytes(GB)).filter)
    }

    @Test
    fun `a filter's fields read back as the same bytes`() {
        assertEquals("" to "GB", fieldFor(null, "GB"))
        assertEquals("1.5" to "GB", fieldFor(GB + GB / 2, "MB"))
        for (bytes in listOf(50 * MB, GB, 3 * GB + 512 * MB, 999 * TB)) {
            val (text, unit) = fieldFor(bytes, "MB")
            assertEquals(FieldRead.Bytes(bytes), readSize(text, unit))
        }
    }
}
