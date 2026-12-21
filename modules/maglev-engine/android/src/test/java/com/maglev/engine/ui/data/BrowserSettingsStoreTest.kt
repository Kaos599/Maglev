package com.maglev.engine.ui.data

import com.maglev.engine.browser.BOOKMARKS_KEY
import com.maglev.engine.browser.FileLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The one bookmark writer the Compose Browser settings page uses: the same kv payload the
 * React Native store keeps, one write per import, and an Undo that removes only its own rows.
 */
class BrowserSettingsStoreTest {
    private class MemoryKv(initial: Map<String, String> = emptyMap()) : BrowserKv {
        val values = LinkedHashMap(initial)
        var writes = 0

        override fun read(key: String): String? = values[key]

        override fun write(key: String, value: String) {
            values[key] = value
            writes++
        }
    }

    private fun store(kv: BrowserKv) = BrowserSettingsStore(kv).also { it.reload() }

    @Test
    fun `reload reads the same two keys as the hooks`() {
        val kv =
            MemoryKv(
                mapOf(
                    BROWSER_PREFS_KEY to """{"adBlock":false,"popupPolicy":"allow"}""",
                    BOOKMARKS_KEY to """[{"id":"a","url":"https://a.com/","title":"A","host":"a.com","addedAt":1}]""",
                ),
            )
        val s = store(kv)
        assertEquals(false, s.data.value.prefs.adBlock)
        assertEquals("allow", s.data.value.prefs.popupPolicy)
        assertEquals(listOf("a"), s.data.value.bookmarks.map { it.id })
    }

    @Test
    fun `an import appends, writes once, and a duplicate import stays quiet`() {
        val kv = MemoryKv(mapOf(BOOKMARKS_KEY to """[{"id":"a","url":"https://a.com/","title":"A","host":"a.com","addedAt":1}]"""))
        val s = store(kv)
        val first = s.importBookmarks(listOf(FileLink("https://b.com/", "B", null), FileLink("https://a.com", "dup", null)), now = 1000)
        assertEquals(1, first.merge.added)
        assertEquals(1, first.merge.duplicates)
        assertEquals(1, first.addedIds.size)
        assertEquals(2, s.data.value.bookmarks.size)
        assertEquals(1, kv.writes)
        assertTrue(kv.values.getValue(BOOKMARKS_KEY).contains("https://b.com/"))

        val again = s.importBookmarks(listOf(FileLink("https://b.com/", "B", null)), now = 2000)
        assertEquals(0, again.merge.added)
        assertEquals(emptyList<String>(), again.addedIds)
        assertEquals(1, kv.writes)
    }

    @Test
    fun `undo removes only the rows the import added`() {
        val s = store(MemoryKv())
        val kept = s.importBookmarks(listOf(FileLink("https://a.com/", "A", null)), now = 1)
        val imported = s.importBookmarks(listOf(FileLink("https://b.com/", "B", null), FileLink("https://c.com/", "C", null)), now = 2)
        assertEquals(2, imported.addedIds.size)
        assertEquals(2, s.undoImport(imported.addedIds))
        assertEquals(listOf("https://a.com/"), s.data.value.bookmarks.map { it.url })
        // The kept row is not touched, and a second Undo says nothing was left.
        assertEquals(1, s.data.value.bookmarks.size)
        assertEquals(0, s.undoImport(imported.addedIds))
        assertEquals(1, s.data.value.bookmarks.size)
        assertEquals(1, kept.addedIds.size)
    }

    @Test
    fun `a failed write keeps the change in memory, as the RN store does`() {
        val s =
            store(
                object : BrowserKv {
                    override fun read(key: String): String? = null
                    override fun write(key: String, value: String) = throw IllegalStateException("disk full")
                },
            )
        val r = s.importBookmarks(listOf(FileLink("https://a.com/", "A", null)), now = 1)
        assertEquals(1, r.addedIds.size)
        assertEquals(1, s.data.value.bookmarks.size)
    }

    @Test
    fun `an unreadable store reads as missing, not a crash`() {
        val s =
            BrowserSettingsStore(
                object : BrowserKv {
                    override fun read(key: String): String? = throw IllegalStateException("broken")

                    override fun write(key: String, value: String) {}
                },
            ).also { it.reload() }
        assertEquals(BrowserPrefsData(), s.data.value.prefs)
        assertEquals(0, s.data.value.bookmarks.size)
    }

    @Test
    fun `the exported html is the saved list`() {
        val s = store(MemoryKv())
        s.importBookmarks(listOf(FileLink("https://a.com/", "A & B", null)), now = 1)
        val html = s.bookmarksHtml()
        assertTrue(html.startsWith("<!DOCTYPE NETSCAPE-Bookmark-file-1>"))
        assertTrue(html.contains("A &amp; B"))
    }
}
