package com.maglev.engine.news

import org.json.JSONObject

// withAbiSplits labels Android builds. Expo and the bundled notes use the release name.
private val labelledBuild = Regex("""([0-9]+[.][0-9]+(?:[.][0-9]+)?)-(?:pr|dev)[.][0-9]+""")

internal fun reminderVersion(installed: String): String =
    labelledBuild.matchEntire(installed)?.groupValues?.get(1) ?: installed

internal data class NewsTime(val wall: Long, val elapsed: Long, val boot: Int, val hour: Int, val automatic: Boolean)
internal data class NewsRelease(
    val version: String, val code: Long, val hasNotes: Boolean, val known: Boolean, val used: List<String>,
)

/** The row is loaded and replaced in the same transaction as the unique success receipt. */
internal class NewsPolicy(encoded: String? = null) {
    private val row = if (encoded == null) JSONObject() else JSONObject(encoded)
    var enabled = if (encoded == null) true else row.optBoolean("enabled")
    var count = row.optLong("count")
    private var strikes = row.optInt("strikes")
    val locked get() = strikes >= 2
    val version: String get() = row.optString("version")
    val known: Boolean get() = row.optBoolean("known")
    val card: String? get() = row.optString("card").ifEmpty { null }
    val token: String? get() = row.optString("token").ifEmpty { null }

    fun encode(): String = row.put("enabled", enabled).put("count", count).put("strikes", strikes).toString()

    fun clear() {
        row.remove("card")
        row.remove("token")
    }

    fun setSwitch(on: Boolean) {
        enabled = on && !locked
        if (!enabled) clear()
    }

    private fun flag(kind: String, release: String) = if (kind == "notes") "notes:$release" else "used:$kind"

    fun use(kind: String, release: String) {
        if (kind !in listOf("community", "support", "browser", "video", "watches", "notes")) return
        row.put(flag(kind, release), true)
        if (card == kind && (kind != "notes" || version == release)) clear()
    }

    fun answer(id: String, action: String): Boolean {
        val kind = card ?: return false
        if (token != id) return false
        when (action) {
            "later" -> {
                strikes++
                if (locked) enabled = false
            }
            "clear" -> Unit
            "open", "star", "sponsor" -> {
                if (action != "open" && kind != "support") return false
                strikes = 0
                if (kind in listOf("community", "support", "notes")) use(kind, version)
            }
            else -> return false
        }
        clear()
        return true
    }

    /** Last check after commit, still under the same monitor as switch and token changes. */
    fun canHandOff(id: String, now: NewsTime, allowed: Boolean): Boolean =
        allowed && enabled && !locked && known && token == id && now.hour in 8..21 &&
            now.boot == row.getInt("boot") && now.wall >= row.getLong("wall") &&
            now.elapsed >= row.getLong("elapsed")

    fun cooled(now: NewsTime): Boolean {
        if (now.boot < 0 || now.wall <= 0 || now.elapsed < 0) return false
        if (!row.has("wall")) return true
        val gap = 336L * 60 * 60 * 1000
        val boot = row.getInt("boot")
        if (now.wall - row.getLong("wall") < gap || now.boot < boot) return false
        return if (now.boot == boot) now.elapsed - row.getLong("elapsed") >= gap
        else now.automatic && row.getBoolean("automatic")
    }

    /** A skipped count or version is still consumed. A release never replaces a visible milestone. */
    fun decide(fresh: Boolean, allowed: Boolean, release: NewsRelease?, now: NewsTime, id: String, unavailable: Set<String> = emptySet()): String? {
        if (fresh) count++
        var notes = false
        if (release != null) {
            val v = release.version
            val highest = row.optLong("highest")
            if (v != version && card == "notes") clear()
            notes = version.isNotEmpty() && release.code > highest && !row.has("seen:$v") && release.hasNotes
            row.put("highest", maxOf(highest, release.code)).put("seen:$v", true)
                .put("version", v).put("known", release.known)
            for (key in release.used) use(key, v)
        }
        if (!allowed || !enabled || locked || !known || count < 5 || card != null ||
            now.hour !in 8..21 || !cooled(now)) return null
        fun unused(key: String) = key !in unavailable && !row.has(flag(key, version))
        val hit = if (!fresh) null else when (count) {
            5L -> "community".takeIf(::unused)
            20L -> listOf("browser", "video", "watches").firstOrNull(::unused)
            50L -> "support".takeIf(::unused)
            else -> null
        }
        val choice = hit ?: "notes".takeIf { notes && unused(it) } ?: return null
        row.put("card", choice).put("token", id).put("wall", now.wall).put("elapsed", now.elapsed)
            .put("boot", now.boot).put("automatic", now.automatic)
        return choice
    }
}

/** Caller owns the transaction. A replay may reconcile the slot, but can never advance the count. */
internal fun <T> consumeNewsReceipt(
    receipt: String?,
    read: (String) -> String?,
    insert: (String, String) -> Unit,
    save: (String) -> Unit,
    change: (NewsPolicy, Boolean) -> T,
): T {
    val before = read("state")
    val policy = NewsPolicy(before)
    val fresh = receipt != null && read(receipt) == null
    if (fresh && receipt != null) insert(receipt, "1")
    val result = change(policy, fresh)
    val after = policy.encode()
    if (before != after) save(after)
    return result
}

/** Only two committed refusals can report a permanent lock. */
internal fun newsStatus(state: NewsPolicy?, blocked: Boolean): Map<String, Any> =
    if (state == null) mapOf("ok" to false, "code" to "INTERNAL", "message" to "Couldn’t check reminders.")
    else mapOf("enabled" to state.enabled, "locked" to state.locked, "channelBlocked" to blocked)
