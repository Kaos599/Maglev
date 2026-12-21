package com.maglev.engine.ui.screens.browser.bookmarks

/**
 * Every string the Bookmarks screen, its two menu sheets and the add/edit sheet show.
 * Port of constants/bookmarkCopy.ts plus the inline labels the React Native screen and
 * components/browser/BookmarkSheet.tsx pass to the shared controls ("Clear search",
 * "Clear name"). The import and export result lines are functions there, so they are here.
 */
internal object BookmarksCopy {
    const val screenTitle = "Bookmarks"
    const val searchPlaceholder = "Search bookmarks"
    const val searchLabel = "Search bookmarks"
    const val clearSearch = "Clear search"
    const val menuButtonLabel = "Bookmark options"
    const val tileHint = "Opens the page. Long press for more."
    const val goBack = "Go back"

    fun moreLabel(title: String): String = "Options for $title"

    const val emptyTitle = "No bookmarks yet"
    const val emptyBody = "Open a page, then choose Bookmark from the page menu."
    const val noResultsTitle = "No matches"
    const val noResultsBody = "Try another word or part of an address."

    // The row menu.
    const val openNewTab = "Open in new tab"
    const val moveToTop = "Move to top"
    const val rename = "Rename"
    const val remove = "Remove bookmark"

    // The add/edit sheet.
    const val addTitle = "Add bookmark"
    const val editTitle = "Edit bookmark"
    const val nameLabel = "Name"
    const val addressLabel = "Address"
    const val save = "Save"
    const val cancel = "Cancel"
    const val clearName = "Clear name"

    // Import and export.
    const val importRow = "Import bookmarks"
    const val importSubtitle = "From an HTML file or Safari's ZIP."
    const val exportRow = "Export bookmarks"
    const val exportSubtitle = "Save them as an HTML file."
    const val importLabel = "Import bookmarks"

    // What the notices say.
    const val added = "Bookmark added."
    const val exists = "Already in your bookmarks."
    const val full = "Bookmarks are full. Remove one first."
    const val invalid = "Only web pages can be bookmarked."
    const val undo = "Undo"

    fun removed(title: String): String = "Removed $title."

    const val notBookmarks = "This isn't a bookmarks file. Export bookmarks as HTML from your other browser."
    const val emptyFile = "No bookmarks in this file."
    const val unreadable = "Maglev couldn't read that file."
    const val tooBig = "That file is too big to be a bookmarks file."
    const val zipNoEntry = "No bookmarks file in that ZIP. Export bookmarks as HTML from your other browser."
    const val zipUnreadable = "Maglev couldn't open that ZIP."
    const val importing = "Importing bookmarks…"
    const val undoGone = "Those bookmarks were already removed."
    const val pickAnother = "Pick another file"
    const val pickFolder = "Pick folder again"
    const val folderFailed = "Couldn't save the file. Pick the folder again."
    const val downloadRoot = "Android doesn't let apps save straight into Download. Pick or create a folder inside it, like Download/Maglev."
    const val pickerFailed = "Maglev couldn't open the folder picker."

    fun fullAt(cap: Int): String = "Bookmarks are full. Maglev keeps up to ${groupDigits(cap)}."

    fun allThere(n: Int): String = if (n == 1) "That bookmark was already there." else "All ${groupDigits(n)} bookmarks were already there."

    fun fileTooLong(limit: Int): String = " Only the first ${groupDigits(limit)} links in the file were read."

    fun saved(count: Int): String = "Saved ${groupDigits(count)} ${if (count == 1) "bookmark" else "bookmarks"}."

    /**
     * One line after an import: what went in, what was already there, what didn't fit, and whether
     * the file was longer than the reader takes. Port of bookmarkCopy.importResult.added.
     */
    fun addedLine(added: Int, duplicates: Int, overCap: Int, cap: Int, fileLimit: Int = 0): String {
        val head = "Added ${groupDigits(added)} ${if (added == 1) "bookmark" else "bookmarks"}."
        val dup = if (duplicates > 0) " ${if (duplicates == 1) "1 was" else "${groupDigits(duplicates)} were"} already there." else ""
        val rest = if (overCap > 0) " The rest didn't fit: Maglev keeps up to ${groupDigits(cap)}." else ""
        return head + dup + rest + (if (fileLimit > 0) fileTooLong(fileLimit) else "")
    }
}

/**
 * 4982 -> "4,982", the same as bookmarkCopy.ts's groupDigits: written out, without the
 * locale-dependent formatters (Intl was left out of the TS on purpose).
 */
internal fun groupDigits(n: Int): String {
    val digits = maxOf(0, n).toString()
    val out = StringBuilder(digits.length + digits.length / 3)
    for ((i, c) in digits.withIndex()) {
        if (i > 0 && (digits.length - i) % 3 == 0) out.append(',')
        out.append(c)
    }
    return out.toString()
}
