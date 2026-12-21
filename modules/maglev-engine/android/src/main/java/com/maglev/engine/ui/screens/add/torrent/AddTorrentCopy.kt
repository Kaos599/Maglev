package com.maglev.engine.ui.screens.add.torrent

/**
 * Every string the Add Torrent port shows, copied from its React Native source: the inline copy
 * in `app/add-torrent.tsx`, `components/add/ResolveProgress.tsx`, `components/add/AddFileRow.tsx`,
 * `components/files/FolderRow.tsx` and `components/files/UpRow.tsx`, and the shared blocks in
 * `constants/copy.ts` (`addTorrentFilterCopy`, `addTorrentSpaceCopy`, `folderViewCopy`,
 * `queueCopy`, `spaceCheckCopy`, `linkBatchCopy`, `banners`, `empty`, `notices`, `addMenu`).
 *
 * `scripts/test-compose-add-torrent.js` reads both sides: every value here must appear in the
 * React Native source, and the inventory of states and labels it claims must be here. When the
 * two disagree, the TypeScript is the source and this file is the bug.
 */
internal object AddTorrentCopy {
    // ---- app/add-torrent.tsx: titles, the field and its actions -------------------------------------

    const val title = "Add torrent"
    const val titleLink = "Add a link"
    const val titleMultiple = "Add multiple links"

    /** The one invalid-answer line, for text that is no link, magnet or torrent. */
    const val invalidText = "That isn't a link, magnet link or torrent file."

    const val linkLabel = "Link"
    const val linkPlaceholder = "Paste a link"
    const val helpMultiple = "One link on each line, or a block of text with links in it"
    const val helpAny = "A video, web page, file, magnet or .torrent link"

    const val paste = "Paste"
    const val openTorrentFile = "Open .torrent file"
    const val importTxt = "Import a .txt file"
    const val getInfo = "Get info"

    // ---- linkBatchCopy (constants/copy.ts) ----------------------------------------------------------

    fun review(n: Int): String = "Review $n ${linkWord(n)}"

    fun found(n: Int): String = "Found $n ${linkWord(n)}"

    fun foundInFile(file: String, n: Int): String = "$file: found $n ${linkWord(n)}"

    const val noneFound = "No links found in this text."
    const val fileTooBig = "This file is too big to read. Split it and try again."
    const val fileUnreadable = "Couldn't read this file."

    private fun linkWord(n: Int) = if (n == 1) "link" else "links"

    // ---- notices.inline (constants/copy.ts) ---------------------------------------------------------

    const val clipboardEmpty = "Your clipboard is empty."

    // ---- ResolveProgress (components/add/ResolveProgress.tsx) ---------------------------------------

    const val gettingInfo = "Getting torrent info…"
    const val lookingForPeople = "Looking for people sharing it"
    const val askingTrackers = "Asking trackers…"
    const val resolveNote = "This can take up to a minute for magnet links."
    const val startNow = "Start now, choose files later"
    const val cancel = "Cancel"

    /** " · trying 1 address" / " · trying N addresses", after the peers line. */
    fun tryingAddresses(n: Int): String = " · trying $n ${if (n == 1) "address" else "addresses"}"

    /** The timer's own spoken label; the drawn value is the MM:SS clock. */
    fun seconds(n: Long): String = "$n seconds"

    // ---- empty.addTorrent / banners.addTorrent / empty.engineStopped --------------------------------

    const val duplicateTitle = "Already in Transfers"
    const val duplicateBody = "This torrent is already added."
    const val openIt = "Open it"
    const val back = "Back"

    const val timedOutTitle = "Couldn't find torrent info"
    const val timedOutMagnet = "No peers answered in time. Retry, or add it anyway and Maglev keeps looking."
    const val timedOutFile = "No peers answered in time."
    const val retry = "Retry"
    const val addAnyway = "Add anyway"

    const val readFailedTitle = "Couldn't read this torrent"
    const val fileUnreadableTitle = "Couldn't read this file"
    const val fileUnreadableBody = "Pick it again."
    const val pickTheFile = "Pick the file"

    const val engineStoppedTitle = "The downloader stopped"
    const val engineStoppedNoReason = "It couldn't be started again."
    const val startEngine = "Start the downloader"

    const val addFailedTitle = "Couldn't add this torrent"
    const val addFailed = "Something went wrong. Try again."

    // ---- queueCopy (constants/copy.ts) --------------------------------------------------------------

    const val addToQueue = "Add to queue"

    // ---- folderViewCopy (constants/copy.ts) ---------------------------------------------------------

    fun files(n: Int): String = "$n ${if (n == 1) "file" else "files"}"

    fun filesOf(k: Int, n: Int): String = "$k of ${files(n)}"

    const val skipped = "Skipped"
    const val upTitle = ".."
    const val backToAll = "Back to all files"
    const val allFiles = "all files"
    const val folderWord = "folder"

    fun backTo(name: String): String = "Back to $name"

    fun upLabel(to: String): String = "Up one folder, back to $to"

    fun selectedOf(a: String, b: String): String = "$a of $b selected"

    fun tickFolder(name: String): String = "Include all files in $name"

    const val search = "Search files"
    const val closeSearch = "Close search"
    const val sort = "Sort files"
    const val sortTitle = "Sort by"
    const val ascending = "Ascending"
    const val descending = "Descending"
    const val show = "Show"
    const val all = "All"

    val sortKeys: Map<FileSortKey, String> =
        mapOf(FileSortKey.Name to "Name", FileSortKey.Size to "Size", FileSortKey.Type to "Type")

    val kinds: Map<ShowKind, String> =
        mapOf(
            ShowKind.Video to "Videos",
            ShowKind.Audio to "Audio",
            ShowKind.Subtitles to "Subtitles",
            ShowKind.Image to "Images",
            ShowKind.Other to "Other",
        )

    /** What a folder row counts while one Show kind is on: "9 of 10 videos". */
    val kindNouns: Map<ShowKind, String> =
        mapOf(
            ShowKind.Video to "videos",
            ShowKind.Audio to "audio files",
            ShowKind.Subtitles to "subtitle files",
            ShowKind.Image to "images",
            ShowKind.Other to "other files",
        )

    const val noFilesTitle = "No files listed"
    const val noFilesBody = "This torrent has no files to choose from."
    const val noMatchingTitle = "No files match"
    const val noMatchingBody = "Try a different search or clear the filter."

    const val tickedAll = "all ticked"
    const val tickedNone = "none ticked"

    fun tickedSome(k: Int, n: Int): String = "$k of $n ticked"

    // ---- addTorrentFilterCopy (constants/copy.ts) ---------------------------------------------------

    const val filterPlaceholder = "Filter files"
    const val filterLabel = "Filter files by name"
    const val clearFilter = "Clear file filter"
    const val clearFilterButton = "Clear filter"
    const val selectAll = "Select all files"
    const val deselectAll = "Deselect all files"

    // ---- addTorrentSpaceCopy (constants/copy.ts) ----------------------------------------------------

    fun fits(leaves: String, afterOthers: Boolean): String = "Fits. Leaves $leaves free${afterOthersSuffix(afterOthers)}"

    fun tight(leaves: String, afterOthers: Boolean): String = "Tight fit. Leaves $leaves free${afterOthersSuffix(afterOthers)}"

    fun over(over: String, othersUseRest: Boolean): String =
        "$over over the line. Untick files to fit.${if (othersUseRest) " Your other downloads are using the rest." else ""}"

    private fun afterOthersSuffix(afterOthers: Boolean) = if (afterOthers) " after your other downloads finish" else ""

    const val biggestFirst = "Biggest first"
    const val biggestFirstHint = "Untick the largest files until the rest fits"
    const val skipToFit = "Untick this and it fits"
    const val stagingMaglev = "Maglev storage"
    const val stagingTarget = "Target folder"
    const val stagingNote = "Files wait in Maglev storage before they move, so room there counts twice."

    fun stagingFree(size: String): String = "$size free"

    const val checkAgain = "Check again"

    // ---- AddFileRow / FolderRow (components/add, components/files) ---------------------------------

    fun includeFile(label: String, size: String): String = "Include $label, $size"

    fun fileLabel(label: String, size: String): String = "$label, $size"

    fun skippedSize(size: String): String = "Skipped · $size"

    // ---- the action bar ----------------------------------------------------------------------------

    const val selectFileToStart = "Select a file to start"

    fun startDownload(size: String): String = "Start download · $size"
}
