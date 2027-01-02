package com.maglev.engine.feeds

import android.content.Context
import android.content.SharedPreferences
import com.maglev.engine.util.Json
import org.json.JSONArray

/** A match waiting to be added through the engine. */
data class PendingAdd(val feedId: String, val ruleId: String, val ruleName: String, val title: String, val source: String, val startPaused: Boolean)

/** SharedPreferences `maglev_feeds`: config, seen sets, pending-add queue and run status. */
object FeedStore {
    const val PREFS = "maglev_feeds"
    private const val KEY_CONFIG = "config"
    private const val KEY_PENDING = "pending"
    private const val KEY_LAST_RUN = "lastRunAt"
    private const val KEY_LAST_ERROR = "lastError"
    private const val KEY_ADDED = "addedTotal"
    internal const val SEEN_CAP = 1000

    private val lock = Any()

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun config(c: Context): FeedConfig = config(prefs(c))

    private fun config(p: SharedPreferences): FeedConfig = try {
        val t = p.getString(KEY_CONFIG, null)
        if (t == null) FeedConfig.DISABLED else FeedConfig.fromMap(Json.parseObject(t))
    } catch (e: Exception) {
        FeedConfig.DISABLED
    }

    /** Stores the raw JS config as given, so nothing is lost between versions. */
    fun setConfig(c: Context, raw: Map<String, Any?>): FeedConfig = synchronized(lock) {
        prefs(c).edit().putString(KEY_CONFIG, Json.toJson(raw)).apply()
        FeedConfig.fromMap(raw)
    }

    // region seen items. Ordered JSON array of keys, newest last, capped.

    /** Null means the feed was never fetched (first fetch marks everything as seen). */
    private fun seen(p: SharedPreferences, feedId: String): List<String>? {
        val t = p.getString("seen_$feedId", null) ?: return null
        return try {
            val a = JSONArray(t)
            MutableList(a.length()) { a.getString(it) }
        } catch (e: Exception) {
            mutableListOf()
        }
    }

    private fun seenEpisodes(p: SharedPreferences, ruleId: String): MutableSet<String> =
        HashSet(p.getStringSet("eps_$ruleId", emptySet()) ?: emptySet())

    private fun saveSeenEpisodes(c: Context, ruleId: String, eps: Set<String>) {
        prefs(c).edit().putStringSet("eps_$ruleId", HashSet(eps)).apply()
    }

    // endregion

    // region pending queue

    fun pending(c: Context): List<PendingAdd> = synchronized(lock) { readPending(prefs(c)) }

    private fun readPending(p: SharedPreferences): List<PendingAdd> = try {
        val a = JSONArray(p.getString(KEY_PENDING, "[]"))
        (0 until a.length()).map {
            val o = a.getJSONObject(it)
            PendingAdd(
                o.optString("feedId"), o.optString("ruleId"), o.optString("ruleName"),
                o.optString("title"), o.getString("source"), o.optBoolean("startPaused"),
            )
        }
    } catch (e: Exception) {
        emptyList()
    }

    private fun pendingJson(list: List<PendingAdd>): String {
        val a = JSONArray()
        for (p in list) {
            a.put(
                org.json.JSONObject().put("feedId", p.feedId).put("ruleId", p.ruleId).put("ruleName", p.ruleName)
                    .put("title", p.title).put("source", p.source).put("startPaused", p.startPaused),
            )
        }
        return a.toString()
    }

    internal fun beginPoll(c: Context): FeedPoll = beginPoll(prefs(c))

    internal fun beginPoll(p: SharedPreferences): FeedPoll {
        val (cfg, firstReads) = synchronized(lock) {
            val cfg = config(p)
            cfg to cfg.feeds.filterNot { p.contains("seen_${it.id}") }.map { it.id }.toSet()
        }
        return FeedPoll(cfg, firstReads)
    }

    internal fun commitPoll(c: Context, poll: FeedPoll, reads: List<FeedObservation>, checkActive: () -> Unit) =
        commitPoll(prefs(c), poll, reads, checkActive)

    /** Publish matches and seen keys against current settings. Returns whether a drain is needed. */
    internal fun commitPoll(
        p: SharedPreferences,
        poll: FeedPoll,
        reads: List<FeedObservation>,
        checkActive: () -> Unit,
    ): Boolean = synchronized(lock) {
        checkActive()
        val cfg = config(p)
        if (!cfg.enabled || cfg.rules != poll.config.rules) return@synchronized false
        val currentFeeds = cfg.feeds.associateBy { it.id }
        val pending = readPending(p)
        val episodes = HashMap<String, MutableSet<String>>()
        val queued = ArrayList<PendingAdd>()
        val seenByFeed = LinkedHashMap<String, Set<String>>()
        var error: String? = null
        var checkedCurrentFeed = false
        for ((requested, keys, candidates, localAddress) in reads) {
            checkActive()
            val feed = currentFeeds[requested.id]?.takeIf { it.url == requested.url } ?: continue
            checkedCurrentFeed = true
            if (keys == null) {
                if (localAddress) {
                    error = "${feed.name} points to your local network. If you trust the device, use its local IP address or .local name in the feed link."
                } else if (error == null) error = "Could not read ${feed.name}."
                continue
            }
            val prior = seenByFeed[feed.id] ?: seen(p, feed.id)?.toSet().orEmpty()
            if (poll.isFirstRead(feed)) {
                // Another first read may have finished first. Preserve its baseline and put its keys last.
                seenByFeed[feed.id] = (keys.filterNot { it in prior } + prior).toSet()
                continue
            }
            val queuedKeys = HashSet<String>()
            for (candidate in candidates) {
                if (candidate.key in prior || candidate.key in queuedKeys) continue
                for (rule in candidate.rules) {
                    val eps = episodes.getOrPut(rule.id) {
                        seenEpisodes(p, rule.id).apply { addAll(FeedEpisodes.inFlight(pending, rule.id)) }
                    }
                    val episode = candidate.episode
                    if (rule.episodes == "new_only" && episode != null &&
                        (episode in eps || episode.substringAfterLast('|') in eps)
                    ) continue
                    if (episode != null) eps.add(episode)
                    queuedKeys.add(candidate.key)
                    queued.add(PendingAdd(feed.id, rule.id, rule.name, candidate.title, candidate.source, rule.startPaused))
                    break
                }
            }
            seenByFeed[feed.id] = prior + keys
        }

        if (!checkedCurrentFeed && (reads.isNotEmpty() || cfg.feeds.isNotEmpty())) return@synchronized false

        val edit = p.edit()
        if (queued.isNotEmpty()) edit.putString(KEY_PENDING, pendingJson(pending + queued))
        for ((feedId, keys) in seenByFeed) {
            edit.putString("seen_$feedId", JSONArray(keys.toList().takeLast(SEEN_CAP)).toString())
        }
        edit.putLong(KEY_LAST_RUN, System.currentTimeMillis()).putString(KEY_LAST_ERROR, error)
        checkActive()
        edit.apply()
        pending.isNotEmpty() || queued.isNotEmpty()
    }

    /**
     * Removes [done] entries (by source) from the queue and only now marks their episodes as seen.
     * [done] is what the drain finished: added, or already present. Entries kept for retry never get here,
     * so a failed add leaves its episode free. Entries added meanwhile stay.
     */
    fun remove(c: Context, done: Collection<PendingAdd>, localMatch: Boolean) {
        if (done.isEmpty()) return
        synchronized(lock) {
            val sources = done.map { it.ruleId + "|" + it.source }.toSet()
            val p = prefs(c)
            val left = readPending(p).filterNot { sources.contains(it.ruleId + "|" + it.source) }
            val edit = p.edit().putString(KEY_PENDING, pendingJson(left))
            if (localMatch) {
                edit.putString(KEY_LAST_ERROR, "A feed linked to your local network. For a trusted device, add the torrent separately using its IP address or .local name.")
            }
            edit.apply()
            for ((ruleId, eps) in FeedEpisodes.byRule(done)) saveSeenEpisodes(c, ruleId, seenEpisodes(p, ruleId) + eps)
        }
    }

    // endregion

    fun addedDone(c: Context, n: Int) {
        if (n <= 0) return
        synchronized(lock) {
            val p = prefs(c)
            p.edit().putInt(KEY_ADDED, p.getInt(KEY_ADDED, 0) + n).apply()
        }
    }

    fun status(c: Context): Map<String, Any?> {
        val p = prefs(c)
        return linkedMapOf(
            "ok" to true,
            "lastRunAt" to (if (p.contains(KEY_LAST_RUN)) p.getLong(KEY_LAST_RUN, 0L) else null),
            "lastError" to p.getString(KEY_LAST_ERROR, null),
            "addedTotal" to p.getInt(KEY_ADDED, 0),
            "pending" to pending(c).size,
        )
    }
}
