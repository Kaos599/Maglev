package com.maglev.engine.ui.screens.browser.bookmarks

import com.maglev.engine.browser.AddReason
import com.maglev.engine.browser.BOOKMARK_CAP
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.browser.FILE_LINK_LIMIT
import com.maglev.engine.browser.ImportMerge
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.defaultTabPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Bookmarks screen's pure decisions: the same copy lines scripts/test-bookmarks.js checks
 * against constants/bookmarkCopy.ts, and the states, menus and page hand-off of
 * app/browser-bookmarks.tsx.
 */
class BookmarksLogicTest {
    private fun bm(id: String, title: String = id, url: String = "https://$id.com/") =
        BookmarkRow(id, url, title, "$id.com", 0)

    @Test
    fun digitsAreGroupedLikeTheTypeScript() {
        assertEquals("0", groupDigits(0))
        assertEquals("999", groupDigits(999))
        assertEquals("4,982", groupDigits(4982))
        assertEquals("5,000", groupDigits(BOOKMARK_CAP))
        assertEquals("1,234,567", groupDigits(1234567))
        assertEquals("0", groupDigits(-5))
    }

    @Test
    fun importLinesMatchTheTypeScript() {
        assertEquals("Added 312 bookmarks. 18 were already there.", BookmarksCopy.addedLine(312, 18, 0, 5000))
        assertEquals("Added 1 bookmark.", BookmarksCopy.addedLine(1, 0, 0, 5000))
        assertEquals("Added 2 bookmarks. 1 was already there.", BookmarksCopy.addedLine(2, 1, 0, 5000))
        assertEquals("All 18 bookmarks were already there.", BookmarksCopy.allThere(18))
        assertEquals("That bookmark was already there.", BookmarksCopy.allThere(1))
        assertEquals(
            "Added 4,982 bookmarks. The rest didn't fit: Maglev keeps up to 5,000.",
            BookmarksCopy.addedLine(4982, 0, 30, 5000),
        )
        assertEquals("Bookmarks are full. Maglev keeps up to 5,000.", BookmarksCopy.fullAt(5000))
        assertEquals("No bookmarks in this file.", BookmarksCopy.emptyFile)
        assertEquals(
            "This isn't a bookmarks file. Export bookmarks as HTML from your other browser.",
            BookmarksCopy.notBookmarks,
        )
        assertEquals("Saved 1 bookmark.", BookmarksCopy.saved(1))
        assertEquals("Saved 3 bookmarks.", BookmarksCopy.saved(3))
    }

    @Test
    fun listStatesAreEmptyNoResultsOrRows() {
        val all = listOf(bm("a"), bm("b"))
        assertEquals(BookmarksState.Empty, bookmarksState(emptyList(), emptyList()))
        assertEquals(BookmarksState.Empty, bookmarksState(emptyList(), listOf(bm("x"))))
        assertEquals(BookmarksState.NoResults, bookmarksState(all, emptyList()))
        assertEquals(BookmarksState.Rows(listOf(bm("b"))), bookmarksState(all, listOf(bm("b"))))
        assertFalse(showBookmarkSearch(emptyList()))
        assertTrue(showBookmarkSearch(all))
        assertFalse(showBookmarkExport(emptyList()))
        assertTrue(showBookmarkExport(all))
    }

    @Test
    fun moveToTopIsHiddenForTheFirst() {
        val all = listOf(bm("a"), bm("b"))
        assertFalse(showMoveToTop(all, null))
        assertFalse(showMoveToTop(all, all[0]))
        assertTrue(showMoveToTop(all, all[1]))
    }

    @Test
    fun rowAndSheetLabels() {
        assertEquals("Alpha, a.com", bookmarkRowLabel(bm("a", "Alpha")))
        assertEquals("Edit bookmark", bookmarkSheetTitle(bm("a")))
        assertEquals("Add bookmark", bookmarkSheetTitle(null))
        assertEquals("Saved", bookmarkSheetName(bm("a", "Saved"), "Page"))
        assertEquals("Page", bookmarkSheetName(null, "Page"))
        assertEquals("Options for Alpha", BookmarksCopy.moreLabel("Alpha"))
    }

    @Test
    fun removeOffersUndo() {
        val n = removeNotice(bm("a", "Alpha"), 2)
        assertEquals("Removed Alpha.", n.message)
        assertEquals("Undo", n.actionLabel)
        assertEquals(NoticeAction.UndoRemove(bm("a", "Alpha"), 2), n.action)
        assertEquals(UNDO_NOTICE_MS, n.durationMs)
    }

    @Test
    fun addNoticesCoverEveryReason() {
        assertEquals(BookmarksCopy.added, addNotice(AddReason.Added).message)
        assertEquals(BookmarksCopy.exists, addNotice(AddReason.Exists).message)
        assertEquals(BookmarksCopy.full, addNotice(AddReason.Full).message)
        assertEquals(BookmarksCopy.invalid, addNotice(AddReason.Invalid).message)
        assertEquals(SHORT_NOTICE_MS, addNotice(AddReason.Added).durationMs)
    }

    @Test
    fun readFailuresSayWhyAndOfferAnotherFile() {
        val expected =
            mapOf(
                BookmarkFileFailure.Empty to BookmarksCopy.emptyFile,
                BookmarkFileFailure.TooBig to BookmarksCopy.tooBig,
                BookmarkFileFailure.Unreadable to BookmarksCopy.unreadable,
                BookmarkFileFailure.ZipNoEntry to BookmarksCopy.zipNoEntry,
                BookmarkFileFailure.ZipUnreadable to BookmarksCopy.zipUnreadable,
            )
        for ((reason, message) in expected) {
            val n = bookmarkReadFailureNotice(reason)
            assertEquals(message, n.message)
            assertEquals("Pick another file", n.actionLabel)
            assertEquals(NoticeAction.RetryImport, n.action)
        }
    }

    @Test
    fun aParsedFileIsANoticeOrALinkList() {
        val good = "<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF=\"https://a.com/\">A</A></DL>"
        val merge = importStep(good, now = 5)
        assertTrue(merge is ImportStep.Merge)
        assertEquals(listOf("https://a.com/"), (merge as ImportStep.Merge).links.map { it.url })
        assertFalse(merge.truncated)

        val not = importStep("{\"a\":1}")
        assertEquals(BookmarksCopy.notBookmarks, (not as ImportStep.Notice).notice.message)
        assertEquals(NoticeAction.RetryImport, not.notice.action)

        val empty = importStep("<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p></DL>")
        assertEquals(BookmarksCopy.emptyFile, (empty as ImportStep.Notice).notice.message)
    }

    @Test
    fun mergeResultIsUndoOrWhyNothingWentIn() {
        val rows = listOf(bm("a"), bm("b"), bm("c"))
        val withAdds = importDoneNotice(ImportMerge(rows, 2, 1, 0), listOf("b", "c"), truncated = false)
        assertEquals("Added 2 bookmarks. 1 was already there.", withAdds.message)
        assertEquals(NoticeAction.UndoImport(listOf("b", "c")), withAdds.action)

        val nothing = importDoneNotice(ImportMerge(rows, 0, 3, 0), emptyList(), truncated = false)
        assertEquals("All 3 bookmarks were already there.", nothing.message)
        assertNull(nothing.action)

        val full = importDoneNotice(ImportMerge(rows, 0, 0, 2), emptyList(), truncated = false)
        assertEquals("Bookmarks are full. Maglev keeps up to 5,000.", full.message)

        val cut = importDoneNotice(ImportMerge(rows, 1, 0, 0), listOf("c"), truncated = true)
        assertEquals("Added 1 bookmark. Only the first ${groupDigits(FILE_LINK_LIMIT)} links in the file were read.", cut.message)
    }

    @Test
    fun undoOfAnImportSaysWhenNothingWasLeft() {
        assertEquals(BookmarksCopy.undoGone, undoImportNotice(0)?.message)
        assertNull(undoImportNotice(2))
    }

    @Test
    fun exportNotices() {
        assertNull(bookmarkWriteNotice(BookmarkFileWrite.Cancelled))
        assertEquals("Saved 4 bookmarks.", bookmarkWriteNotice(BookmarkFileWrite.Saved(4))?.message)
        for ((reason, message) in
            mapOf(
                BookmarkWriteFailure.Picker to BookmarksCopy.pickerFailed,
                BookmarkWriteFailure.Folder to BookmarksCopy.folderFailed,
                BookmarkWriteFailure.DownloadRoot to BookmarksCopy.downloadRoot,
            )) {
            val n = bookmarkWriteNotice(BookmarkFileWrite.Failed(reason))!!
            assertEquals(message, n.message)
            assertEquals("Pick folder again", n.actionLabel)
            assertEquals(NoticeAction.RetryExport, n.action)
        }
    }

    @Test
    fun openingAPageCarriesTheSameParams() {
        val browse = openPageTarget("https://a.com/x", newTab = false, browseTabShown = true, openToken = "t1")
        assertEquals(OpenPageTarget.Browse(linkedMapOf("url" to "https://a.com/x", "open" to "t1", "relink" to "")), browse)
        val browser = openPageTarget("https://a.com/x", newTab = true, browseTabShown = false, openToken = "t2")
        assertEquals(
            OpenPageTarget.Browser(linkedMapOf("url" to "https://a.com/x", "open" to "t2", "newTab" to "1", "relink" to "")),
            browser,
        )
    }

    @Test
    fun browseCountsAsShownWhenItsTabIsOnTheBar() {
        val prefs = defaultTabPrefs()
        assertTrue(browseTabShown(prefs))
        assertFalse(browseTabShown(prefs.copy(hidden = prefs.hidden + TabId.BROWSE)))
    }
}
