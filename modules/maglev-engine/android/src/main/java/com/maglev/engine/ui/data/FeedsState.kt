package com.maglev.engine.ui.data

import com.maglev.engine.util.Json

/**
 * The Feeds tab's saved data and the shapes it loads into, a 1:1 port of the types and the
 * storage reads in utils/feeds.ts and utils/feedsBadge.ts.
 *
 * The three keys are the React Native screen's own (app/(tabs)/feeds.tsx reads and writes them
 * through utils/feeds.ts): the feed list, the seen ids per feed and the last fetched item ids
 * that let the tab badge count new items before the network is touched. The Kotlin background
 * feed check keeps its own config and seen sets in SharedPreferences, so this file never reads
 * or writes those: one storage per purpose, no second copy.
 */

/** utils/feeds.ts FEEDS_KEY. */
internal const val FEEDS_LIST_KEY = "maglev.feeds.list.v1"

/** utils/feeds.ts SEEN_KEY. */
internal const val FEEDS_SEEN_KEY = "maglev.feeds.seen.v1"

/** utils/feeds.ts IDS_KEY. */
internal const val FEEDS_IDS_KEY = "maglev.feeds.lastids.v1"

/** utils/feeds.ts SEEN_CAP: the newest ids kept per feed. */
internal const val FEEDS_SEEN_CAP = 300

/** One followed feed (`Feed`). */
internal data class Feed(val id: String, val name: String, val url: String)

/** One feed entry (`FeedItem`), with the feed it came from filled in by the screen. */
internal data class FeedItem(
    val id: String,
    val feedId: String,
    val title: String,
    val source: String?,
    val infoHash: String? = null,
    val sizeBytes: Long? = null,
    val publishedAt: Long? = null,
)

/** One feed's load state (`FeedState` in the screen). */
internal enum class FeedStatus { LOADING, OK, ERROR }

internal data class FeedState(
    val status: FeedStatus,
    val items: List<FeedItem> = emptyList(),
    val error: String? = null,
)

/** The saved payloads, read and written exactly as utils/feeds.ts does. Every read is tolerant. */
internal object FeedsJson {
    fun feeds(raw: String?): List<Feed> =
        Json.parseArray(raw)
            .filterIsInstance<Map<*, *>>()
            .mapNotNull { m ->
                val id = m["id"] as? String ?: return@mapNotNull null
                val url = m["url"] as? String ?: return@mapNotNull null
                val name = m["name"] as? String ?: return@mapNotNull null
                Feed(id, name, url)
            }

    fun feedsValue(feeds: List<Feed>): String =
        Json.toJson(feeds.map { mapOf("id" to it.id, "name" to it.name, "url" to it.url) })

    fun seen(raw: String?): Map<String, List<String>> = stringsMap(raw)

    /** saveSeen keeps only the newest [FEEDS_SEEN_CAP] ids of each feed. */
    fun seenValue(seen: Map<String, List<String>>): String =
        Json.toJson(seen.mapValues { (_, ids) -> ids.takeLast(FEEDS_SEEN_CAP) })

    fun ids(raw: String?): Map<String, List<String>> = stringsMap(raw)

    fun idsValue(ids: Map<String, List<String>>): String = Json.toJson(ids)

    private fun stringsMap(raw: String?): Map<String, List<String>> {
        if (raw.isNullOrBlank()) return emptyMap()
        val parsed = Json.parseObject(raw)
        if (parsed["ok"] == false) return emptyMap()
        return parsed.mapNotNull { (key, value) ->
            val list = (value as? List<*>)?.filterIsInstance<String>() ?: return@mapNotNull null
            key to list
        }.toMap()
    }
}

/**
 * The new/seen rules, a 1:1 port of utils/feedsBadge.ts and the count and seen helpers in
 * app/(tabs)/feeds.tsx. Pure: the store and the screen both use them.
 */
internal object FeedsSeen {
    /** Items not in the seen set, over every feed (the summary's "N new"). */
    fun newCount(feeds: List<Feed>, states: Map<String, FeedState>, seen: Map<String, List<String>>): Int =
        feeds.sumOf { feed ->
            val known = (seen[feed.id] ?: emptyList()).toSet()
            (states[feed.id]?.items ?: emptyList()).count { it.id !in known }
        }

    fun isNew(seen: Map<String, List<String>>, item: FeedItem): Boolean =
        item.id !in (seen[item.feedId] ?: emptyList())

    /** Adds the items' ids to their feeds' seen lists; an id already there is kept once. */
    fun markSeen(seen: Map<String, List<String>>, items: List<FeedItem>): Map<String, List<String>> {
        val next = seen.toMutableMap()
        for (item in items) {
            val list = next[item.feedId] ?: emptyList()
            if (item.id !in list) next[item.feedId] = list + item.id
        }
        return next
    }

    /** The last fetched ids per feed, kept current for the tab badge (Feeds not loaded yet keep their stored ids). */
    fun storedItemIds(
        feeds: List<Feed>,
        states: Map<String, FeedState>,
        stored: Map<String, List<String>>,
    ): Map<String, List<String>> {
        val ids = LinkedHashMap<String, List<String>>()
        for (feed in feeds) {
            val state = states[feed.id]
            val live = state != null && (state.status == FeedStatus.OK || state.items.isNotEmpty())
            ids[feed.id] = if (live) state?.items.orEmpty().map { it.id } else stored[feed.id].orEmpty()
        }
        return ids
    }

    /** utils/feedsBadge.ts countNewFromStored: new items from saved ids only, no network. */
    fun countNewFromStored(
        feeds: List<Feed>,
        ids: Map<String, List<String>>,
        seen: Map<String, List<String>>,
    ): Int = feeds.sumOf { feed ->
        val known = (seen[feed.id] ?: emptyList()).toSet()
        (ids[feed.id] ?: emptyList()).count { it !in known }
    }
}

/** Opening the tab refreshes the feeds, but never more than once in this long (app/(tabs)/feeds.tsx). */
internal const val FEEDS_REFRESH_MIN_MS = 2 * 60 * 1000L

/**
 * What a visit to the tab loads: every feed that never loaded, and, when the last refresh is at
 * least [FEEDS_REFRESH_MIN_MS] old, the feeds that did. Returns the feeds and the refresh time to
 * keep; 0 means this visit started the clock (the RN's lastRefresh ref).
 */
internal fun feedsToRefresh(
    feeds: List<Feed>,
    states: Map<String, FeedState>,
    lastRefresh: Long,
    now: Long,
): Pair<List<Feed>, Long> {
    val never = feeds.filter { states[it.id] == null }
    if (lastRefresh == 0L) return never to now
    if (now - lastRefresh < FEEDS_REFRESH_MIN_MS) return never to lastRefresh
    return (never + feeds.filter { states[it.id] != null }) to now
}

/**
 * The config the background feed check receives after a feed changes, the port of
 * buildNativeConfig in utils/prefs/feedAutomation.ts: the saved automation prefs plus the
 * current feed list. A rule whose chosen feeds are all gone is sent disabled, never as
 * "all feeds"; a missing or unreadable pref falls back the way normalize() does.
 */
internal fun feedAutomationConfig(prefs: Map<String, Any?>?, feeds: List<Feed>): Map<String, Any?> {
    val saved = prefs ?: emptyMap()
    val ids = feeds.map { it.id }.toSet()
    val rules = ((saved["rules"] as? List<*>) ?: emptyList<Any?>()).mapNotNull { raw ->
        val rule = raw as? Map<*, *> ?: return@mapNotNull null
        val id = rule["id"] as? String ?: return@mapNotNull null
        val chosen = ((rule["feedIds"] as? List<*>) ?: emptyList<Any?>()).mapNotNull { it as? String }
        val kept = chosen.filter { it in ids }
        linkedMapOf(
            "id" to id,
            "name" to (rule["name"] as? String ?: ""),
            "feedIds" to kept,
            "include" to (rule["include"] as? String ?: ""),
            "exclude" to (rule["exclude"] as? String ?: ""),
            "episodes" to if (rule["episodes"] == "new_only") "new_only" else "all",
            "startPaused" to (rule["startPaused"] == true),
            "enabled" to (rule["enabled"] != false && (chosen.isEmpty() || kept.isNotEmpty())),
        )
    }
    return linkedMapOf(
        "enabled" to (saved["enabled"] == true),
        "intervalMins" to when ((saved["intervalMins"] as? Number)?.toInt()) {
            15 -> 15
            60 -> 60
            else -> 30
        },
        "feeds" to feeds.map { linkedMapOf("id" to it.id, "url" to it.url, "name" to it.name) },
        "rules" to rules,
    )
}
