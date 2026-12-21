package com.maglev.engine.ui.data

import com.maglev.engine.util.Json
import java.util.Calendar
import java.util.TimeZone

/**
 * Browser history data, the Kotlin side of utils/history/store.ts: one page row, the clear
 * ranges, the address rules and the SQL each screen action runs. The rows live in the one
 * `maglev-history.db` SQLite file the React Native store writes; [HistoryStore] opens it.
 *
 * Nothing here imports Android, so the rules run off-device under JUnit.
 */

/** One saved page, as `HistoryEntry` in the TypeScript store. */
internal data class HistoryEntry(
    val url: String,
    val title: String,
    val host: String,
    val firstVisited: Long,
    val lastVisited: Long,
    val visits: Int,
)

/** How far back Clear history goes (`HistoryRange` in the TypeScript store). */
internal enum class HistoryRange(val wire: String) {
    HOUR("hour"),
    TODAY("today"),
    WEEK("week"),
    ALL("all"),
}

/** Clear history's rows, in their screen order. */
internal val HISTORY_RANGES: List<HistoryRange> = listOf(HistoryRange.HOUR, HistoryRange.TODAY, HistoryRange.WEEK, HistoryRange.ALL)

/** Same name and folder the React Native store and HistoryWipe use. */
internal const val HISTORY_DB_NAME = "maglev-history.db"

/** utils/prefs/browser.ts KEY: the browser prefs the history screen reads. */
internal const val BROWSER_PREFS_KEY = "maglev.browser.prefs.v1"

/** Retention and cap, the same as the TypeScript store's constants. */
internal const val HISTORY_RETENTION_DAYS = 90
internal const val HISTORY_MAX_ROWS = 10_000
internal const val HISTORY_PAGE_SIZE = 100
internal const val HISTORY_MAX_LIMIT = 1000
internal const val HISTORY_CHUNK = 400
internal const val HISTORY_UNDO_MS = 5000L
internal const val HISTORY_NOTICE_MS = 3000L
internal const val HISTORY_SEARCH_DEBOUNCE_MS = 200L

private const val DAY_MS = 86_400_000L
private const val HOUR_MS = 3_600_000L

/**
 * The pages table, exactly as the TypeScript store creates it. The tabs, groups and meta
 * tables stay the React Native store's until its screen is removed.
 */
internal val HISTORY_SCHEMA: List<String> =
    listOf(
        """
        CREATE TABLE IF NOT EXISTS pages (
          url TEXT PRIMARY KEY,
          title TEXT NOT NULL DEFAULT '',
          host TEXT NOT NULL,
          first_visited INTEGER NOT NULL,
          last_visited INTEGER NOT NULL,
          visits INTEGER NOT NULL DEFAULT 1
        )
        """.trimIndent(),
        "CREATE INDEX IF NOT EXISTS pages_last ON pages(last_visited DESC)",
        "CREATE INDEX IF NOT EXISTS pages_host ON pages(host)",
    )

/** `saveHistory !== false`: on unless it was saved off (utils/prefs/browser.ts). */
internal fun saveHistoryOf(raw: String?): Boolean {
    if (raw.isNullOrBlank()) return true
    return try {
        Json.parseObject(raw)["saveHistory"] != false
    } catch (_: Exception) {
        true
    }
}

/** One database row as a page. The columns keep their SQLite (snake_case) names. */
internal fun historyEntryOf(row: Map<String, Any?>): HistoryEntry =
    HistoryEntry(
        url = row["url"] as? String ?: "",
        title = row["title"] as? String ?: "",
        host = row["host"] as? String ?: "",
        firstVisited = (row["first_visited"] as? Number)?.toLong() ?: 0L,
        lastVisited = (row["last_visited"] as? Number)?.toLong() ?: 0L,
        visits = (row["visits"] as? Number)?.toInt() ?: 0,
    )

/** Lower-case host without port, user info and a leading "www." (`hostOf` in the TypeScript store). */
internal fun hostOf(host: String): String = host.trim().lowercase().removePrefix("www.")

/** A page's stored address (no fragment) and its host. */
internal data class PageAddress(val url: String, val host: String)

/** The address without its fragment and its host, or null when it is not http(s) (`parsePage`). */
internal fun parsePage(raw: String?): PageAddress? {
    if (raw == null) return null
    val trimmed = raw.trim()
    val match = Regex("^https?://([^/?#\\s]*)", RegexOption.IGNORE_CASE).find(trimmed) ?: return null
    var authority = match.groupValues[1]
    val at = authority.lastIndexOf('@')
    if (at >= 0) authority = authority.substring(at + 1)
    val host = hostOf(authority.replace(Regex(":\\d*$"), "").replace(Regex("^\\[|]$"), ""))
    if (host.isEmpty()) return null
    val hash = trimmed.indexOf('#')
    return PageAddress(if (hash >= 0) trimmed.substring(0, hash) else trimmed, host)
}

/** A `%term%` for a LIKE, with the escape character, % and _ escaped (the TS `like`). */
internal fun historyLike(term: String): String = "%" + term.replace(Regex("[\\\\%_]")) { "\\" + it.value } + "%"

/** One statement and its bound values. */
internal data class HistorySql(val sql: String, val args: List<Any?> = emptyList())

/** `limit` is clamped to 1..1000, as the TypeScript store does. */
internal fun historyLimit(limit: Int): Int = limit.coerceIn(1, HISTORY_MAX_LIMIT)

private fun historySelectSql(where: List<String>, args: List<Any?>, limit: Int): HistorySql {
    val filter = if (where.isEmpty()) "" else "WHERE " + where.joinToString(" AND ") + " "
    return HistorySql(
        "SELECT * FROM pages ${filter}ORDER BY last_visited DESC, url DESC LIMIT ?",
        args + historyLimit(limit),
    )
}

private fun historySearchWhere(query: String?, where: MutableList<String>, args: MutableList<Any?>) {
    val q = query?.trim()?.lowercase().orEmpty()
    if (q.isEmpty()) return
    where += "(lower(url) LIKE ? ESCAPE '\\' OR lower(title) LIKE ? ESCAPE '\\')"
    args += historyLike(q)
    args += historyLike(q)
}

/** The first page of a list: the search, and `before` as an exclusive upper edge. */
internal fun historyListSql(query: String?, limit: Int, before: Long?): HistorySql {
    val where = mutableListOf<String>()
    val args = mutableListOf<Any?>()
    historySearchWhere(query, where, args)
    if (before != null) {
        where += "last_visited < ?"
        args += before
    }
    return historySelectSql(where, args, limit)
}

/** The next page: from the last row on, ties included, so a page boundary never drops a row. */
internal fun historyListBeforeEntrySql(query: String?, limit: Int, before: HistoryEntry): HistorySql {
    val where = mutableListOf<String>()
    val args = mutableListOf<Any?>()
    historySearchWhere(query, where, args)
    where += "(last_visited < ? OR (last_visited = ? AND url < ?))"
    args += before.lastVisited
    args += before.lastVisited
    args += before.url
    return historySelectSql(where, args, limit)
}

/** Midnight of [ms]'s day in [zone]. Calendar arithmetic, so a daylight-saving change never moves a day. */
internal fun historyStartOfDay(ms: Long, zone: TimeZone = TimeZone.getDefault()): Long {
    val c = Calendar.getInstance(zone)
    c.timeInMillis = ms
    c.set(Calendar.HOUR_OF_DAY, 0)
    c.set(Calendar.MINUTE, 0)
    c.set(Calendar.SECOND, 0)
    c.set(Calendar.MILLISECOND, 0)
    return c.timeInMillis
}

/** [n] calendar days before [ms]'s day (the TS `daysBefore`). */
internal fun historyDaysBefore(ms: Long, n: Int, zone: TimeZone = TimeZone.getDefault()): Long {
    val c = Calendar.getInstance(zone)
    c.timeInMillis = historyStartOfDay(ms, zone)
    c.add(Calendar.DAY_OF_MONTH, -n)
    return c.timeInMillis
}

/** The first moment a clear range keeps; null for All time (the TS `startOf`). */
internal fun historyRangeStart(range: HistoryRange, now: Long, zone: TimeZone = TimeZone.getDefault()): Long? =
    when (range) {
        HistoryRange.ALL -> null
        HistoryRange.HOUR -> now - HOUR_MS
        HistoryRange.WEEK -> now - 7 * DAY_MS
        HistoryRange.TODAY -> historyStartOfDay(now, zone)
    }

/** Clear history: one DELETE, bounded by the range. */
internal fun historyClearSql(range: HistoryRange, now: Long, zone: TimeZone = TimeZone.getDefault()): HistorySql {
    val start = historyRangeStart(range, now, zone)
    return if (start == null) HistorySql("DELETE FROM pages") else HistorySql("DELETE FROM pages WHERE last_visited >= ?", listOf(start))
}

/** The two prunes init runs: older than the retention, then over the cap. */
internal fun historyPruneSql(now: Long): List<HistorySql> =
    listOf(
        HistorySql("DELETE FROM pages WHERE last_visited < ?", listOf(now - HISTORY_RETENTION_DAYS * DAY_MS)),
        HistorySql(
            "DELETE FROM pages WHERE url NOT IN (SELECT url FROM pages ORDER BY last_visited DESC, url DESC LIMIT ?)",
            listOf(HISTORY_MAX_ROWS),
        ),
    )

/** Undo puts the exact rows back, one transaction. */
internal const val HISTORY_RESTORE_SQL: String =
    "INSERT OR REPLACE INTO pages (url, title, host, first_visited, last_visited, visits) VALUES (?, ?, ?, ?, ?, ?)"

internal fun historyRestoreArgs(entry: HistoryEntry): List<Any?> =
    listOf(entry.url, entry.title, entry.host, entry.firstVisited, entry.lastVisited, entry.visits)

/**
 * A range chip's window: `from` inclusive, `to` exclusive; a missing side is open
 * (rangeBounds in app/browser-history.tsx).
 */
internal data class HistoryWindow(val from: Long? = null, val to: Long? = null)

/** A paged row is inside both edges, the guard loadMore applies. */
internal fun historyInWindow(entry: HistoryEntry, window: HistoryWindow): Boolean =
    (window.from == null || entry.lastVisited >= window.from) && (window.to == null || entry.lastVisited <= window.to)

/** The first page only filters on `from`: the query already cut at `to`. */
internal fun historyFromWindow(rows: List<HistoryEntry>, window: HistoryWindow): List<HistoryEntry> =
    if (window.from == null) rows else rows.filter { it.lastVisited >= window.from }

/** Whether another page may follow: a full page, and its last row still inside the window's lower edge. */
internal fun historyHasMore(returned: Int, limit: Int, window: HistoryWindow, last: HistoryEntry?): Boolean =
    returned >= limit && (window.from == null || (last != null && last.lastVisited >= window.from))

/** The next page appended: rows not already listed, and inside the window. */
internal fun historyAppend(prev: List<HistoryEntry>, page: List<HistoryEntry>, window: HistoryWindow): List<HistoryEntry> {
    val seen = prev.mapTo(HashSet()) { it.url }
    return prev + page.filter { it.url !in seen && historyInWindow(it, window) }
}
