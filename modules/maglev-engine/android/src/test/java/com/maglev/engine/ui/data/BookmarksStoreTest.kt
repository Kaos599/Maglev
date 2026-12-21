package com.maglev.engine.ui.data

import com.maglev.engine.browser.AddReason
import com.maglev.engine.browser.BOOKMARKS_KEY
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.browser.FileLink
import com.maglev.engine.browser.parseBookmarksJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The bookmark store over an in-memory kv: one payload, one key, and every edit written back,
 * the same rules scripts/test-bookmarks.js runs against utils/browser/bookmarks.ts.
 */
class BookmarksStoreTest {
    private val saved = HashMap<String, String>()

    private val kv =
        object : BookmarksKv {
            override fun read(key: String): String? = saved[key]

            override fun write(key: String, value: String) {
                saved[key] = value
            }
        }

    private fun store(): BookmarksStore = BookmarksStore(kv).also { it.reload() }

    private fun rows() = parseBookmarksJson(saved[BOOKMARKS_KEY])

    @Test
    fun aCorruptPayloadStartsEmpty() {
        saved[BOOKMARKS_KEY] = "{garbage"
        assertEquals(emptyList<BookmarkRow>(), store().bookmarks.value)
    }

    @Test
    fun addWritesTheOnePayload() {
        val s = store()
        assertEquals(AddReason.Added, s.add("https://one.com/", "One", 10).reason)
        s.add("https://two.com/", "Two", 11)
        assertEquals(2, rows().size)
        assertEquals(AddReason.Exists, s.add("https://ONE.com", "x", 12).reason)
        assertEquals(AddReason.Invalid, s.add("about:blank", "x", 12).reason)
        assertEquals(2, rows().size)
    }

    @Test
    fun aNewStoreReadsTheSameListBack() {
        val s = store()
        s.add("https://one.com/", "One", 10)
        val other = store()
        assertEquals(1, other.bookmarks.value.size)
        assertEquals("one.com", other.bookmarks.value[0].host)
    }

    @Test
    fun removeReturnsThePlaceAndRestoreUsesIt() {
        val s = store()
        s.add("https://a.com/", "A", 1)
        s.add("https://b.com/", "B", 2)
        s.add("https://c.com/", "C", 3)
        val removed = s.remove(s.bookmarks.value[1].id)!!
        assertEquals(1, removed.index)
        assertEquals(listOf("A", "C"), s.bookmarks.value.map { it.title })
        assertNull(s.remove("nope"))
        assertTrue(s.restore(removed.bookmark, removed.index))
        assertEquals(listOf("A", "B", "C"), s.bookmarks.value.map { it.title })
        assertTrue(saved[BOOKMARKS_KEY]!!.contains("\"B\""))
    }

    @Test
    fun restoreRefusesAPageSavedAgain() {
        val s = store()
        s.add("https://a.com/", "A", 1)
        val gone = s.remove(s.bookmarks.value[0].id)!!
        s.add("https://a.com/", "Again", 2)
        assertFalse(s.restore(gone.bookmark, 0))
        assertEquals(1, s.bookmarks.value.size)
    }

    @Test
    fun renameAndMoveWriteBack() {
        val s = store()
        s.add("https://a.com/", "A", 1)
        s.add("https://b.com/", "B", 2)
        s.rename(s.bookmarks.value[0].id, "Uno")
        s.move(s.bookmarks.value[0].id, 1)
        assertEquals(listOf("B", "Uno"), rows().map { it.title })
    }

    @Test
    fun importAppendsAndUndoRemovesOnlyThat() {
        val s = store()
        s.add("https://a.com/", "A", 1)
        val r = s.importLinks(listOf(FileLink("https://b.com/", "B", null), FileLink("https://a.com/", "dup", null)), 5)
        assertEquals(1, r.merge.added)
        assertEquals(1, r.merge.duplicates)
        assertEquals(listOf("b.com"), r.addedIds.map { s.bookmarks.value.first { row -> row.id == it }.host })
        // A later rename is kept when the import is undone.
        s.rename(r.addedIds[0], "Renamed")
        assertEquals(1, s.undoImport(r.addedIds))
        assertEquals(listOf("A"), s.bookmarks.value.map { it.title })
        assertEquals(0, s.undoImport(r.addedIds))
    }

    @Test
    fun exportIsTheNetscapeFileOfTheList() {
        val s = store()
        s.add("https://a.com/p", "A & B", 1600000100000)
        val html = s.html()
        assertTrue(html.startsWith("<!DOCTYPE NETSCAPE-Bookmark-file-1>"))
        assertTrue(html.contains("HREF=\"https://a.com/p\""))
        assertTrue(html.contains("A &amp; B"))
        assertTrue(html.contains("ADD_DATE=\"1600000100\""))
    }
}
