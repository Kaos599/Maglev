package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/**
 * The data rules Browser History runs on, checked against utils/history/store.ts: the address
 * parse, the SQL each action sends, the clear ranges and the calendar day.
 */
class HistoryStateTest {
    private val zone = TimeZone.getTimeZone("UTC")

    private fun at(year: Int, month: Int, day: Int, hour: Int = 12): Long =
        Calendar.getInstance(zone).run {
            clear()
            set(year, month - 1, day, hour, 0, 0)
            timeInMillis
        }

    @Test
    fun `a page is parsed like the TS store`() {
        assertEquals(PageAddress("https://example.com/a", "example.com"), parsePage("https://example.com/a#frag"))
        // User info and a port leave the host; a leading www is dropped.
        assertEquals(PageAddress("https://user:pass@www.Example.com:8080/a", "example.com"), parsePage("https://user:pass@www.Example.com:8080/a"))
        assertEquals(PageAddress("http://[::1]/x", "::1"), parsePage("http://[::1]/x"))
        assertNull(parsePage("ftp://example.com"))
        assertNull(parsePage("example.com"))
        assertNull(parsePage("https://"))
        assertNull(parsePage(null))
    }

    @Test
    fun `the host is lowercased and www dropped`() {
        assertEquals("example.com", hostOf(" WWW.Example.COM "))
        assertEquals("wwwx.example.com", hostOf("wwwx.example.com"))
    }

    @Test
    fun `a like escapes its wildcards`() {
        assertEquals("%50\\%\\_off%", historyLike("50%_off"))
        assertEquals("%a\\\\b%", historyLike("a\\b"))
        assertEquals("%Cat%", historyLike("Cat"))
    }

    @Test
    fun `the list SQL is the TS store's`() {
        assertEquals(
            "SELECT * FROM pages WHERE (lower(url) LIKE ? ESCAPE '\\' OR lower(title) LIKE ? ESCAPE '\\') AND last_visited < ? ORDER BY last_visited DESC, url DESC LIMIT ?",
            historyListSql("Cat", 100, 5000).sql,
        )
        assertEquals(listOf("%cat%", "%cat%", 5000L, 100), historyListSql(" Cat ", 100, 5000).args)
        assertEquals("SELECT * FROM pages ORDER BY last_visited DESC, url DESC LIMIT ?", historyListSql(null, 100, null).sql)
        // The limit is clamped, as in the TS store.
        assertEquals(1, historyListSql(null, 0, null).args.last())
        assertEquals(1000, historyListSql(null, 5000, null).args.last())
    }

    @Test
    fun `the next page includes ties at the boundary`() {
        val last = HistoryEntry("https://b.example", "", "b.example", 10, 20, 1)
        val q = historyListBeforeEntrySql(null, 100, last)
        assertEquals("SELECT * FROM pages WHERE (last_visited < ? OR (last_visited = ? AND url < ?)) ORDER BY last_visited DESC, url DESC LIMIT ?", q.sql)
        assertEquals(listOf(20L, 20L, "https://b.example", 100), q.args)
    }

    @Test
    fun `clear ranges start where the TS store says`() {
        val now = at(2026, 12, 21, 15)
        assertEquals(now - 3_600_000L, historyRangeStart(HistoryRange.HOUR, now, zone))
        assertEquals(now - 7 * 86_400_000L, historyRangeStart(HistoryRange.WEEK, now, zone))
        assertEquals(at(2026, 12, 21, 0), historyRangeStart(HistoryRange.TODAY, now, zone))
        assertNull(historyRangeStart(HistoryRange.ALL, now, zone))
        assertEquals(HistorySql("DELETE FROM pages"), historyClearSql(HistoryRange.ALL, now, zone))
        assertEquals(
            HistorySql("DELETE FROM pages WHERE last_visited >= ?", listOf(at(2026, 12, 21, 0))),
            historyClearSql(HistoryRange.TODAY, now, zone),
        )
    }

    @Test
    fun `the day is a calendar day across a daylight-saving change`() {
        val ny = TimeZone.getTimeZone("America/New_York")
        // 2026-03-09 12:00 UTC, the day after the spring-forward change.
        val now = at(2026, 3, 9)
        val today = historyStartOfDay(now, ny)
        // The 8th lost an hour, so yesterday's midnight is 23 hours back, not 24.
        assertEquals(today - 23 * 3_600_000L, historyDaysBefore(now, 1, ny))
    }

    @Test
    fun `prune keeps the retention and the cap`() {
        val now = at(2026, 12, 21)
        val sql = historyPruneSql(now)
        assertEquals(2, sql.size)
        assertEquals(listOf(now - 90 * 86_400_000L), sql[0].args)
        assertEquals(listOf(10_000), sql[1].args)
    }

    @Test
    fun `a row maps its snake_case columns`() {
        val entry =
            historyEntryOf(
                mapOf(
                    "url" to "https://a.example",
                    "title" to "A",
                    "host" to "a.example",
                    "first_visited" to 1L,
                    "last_visited" to 2L,
                    "visits" to 3L,
                ),
            )
        assertEquals(HistoryEntry("https://a.example", "A", "a.example", 1, 2, 3), entry)
    }

    @Test
    fun `save history is on unless saved off`() {
        assertTrue(saveHistoryOf(null))
        assertTrue(saveHistoryOf(""))
        assertTrue(saveHistoryOf("{}"))
        assertTrue(saveHistoryOf("{\"saveHistory\":true}"))
        assertFalse(saveHistoryOf("{\"saveHistory\":false}"))
        // Unreadable is the defaults, and the default is on.
        assertTrue(saveHistoryOf("not json"))
    }

    @Test
    fun `a page only appends rows the list does not have, inside the window`() {
        val window = HistoryWindow(from = 10, to = 30)
        val prev = listOf(HistoryEntry("a", "", "h", 0, 20, 1))
        val page =
            listOf(
                HistoryEntry("a", "", "h", 0, 20, 1),
                HistoryEntry("b", "", "h", 0, 25, 1),
                HistoryEntry("c", "", "h", 0, 5, 1),
            )
        assertEquals(listOf("a", "b"), historyAppend(prev, page, window).map { it.url })
        assertTrue(historyInWindow(HistoryEntry("b", "", "h", 0, 25, 1), window))
        assertFalse(historyInWindow(HistoryEntry("c", "", "h", 0, 5, 1), window))
    }

    @Test
    fun `more follows only a full page still inside the window`() {
        val window = HistoryWindow(from = 100)
        val inside = HistoryEntry("a", "", "h", 0, 150, 1)
        val outside = HistoryEntry("a", "", "h", 0, 90, 1)
        assertTrue(historyHasMore(100, 100, window, inside))
        assertFalse(historyHasMore(99, 100, window, inside))
        assertFalse(historyHasMore(100, 100, window, outside))
        assertTrue(historyHasMore(100, 100, HistoryWindow(), outside))
        assertFalse(historyHasMore(100, 100, window, null))
    }
}
