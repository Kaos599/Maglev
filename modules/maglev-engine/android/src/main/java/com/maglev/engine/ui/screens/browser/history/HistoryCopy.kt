package com.maglev.engine.ui.screens.browser.history

import com.maglev.engine.ui.data.HistoryRange

/** An empty (or failed) block's two lines. */
internal data class HistoryEmptyCopy(val title: String, val body: String)

/**
 * Every word Browser History shows, from constants/copy.ts: `historyCopy`, the browser empty
 * states, the browser notices and Clear history's sheet. Same strings, same order; the parity
 * check compares them with the TypeScript source.
 */
internal object HistoryCopy {
    const val title = "History"
    const val backLabel = "Go back"
    const val searchPlaceholder = "Search history"
    const val searchLabel = "Search history"
    const val searchClearLabel = "Clear search"
    const val clearLabel = "Clear history"
    const val rangesLabel = "Jump to a time range"
    const val expandHint = "Shows the pages from this day"
    const val collapseHint = "Hides the pages from this day"
    const val loadMore = "Loading more"
    const val retry = "Retry"
    const val remove = "Remove"

    /** "12 pages"; with more still to load the last day reads "100+ pages". */
    fun pageCount(n: Int, atLeast: Boolean): String = "$n${if (atLeast) "+" else ""} ${if (n == 1 && !atLeast) "page" else "pages"}"

    /** Day headers always carry the full date; Today and Yesterday keep their name in front of it. */
    fun todayDate(date: String): String = "Today · $date"

    fun yesterdayDate(date: String): String = "Yesterday · $date"

    fun rowMenuLabel(title: String): String = "Options for $title"

    fun removeHost(host: String): String = "Remove all from $host"

    /** The five filter chips, in the RN order (historyCopy.ranges). */
    fun range(range: RangeId): String =
        when (range) {
            RangeId.TODAY -> "Today"
            RangeId.YESTERDAY -> "Yesterday"
            RangeId.WEEK -> "Last 7 days"
            RangeId.MONTH -> "This month"
            RangeId.OLDER -> "Older"
        }

    // empty.browser
    val empty = HistoryEmptyCopy("No history yet", "Pages you open in the browser show up here.")
    val off = HistoryEmptyCopy("History is off", "Turn it on in the browser settings to keep pages you open.")
    val noneInRange = HistoryEmptyCopy("Nothing here", "No pages from this time. Tap the chip again to see everything.")
    val noResults = HistoryEmptyCopy("No matches", "Try another word or part of an address.")
    val failed = HistoryEmptyCopy("History isn't available", "Maglev couldn't open it. Try again.")

    // notices.browser
    const val removed = "Removed from history."
    const val removeFailed = "Couldn't remove that page."
    const val restoreFailed = "Couldn't bring it back."
    const val cleared = "History cleared."
    const val clearFailed = "Couldn't clear history."

    fun hostRemoved(count: Int, host: String): String = "Removed $count ${if (count == 1) "page" else "pages"} from $host."

    /** Clear history's sheet (historyCopy.sheet), the range mode the History screen opens. */
    object Sheet {
        const val rangeTitle = "Clear history"
        const val rangeSubtitle = "Removes pages you opened in the browser."
        const val clear = "Clear"
        const val cancel = "Cancel"
        const val retry = "Retry"

        fun range(range: HistoryRange): String =
            when (range) {
                HistoryRange.HOUR -> "Last hour"
                HistoryRange.TODAY -> "Today"
                HistoryRange.WEEK -> "Last 7 days"
                HistoryRange.ALL -> "All time"
            }
    }
}
