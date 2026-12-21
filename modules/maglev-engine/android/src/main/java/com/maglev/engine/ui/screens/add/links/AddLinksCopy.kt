package com.maglev.engine.ui.screens.add.links

/**
 * Every word the Add Links review screen shows, in the React Native order and wording:
 * `linkBatchCopy` and the lines it reads from `PLAYLIST_COPY`, `saveToCard`, `empty.engineStopped`
 * and `mobileDataCountLine` in constants/copy.ts. The parity check compares each one with the
 * TypeScript source; no screen invents a string of its own.
 */
internal object AddLinksCopy {
    const val title = "Review links"

    // --- counts and filters (linkBatchCopy.counts, .filters) ------------------------------------
    fun foundCount(n: Int): String = "$n found"

    fun tickedCount(n: Int): String = "$n ticked"

    fun inTransfersCount(n: Int): String = "$n already in Transfers"

    fun cantAddCount(n: Int): String = "$n can't be added"

    const val filterLabel = "Show"
    const val filterAll = "All"
    const val filterTicked = "Ticked"
    const val filterNotTicked = "Not ticked"
    const val selectAll = "Select all"
    const val clear = "Clear"

    fun capNote(n: Int): String = "Only the first $n are added"

    // --- the add button ---------------------------------------------------------------------------
    fun add(n: Int): String = "Add $n ${if (n == 1) "link" else "links"}"

    const val addNone = "Tick at least one link"

    // --- each row's line (linkBatchCopy.lines) ------------------------------------------------------
    const val lineTorrent = "Magnet link"
    const val lineHash = "Info hash. Tick it to add it as a torrent."
    const val lineHashName = "Torrent by info hash"
    const val lineServiceOn = "Your saved service is on. Add this on its own."
    fun lineTorrentFile(host: String): String = "Torrent file · $host"
    fun lineVideo(host: String): String = "Video page · $host"
    fun lineStream(host: String): String = "Stream · $host"
    fun lineFile(host: String): String = "File · $host"
    fun lineLink(host: String): String = "Link · $host"
    const val linePlaylist = "A playlist. Add it on its own to pick videos."
    const val lineOwnNetwork = "On your own network. Add it on its own."
    const val lineUnsupported = "Not a web link. Maglev can't add it."
    const val lineInTransfers = "Already in Transfers"
    const val lineLater = "Link · checked when added"

    // --- the reasons an empty list says why (linkBatchCopy.noneFound, .shareGone, .fileTooBig) -------
    const val noneFound = "No links found in this text."
    const val shareGone = "This shared list isn't here any more."
    const val fileTooBig = "This file is too big to read. Split it and try again."

    // --- the options row and its sheet (linkBatchCopy.options) --------------------------------------
    fun optionsRow(folder: String, videos: String?, paused: Boolean): String =
        listOfNotNull("Options", folder, videos, if (paused) addPaused else startNow).joinToString(" · ")

    const val optionsTitle = "Options for these links"
    const val videoPages = "Video pages"
    fun videoNote(quality: String): String =
        "Each video gets the tallest picture up to $quality. Sound follows your Audio settings."
    const val audioNote = "Each video is saved as sound only, in your Audio settings format."
    const val whenAdded = "When added"
    const val startNow = "Start now"
    const val addPaused = "Add paused"
    const val networkNote = "Follows Settings › Network. With Wi-Fi only on, these wait for Wi-Fi."
    const val done = "Done"

    // --- failures and the engine notice ------------------------------------------------------------
    const val saveFailed = "Couldn't save the list of links. Try again."
    const val detailsTitle = "Links"
    const val startEngine = "Start the downloader"
    const val engineStoppedTitle = "The downloader stopped"
    const val engineStoppedNoReason = "It couldn't be started again."

    // --- mobile data (mobileDataCountLine) ---------------------------------------------------------
    const val waitsForWifi = "This waits for Wi-Fi."

    fun mobileData(n: Int): String =
        "You're on mobile data. $n ${if (n == 1) "link" else "links"}. Each size is known once it's checked."

    /** Null when there is nothing to say, exactly as the RN function. */
    fun mobileDataCountLine(onMetered: Boolean, wifiOnly: Boolean, n: Int): String? = when {
        !onMetered -> null
        wifiOnly -> waitsForWifi
        n <= 0 -> null
        else -> mobileData(n)
    }

    // --- the video quality labels (PLAYLIST_COPY.qualities) -----------------------------------------
    val playlistQualities: List<Pair<String, String>> =
        listOf("best" to "Best", "720p" to "720p", "480p" to "480p", "audio" to "Audio only")

    fun playlistQuality(quality: String): String = playlistQualities.toMap()[quality] ?: quality

    // --- Save to (saveToCard), the part the options sheet offers ------------------------------------
    const val saveToTitle = "Save to"
    const val chipDefault = "Default"
    const val chipByType = "By type"
    const val saveToGroupLabel = "Choose where to save"
    const val noteDefault = "Straight into your download folder"
    const val noteOnlyThis = "Only for this download"
    const val noteBatchByType = "Each file goes in its type folder"
    const val sortedByType = "Sorted by type"
}
