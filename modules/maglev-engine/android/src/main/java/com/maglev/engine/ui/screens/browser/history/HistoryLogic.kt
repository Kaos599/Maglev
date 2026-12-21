package com.maglev.engine.ui.screens.browser.history

import com.maglev.engine.ui.data.HistoryEntry
import com.maglev.engine.ui.data.HistoryWindow
import com.maglev.engine.ui.data.historyDaysBefore
import com.maglev.engine.ui.data.historyStartOfDay
import java.util.Calendar
import java.util.TimeZone

/**
 * The pure decisions of Browser History (app/browser-history.tsx): the time-range chips and
 * their windows, the day grouping of the list, the day header's name and the empty state.
 * They run off-device under JUnit; the composable only draws their answers.
 */

/** The five filter chips, in the RN order (RANGES). */
internal enum class RangeId(val wire: String) {
    TODAY("today"),
    YESTERDAY("yesterday"),
    WEEK("week"),
    MONTH("month"),
    OLDER("older"),
}

/** The chips the screen draws, in order. */
internal val HISTORY_FILTER_RANGES: List<RangeId> =
    listOf(RangeId.TODAY, RangeId.YESTERDAY, RangeId.WEEK, RangeId.MONTH, RangeId.OLDER)

/** One day of rows; `rows` is empty while the day is collapsed, so the header stays and the rows go. */
internal data class DaySection(
    val key: String,
    val day: Long,
    val title: String,
    val count: Int,
    val more: Boolean,
    val rows: List<HistoryEntry>,
)

/** Which name a day header puts in front of its date. */
internal enum class DayPrefix { TODAY, YESTERDAY, DATE }

/** Window for a chip: `from` is inclusive, `to` is exclusive; a missing side is open (rangeBounds). */
internal fun rangeBounds(range: RangeId?, now: Long, zone: TimeZone = TimeZone.getDefault()): HistoryWindow {
    if (range == null) return HistoryWindow()
    val today = historyStartOfDay(now, zone)
    val month =
        Calendar.getInstance(zone).run {
            timeInMillis = now
            set(Calendar.DAY_OF_MONTH, 1)
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            timeInMillis
        }
    val week = historyDaysBefore(now, 6, zone)
    return when (range) {
        RangeId.TODAY -> HistoryWindow(from = today)
        RangeId.YESTERDAY -> HistoryWindow(from = historyDaysBefore(now, 1, zone), to = today)
        RangeId.WEEK -> HistoryWindow(from = week)
        RangeId.MONTH -> HistoryWindow(from = month)
        // Older than both "Last 7 days" and "This month", so it never repeats what those chips show.
        RangeId.OLDER -> HistoryWindow(to = minOf(month, week))
    }
}

/** Today, yesterday, or a plain date. Calendar arithmetic, so a daylight-saving change never moves a day. */
internal fun dayPrefix(day: Long, now: Long, zone: TimeZone = TimeZone.getDefault()): DayPrefix =
    when (day) {
        historyStartOfDay(now, zone) -> DayPrefix.TODAY
        historyDaysBefore(now, 1, zone) -> DayPrefix.YESTERDAY
        else -> DayPrefix.DATE
    }

/**
 * Every day gets the full date; Today and Yesterday keep their name in front of it. [date]
 * formats one day in the device language (HistoryDate on Android).
 */
internal fun dayLabel(day: Long, now: Long, zone: TimeZone = TimeZone.getDefault(), date: (Long) -> String): String =
    when (dayPrefix(day, now, zone)) {
        DayPrefix.TODAY -> HistoryCopy.todayDate(date(day))
        DayPrefix.YESTERDAY -> HistoryCopy.yesterdayDate(date(day))
        DayPrefix.DATE -> date(day)
    }

/** The header's spoken line: its name, then its count. */
internal fun dayHeaderLabel(title: String, count: Int, more: Boolean): String = "$title, ${HistoryCopy.pageCount(count, more)}"

/** A day's header is expanded unless it is collapsed; the spoken state says which. */
internal fun dayExpanded(collapsed: Boolean): Boolean = !collapsed

/**
 * Rows arrive newest first, so a day is a run of neighbours. [titleOf] names each day; a
 * collapsed day keeps its header and count but carries no rows. The last day may continue on
 * the next page, so with [more] its count is shown as "at least".
 */
internal fun group(
    rows: List<HistoryEntry>,
    now: Long,
    collapsed: Set<Long>,
    more: Boolean,
    titleOf: (Long) -> String,
    zone: TimeZone = TimeZone.getDefault(),
): List<DaySection> {
    val out = mutableListOf<DaySection>()
    var day = Long.MIN_VALUE
    var title = ""
    var count = 0
    var shown = mutableListOf<HistoryEntry>()
    fun flush() {
        if (day != Long.MIN_VALUE) out += DaySection("d:$day", day, title, count, false, shown.toList())
        count = 0
        shown = mutableListOf()
    }
    for (entry in rows) {
        val at = historyStartOfDay(entry.lastVisited, zone)
        if (at != day) {
            flush()
            day = at
            title = titleOf(at)
        }
        count++
        if (at !in collapsed) shown += entry
    }
    flush()
    if (more && out.isNotEmpty()) out[out.size - 1] = out.last().copy(more = true)
    return out
}

/** The empty block the body shows, from what the list is doing (the RN `e` choice). */
internal fun emptyCopy(searching: Boolean, range: RangeId?, saveHistory: Boolean): HistoryEmptyCopy =
    when {
        searching -> HistoryCopy.noResults
        range != null -> HistoryCopy.noneInRange
        saveHistory -> HistoryCopy.empty
        else -> HistoryCopy.off
    }

/**
 * The `open` param of a browser hand-off: a fresh value each time, so opening the same
 * address again still reaches the mounted screen (openBrowser.ts).
 */
internal fun openParam(now: Long, counter: Int): String = java.lang.Long.toString(now, 36) + "-" + counter

/** The row's spoken label: its name (the host when it has no title), the host and the time. */
internal fun rowLabel(entry: HistoryEntry, time: String): String = "${entry.title.ifEmpty { entry.host }}, ${entry.host}, $time"
