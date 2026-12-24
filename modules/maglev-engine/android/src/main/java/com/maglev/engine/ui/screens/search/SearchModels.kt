package com.maglev.engine.ui.screens.search

/**
 * The Search screen's data, as the React Native screen and the search stack define it
 * (utils/search/types.ts, utils/prefs/search.ts, components/search/meta.ts).
 *
 * These are plain values: no store and no Compose, so the whole result pipeline runs on a JVM
 * (SearchLogicTest) and a screen is a function of them.
 */

/** Search categories, in the RN order (CATEGORY_ORDER). */
internal enum class Category(val wire: String) {
    ALL("all"),
    MOVIES("movies"),
    TV("tv"),
    ANIME("anime"),
    MUSIC("music"),
    APPS("apps"),
    GAMES("games"),
    BOOKS("books"),
    OTHER("other"),
    ADULT("adult"),
    ;

    companion object {
        fun of(wire: String?): Category = entries.firstOrNull { it.wire == wire } ?: ALL

        /** The category a wire name is, or null when it is not one (a saved value is filtered, not defaulted). */
        fun orNull(wire: String?): Category? = entries.firstOrNull { it.wire == wire }
    }
}

/** The result orders the sheet offers (SortFilterSheet SORT_ORDER). */
internal enum class SortKey(val wire: String) {
    BEST("best"),
    SEEDERS("seeders"),
    NEWEST("newest"),
    SIZE("size"),
    NAME("name"),
    ;

    companion object {
        fun of(wire: String?): SortKey = entries.firstOrNull { it.wire == wire } ?: BEST

        fun orNull(wire: String?): SortKey? = entries.firstOrNull { it.wire == wire }
    }
}

/** One source's state for a search (utils/search/types.ts SourceState). */
internal enum class SourceState(val wire: String) {
    SEARCHING("searching"),
    DONE("done"),
    EMPTY("empty"),
    TIMEOUT("timeout"),
    ERROR("error"),
    BLOCKED("blocked"),
    CHALLENGE("challenge"),
    ;

    companion object {
        fun of(wire: String?): SourceState = entries.firstOrNull { it.wire == wire } ?: ERROR
    }

    /** A source answered when it returned a list, with or without hits (answered.ts). */
    val answered: Boolean get() = this == DONE || this == EMPTY
}

/** One result row. A merged row is the same value with [sources] filled (RN has MergedResult extends SearchResult). */
internal data class SearchResult(
    val providerId: String,
    val name: String,
    val infoHash: String,
    val magnet: String = "",
    val sizeBytes: Long? = null,
    val seeders: Int? = null,
    val leechers: Int? = null,
    val publishedAt: Long? = null,
    val category: Category? = null,
    val detailUrl: String? = null,
    val torrentUrl: String? = null,
    /** A plain https file instead of a torrent; then [magnet] is empty and [infoHash] is a stand-in. */
    val directUrl: String? = null,
    /** Provider ids that returned this hash, in priority order (empty on a raw row). */
    val sources: List<String> = emptyList(),
)

/** One source's answer for a search (SourceStatus). */
internal data class SourceStatus(
    val providerId: String,
    val state: SourceState,
    val count: Int = 0,
    val ms: Long = 0,
    val message: String? = null,
)

/** One streamed search update (SearchUpdate): every source so far, the merged rows and whether it ended. */
internal data class SearchUpdate(
    val results: List<SearchResult>,
    val sources: List<SourceStatus>,
    val done: Boolean,
)

/**
 * What the Search screen and Settings › Search Providers need to know about a source. The
 * built-in list is generated from utils/search/providers/index.ts; a Torznab source comes from
 * the saved prefs, and [turnedOff] (with [turnedOffNote]) is the signed source list's answer when
 * the host has one.
 */
internal data class ProviderInfo(
    val id: String,
    val name: String,
    val categories: List<Category>,
    val nsfw: Boolean = false,
    val enabledByDefault: Boolean = false,
    val unsafeReason: String? = null,
    val cloudflareSolverUrl: String? = null,
    val custom: Boolean = false,
    val turnedOff: Boolean = false,
    /** The source list's note when it turned this source off (shown on the row). */
    val turnedOffNote: String? = null,
    /** The two-letter monogram (search/meta.ts abbr); a Torznab entry derives it from its name. */
    val abbr: String = "",
    /** How the source answers: json, rss, html or torznab (methodLine). */
    val method: String = "json",
    /** Addresses the source is reached at, the user's mirror override aside. */
    val mirrors: List<String> = emptyList(),
)

/** One host the person passed a Cloudflare check on, with the user agent the WebView used (clearance.ts). */
internal data class Clearance(val host: String, val userAgent: String, val at: Long = 0)

/** The size filter in use, in bytes. A missing side means no limit on it (components/search/sizeRange.ts). */
internal data class SizeFilter(val minBytes: Long? = null, val maxBytes: Long? = null)

/** One user-added Torznab source (utils/prefs/search.ts TorznabConfig). The provider id is `torznab:<id>`. */
internal data class TorznabConfig(
    val id: String,
    val name: String,
    val url: String,
    val categories: List<Category>,
)

/**
 * The saved search preferences (utils/prefs/search.ts SearchPrefs), as the Search screen reads
 * them. The payload is the one `maglev.search.prefs.v2` record; the store in the data layer owns
 * the reading and writing, and nothing here keeps a second copy.
 */
internal data class SearchPrefs(
    val enabled: List<String>,
    val useFor: Map<String, List<Category>> = emptyMap(),
    val mirrorOverride: Map<String, String> = emptyMap(),
    val adult: Boolean = false,
    val adultInAll: Boolean = false,
    val trustedUploadersOnly: Boolean = true,
    val warnUnsafe: Boolean = true,
    val watchRiskySources: Boolean = false,
    val waitSeconds: Int = 8,
    val limit: Int = 50,
    val hideDead: Boolean = true,
    val resultNameLines: Int = 2,
    val sort: SortKey = SortKey.BEST,
    val lastCategory: Category = Category.ALL,
    val recents: List<String> = emptyList(),
    val torznab: List<TorznabConfig> = emptyList(),
    val needsCheck: List<String> = emptyList(),
    /** Hosts whose Cloudflare check the person passed, read and written by the solver. */
    val clearances: List<Clearance> = emptyList(),
    val fixHintDismissedAt: Long = 0,
    val defaultsAdded: List<String> = emptyList(),
    val defaultsRemoved: List<String> = emptyList(),
    val sortMigrated: Boolean = true,
)
