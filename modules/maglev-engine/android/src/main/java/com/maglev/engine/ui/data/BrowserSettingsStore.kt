package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.browser.BOOKMARKS_KEY
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.browser.FileLink
import com.maglev.engine.browser.ImportMerge
import com.maglev.engine.browser.bookmarksJson
import com.maglev.engine.browser.bookmarksToHtml
import com.maglev.engine.browser.mergeImported
import com.maglev.engine.browser.parseBookmarksJson
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** What the Settings › Browser hub reads: its prefs summaries and the bookmark list behind its two file rows. */
internal data class BrowserSettingsData(
    val prefs: BrowserPrefsData = BrowserPrefsData(),
    val bookmarks: List<BookmarkRow> = emptyList(),
)

/** What one import did, for the notice and its Undo. */
internal data class ImportOutcome(
    val merge: ImportMerge,
    /** The ids of the rows this import added, in list order; empty when nothing was added. */
    val addedIds: List<String>,
)

/** The key-value surface this store needs. The app uses the same SQLite kv store the React Native hooks write. */
internal interface BrowserKv {
    fun read(key: String): String?
    fun write(key: String, value: String)
}

private class PersistedBrowserKv(context: Context) : BrowserKv {
    private val app: Context = context.applicationContext

    override fun read(key: String): String? = KvStore.get(app, key)

    override fun write(key: String, value: String) {
        KvStore.set(app, key, value)
    }
}

/**
 * The browser settings a Compose screen collects: the same `maglev.browser.prefs.v1` payload
 * utils/prefs/browser.ts reads, and the same `maglev.browser.bookmarks.v1` list
 * utils/browser/bookmarks.ts keeps. No second schema: [browserPrefsOf] and the bookmark
 * functions in com.maglev.engine.browser are ports of those TypeScript rules.
 *
 * [reload] is what sees a change made by the React Native screens still running (the module
 * reloads on every return to the foreground). While both stores live, one writer per field is
 * the rule: this store writes bookmarks for Import and Undo, the same way the RN store does.
 */
internal class BrowserSettingsStore(private val kv: BrowserKv) {
    private val _data = MutableStateFlow(BrowserSettingsData())
    val data: StateFlow<BrowserSettingsData> = _data.asStateFlow()
    private var idCounter = 0

    /** Re-reads both payloads. Never throws: an unreadable payload keeps its defaults. */
    fun reload() {
        _data.value =
            BrowserSettingsData(
                prefs = browserPrefsOf(read(BROWSER_PREFS_KEY)),
                bookmarks = parseBookmarksJson(read(BOOKMARKS_KEY)),
            )
    }

    /** kv read as the hooks do it: a store that fails reads as missing, never as a crash. */
    private fun read(key: String): String? =
        try {
            kv.read(key)
        } catch (_: Exception) {
            null
        }

    /**
     * Appends the file's links to the saved list, one write and one refresh, however many.
     * [ImportOutcome.addedIds] is empty when nothing was added (duplicates or the cap).
     */
    fun importBookmarks(links: List<FileLink>, now: Long = System.currentTimeMillis()): ImportOutcome {
        val before = _data.value.bookmarks
        val merge = mergeImported(before, links, now) { "bm-${now.toString(36)}-${(idCounter++).toString(36)}" }
        if (merge.added == 0) return ImportOutcome(merge, emptyList())
        val addedIds = merge.list.drop(before.size).map { it.id }
        persist(merge.list)
        return ImportOutcome(merge, addedIds)
    }

    /** Removes just the rows an import added, keeping later adds, renames and removes. Returns how many were still there. */
    fun undoImport(addedIds: List<String>): Int {
        if (addedIds.isEmpty()) return 0
        val ids = addedIds.toSet()
        val now = _data.value.bookmarks
        val next = now.filter { it.id !in ids }
        if (next.size == now.size) return 0
        persist(next)
        return now.size - next.size
    }

    /** The whole saved list as Netscape bookmark HTML, for Export. */
    fun bookmarksHtml(): String = bookmarksToHtml(_data.value.bookmarks)

    private fun persist(list: List<BookmarkRow>) {
        _data.value = _data.value.copy(bookmarks = list)
        try {
            kv.write(BOOKMARKS_KEY, bookmarksJson(list))
        } catch (_: Exception) {
            // Kept in memory only, as the React Native store does.
        }
    }

    companion object {
        fun open(context: Context): BrowserSettingsStore = BrowserSettingsStore(PersistedBrowserKv(context)).also { it.reload() }
    }
}
