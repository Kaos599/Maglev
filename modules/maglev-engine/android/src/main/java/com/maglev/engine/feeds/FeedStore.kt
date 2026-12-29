package com.maglev.engine.feeds

import android.content.Context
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
    const val SEEN_CAP = 1000

    private val lock = Any()

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun config(c: Context): FeedConfig = try {
        val t = prefs(c).getString(KEY_CONFIG, null)
        if (t == null) FeedConfig.DISABLED else FeedConfig.fromMap(Json.parseObject(t))
    } catch (e: Exception) {
        FeedConfig.DISABLED
    }

    /** Stores the raw JS config as given, so nothing is lost between versions. */
    fun setConfig(c: Context, raw: Map<String, Any?>): FeedConfig {
        prefs(c).edit().putString(KEY_CONFIG, Json.toJson(raw)).apply()
        return FeedConfig.fromMap(raw)
    }

    // region seen items. Ordered JSON array of keys, newest last, capped.

    /** Null means the feed was never fetched (first fetch marks everything as seen). */
    fun seen(c: Context, feedId: String): MutableList<String>? {
        val t = prefs(c).getString("seen_$feedId", null) ?: return null
        return try {
            val a = JSONArray(t)
            MutableList(a.length()) { a.getString(it) }
        } catch (e: Exception) {
            mutableListOf()
        }
    }

    fun seenKey(feedId: String, item: FeedItem) = feedId + "|" + item.guid

    fun seenEpisodes(c: Context, ruleId: String): MutableSet<String> =
        HashSet(prefs(c).getStringSet("eps_$ruleId", emptySet()) ?: emptySet())

    fun saveSeenEpisodes(c: Context, ruleId: String, eps: Set<String>) {
        prefs(c).edit().putStringSet("eps_$ruleId", HashSet(eps)).apply()
    }

    // endregion

    // region pending queue

    fun pending(c: Context): List<PendingAdd> = synchronized(lock) { readPending(c) }

    private fun readPending(c: Context): List<PendingAdd> = try {
        val a = JSONArray(prefs(c).getString(KEY_PENDING, "[]"))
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

    /** An item cannot be marked seen unless any matching add is queued in the same preference write. */
    fun commitPoll(c: Context, items: List<PendingAdd>, seenByFeed: Map<String, List<String>>) {
        synchronized(lock) {
            val edit = prefs(c).edit()
            if (items.isNotEmpty()) edit.putString(KEY_PENDING, pendingJson(readPending(c) + items))
            for ((feedId, keys) in seenByFeed) edit.putString("seen_$feedId", JSONArray(keys).toString())
            edit.apply()
        }
    }

    /**
     * Removes [done] entries (by source) from the queue and only now marks their episodes as seen.
     * [done] is what the drain finished: added, or already present. Entries kept for retry never get here,
     * so a failed add leaves its episode free. Entries added meanwhile stay.
     */
    fun remove(c: Context, done: Collection<PendingAdd>) {
        if (done.isEmpty()) return
        synchronized(lock) {
            val sources = done.map { it.ruleId + "|" + it.source }.toSet()
            val left = readPending(c).filterNot { sources.contains(it.ruleId + "|" + it.source) }
            prefs(c).edit().putString(KEY_PENDING, pendingJson(left)).apply()
            for ((ruleId, eps) in FeedEpisodes.byRule(done)) saveSeenEpisodes(c, ruleId, seenEpisodes(c, ruleId) + eps)
        }
    }

    // endregion

    fun recordRun(c: Context, error: String?, added: Int) {
        val p = prefs(c)
        p.edit().putLong(KEY_LAST_RUN, System.currentTimeMillis()).putString(KEY_LAST_ERROR, error)
            .putInt(KEY_ADDED, p.getInt(KEY_ADDED, 0) + added).apply()
    }

    fun addedDone(c: Context, n: Int) {
        if (n <= 0) return
        val p = prefs(c)
        p.edit().putInt(KEY_ADDED, p.getInt(KEY_ADDED, 0) + n).apply()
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
