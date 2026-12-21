package com.maglev.engine.browser

import com.maglev.engine.util.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

/**
 * The bookmark payload rules: the same vectors as scripts/test-bookmarks.js run against
 * utils/browser/bookmarks.ts and bookmarkFile.ts.
 */
class BookmarksTest {
    private fun bm(id: String, url: String, title: String = "") = BookmarkRow(id, url, title.ifEmpty { bookmarkHostFrom(url) }, bookmarkHostFrom(url), 0)

    private fun mk(): () -> String {
        var n = 0
        return { "n${n++}" }
    }

    private fun lk(url: String, t: String = "t", addedAt: Long? = null) = FileLink(url, t, addedAt)

    @Test
    fun normalizeKeepsOneKeyPerPage() {
        assertEquals("https://a.com/x?q=1", normalizeBookmarkUrl("HTTPS://A.com/x?q=1#frag"))
        assertEquals("https://a.com", normalizeBookmarkUrl("https://a.com/"))
        assertEquals("", normalizeBookmarkUrl("file:///a.html"))
        assertEquals("", normalizeBookmarkUrl(""))
    }

    @Test
    fun parseKeepsWellFormedRowsAndDedupes() {
        val raw = """[{"id":"a","url":"https://a.com/","title":"A","host":"a.com","addedAt":1},
                      {"id":"b","url":"https://A.com","title":"dup"},
                      {"id":"","url":"https://c.com/"},
                      {"id":"d","url":"javascript:x"},
                      {"id":"e","url":"https://e.com/","title":"  spaced   title  ","addedAt":"x"}]"""
        val list = parseBookmarksJson(raw)
        assertEquals(listOf("a", "e"), list.map { it.id })
        assertEquals("spaced title", list[1].title)
        assertEquals(0L, list[1].addedAt)
        assertEquals(emptyList<BookmarkRow>(), parseBookmarksJson("{not json"))
        assertEquals(emptyList<BookmarkRow>(), parseBookmarksJson(null))
    }

    @Test
    fun storedJsonHasTheTypeScriptFieldNames() {
        val text = bookmarksJson(listOf(BookmarkRow("a", "https://a.com/", "A", "a.com", 5)))
        val row = Json.parseArray(text)[0] as Map<*, *>
        assertEquals(setOf("id", "url", "title", "host", "addedAt"), row.keys)
    }

    @Test
    fun mergeAppendsAfterExistingAndCounts() {
        val ex = listOf(bm("a", "https://a.com/"), bm("b", "https://b.com/p"))
        val mi = mergeImported(ex, listOf(lk("https://B.com/p#x"), lk("https://c.com/", "C", 1600000000000), lk("https://c.com/"), lk("https://d.com/")), 77, mk())
        assertEquals(2, mi.added)
        assertEquals(2, mi.duplicates)
        assertEquals(0, mi.overCap)
        assertEquals(listOf("https://a.com/", "https://b.com/p", "https://c.com/", "https://d.com/"), mi.list.map { it.url })
        assertEquals(1600000000000L, mi.list[2].addedAt)
        assertEquals(77L, mi.list[3].addedAt)
        assertEquals("c.com", mi.list[2].host)
        assertEquals(4, mi.list.map { it.id }.toSet().size)
        assertEquals(2, ex.size)
    }

    @Test
    fun mergeStopsAtTheCapAndCountsTheRest() {
        val room = (0 until BOOKMARK_CAP - 2).map { bm("r$it", "https://r$it.com/") }
        val mc = mergeImported(room, listOf(lk("https://n1.com/"), lk("https://n2.com/"), lk("https://n3.com/"), lk("https://r1.com/")), 1, mk())
        assertEquals(2, mc.added)
        assertEquals(1, mc.overCap)
        assertEquals(1, mc.duplicates)
        assertEquals(BOOKMARK_CAP, mc.list.size)
        assertEquals(1, mergeImported(mc.list, listOf(lk("https://z.com/")), 1, mk()).overCap)
    }

    @Test
    fun mergeDedupesInsideTheIncomingList() {
        assertEquals(1, mergeImported(emptyList(), listOf(lk("https://z.com"), lk("https://Z.com/")), 1, mk()).list.size)
    }

    @Test
    fun exportRoundTrips() {
        val out =
            listOf(
                BookmarkRow("1", "https://a.com/p?x=1&y=<2>\"q\"", "Tom & \"Jerry\" <3 'x'", "a.com", 1600000100000),
                BookmarkRow("2", "https://日本.jp/ü", "日本語 🚀", "日本.jp", 0),
                BookmarkRow("3", "http://b.com", "b.com", "b.com", 1700000000500),
            )
        val html = bookmarksToHtml(out)
        assertTrue(html.startsWith("<!DOCTYPE NETSCAPE-Bookmark-file-1>"))
        assertTrue(html.contains("charset=UTF-8"))
        assertTrue(html.contains("<TITLE>Bookmarks</TITLE>"))
        assertTrue(html.contains("<H1>Bookmarks</H1>"))
        assertTrue(html.contains("ADD_DATE=\"1600000100\""))
        assertTrue(!html.contains("ADD_DATE=\"0\""))
        assertTrue(!Regex("<2>|\"q\"").containsMatchIn(html.lines().first { it.contains("a.com") }))
        val back = parseBookmarkFile(html) as ParsedBookmarkFile.Links
        assertEquals(out.map { it.url }.joinToString("|"), back.links.map { it.url }.joinToString("|"))
        assertEquals(out.map { it.title }.joinToString("|"), back.links.map { it.title }.joinToString("|"))
        assertEquals(1600000100000L, back.links[0].addedAt)
        assertNull(back.links[1].addedAt)
        assertEquals(1700000000000L, back.links[2].addedAt)
        assertEquals(0, (parseBookmarkFile(bookmarksToHtml(emptyList())) as ParsedBookmarkFile.Links).links.size)
    }

    @Test
    fun fileNameIsTheLocalDate() {
        val c = Calendar.getInstance()
        c.set(2026, Calendar.DECEMBER, 9, 23, 59, 0)
        c.set(Calendar.MILLISECOND, 0)
        assertEquals("maglev-bookmarks-2026-12-09.html", bookmarksFileName(c.timeInMillis))
    }
}
