package com.maglev.engine.browser

/**
 * The list edits of utils/browser/bookmarks.ts that the Bookmarks screen (US10) runs: add,
 * remove, rename, move, restore after Undo, filter and lookup. [Bookmarks.kt] already carries the
 * stored payload (its schema, key, parse, import merge and HTML writer); this file adds nothing
 * to that schema and never writes storage itself.
 *
 * One lookup table per list, built the first time it is asked and dropped with the list: every
 * change makes a new list, so it is never stale. It keeps the per-page checks (is this page
 * saved) from scanning thousands of rows each time.
 */

/** Why an add did or did not happen. Port of AddResult['reason']. */
internal enum class AddReason { Added, Exists, Invalid, Full }

/** One add's answer. [added] is null unless [reason] is [AddReason.Added]. Port of AddResult. */
internal data class AddResult(
    val list: List<BookmarkRow>,
    val added: BookmarkRow?,
    val reason: AddReason,
)

/** The last list's lookup table: one entry, keyed by identity, so nothing is held after it changes. */
private class BookmarkIndex {
    private var list: List<BookmarkRow>? = null
    private var index: Map<String, BookmarkRow> = emptyMap()

    @Synchronized
    fun of(list: List<BookmarkRow>): Map<String, BookmarkRow> {
        if (this.list === list) return index
        val next = LinkedHashMap<String, BookmarkRow>()
        for (b in list) {
            val k = normalizeBookmarkUrl(b.url)
            if (k.isNotEmpty() && !next.containsKey(k)) next[k] = b
        }
        this.list = list
        index = next
        return next
    }
}

private val bookmarkIndex = BookmarkIndex()

/** The lookup table for [list]: normalised address to its first row. Port of indexOf. */
internal fun bookmarkIndexOf(list: List<BookmarkRow>): Map<String, BookmarkRow> = bookmarkIndex.of(list)

/**
 * Adds a page at the end of the list. A page already saved (same normalised address) or a
 * non-web address is refused. Port of addTo.
 */
internal fun addTo(list: List<BookmarkRow>, url: String, title: String, now: Long, id: String): AddResult {
    val key = normalizeBookmarkUrl(url)
    if (key.isEmpty()) return AddResult(list, null, AddReason.Invalid)
    if (bookmarkIndexOf(list).containsKey(key)) return AddResult(list, null, AddReason.Exists)
    if (list.size >= BOOKMARK_CAP) return AddResult(list, null, AddReason.Full)
    val host = bookmarkHostFrom(url)
    val added = BookmarkRow(id, url.trim(), cleanBookmarkTitle(title, host), host, now)
    return AddResult(list + added, added, AddReason.Added)
}

/** Port of removeFrom. */
internal fun removeFrom(list: List<BookmarkRow>, id: String): List<BookmarkRow> = list.filter { it.id != id }

/** A blank title falls back to the host, so a row is never empty. Port of renameIn. */
internal fun renameIn(list: List<BookmarkRow>, id: String, title: String): List<BookmarkRow> =
    list.map { if (it.id == id) it.copy(title = cleanBookmarkTitle(title, it.host)) else it }

/** Moves one bookmark to [toIndex] (clamped). An unknown id changes nothing. Port of moveIn. */
internal fun moveIn(list: List<BookmarkRow>, id: String, toIndex: Int): List<BookmarkRow> {
    val from = list.indexOfFirst { it.id == id }
    if (from < 0) return list
    val next = list.toMutableList()
    val item = next.removeAt(from)
    next.add(maxOf(0, minOf(next.size, toIndex)), item)
    return next
}

/** Puts a removed bookmark back where it was (Undo). Skipped when that page was saved again meanwhile. Port of restoreIn. */
internal fun restoreIn(list: List<BookmarkRow>, b: BookmarkRow, index: Int): List<BookmarkRow> {
    val key = normalizeBookmarkUrl(b.url)
    if (bookmarkIndexOf(list).containsKey(key) || list.any { it.id == b.id } || list.size >= BOOKMARK_CAP) return list
    val next = list.toMutableList()
    next.add(maxOf(0, minOf(next.size, index)), b)
    return next
}

/**
 * Bookmarks whose title, host or address contains the query (case-insensitive, trimmed), in
 * stored order. [limit] caps how many are returned. Port of filterBookmarks.
 */
internal fun filterBookmarks(list: List<BookmarkRow>, query: String, limit: Int = Int.MAX_VALUE): List<BookmarkRow> {
    val q = query.trim().lowercase()
    if (q.isEmpty()) return if (limit < list.size) list.take(maxOf(0, limit)) else list.toList()
    val out = ArrayList<BookmarkRow>()
    for (b in list) {
        if (out.size >= limit) break
        if (b.title.lowercase().contains(q) || b.host.contains(q) || b.url.lowercase().contains(q)) out += b
    }
    return out
}

/** Port of isBookmarkedIn. */
internal fun isBookmarkedIn(list: List<BookmarkRow>, url: String): Boolean {
    val key = normalizeBookmarkUrl(url)
    return key.isNotEmpty() && bookmarkIndexOf(list).containsKey(key)
}

/** Port of findBookmark. */
internal fun findBookmark(list: List<BookmarkRow>, url: String): BookmarkRow? {
    val key = normalizeBookmarkUrl(url)
    return if (key.isEmpty()) null else bookmarkIndexOf(list)[key]
}
