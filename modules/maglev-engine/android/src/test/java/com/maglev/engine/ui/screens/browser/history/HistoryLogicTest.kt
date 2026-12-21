package com.maglev.engine.ui.screens.browser.history

import com.maglev.engine.ui.data.HistoryEntry
import com.maglev.engine.ui.data.HistoryWindow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/**
 * The pure decisions of Browser History, checked against app/browser-history.tsx: the chip
 * windows, the day grouping and header names, the empty state and the browser hand-off.
 */
class HistoryLogicTest {
    private val zone = TimeZone.getTimeZone("UTC")

    private fun at(year: Int, month: Int, day: Int, hour: Int = 12): Long =
        Calendar.getInstance(zone).run {
            clear()
            set(year, month - 1, day, hour, 0, 0)
            timeInMillis
        }

    private fun entry(url: String, last: Long, title: String = "t-$url", host: String = "h.example") =
        HistoryEntry(url, title, host, last, last, 1)

    @Test
    fun `a chip's window matches the RN rangeBounds`() {
        val now = at(2026, 12, 21, 15)
        assertEquals(HistoryWindow(), rangeBounds(null, now, zone))
        assertEquals(HistoryWindow(from = at(2026, 12, 21, 0)), rangeBounds(RangeId.TODAY, now, zone))
        assertEquals(HistoryWindow(from = at(2026, 12, 20, 0), to = at(2026, 12, 21, 0)), rangeBounds(RangeId.YESTERDAY, now, zone))
        // Last 7 days is six days before today, so it includes today.
        assertEquals(HistoryWindow(from = at(2026, 12, 15, 0)), rangeBounds(RangeId.WEEK, now, zone))
        assertEquals(HistoryWindow(from = at(2026, 12, 1, 0)), rangeBounds(RangeId.MONTH, now, zone))
        // Older is below both, so it never repeats what the other chips show.
        assertEquals(HistoryWindow(to = at(2026, 12, 1, 0)), rangeBounds(RangeId.OLDER, now, zone))
    }

    @Test
    fun `a day is today, yesterday, or its date`() {
        val now = at(2026, 12, 21, 15)
        assertEquals(DayPrefix.TODAY, dayPrefix(at(2026, 12, 21, 0), now, zone))
        assertEquals(DayPrefix.YESTERDAY, dayPrefix(at(2026, 12, 20, 0), now, zone))
        assertEquals(DayPrefix.DATE, dayPrefix(at(2026, 12, 19, 0), now, zone))
        val date = { _: Long -> "Mon 7 Dec" }
        assertEquals("Today · Mon 7 Dec", dayLabel(at(2026, 12, 21, 0), now, zone, date))
        assertEquals("Yesterday · Mon 7 Dec", dayLabel(at(2026, 12, 20, 0), now, zone, date))
        assertEquals("Mon 7 Dec", dayLabel(at(2026, 12, 19, 0), now, zone, date))
    }

    @Test
    fun `days group newest first and a collapsed day keeps its header`() {
        val now = at(2026, 12, 21, 15)
        val today = at(2026, 12, 21, 10)
        val yesterday = at(2026, 12, 20, 10)
        val rows = listOf(entry("a", today), entry("b", today - 1), entry("c", yesterday))
        val open = group(rows, now, emptySet(), more = false, titleOf = { "D" + it }, zone = zone)
        assertEquals(listOf(2, 1), open.map { it.count })
        assertEquals(listOf(listOf("a", "b"), listOf("c")), open.map { it.rows.map { r -> r.url } })
        assertEquals("d:${at(2026, 12, 21, 0)}", open[0].key)

        val folded = group(rows, now, setOf(at(2026, 12, 21, 0)), more = false, titleOf = { "D" + it }, zone = zone)
        assertEquals(2, folded[0].count)
        assertTrue(folded[0].rows.isEmpty())
        assertEquals(1, folded[1].rows.size)
    }

    @Test
    fun `the last day says at least when more is loading`() {
        val now = at(2026, 12, 21, 15)
        val rows = listOf(entry("a", at(2026, 12, 21, 10)))
        assertEquals(listOf(false), group(rows, now, emptySet(), more = false, titleOf = { "" }, zone = zone).map { it.more })
        assertEquals(listOf(true), group(rows, now, emptySet(), more = true, titleOf = { "" }, zone = zone).map { it.more })
        // No rows: no section to mark.
        assertTrue(group(emptyList(), now, emptySet(), more = true, titleOf = { "" }, zone = zone).isEmpty())
    }

    @Test
    fun `the empty block says what the list is doing`() {
        assertEquals(HistoryCopy.noResults, emptyCopy(searching = true, range = RangeId.TODAY, saveHistory = true))
        assertEquals(HistoryCopy.noneInRange, emptyCopy(searching = false, range = RangeId.TODAY, saveHistory = true))
        assertEquals(HistoryCopy.empty, emptyCopy(searching = false, range = null, saveHistory = true))
        assertEquals(HistoryCopy.off, emptyCopy(searching = false, range = null, saveHistory = false))
    }

    @Test
    fun `the page count reads 1 page, 2 pages, 100 plus pages`() {
        assertEquals(HistoryCopy.pageCount(1, false), "1 page")
        assertEquals(HistoryCopy.pageCount(2, false), "2 pages")
        assertEquals(HistoryCopy.pageCount(100, true), "100+ pages")
        assertEquals(HistoryCopy.pageCount(0, false), "0 pages")
        // 1 with more to come is "pages", as the RN ternary reads it.
        assertEquals(HistoryCopy.pageCount(1, true), "1+ pages")
    }

    @Test
    fun `the header speaks its name and count and its state`() {
        assertEquals("Today · Mon 7 Dec, 12 pages", dayHeaderLabel("Today · Mon 7 Dec", 12, false))
        assertTrue(dayExpanded(false))
        assertFalse(dayExpanded(true))
    }

    @Test
    fun `the browser hand-off carries a fresh open value`() {
        assertEquals("rs-1", openParam(1000, 1))
        assertEquals("100-2", openParam(36 * 36, 2))
    }

    @Test
    fun `a row speaks its name host and time`() {
        assertEquals("A page, a.example, 14:05", rowLabel(entry("u", 0, "A page", "a.example"), "14:05"))
        // No title: the host is the name, and it is said once more as the host.
        assertEquals("a.example, a.example, 14:05", rowLabel(entry("u", 0, "", "a.example"), "14:05"))
    }
}
