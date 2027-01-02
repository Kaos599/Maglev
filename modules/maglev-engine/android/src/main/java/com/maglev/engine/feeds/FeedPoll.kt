package com.maglev.engine.feeds

import com.maglev.engine.util.OwnNetwork

/** Keep the reason for a refused read until the current feed list is checked at commit. */
internal data class FeedRead(val items: List<FeedItem>?, val localAddress: Boolean = false) {
    fun observe(poll: FeedPoll, feed: FeedSource, allowedSource: (String) -> Boolean): FeedObservation =
        if (localAddress) FeedObservation(feed, null, emptyList(), localAddress = true)
        else poll.observe(feed, items, allowedSource)
}

/** A refused lookup must not cancel the other feed in the pair. */
internal fun readFeed(fetch: () -> List<FeedItem>?): FeedRead = try {
    FeedRead(fetch())
} catch (_: OwnNetwork.LocalAddress) {
    FeedRead(null, localAddress = true)
}

/** Captures which feeds and title filters were active when fetching began. */
internal class FeedPoll(val config: FeedConfig, private val firstReads: Set<String>) {
    private val rules = config.rules.filter { it.enabled }.map { it to FeedRuleMatcher.compileTitle(it) }

    fun isFirstRead(feed: FeedSource): Boolean = feed.id in firstReads

    /** Keep recent GUIDs and matches. Release the parsed feed before reading the next pair. */
    fun observe(feed: FeedSource, items: List<FeedItem>?, allowedSource: (String) -> Boolean): FeedObservation {
        if (items == null) return FeedObservation(feed, null, emptyList())
        val recent = items.asSequence().map { it.guid }.distinct().take(FeedStore.SEEN_CAP).toSet()
        val keys = recent.toList().asReversed().map { "${feed.id}|$it" }
        if (isFirstRead(feed)) return FeedObservation(feed, keys, emptyList())

        val applicable = rules.filter { (rule, _) -> rule.feedIds.isEmpty() || feed.id in rule.feedIds }
        val candidates = ArrayList<FeedCandidate>()
        // Feeds list newest first. Try older releases first when a rule opts into new episodes only.
        for (item in items.asReversed()) {
            if (item.guid !in recent) continue
            val source = item.source ?: continue
            val matches = applicable.filter { (_, matchesTitle) -> matchesTitle(item.title) }.map { it.first }
            if (matches.isEmpty() || !allowedSource(source)) continue
            candidates.add(
                FeedCandidate(
                    "${feed.id}|${item.guid}", item.title, source,
                    FeedRuleMatcher.episodeIdentity(item.title), matches,
                ),
            )
        }
        return FeedObservation(feed, keys, candidates)
    }
}

internal data class FeedObservation(
    val feed: FeedSource,
    val keys: List<String>?,
    val candidates: List<FeedCandidate>,
    val localAddress: Boolean = false,
)

internal data class FeedCandidate(
    val key: String,
    val title: String,
    val source: String,
    val episode: String?,
    val rules: List<FeedRule>,
)
