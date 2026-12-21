package com.maglev.engine.ui.screens.search

/**
 * Every word the Search screen shows, in the RN screen's order, copied from the files it reads:
 * app/(tabs)/search.tsx, the parts under components/search/ (ResultRow, SortFilterSheet, CustomSizeSheet,
 * UnansweredSheet, ResultPreviewSheet, SkeletonRows), constants/copy.ts (empty.search,
 * SEARCH_ADD_SOURCES, SEARCH_TURN_ON_MORE, watchCopy, customSizeCopy) and components/search/meta.ts
 * (CATEGORY_LABEL).
 *
 * A string lives here once. scripts/test-compose-search.js checks each one against the RN source,
 * so a reworded RN string fails here instead of drifting.
 */
internal object SearchCopy {
    const val title = "Search"
    const val placeholder = "Name, show, file…"
    const val fieldLabel = "Search torrents"
    const val clearField = "Clear search"
    const val browser = "Browser"
    const val openBrowser = "Open the browser"
    const val sourcesHint = "Sources, %d on"
    const val sourcesNeedCheck = ", some need a quick check"
    const val categoryGroup = "Category"
    const val disclaimer = "Maglev doesn't host or index anything. You're responsible for what you download."
    const val addSources = "Add sources"
    const val turnOnMoreSources = "Turn on more sources"
    const val changeSources = "Change sources"

    fun sourcesLabel(on: Int, needsCheck: Boolean): String =
        sourcesHint.format(on) + if (needsCheck) sourcesNeedCheck else ""

    // Idle, failed and empty bodies (empty.search in constants/copy.ts).
    val unavailable = "Search is unavailable right now"
    val unavailableBody = "Check your connection and try again."
    val noSource = "No source covers this category"
    val noSourceBody = "Turn on a source that searches it."
    val noneOn = "No sources are on"
    val noneOnBody = "Turn on a source in Settings → Search sources."
    val noAnswer = "No source answered"
    val noAnswerBody = "Check your connection or try other sources."
    val retry = "Retry"

    fun idle(sources: Int, canAdd: Boolean): Pair<String, String> =
        ("Search $sources ${if (sources == 1) "source" else "sources"} at once") to
            if (canAdd) "Add more sources for wider results. Tap the box for recent searches." else "Tap the box to see your recent searches."

    fun noResults(query: String, off: Int): Pair<String, String> =
        "No results" to
            "Nothing matches \"$query\". Try fewer words or another category." +
            if (off > 0) " " + offSourcesSentence(off) else ""

    fun offSourcesSentence(k: Int): String = if (k == 1) "1 more source is off." else "$k more sources are off."

    // Recents.
    const val recent = "Recent"
    const val clear = "Clear"
    const val clearRecents = "Clear recent searches"
    const val recentsLabel = "Recent searches"
    fun searchRecent(r: String): String = "Search $r"
    fun removeRecent(r: String): String = "Remove $r from recent searches"

    // Sources header and the result line.
    const val stop = "Stop"
    const val stopSearching = "Stop searching"
    fun searchingLine(answered: Int, total: Int): String = "Searching… $answered of $total sources"
    fun countLine(shown: Int, stopped: Boolean): String = (if (stopped) "Stopped · " else "") + "$shown ${if (shown == 1) "result" else "results"}"
    const val noSourceAnswered = "No source answered"
    fun answeredOf(answered: Int, total: Int): String = "$answered of $total sources"
    const val showUnanswered = "Show which sources did not respond"
    const val watch = "Watch"
    const val watchHint = "Watch this search"

    // The fix line.
    fun fixLine(needsCheck: Int): String =
        "${if (needsCheck == 1) "1 source needs" else "$needsCheck sources need"} a quick check. They'll add more results."
    fun fixTitle(needsCheck: Int): String = if (needsCheck == 1) "1 source needs a quick check" else "$needsCheck sources need a quick check"
    const val fixBody = "They'll add more results."
    const val fix = "Fix"
    const val fixLabel = "Fix sources that need a quick check"
    const val dismiss = "Dismiss"

    // The row (ResultRow.tsx).
    const val seedersUnknown = "seeders unknown"
    const val leechersUnknown = "downloaders unknown"
    fun seeding(n: String): String = "$n seeding"
    fun downloading(n: String): String = "$n downloading"
    fun uploaded(age: String): String = "uploaded $age"
    fun via(via: String): String = "via $via"
    const val showDetails = "Show details"
    const val holdForDetails = "Press and hold for the same details"
    fun added(name: String): String = "$name, added"
    fun add(name: String): String = "Add $name"
    fun adding(name: String): String = "Adding $name"
    fun follow(name: String): String = "Follow $name"
    fun risky(names: String): String = "Risky source: $names"
    const val zeroSeeders = "0 seeders"
    const val oneSeeder = "Low seeders: 1"

    // Skeleton rows.
    const val loading = "Loading"

    // Sort and filter (SortFilterSheet.tsx).
    const val sortAndFilter = "Sort and filter"
    const val sortBy = "Sort by"
    const val source = "Source"
    const val sourceCaption = "Show results from one source."
    const val all = "All"
    const val size = "Size"
    const val smallestSize = "Smallest size"
    const val largestSize = "Largest size"
    const val unknownSizeNote = "Files of unknown size always show."
    const val hideNoShare = "Hide torrents no one is sharing"
    const val hideNoShareBody = "They rarely finish."
    fun showing(shown: Int, total: Int): String = "Showing $shown of $total results"
    const val done = "Done"
    const val reset = "Reset"
    fun sortLabel(sort: SortKey): String =
        when (sort) {
            SortKey.BEST -> "Best match"
            SortKey.SEEDERS -> "Most shared"
            SortKey.NEWEST -> "Newest"
            SortKey.SIZE -> "Largest"
            SortKey.NAME -> "Name"
        }

    fun sortCaption(sort: SortKey): String =
        when (sort) {
            SortKey.BEST -> "Names with all your words first, then the most shared."
            SortKey.SEEDERS -> "Most people sharing first. Usually the fastest."
            SortKey.NEWEST -> "Most recently added first."
            SortKey.SIZE -> "Biggest files first."
            SortKey.NAME -> "A to Z."
        }

    fun sortAction(sort: SortKey): String = "Sort: ${sortLabel(sort)}"

    // The size chip and the custom size sheet (SizeFilterChip.tsx, CustomSizeSheet.tsx).
    const val removeSizeFilter = "Remove size filter"
    const val customSize = "Custom size"
    const val customSizeSubtitle = "Files of unknown size always show."
    const val smallest = "Smallest"
    const val largest = "Largest"
    const val noMinimum = "No minimum"
    const val noMaximum = "No maximum"
    const val clearSmallest = "Clear smallest"
    const val clearLargest = "Clear largest"
    const val smallestUnit = "Smallest unit"
    const val largestUnit = "Largest unit"
    const val apply = "Apply"
    const val cancel = "Cancel"
    const val badSize = "Enter a number, like 1.5"
    const val overSize = "That's more than 1024 TB"
    const val zeroSize = "Largest must be more than 0"
    const val orderSize = "Smallest must be less than largest"
    const val anySize = "Any size"

    fun sizeError(error: SizeFieldError): String =
        when (error) {
            SizeFieldError.BAD -> badSize
            SizeFieldError.OVER -> overSize
            SizeFieldError.ZERO -> zeroSize
            SizeFieldError.ORDER -> orderSize
        }

    // The unanswered sheet.
    const val unansweredTitle = "Didn't respond"
    const val unansweredSubtitle = "These sources gave no results this time."
    const val close = "Close"
    fun unansweredRow(name: String, reason: String): String = "$name: $reason"

    // The preview sheet (ResultPreviewSheet.tsx).
    const val sizeRow = "Size"
    const val people = "People"
    const val sourceRow = "Source"
    const val addedRow = "Added"
    const val unknown = "Unknown"
    fun ageAgo(age: String): String = "$age ago"
    const val alreadyAdded = "Already added"
    const val add = "Add"
    const val share = "Share"
    const val copy = "Copy"
    const val openPage = "Open page"
    const val magnetLink = "magnet link"
    const val fileLink = "link"
    fun shareNoun(noun: String): String = "Share $noun"
    fun copyNoun(noun: String): String = "Copy $noun"
    const val openSourcePage = "Open source page in browser"
    fun getting(noun: String): String = "Getting the $noun…"
    fun couldNotGet(noun: String): String = "Couldn't get the $noun. Try again."

    // Sharing words (components/search/sharing.ts).
    const val sharingUnknown = "Sharing count unknown"
    const val zeroSharing = "0 sharing"
    fun sharing(n: String): String = "$n sharing"
    fun sharingAndDownloading(sharing: String, downloading: String): String = "$sharing, $downloading downloading"
    const val noSeederHint = "Torrents download from seeders, the people sharing them. This one has none right now."
    const val oneSeederHint = "Torrents download from seeders, the people sharing them. With one seeder, the speed depends on that person."

    // The risky-source confirm (components/ui/Sheet in search.tsx).
    const val riskyTitle = "Add from a risky source?"
    const val addAnyway = "Add anyway"

    // Notices (Notice.tsx, addErrorNotice.ts).
    const val linkNotSecure = "This link isn't secure, so Maglev won't download it"
    const val noMagnet = "No magnet link for this result"
}

/** CATEGORY_LABEL in components/search/meta.ts. */
internal object CategoryCopy {
    fun label(c: Category): String =
        when (c) {
            Category.ALL -> "All"
            Category.MOVIES -> "Movies"
            Category.TV -> "TV"
            Category.ANIME -> "Anime"
            Category.MUSIC -> "Music"
            Category.APPS -> "Apps"
            Category.GAMES -> "Games"
            Category.BOOKS -> "Books"
            Category.OTHER -> "Other"
            Category.ADULT -> "Adult"
        }
}
