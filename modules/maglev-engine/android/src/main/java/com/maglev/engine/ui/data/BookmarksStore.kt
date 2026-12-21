package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.browser.AddResult
import com.maglev.engine.browser.BOOKMARKS_KEY
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.browser.FileLink
import com.maglev.engine.browser.ImportMerge
import com.maglev.engine.browser.addTo
import com.maglev.engine.browser.bookmarksJson
import com.maglev.engine.browser.bookmarksToHtml
import com.maglev.engine.browser.mergeImported
import com.maglev.engine.browser.moveIn
import com.maglev.engine.browser.parseBookmarksJson
import com.maglev.engine.browser.removeFrom
import com.maglev.engine.browser.renameIn
import com.maglev.engine.browser.restoreIn
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** A removed bookmark and where it was, for Undo. */
internal data class RemovedBookmark(val bookmark: BookmarkRow, val index: Int)

/** What one import did: the merge counts and the ids of the rows it added, for Undo. */
internal data class ImportOutcome(val merge: ImportMerge, val addedIds: List<String>)

/**
 * The bookmark list a screen collects, through the same key the React Native store writes
 * (`maglev.browser.bookmarks.v1`): [parseBookmarksJson] and [bookmarksJson] are the one schema
 * (com.maglev.engine.browser), so this store never invents a second one.
 *
 * [reload] is what sees a change made by the React Native screens still running (the module
 * reloads on every return to the foreground). While both stores live, one writer per field is
 * the rule.
 */
internal class BookmarksStore(private val kv: BookmarksKv) {
    private val _bookmarks = MutableStateFlow<List<BookmarkRow>>(emptyList())
    val bookmarks: StateFlow<List<BookmarkRow>> = _bookmarks.asStateFlow()
    private var idCounter = 0

    /** Re-reads the saved list. Never throws: an unreadable payload reads as empty. */
    fun reload() {
        _bookmarks.value = parseBookmarksJson(read())
    }

    /** Same id shape as utils/browser/bookmarks.ts newId: the time in base 36 and a counter. */
    private fun newId(now: Long): String = "bm-${now.toString(36)}-${(idCounter++).toString(36)}"

    /** Adds a page at the end; a duplicate, a non-web address or a full list is refused by [addTo]. */
    fun add(url: String, title: String, now: Long = System.currentTimeMillis()): AddResult {
        val result = addTo(_bookmarks.value, url, title, now, newId(now))
        if (result.added != null) persist(result.list)
        return result
    }

    /** Removes one and returns it with its position, for Undo. Null when the id is unknown. */
    fun remove(id: String): RemovedBookmark? {
        val list = _bookmarks.value
        val index = list.indexOfFirst { it.id == id }
        if (index < 0) return null
        persist(removeFrom(list, id))
        return RemovedBookmark(list[index], index)
    }

    /** Puts a removed bookmark back in place; false when it was saved again meanwhile or the list is full. */
    fun restore(bookmark: BookmarkRow, index: Int): Boolean {
        val before = _bookmarks.value
        val next = restoreIn(before, bookmark, index)
        if (next.size == before.size) return false
        persist(next)
        return true
    }

    fun rename(id: String, title: String) {
        val next = renameIn(_bookmarks.value, id, title)
        if (next != _bookmarks.value) persist(next)
    }

    fun move(id: String, toIndex: Int) {
        val next = moveIn(_bookmarks.value, id, toIndex)
        if (next != _bookmarks.value) persist(next)
    }

    /** Appends a file's links after the saved ones, one write and one refresh, however many. */
    fun importLinks(links: List<FileLink>, now: Long = System.currentTimeMillis()): ImportOutcome {
        val before = _bookmarks.value
        val merge = mergeImported(before, links, now) { newId(now) }
        if (merge.added == 0) return ImportOutcome(merge, emptyList())
        persist(merge.list)
        return ImportOutcome(merge, merge.list.drop(before.size).map { it.id })
    }

    /** Removes just the rows an import added, keeping later adds, renames and removes. Returns how many were still there. */
    fun undoImport(addedIds: List<String>): Int {
        if (addedIds.isEmpty()) return 0
        val ids = addedIds.toSet()
        val now = _bookmarks.value
        val next = now.filter { it.id !in ids }
        if (next.size == now.size) return 0
        persist(next)
        return now.size - next.size
    }

    /** The whole saved list as Netscape bookmark HTML, for Export. */
    fun html(): String = bookmarksToHtml(_bookmarks.value)

    private fun read(): String? =
        try {
            kv.read(BOOKMARKS_KEY)
        } catch (_: Exception) {
            null
        }

    private fun persist(list: List<BookmarkRow>) {
        _bookmarks.value = list
        try {
            kv.write(BOOKMARKS_KEY, bookmarksJson(list))
        } catch (_: Exception) {
            // Kept in memory only, as the React Native store does.
        }
    }

    companion object {
        fun open(context: Context): BookmarksStore = BookmarksStore(PersistedBookmarksKv(context)).also { it.reload() }
    }
}

/** The key-value surface this store needs: the app's SQLite kv store, or memory in a test. */
internal interface BookmarksKv {
    fun read(key: String): String?
    fun write(key: String, value: String)
}

private class PersistedBookmarksKv(context: Context) : BookmarksKv {
    private val app: Context = context.applicationContext

    override fun read(key: String): String? = KvStore.get(app, key)

    override fun write(key: String, value: String) {
        KvStore.set(app, key, value)
    }
}
