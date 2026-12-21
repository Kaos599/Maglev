package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The bookmark file reader and writer: the same vectors as scripts/test-bookmarks.js run
 * against utils/browser/bookmarkFile.ts, so the Kotlin port keeps the TypeScript answers.
 */
class BookmarkFileTest {
    private val now = 1_797_000_000_000L // 2026-12-10, as the TS test's Date.UTC(2026, 11, 10)

    private fun links(html: String): ParsedBookmarkFile.Links? =
        (parseBookmarkFile(html, now) as? ParsedBookmarkFile.Links)

    @Test
    fun chromeFoldersAreFlattenedAndJunkSkipped() {
        val icon = "A".repeat(20000)
        val chrome = """<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file. -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1600000000" LAST_MODIFIED="1600000001" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.com/a?x=1&amp;y=2" ADD_DATE="1600000100" ICON="data:image/png;base64,$icon">Tom &amp; Jerry &lt;3 &#39;quoted&#39; &quot;x&quot;</A>
        <DT><A HREF="javascript:alert(1)" ADD_DATE="1">bookmarklet</A>
        <DT><A HREF="chrome://settings">settings</A>
        <DT><A HREF="">empty</A>
    </DL><p>
    <DT><A HREF="https://news.example.org/">News</A>
</DL><p>"""
        val c = links(chrome)!!
        assertEquals(listOf("https://example.com/a?x=1&y=2", "https://news.example.org/"), c.links.map { it.url })
        assertEquals(3, c.skipped)
        assertEquals("Tom & Jerry <3 'quoted' \"x\"", c.links[0].title)
        assertEquals(1600000100000L, c.links[0].addedAt)
        assertNull(c.links[1].addedAt)
    }

    @Test
    fun firefoxReadsSingleAndUnquotedValues() {
        val firefox = """<!DOCTYPE NETSCAPE-Bookmark-file-1>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks Menu</H1>
<DL><p>
    <DT><H3 ADD_DATE="1500000000" LAST_MODIFIED="1500000000">Mozilla Firefox</H3>
    <DL><p>
        <DT><A HREF='https://www.mozilla.org/en-US/firefox/' ADD_DATE=1500000000 LAST_MODIFIED=1500000000 ICON_URI="fake-favicon-uri:https://www.mozilla.org/">Get Help</A>
        <DT><A HREF=https://x.com/unquoted>Unquoted</A>
        <DD>a description line
        <DT><a href="place:parent=1">place</a>
    </DL><p>
</DL>"""
        val f = links(firefox)!!
        assertEquals(2, f.links.size)
        assertEquals("https://x.com/unquoted", f.links[1].url)
        assertEquals(1, f.skipped)
        assertEquals(1500000000000L, f.links[0].addedAt)
    }

    @Test
    fun safariOneLineLayoutSkipsLocalFiles() {
        val safari = """<!DOCTYPE NETSCAPE-Bookmark-file-1>
<HTML><META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8"><Title>Bookmarks</Title><H1>Bookmarks</H1><DL><p>
<DT><H3 FOLDED ADD_DATE="1700000000">Favorites</H3><DL><p>
<DT><A HREF="https://www.apple.com/">Apple</A>
<DT><A HREF="file:///Users/me/a.html">local</A>
</DL><p></DL><p></HTML>"""
        val s = links(safari)!!
        assertEquals(1, s.links.size)
        assertEquals("Apple", s.links[0].title)
        assertEquals(1, s.skipped)
    }

    @Test
    fun unicodeUrlsAndTitlesAreKept() {
        val uni = links(
            "<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF=\"https://例え.jp/日本語?q=ü\">日本語のページ</A><DT><A HREF=\"https://ar.example/\">صفحة</A><DT><A HREF=\"https://e.com/\">&#x1F680; &#128640; &bogus; &#0;</A></DL>",
        )!!
        assertEquals("日本語のページ", uni.links[0].title)
        assertEquals("صفحة", uni.links[1].title)
        assertEquals("🚀 🚀", uni.links[2].title)
    }

    @Test
    fun addDateSecondsMillisecondsAndMicrosecondsAgree() {
        assertEquals(1600000000000L, parseAddDate("1600000000", now))
        assertEquals(1600000000000L, parseAddDate("1600000000000", now))
        assertEquals(1600000000000L, parseAddDate("1600000000000000", now))
        assertNull(parseAddDate("0", now))
        assertNull(parseAddDate("-5", now))
        assertNull(parseAddDate("abc", now))
        assertNull(parseAddDate("99999999999999999999", now))
        assertNull(parseAddDate("4102444800", now))
        assertNull(parseAddDate(null, now))
    }

    @Test
    fun aFileThatIsNotBookmarks() {
        assertEquals(ParsedBookmarkFile.NotBookmarks, parseBookmarkFile("{\"a\":1}", now))
        assertEquals(ParsedBookmarkFile.NotBookmarks, parseBookmarkFile("", now))
        assertEquals(
            ParsedBookmarkFile.NotBookmarks,
            parseBookmarkFile("<html><body><a href=\"https://a.com\">x</a></body></html>", now),
        )
    }

    @Test
    fun aRealFileWithNothingUsableHasNoLinks() {
        assertEquals(0, links("<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p></DL>")!!.links.size)
        assertEquals(0, links("<!DOCTYPE NETSCAPE-Bookmark-file-1><DT><A HREF=\"data:text/html,x\">d</A>")!!.links.size)
    }

    @Test
    fun bomAndATagWithNoEndAreSurvived() {
        val html = "\uFEFF<!DOCTYPE NETSCAPE-Bookmark-file-1><DT><A HREF=\"https://ok.com/\">ok</A><DT><A HREF=\"https://broken.com/ "
        assertEquals(1, links(html)!!.links.size)
    }

    @Test
    fun aLinkWithNoTitleIsMergedAsItsHost() {
        val r = links("<!DOCTYPE NETSCAPE-Bookmark-file-1><DT><A HREF=\"https://h.com/p\"></A>")!!
        val m = mergeImported(emptyList(), r.links, 5) { "x" }
        assertEquals("h.com", m.list[0].title)
    }

    @Test
    fun aHugeFileStopsAtTheLinkLimit() {
        val huge = StringBuilder("<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>")
        for (i in 0 until FILE_LINK_LIMIT + 10) huge.append("<DT><A HREF=\"https://h$i.com/p\" ADD_DATE=\"1600000000\">T$i</A>\n")
        val h = links(huge.toString())!!
        assertEquals(FILE_LINK_LIMIT, h.links.size)
        assertTrue(h.truncated)
    }

    @Test
    fun unterminatedTagsAreNotQuadratic() {
        val junk = "<!DOCTYPE NETSCAPE-Bookmark-file-1>" + "<a href=\"".repeat(20000) + "<a  ".repeat(20000) + "<a x=\"".repeat(20000)
        val started = System.currentTimeMillis()
        assertTrue(links(junk) != null)
        assertTrue("took ${System.currentTimeMillis() - started} ms", System.currentTimeMillis() - started < 3000)
    }

    @Test
    fun readingListFolderIsSkipped() {
        val html = """<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
<DT><H3 ID="com.apple.ReadingList">Reading List</H3><DL><p>
<DT><A HREF="https://saved.example/">saved page</A>
</DL><p>
<DT><A HREF="https://kept.example/">kept</A>
</DL><p>"""
        assertEquals(listOf("https://kept.example/"), links(html)!!.links.map { it.url })
    }
}
