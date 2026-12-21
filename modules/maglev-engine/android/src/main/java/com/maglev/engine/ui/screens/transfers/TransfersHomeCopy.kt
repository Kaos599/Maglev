package com.maglev.engine.ui.screens.transfers

/**
 * Every string the Transfers home draws, copied from the React Native sources:
 * app/(tabs)/index.tsx, components/transfers/TeachingEmptyState.tsx, FilterPills.tsx,
 * HeaderBar.tsx, NotStartedHeader.tsx, SortSheet.tsx, TransfersMenuSheet.tsx,
 * ClearFinishedSheet.tsx, DeleteSheet.tsx, constants/copy.ts (empty, queueCopy,
 * transfersMenuCopy), utils/downloadCopy.ts and utils/debridCopy.ts.
 *
 * scripts/test-compose-transfers.js checks each one against the TypeScript, so a reworded
 * sentence there fails here until it is copied over. Keep them verbatim, contractions included.
 */
internal object TransfersHomeCopy {
    // ---- Teaching empty state (empty.transfers) ----
    val noneTitle: String = "Nothing downloading"
    val noneBody: String = "Paste a link to a video, file, magnet or torrent, or find something."
    val shareHint: String = "In another app, tap \"Share\", then Maglev."
    val addLink: String = "Add a link"
    val openTorrentFile: String = "Open a .torrent file"
    val findDivider: String = "or find something"
    val searchTile: String = "Search"
    val browserTile: String = "Browser"
    val browserTileBody: String = "Find videos on a page"

    /** "12 sources at once", or "1 source at once". */
    fun searchTileBody(sources: Int): String = "$sources ${if (sources == 1) "source" else "sources"} at once"

    // ---- The filter empty state (empty.transfers) ----
    data class CopyPair(val title: String, val body: String)

    val noMatch: CopyPair = CopyPair("No matching transfers", "Try a different search.")

    /** "No downloading transfers" for the Downloading chip; the label is lowercased as the RN code does. */
    fun noneInFilter(filterLabel: String): CopyPair = CopyPair("No ${filterLabel.lowercase()} transfers", "Pick another filter to see more.")

    val clearFilters: String = "Clear filters"

    // ---- Header (HeaderBar.tsx) ----
    val sortTransfers: String = "Sort transfers"
    val closeFilter: String = "Close filter"
    val filterByName: String = "Filter transfers by name"
    val moreOptions: String = "More options"
    val exitSelection: String = "Exit selection"
    val selectAll: String = "Select all"
    val allSelected: String = "All selected"

    /** "3 selected", the live region in selection mode. */
    fun selectedCount(n: Int): String = "$n selected"

    // ---- Search field ----
    val searchPlaceholder: String = "Filter by name"
    val clearFilterText: String = "Clear filter text"

    // ---- Filter row ----
    val filterGroup: String = "Filter"

    // ---- The Done filter's clear row (transfersMenuCopy) ----
    val clearFinished: String = "Clear finished"

    /** "4 finished" beside the button. */
    fun finishedCount(n: Int): String = "$n finished"

    val fabLabel: String = "Add a link or torrent"

    // ---- The + menu (components/add/AddMenuSheet.tsx, addMenu) ----
    val addTitle: String = "Add"
    val magnetLink: String = "Magnet link"
    val pasteLink: String = "Paste link"
    val pasteHint: String = "Use the link you copied"
    val typeLink: String = "Type a link"
    val typeHint: String = "Enter any link, including a magnet link"
    val multipleTitle: String = "Add multiple links"
    val multipleHint: String = "Paste a list or import a .txt file"
    val fileHint: String = "Pick one from your phone"
    val findOnSearch: String = "Find on Search"
    val searchHint: String = "Look in your sources"
    val openBrowser: String = "Open the browser"
    val browseHint: String = "Find a file or video on a web page"

    // ---- Notices (notices.inline) ----
    const val clipboardEmpty: String = "Your clipboard is empty."
    const val clipboardNoLink: String = "What you copied isn't a link."

    // ---- Delete sheet ----
    const val NOTHING_DOWNLOADED: String = "Nothing was downloaded, so there are no files to delete."

    // ---- More menu (transfersMenuCopy) ----
    val menuTitle: String = "More"
    val pauseAll: String = "Pause all"
    val pauseAllBody: String = "Pauses every running download."
    val resumeAll: String = "Resume all"
    val resumeAllBody: String = "Starts every paused download again."
    val select: String = "Select…"
    val selectBody: String = "Pick several downloads to pause, resume or remove."
    val clearFinishedMenu: String = "Clear finished…"
    val clearFinishedBody: String = "Removes finished downloads from the list."
    val clearFinishedNone: String = "No finished downloads yet."
    val openFolder: String = "Open download folder"
    val openFolderBody: String = "Shows your downloads in the Files app."
    val openFolderFailed: String = "Couldn't open the download folder. Open your Files app and look in Downloads."
    fun showHidden(n: Int): String = "Show hidden messages ($n)"
    val showHiddenBody: String = "Puts the messages you hid back on the bar."

    // ---- Sort sheet ----
    val sortBy: String = "Sort by"
    val ascending: String = "Ascending"
    val descending: String = "Descending"

    /** "12 done" in the sort sheet's Clear finished row. */
    fun doneCount(n: Int): String = "$n done"

    // ---- Not-started group (queueCopy) ----
    fun notStartedTitle(n: Int): String = "Not started · $n"
    val notStartedRow: String = "Not started"
    val startAll: String = "Start all"

    fun startAllLabel(n: Int): String = if (n == 1) "Start the 1 download that has not started" else "Start all $n downloads that have not started"

    // ---- Clear finished sheet (model.ts clearFinishedCopy) ----
    fun clearFinishedTitle(count: Int): String = "Clear $count finished ${if (count == 1) "transfer" else "transfers"}?"
    val clearFinishedSheetBody: String = "Anything still seeding stops. They leave this list. The files stay on your device."
    val clear: String = "Clear"
    val cancel: String = "Cancel"

    // ---- Delete sheet ----
    fun transferNoun(count: Int): String = if (count == 1) "1 transfer" else "$count transfers"

    fun removeTitle(count: Int): String = "Remove ${transferNoun(count)}?"

    fun deleteTitle(count: Int): String = "Delete ${transferNoun(count)} and files?"

    const val REMOVE_SUBTITLE: String = "Downloaded files can stay on your device or be deleted too."
    const val DELETE_SUBTITLE: String = "This permanently deletes the downloaded files."

    /** "This permanently deletes 320 MB from your device." */
    fun deleteSize(size: String): String = "This permanently deletes $size from your device."

    val deleteFiles: String = "Delete files"
    val keepFiles: String = "Keep files"
    val remove: String = "Remove"

    /** The delete button once the person asked again: "Delete 320 MB" or "Delete files". */
    fun deleteConfirm(size: String?): String = if (size != null) "Delete $size" else "Delete files"

    // ---- Link download status (utils/downloadCopy.ts) ----
    const val COPY_FAILED_TEXT: String =
        "Maglev couldn't move this file into your download folder. It is kept safe in the app. Pick the folder again in Storage settings and Maglev tries again."
    const val FILE_MISSING_TEXT: String = "The file was deleted or moved outside Maglev. Download it again, or remove it from the list."

    // ---- Debrid (utils/debridCopy.ts) ----
    private val DEBRID_NAMES = mapOf("torbox" to "TorBox", "alldebrid" to "AllDebrid", "realdebrid" to "Real-Debrid", "offcloud" to "Offcloud")

    fun debridName(service: String?): String? = service?.let { DEBRID_NAMES[it] ?: it }

    private fun n(service: String): String = DEBRID_NAMES[service] ?: service

    /** "Getting a fresh link from TorBox", or the plain line with no service. */
    fun debridFreshLink(service: String?): String {
        val name = debridName(service)
        return if (name != null) "Getting a fresh link from $name" else "Getting a fresh link"
    }

    fun debridVia(service: String): String = "via ${n(service)}"

    fun debridChecking(service: String): String = "Checking ${n(service)}"

    fun debridAdding(service: String): String = "Sending to ${n(service)}"

    fun debridAsk(service: String): String = "${n(service)} doesn't have this yet"

    fun debridLimit(service: String): String = "Your ${n(service)} account is full"

    fun debridFetching(service: String): String = "${n(service)} is fetching it"

    fun debridNoPeers(service: String): String = "${n(service)} can't find anyone sharing this yet"

    fun debridChooseOnService(service: String): String = "Choose the files on ${n(service)} first"

    fun debridChoose(service: String): String = "Ready on ${n(service)} · Choose files"

    fun debridReady(service: String): String = "Getting a link from ${n(service)}"

    fun debridSignIn(service: String): String = "Sign in to ${n(service)} again"

    fun debridFailed(service: String): String = "${n(service)} couldn't fetch this"

    fun debridRemoving(service: String): String = "Removing from ${n(service)}"

    const val debridDone: String = "Downloaded"
    const val debridPaused: String = "Paused"
    const val debridOffline: String = "Waiting for a connection"

    /** "TorBox isn't answering. Trying again in 2 min." Whole minutes, at least one. */
    fun debridNotAnswering(service: String, retryAtMs: Long?, nowMs: Long): String {
        val name = n(service)
        if (retryAtMs == null) return "$name isn't answering"
        val mins = kotlin.math.max(1L, kotlin.math.ceil((retryAtMs - nowMs) / 60_000.0).toLong())
        return "$name isn't answering. Trying again in $mins min."
    }

    /** The error table's title for a stopped job (utils/debridCopy.ts debridErrorCopy). */
    fun debridErrorTitle(code: String, service: String): String {
        val name = n(service)
        return when (code) {
            "DEBRID_SIGN_IN" -> "$name signed you out"
            "DEBRID_CONFIRM" -> "$name wants to confirm this sign-in"
            "DEBRID_ACCOUNT_CLOSED" -> "$name has closed this account"
            "DEBRID_PLAN" -> "Your $name plan doesn't allow this"
            "DEBRID_PLAN_NO_APPS" -> "Your $name plan can't be used from apps"
            "DEBRID_TOO_LARGE" -> "Too big for your $name plan"
            "DEBRID_LIMIT" -> "Your $name account is full"
            "DEBRID_QUOTA" -> "You've used today's $name download allowance"
            "DEBRID_UNAVAILABLE" -> "$name isn't answering"
            "DEBRID_FAILED" -> "$name couldn't fetch this torrent"
            "DEBRID_REFUSED" -> "$name refused this torrent"
            "DEBRID_NETWORK_REFUSED" -> "$name doesn't allow this network"
            "DEBRID_GONE" -> "This torrent is no longer on $name"
            "DEBRID_OTHER_ACCOUNT" -> "This was sent with another $name account"
            else -> "$name had a problem"
        }
    }
}
