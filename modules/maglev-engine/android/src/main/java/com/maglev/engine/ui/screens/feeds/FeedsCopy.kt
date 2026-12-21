package com.maglev.engine.ui.screens.feeds

/**
 * Every string the Feeds tab shows, ported 1:1 from app/(tabs)/feeds.tsx and the shared
 * copies it reads (constants/copy.ts, components/feeds/FeedItemRow.tsx,
 * components/feeds/NewFeedSheet.tsx, components/search/MobileDataSheet.tsx,
 * components/search/SkeletonRows.tsx, utils/addErrorNotice.ts).
 * scripts/test-compose-feeds.js checks each one against the TypeScript source.
 */
internal object FeedsCopy {
    const val title = "Feeds"

    /** The summary line over the list: "3 feeds · 5 new". */
    fun summary(feedCount: Int, newCount: Int): String =
        "$feedCount ${if (feedCount == 1) "feed" else "feeds"} · $newCount new"

    const val newFeed = "New feed"
    const val markAllSeen = "Mark all seen"
    const val autoRules = "Auto-download rules"

    // The feed chips (a radio group) and the bar under them.
    const val all = "All"
    const val chipsLabel = "Feed"
    const val removeFeed = "Remove feed"
    fun removeTitle(name: String): String = "Remove $name?"
    const val removeBody = "Torrents you already added stay in your list."
    const val cancel = "Cancel"

    // An item row.
    const val newTag = "New"
    const val noTorrentLink = "No torrent link"

    /** Between the parts of a row's meta line. */
    const val metaSeparator = " · "
    fun addLabel(title: String): String = "Add $title"
    fun addedLabel(title: String): String = "$title, added"
    fun noSourceLabel(title: String): String = "$title, no torrent link"

    // New feed sheet.
    const val newFeedTitle = "New feed"
    const val newFeedBody = "Paste the address of an RSS or Atom feed."
    const val addressPlaceholder = "https://example.com/feed.xml"
    const val addressLabel = "Feed address"
    const val addFeed = "Add feed"
    const val checking = "Checking"
    const val invalidAddress = "Enter a web address that starts with http:// or https://."
    const val alreadyFollowing = "You already follow this feed."
    const val cannotLoad = "Could not load this feed."

    // Loading placeholders.
    const val loading = "Loading"

    // Error banner over the list.
    fun loadFailed(name: String): String = "Couldn't load $name"
    const val retry = "Retry"

    // Empty states (constants/copy.ts empty.feeds).
    const val noneTitle = "No feeds yet"
    const val noneBody = "Follow a feed to see new releases here."
    const val nothingNewTitle = "Nothing new yet"
    const val nothingNewBody = "Pull down to check for new releases."

    // The add notice (NoticeBanner).
    const val addedTitle = "Added to Transfers"
    const val view = "View"

    // Mobile data sheet (components/search/MobileDataSheet.tsx, constants/copy.ts mobileDataLine).
    const val mobileTitle = "Add on mobile data?"
    const val mobileConfirm = "Add anyway"
    const val waitsForWifi = "This waits for Wi-Fi."
    fun onMobileData(size: String): String = "You're on mobile data. This is $size."
    fun mobileBody(note: String): String = "$note Add anyway?"

    // Add failures (utils/addErrorNotice.ts, constants/copy.ts empty.engineStopped).
    const val alreadyInList = "Already in your list"
    const val invalidTorrent = "That link is not a valid torrent"
    const val downloaderStopped = "The downloader stopped"
    const val stoppedNoReason = "It couldn't be started again."
    const val addFailed = "Could not add the torrent"
    const val tryAgain = "Try again in a moment."
    const val startDownloader = "Start the downloader"
}
