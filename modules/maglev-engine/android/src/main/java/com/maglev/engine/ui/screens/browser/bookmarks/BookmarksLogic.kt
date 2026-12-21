package com.maglev.engine.ui.screens.browser.bookmarks

import com.maglev.engine.browser.AddReason
import com.maglev.engine.browser.BOOKMARK_CAP
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.browser.FILE_LINK_LIMIT
import com.maglev.engine.browser.FileLink
import com.maglev.engine.browser.ImportMerge
import com.maglev.engine.browser.ParsedBookmarkFile
import com.maglev.engine.browser.parseBookmarkFile
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.TabPrefs
import com.maglev.engine.ui.data.visibleTabs

/**
 * The Bookmarks screen's pure decisions, ported one by one from app/browser-bookmarks.tsx,
 * components/browser/BookmarkSheet.tsx, components/browser/bookmarkActions.ts,
 * components/browser/bookmarkTransfer.ts and utils/browser/openBrowser.ts. No Compose and no
 * Android here, so the JVM suite runs every rule.
 */

/** What the list area shows. Port of the screen's `body()`: Empty, NoResults or the rows. */
internal sealed interface BookmarksState {
    data object Empty : BookmarksState

    data object NoResults : BookmarksState

    data class Rows(val rows: List<BookmarkRow>) : BookmarksState
}

/** The state of the list area: no bookmarks at all is Empty even with a query typed. */
internal fun bookmarksState(all: List<BookmarkRow>, shown: List<BookmarkRow>): BookmarksState =
    when {
        all.isEmpty() -> BookmarksState.Empty
        shown.isEmpty() -> BookmarksState.NoResults
        else -> BookmarksState.Rows(shown)
    }

/** The search field is shown only once there is something to search (the RN screen's rule). */
internal fun showBookmarkSearch(all: List<BookmarkRow>): Boolean = all.isNotEmpty()

/** The export row is offered only when there is something to export. */
internal fun showBookmarkExport(all: List<BookmarkRow>): Boolean = all.isNotEmpty()

/** "Move to top" is hidden for the bookmark already at the top (and when no menu is open). */
internal fun showMoveToTop(all: List<BookmarkRow>, menuFor: BookmarkRow?): Boolean = menuFor != null && all.firstOrNull()?.id != menuFor.id

/** A row's spoken name: the title and the host, as the RN PressableScale sets them. */
internal fun bookmarkRowLabel(b: BookmarkRow): String = "${b.title}, ${b.host}"

/** The add/edit sheet's title: Edit when the page is already saved, Add otherwise. */
internal fun bookmarkSheetTitle(existing: BookmarkRow?): String = if (existing != null) BookmarksCopy.editTitle else BookmarksCopy.addTitle

/** The name a just-opened sheet starts with: the saved title, else the page's own. */
internal fun bookmarkSheetName(existing: BookmarkRow?, pageTitle: String): String = existing?.title ?: pageTitle

// ---------------------------------------------------------------------------------------------
// Notices: the same copy and the same Undo as the app's notice host
// ---------------------------------------------------------------------------------------------

/** What a notice's action does when it is tapped. */
internal sealed interface NoticeAction {
    data class UndoRemove(val bookmark: BookmarkRow, val index: Int) : NoticeAction

    data class UndoImport(val ids: List<String>) : NoticeAction

    data object RetryImport : NoticeAction

    data object RetryExport : NoticeAction
}

/** One notice: a line, an optional action and how long it stays. */
internal data class BookmarksNotice(
    val message: String,
    val actionLabel: String? = null,
    val action: NoticeAction? = null,
    val durationMs: Long = SHORT_NOTICE_MS,
)

/** components/browser/bookmarkActions.ts BOOKMARK_UNDO_MS, also used for import and export results. */
internal const val UNDO_NOTICE_MS = 5000L

/** The add notice (bookmarkActions.addWithNotice passes 3000). */
internal const val SHORT_NOTICE_MS = 3000L

/** The add result's one line, from bookmarkActions.addWithNotice. */
internal fun addNotice(reason: AddReason): BookmarksNotice =
    when (reason) {
        AddReason.Added -> BookmarksNotice(BookmarksCopy.added)
        AddReason.Exists -> BookmarksNotice(BookmarksCopy.exists)
        AddReason.Full -> BookmarksNotice(BookmarksCopy.full)
        AddReason.Invalid -> BookmarksNotice(BookmarksCopy.invalid)
    }

/** "Removed X." with Undo, which puts it back in the same place. Port of removeWithUndo's notice. */
internal fun removeNotice(bookmark: BookmarkRow, index: Int): BookmarksNotice =
    BookmarksNotice(
        message = BookmarksCopy.removed(bookmark.title),
        actionLabel = BookmarksCopy.undo,
        action = NoticeAction.UndoRemove(bookmark, index),
        durationMs = UNDO_NOTICE_MS,
    )

// ---------------------------------------------------------------------------------------------
// The file import and export, split from the picker
// ---------------------------------------------------------------------------------------------

/** What reading the picked file gave. The picker and the reader are the host's; this is their answer. */
internal sealed interface BookmarkFileRead {
    data object Cancelled : BookmarkFileRead

    data class Text(val html: String) : BookmarkFileRead

    data class Failed(val reason: BookmarkFileFailure) : BookmarkFileRead
}

/** Why a picked file could not be read, the branches bookmarkTransfer.readAsset has. */
internal enum class BookmarkFileFailure { Empty, TooBig, Unreadable, ZipNoEntry, ZipUnreadable }

/** What writing the export gave. */
internal sealed interface BookmarkFileWrite {
    data object Cancelled : BookmarkFileWrite

    data class Saved(val count: Int) : BookmarkFileWrite

    data class Failed(val reason: BookmarkWriteFailure) : BookmarkFileWrite
}

/** Why an export could not be written: the picker, the folder, or Android's Download root. */
internal enum class BookmarkWriteFailure { Picker, Folder, DownloadRoot }

/** A read failure's notice: the plain reason, "Pick another file" and the same import again. */
internal fun bookmarkReadFailureNotice(reason: BookmarkFileFailure): BookmarksNotice =
    BookmarksNotice(
        message =
            when (reason) {
                BookmarkFileFailure.Empty -> BookmarksCopy.emptyFile
                BookmarkFileFailure.TooBig -> BookmarksCopy.tooBig
                BookmarkFileFailure.Unreadable -> BookmarksCopy.unreadable
                BookmarkFileFailure.ZipNoEntry -> BookmarksCopy.zipNoEntry
                BookmarkFileFailure.ZipUnreadable -> BookmarksCopy.zipUnreadable
            },
        actionLabel = BookmarksCopy.pickAnother,
        action = NoticeAction.RetryImport,
        durationMs = UNDO_NOTICE_MS,
    )

/**
 * What a parsed file does next: a notice with no import, or the links to merge.
 * Port of the parse half of bookmarkTransfer.importBookmarksFromFile.
 */
internal sealed interface ImportStep {
    data class Notice(val notice: BookmarksNotice) : ImportStep

    data class Merge(val links: List<FileLink>, val truncated: Boolean) : ImportStep
}

internal fun importStep(html: String, now: Long = System.currentTimeMillis()): ImportStep =
    when (val parsed = parseBookmarkFile(html, now)) {
        is ParsedBookmarkFile.NotBookmarks ->
            ImportStep.Notice(
                BookmarksNotice(BookmarksCopy.notBookmarks, BookmarksCopy.pickAnother, NoticeAction.RetryImport, UNDO_NOTICE_MS),
            )
        is ParsedBookmarkFile.Links ->
            if (parsed.links.isEmpty()) {
                ImportStep.Notice(
                    BookmarksNotice(BookmarksCopy.emptyFile, BookmarksCopy.pickAnother, NoticeAction.RetryImport, UNDO_NOTICE_MS),
                )
            } else {
                ImportStep.Merge(parsed.links, parsed.truncated)
            }
    }

/**
 * The line after merging a file: what went in with Undo, or why nothing did.
 * Port of the merge half of bookmarkTransfer.importBookmarksFromFile.
 */
internal fun importDoneNotice(merge: ImportMerge, addedIds: List<String>, truncated: Boolean): BookmarksNotice {
    val limit = if (truncated) FILE_LINK_LIMIT else 0
    if (merge.added > 0) {
        return BookmarksNotice(
            message = BookmarksCopy.addedLine(merge.added, merge.duplicates, merge.overCap, BOOKMARK_CAP, limit),
            actionLabel = BookmarksCopy.undo,
            action = if (addedIds.isEmpty()) null else NoticeAction.UndoImport(addedIds),
            durationMs = UNDO_NOTICE_MS,
        )
    }
    val base = if (merge.overCap > 0) BookmarksCopy.fullAt(BOOKMARK_CAP) else BookmarksCopy.allThere(merge.duplicates)
    val tail = if (truncated) BookmarksCopy.fileTooLong(FILE_LINK_LIMIT) else ""
    return BookmarksNotice(base + tail, durationMs = UNDO_NOTICE_MS)
}

/** After Undo: a line only when those rows were all gone already. [remaining] is what Undo removed. */
internal fun undoImportNotice(remaining: Int): BookmarksNotice? = if (remaining == 0) BookmarksNotice(BookmarksCopy.undoGone) else null

/** An export's notice: the count, or why not with "Pick folder again". */
internal fun bookmarkWriteNotice(result: BookmarkFileWrite): BookmarksNotice? =
    when (result) {
        BookmarkFileWrite.Cancelled -> null
        is BookmarkFileWrite.Saved -> BookmarksNotice(BookmarksCopy.saved(result.count))
        is BookmarkFileWrite.Failed ->
            BookmarksNotice(
                message =
                    when (result.reason) {
                        BookmarkWriteFailure.Picker -> BookmarksCopy.pickerFailed
                        BookmarkWriteFailure.Folder -> BookmarksCopy.folderFailed
                        BookmarkWriteFailure.DownloadRoot -> BookmarksCopy.downloadRoot
                    },
                actionLabel = BookmarksCopy.pickFolder,
                action = NoticeAction.RetryExport,
                durationMs = UNDO_NOTICE_MS,
            )
    }

// ---------------------------------------------------------------------------------------------
// Opening a page
// ---------------------------------------------------------------------------------------------

/** Where a bookmark opens: the Browse tab when it is on the bar, else the /browser stack route. */
internal sealed interface OpenPageTarget {
    data class Browse(val params: Map<String, String>) : OpenPageTarget

    data class Browser(val params: Map<String, String>) : OpenPageTarget
}

/** True when Browse is in the tab bar right now. openBrowser.ts passes `assistantEnabled: false`. */
internal fun browseTabShown(prefs: TabPrefs): Boolean = visibleTabs(prefs, assistantEnabled = false).contains(TabId.BROWSE)

/**
 * The page hand-off and its params. Port of openBrowser: a fresh `open` value each time (so the
 * same address opens again), `newTab` only when asked, and `relink` empty so an earlier
 * hand-off never carries over.
 */
internal fun openPageTarget(url: String, newTab: Boolean, browseTabShown: Boolean, openToken: String): OpenPageTarget {
    val params = linkedMapOf("url" to url, "open" to openToken)
    if (newTab) params["newTab"] = "1"
    params["relink"] = ""
    return if (browseTabShown) OpenPageTarget.Browse(params) else OpenPageTarget.Browser(params)
}
