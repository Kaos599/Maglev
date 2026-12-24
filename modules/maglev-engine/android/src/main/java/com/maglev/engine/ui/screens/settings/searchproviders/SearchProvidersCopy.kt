package com.maglev.engine.ui.screens.settings.searchproviders

import com.maglev.engine.ui.screens.search.Category

/** One choice in a [SettingsChipGroup]: the saved value and what the chip says. */
internal data class ChipChoice<T>(val value: T, val label: String)

/**
 * Every word Settings · Search Providers shows, in the RN order: the page and its sections,
 * the provider row and its sheet, the Torznab sheet and the Cloudflare check.
 *
 * Port of app/settings/search-providers.tsx and the parts it reads (components/
 * search-providers/ProviderRow.tsx, ProviderSheet.tsx, TorznabSheet.tsx,
 * components/search/CloudflareSolverSheet.tsx, components/search/meta.ts, constants/copy.ts).
 * No sentence is typed twice: a string used by two rows is one const.
 */
internal object SearchProvidersCopy {
    const val title = "Search sources"
    const val intro =
        "Maglev asks every source you turn on at the same time. Open a source to set which one wins when two return the same torrent."

    // Needs a quick check
    const val needsCheck = "Needs a quick check"
    const val tapToOpenSite = "Tap ? to open the site once"

    // What sources to show
    const val whatToShow = "What sources to show"
    const val showAdult = "Show adult sources"
    const val adultOnSubtitle = "Adult sources are listed under Off"
    const val adultOffSubtitle = "Hidden until you turn this on"
    const val includeAdultInAll = "Include adult results in All"
    const val includeAdultInAllSubtitle = "Off keeps adult results under the Adult chip only."
    const val warnUnsafe = "Warn about risky sources"
    const val warnUnsafeSubtitle = "Mark results from sources known for fake or harmful uploads."
    const val clearChecks = "Clear robot-check passes"
    const val clearChecksIcon = "trash"

    /** "Forget the checks you passed on N sites. You'll be asked again." (one site: site) */
    fun clearChecksSubtitle(count: Int): String =
        "Forget the checks you passed on $count ${if (count == 1) "site" else "sites"}. You'll be asked again."

    // How search behaves
    const val howSearchBehaves = "How search behaves"
    const val waitForSlowSources = "Wait for slow sources"
    const val resultsPerSource = "Results per source"
    const val hideDead = "Hide dead torrents"
    const val hideDeadSubtitle = "Results no one is sharing"
    const val trustedOnly = "Trusted uploaders only"
    const val trustedOnlySubtitle = "Hide Pirate Bay uploads from ordinary members"

    // Results
    const val results = "Results"
    const val resultNameLines = "Result name lines"
    const val resultNameLinesCaption = "How many lines a long result name can use in Search."

    // Filter and lists
    const val showSourcesFor = "Show sources for"

    /** "On · N", where N counts the On rows and the sources needing a check. */
    fun onCount(count: Int): String = "On · $count"

    const val off = "Off"
    const val yourOwnIndexer = "Your own indexer"
    const val connectIndexer = "Connect Jackett or Prowlarr"
    const val connectIndexerSubtitle = "Search any tracker your server supports, including private ones"
    const val disclaimer =
        "Maglev doesn't host or index anything. Sources are third-party websites; you're responsible for what you download."

    // Empty states (constants/copy.ts empty.settingsSourcesNoneOn / settingsSourcesNoneCover)
    const val noneOnTitle = "No sources on"
    const val noneOnBody = "Turn on a source below."

    fun noneCoverTitle(): String = "Nothing covers this"

    fun noneCoverBody(category: String): String = "No source that's on covers $category."

    // Provider row (ProviderRow.tsx)
    const val unsafeBadge = "Unsafe"

    fun toggleLabel(name: String): String = "Use $name for search"

    fun checkLabel(name: String): String = "Open $name once to pass its check"

    fun rowLabel(name: String, unsafe: Boolean, position: Int?, note: String): String =
        "$name${if (unsafe) ", unsafe" else ""}${if (position != null) ", priority $position" else ""}, $note"

    const val rowHint = "Opens details"

    /** A source turned off by the signed source list, with or without its note. */
    const val turnedOff = "Turned off by Maglev"

    fun turnedOffWithNote(note: String): String = "Turned off by Maglev. $note"

    /** "X · not responding" under a failed test, else the coverage and the last answer's speed. */
    fun noteNotResponding(coverage: String): String = "$coverage · not responding"

    fun noteAnsweredIn(coverage: String, seconds: String): String = "$coverage · $seconds"

    // Provider sheet (ProviderSheet.tsx)
    const val usedWhenSearching = "Used when you search"
    const val notUsedForSearch = "Not used for search"
    const val checking = "Checking…"
    const val notCheckedYet = "Not checked yet"
    const val didntAnswer = "Didn't answer"
    const val testNow = "Test now"

    fun testAnsweredIn(seconds: String): String = "Answered in $seconds"

    const val address = "Address"
    const val addressHint = "Use a mirror if this address is blocked on your network."
    const val reset = "Reset"
    const val resetAddressLabel = "Reset address to default"
    const val useFor = "Use for"
    const val priority = "Priority"

    fun priorityHint(position: Int, count: Int): String =
        "Number $position of $count. When two sources return the same torrent, the higher one wins."

    const val moveUp = "Move up"
    const val moveDown = "Move down"
    const val removeIndexer = "Remove indexer"
    const val done = "Done"

    fun addressLabel(name: String): String = "$name address"

    // Method line (search/meta.ts methodLine)
    const val methodJson = "JSON API"
    const val methodRss = "RSS feed"
    const val methodHtml = "Web page, read directly"
    const val methodTorznab = "Torznab indexer"

    // Torznab sheet (TorznabSheet.tsx)
    const val connectIndexerTitle = "Connect an indexer"
    const val connectIndexerCaption = "Jackett or Prowlarr, on your network or hosted."
    const val name = "Name"
    const val apiKey = "API key"
    const val namePlaceholder = "My Jackett"
    const val addressPlaceholder = "http://192.168.1.20:9117/api/v2.0/indexers/all/results/torznab"
    const val apiKeyPlaceholder = "Paste from your server"
    const val invalidAddress = "The address must start with http:// or https://"
    const val add = "Add"
    const val cancel = "Cancel"
    const val apiKeyFailed = "Couldn't save the API key on this device. Try again."

    // Cloudflare check (CloudflareSolverSheet.tsx, noWebView in constants/copy.ts)
    fun checkTitle(name: String): String = "Check $name"

    const val checkCaption = "Cloudflare is checking that you're a person. If a box appears, tick it."
    const val checkTimeout = "Didn't finish. Try again or close."
    const val tryAgain = "Try again"
    const val close = "Close"
    const val noWebView =
        "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then come back."

    // Safe-source banner (constants/copy.ts banners.sources.unsafe)
    const val unsafeSourceTitle = "Unsafe source"

    /** The category name on a chip and in coverage lines (search/meta.ts CATEGORY_LABEL). */
    fun categoryLabel(category: Category): String =
        when (category) {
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
