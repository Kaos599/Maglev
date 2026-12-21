package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The bookmark list edits: the same vectors scripts/test-bookmarks.js runs against
 * utils/browser/bookmarks.ts (the [logic] block), so the Kotlin port keeps the TypeScript
 * answers.
 */
class BookmarksListTest {
    private fun bm(id: String, url: String, title: String = "") = BookmarkRow(id, url, title.ifEmpty { bookmarkHostFrom(url) }, bookmarkHostFrom(url), 0)

    private val three =
        listOf(
            bm("a", "https://a.com/", "Alpha"),
            bm("b", "https://b.com/p", "Beta"),
            bm("c", "https://c.com/", "Gamma"),
        )

    @Test
    fun addValidatesAndDedupes() {
        var l = emptyList<BookmarkRow>()
        val a = addTo(l, "https://a.com/", "Alpha", 1, "a")
        assertEquals(AddReason.Added, a.reason)
        assertEquals(1, a.list.size)
        assertEquals("a.com", a.added?.host)
        l = a.list
        assertEquals(AddReason.Exists, addTo(l, "https://A.com", "x", 2, "z").reason)
        assertEquals(AddReason.Invalid, addTo(l, "about:blank", "x", 2, "z").reason)
        assertEquals("b.com", addTo(l, "https://b.com/p", "  ", 2, "b").added?.title)
        l = addTo(l, "https://b.com/p", "Beta", 2, "b").list
        l = addTo(l, "https://c.com/", "Gamma", 3, "c").list
        assertTrue(isBookmarkedIn(l, "https://b.com/p#x"))
        assertFalse(isBookmarkedIn(l, "https://b.com/q"))
        assertEquals("b", findBookmark(l, "https://B.com/p")?.id)
        assertNull(findBookmark(l, "https://nope.com"))
    }

    @Test
    fun capIsFiveThousand() {
        assertEquals(5000, BOOKMARK_CAP)
        val big = mergeImported(emptyList(), (0 until BOOKMARK_CAP).map { FileLink("https://s$it.com/", "t", null) }, 1) { "i" }.list
        assertEquals(BOOKMARK_CAP, big.size)
        assertEquals(AddReason.Full, addTo(big, "https://over.com/", "t", 1, "o").reason)
    }

    @Test
    fun renameFallsBackToTheHost() {
        assertEquals("New", renameIn(three, "a", "New")[0].title)
        assertEquals("a.com", renameIn(three, "a", " ")[0].title)
        assertEquals(listOf("a", "b", "c"), renameIn(three, "nope", "x").map { it.id })
    }

    @Test
    fun moveClampsAndKeepsUnknownIds() {
        assertEquals("c,a,b", moveIn(three, "c", 0).map { it.id }.joinToString(","))
        assertEquals("b,c,a", moveIn(three, "a", 99).map { it.id }.joinToString(","))
        assertEquals("a,b,c", moveIn(three, "nope", 0).map { it.id }.joinToString(","))
        assertEquals("b,a,c", moveIn(three, "b", -3).map { it.id }.joinToString(","))
    }

    @Test
    fun removeAndRestoreInPlace() {
        val without = removeFrom(three, "b")
        assertEquals("a,c", without.map { it.id }.joinToString(","))
        assertEquals("a,b,c", restoreIn(without, three[1], 1).map { it.id }.joinToString(","))
        // A page saved again meanwhile is not restored twice.
        val again = addTo(without, "https://b.com/p", "again", 9, "b2").list
        assertEquals(3, restoreIn(again, three[1], 1).size)
        // An id already in the list is skipped too.
        assertEquals(3, restoreIn(three, three[1], 0).size)
    }

    @Test
    fun filterMatchesTitleHostAndAddress() {
        assertEquals("a,b,c", filterBookmarks(three, "").map { it.id }.joinToString(","))
        assertEquals("a,b,c", filterBookmarks(three, "   ").map { it.id }.joinToString(","))
        assertEquals("b", filterBookmarks(three, "BET").map { it.id }.joinToString(","))
        assertEquals("b", filterBookmarks(three, "  b.com ").map { it.id }.joinToString(","))
        assertEquals("c", filterBookmarks(three, "c.com").map { it.id }.joinToString(","))
        assertEquals("", filterBookmarks(three, "zzz").map { it.id }.joinToString(","))
        val hosts = listOf(bm("2", "https://www.blender.org/download"), bm("3", "https://wiki.archlinux.org/title/Installation_guide"))
        assertEquals("2,3", filterBookmarks(hosts, ".org").map { it.id }.joinToString(","))
        assertEquals("3", filterBookmarks(hosts, "installation").map { it.id }.joinToString(","))
        assertEquals(2, filterBookmarks(three, "", 2).size)
        assertEquals(0, filterBookmarks(three, "", 0).size)
    }

    @Test
    fun lookupsOnAFullListUseOneTable() {
        val big = mergeImported(emptyList(), (0 until BOOKMARK_CAP).map { FileLink("https://s$it.com/", "t", null) }, 1) { "i" }.list
        val t0 = System.currentTimeMillis()
        for (i in 0 until 20_000) isBookmarkedIn(big, "https://s${i % 7000}.com/x")
        val ms = System.currentTimeMillis() - t0
        assertTrue("20,000 lookups took $ms ms", ms < 1500)
    }
}
