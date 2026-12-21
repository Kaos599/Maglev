package com.maglev.engine.ui.data

/**
 * The self-updating lists' state, a 1:1 mirror of the two halves in utils/lists/machine.ts.
 * The screen words a result with the same copy the React Native screen uses; this model only
 * carries what the words need.
 */

/** `sources`: Idle -> Checking -> Verifying -> Applied | Unchanged | Rejected | Failed. */
internal data class SourcesState(
    val kind: String = "idle",
    /** Applied only: how many sources changed. */
    val changed: Int = 0,
    /** Rejected/Failed: `signature`, `schema`, `serial`, `network`, `http` or `blocked`. */
    val why: String? = null,
)

/** `ad`: Idle -> Downloading -> Updated | NotModified | Failed | Skipped. */
internal data class AdState(
    val kind: String = "idle",
    /** Updated only: how many domains the new list holds. */
    val domains: Int = 0,
    /** Failed: `network`, `http`, `blocked` or `invalid`. */
    val why: String? = null,
    /** Skipped: `noBrowser` when a manual check found no browser to block for. */
    val reason: String? = null,
)

internal data class ListsUiState(val sources: SourcesState = SourcesState(), val ad: AdState = AdState())

/** A check is working on a half (sourcesBusy / adBusy in utils/lists/machine.ts). */
internal fun sourcesBusy(lists: ListsUiState): Boolean = lists.sources.kind == "checking" || lists.sources.kind == "verifying"

internal fun adBusy(lists: ListsUiState): Boolean = lists.ad.kind == "downloading"

private fun Map<String, Any?>.str(key: String): String? = (this[key] as? String)?.takeIf { it.isNotEmpty() }

private fun Map<String, Any?>.map(key: String): Map<String, Any?>? {
    @Suppress("UNCHECKED_CAST")
    return this[key] as? Map<String, Any?>
}

private fun Map<String, Any?>.int(key: String): Int = (this[key] as? Number)?.toInt() ?: 0

/** The two halves from the map the host publishes. */
internal fun listsStateOf(raw: Map<String, Any?>): ListsUiState {
    val sources = raw.map("sources")
    val ad = raw.map("ad")
    return ListsUiState(
        sources =
            SourcesState(
                kind = sources?.str("kind") ?: "idle",
                changed = sources?.int("changed") ?: 0,
                why = sources?.str("why"),
            ),
        ad =
            AdState(
                kind = ad?.str("kind") ?: "idle",
                domains = ad?.int("domains") ?: 0,
                why = ad?.str("why"),
                reason = ad?.str("reason"),
            ),
    )
}
