package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** What one fetch of a feed said: the document's title and entries, or a plain reason it failed. */
internal sealed interface FeedFetch {
    data class Loaded(val title: String, val items: List<FeedItem>) : FeedFetch

    data class Failed(val message: String) : FeedFetch
}

/** What adding a feed did. The screen maps it to copy; the store never names a UI string. */
internal sealed interface AddFeedResult {
    data object Added : AddFeedResult

    data object Duplicate : AddFeedResult

    data class Failed(val message: String) : AddFeedResult
}

/**
 * The Feeds tab's data: the followed feeds, the seen ids and each feed's last load, read from and
 * written to the same three kv keys as utils/feeds.ts. It never invents a feed or an item: the
 * list is what was saved, the items are what the fetcher returned.
 *
 * [fetch] is the only way out to the network (FeedFetcher in the app, a fake in tests), so the
 * loading, seen-seeding and saving rules here run the same with no connection.
 */
internal class FeedsStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
    private val fetch: suspend (String) -> FeedFetch,
    private val now: () -> Long = System::currentTimeMillis,
    /** Pushes the feed list to the background check after a change; the app's is EngineHost.setFeedAutomation. */
    private val onFeedsChanged: (List<Feed>) -> Unit = {},
) {
    private val _feeds = MutableStateFlow<List<Feed>>(emptyList())
    val feeds: StateFlow<List<Feed>> = _feeds.asStateFlow()

    private val _seen = MutableStateFlow<Map<String, List<String>>>(emptyMap())
    val seen: StateFlow<Map<String, List<String>>> = _seen.asStateFlow()

    private val _states = MutableStateFlow<Map<String, FeedState>>(emptyMap())
    val states: StateFlow<Map<String, FeedState>> = _states.asStateFlow()

    /** Guards every read-modify-write: several feeds load at once, from coroutines. */
    private val lock = Any()

    /** When this store last refreshed the list, across screens: 0 before the first visit. */
    private var lastRefresh = 0L

    /** Re-reads the saved feed list and seen ids: the RN tab does this every time it is focused. */
    fun reload() {
        synchronized(lock) {
            _feeds.value = FeedsJson.feeds(read(FEEDS_LIST_KEY))
            _seen.value = FeedsJson.seen(read(FEEDS_SEEN_KEY))
        }
    }

    /** The feeds this visit loads, and remembers when it refreshed (2 minutes at the soonest). */
    fun planRefresh(now: Long): List<Feed> = synchronized(lock) {
        val (plan, stamp) = feedsToRefresh(_feeds.value, _states.value, lastRefresh, now)
        lastRefresh = stamp
        plan
    }

    /**
     * Fetches one feed. The items replace that feed's last answer on success; a failure keeps them
     * and records the reason. The first successful load of a feed seeds its seen set, so a newly
     * followed feed does not report everything as new.
     */
    suspend fun load(feed: Feed) {
        val previous = stateOf(feed.id)?.items.orEmpty()
        putState(feed.id, FeedState(FeedStatus.LOADING, previous))
        when (val result = fetch(feed.url)) {
            is FeedFetch.Loaded -> {
                val items = result.items.map { it.copy(feedId = feed.id) }
                putState(feed.id, FeedState(FeedStatus.OK, items))
                // The first fetch of a feed remembers everything, even an empty list, as the RN does.
                if (seenOf(feed.id) == null) seedSeen(feed.id, items.map { it.id })
            }
            is FeedFetch.Failed -> putState(feed.id, FeedState(FeedStatus.ERROR, previous, result.message))
        }
    }

    /**
     * Fetches [url] (already normalised) and saves it as a followed feed with its items.
     * A feed already followed is not fetched again.
     */
    suspend fun add(url: String): AddFeedResult {
        if (synchronized(lock) { _feeds.value.any { it.url == url } }) return AddFeedResult.Duplicate
        return when (val result = fetch(url)) {
            is FeedFetch.Failed -> AddFeedResult.Failed(result.message)
            is FeedFetch.Loaded -> {
                val feed = Feed(
                    id = "feed_" + now().toString(36),
                    name = result.title.trim().ifEmpty { hostOf(url) },
                    url = url,
                )
                val items = result.items.map { it.copy(feedId = feed.id) }
                val next: List<Feed>
                synchronized(lock) {
                    next = _feeds.value + feed
                    _feeds.value = next
                    write(FEEDS_LIST_KEY, FeedsJson.feedsValue(next))
                    _states.value = _states.value + (feed.id to FeedState(FeedStatus.OK, items))
                    val nextSeen = _seen.value + (feed.id to items.map { it.id })
                    _seen.value = nextSeen
                    write(FEEDS_SEEN_KEY, FeedsJson.seenValue(nextSeen))
                }
                onFeedsChanged(next)
                AddFeedResult.Added
            }
        }
    }

    /** Unfollows [feed] and forgets its seen ids and loaded items, as the RN remove does. */
    fun remove(feed: Feed) {
        val next: List<Feed>
        synchronized(lock) {
            next = _feeds.value.filter { it.id != feed.id }
            _feeds.value = next
            write(FEEDS_LIST_KEY, FeedsJson.feedsValue(next))
            _states.value = _states.value - feed.id
            val nextSeen = _seen.value - feed.id
            _seen.value = nextSeen
            write(FEEDS_SEEN_KEY, FeedsJson.seenValue(nextSeen))
        }
        onFeedsChanged(next)
    }

    private fun seedSeen(feedId: String, ids: List<String>) {
        synchronized(lock) {
            val next = _seen.value + (feedId to ids)
            _seen.value = next
            write(FEEDS_SEEN_KEY, FeedsJson.seenValue(next))
        }
    }

    /** Marks items seen, in memory and on disk; the newest [FEEDS_SEEN_CAP] per feed are kept. */
    fun markSeen(items: List<FeedItem>) {
        if (items.isEmpty()) return
        synchronized(lock) {
            val next = FeedsSeen.markSeen(_seen.value, items)
            _seen.value = next
            write(FEEDS_SEEN_KEY, FeedsJson.seenValue(next))
        }
    }

    /**
     * Saves the last fetched ids per feed and answers how many stored items are new: what the tab
     * badge shows before the network is touched ([countNewFromStored]).
     */
    fun publishItemIds(): Int = synchronized(lock) {
        val stored = FeedsJson.ids(read(FEEDS_IDS_KEY))
        val ids = FeedsSeen.storedItemIds(_feeds.value, _states.value, stored)
        write(FEEDS_IDS_KEY, FeedsJson.idsValue(ids))
        FeedsSeen.countNewFromStored(_feeds.value, ids, _seen.value)
    }

    private fun stateOf(id: String): FeedState? = synchronized(lock) { _states.value[id] }

    private fun putState(id: String, state: FeedState) {
        synchronized(lock) { _states.value = _states.value + (id to state) }
    }

    private fun seenOf(id: String): List<String>? = synchronized(lock) { _seen.value[id] }
}

/** The address's host (with its port) without a leading "www.", or the address itself (utils/feeds.ts hostOf). */
internal fun hostOf(url: String): String {
    val uri = try {
        java.net.URI(url)
    } catch (_: Exception) {
        null
    }
    val host = uri?.host ?: return url
    val port = if (uri.port in 1..65535) ":${uri.port}" else ""
    return (host + port).removePrefix("www.")
}
