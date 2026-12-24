package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.ProviderInfo
import com.maglev.engine.ui.screens.search.SEARCH_PROVIDERS
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.ui.screens.search.SortKey
import com.maglev.engine.ui.screens.search.TorznabConfig
import com.maglev.engine.util.Json

/**
 * The saved search preferences, read the way utils/prefs/search.ts normalizes them: the same
 * `maglev.search.prefs.v2` payload, the same tolerant defaults and the same one-time migrations.
 *
 * The store in SearchStore.kt owns reading and writing it; a screen never parses it itself. The
 * default source list comes from the generated provider catalog, so it is the RN list, not a copy.
 */

/** The kv key the React Native search store writes. */
internal const val SEARCH_PREFS_KEY = "maglev.search.prefs.v2"

/** The old recents-only key, read once when the main payload does not exist yet. */
internal const val SEARCH_LEGACY_RECENTS_KEY = "maglev.search.recents.v1"

/** The most recent searches kept (utils/prefs/search.ts MAX_RECENTS). */
internal const val MAX_RECENTS = 8

/** Sources that became defaults after first release; switched on once for a saved list. */
internal val LATER_DEFAULTS: List<String> = listOf("gutenberg", "librivox")

/** Sources that stopped being defaults; switched off once for a saved list. */
internal val REMOVED_DEFAULTS: List<String> = listOf("torrentscsv")

private fun strings(v: Any?): List<String> = (v as? List<*>)?.filterIsInstance<String>() ?: emptyList()

private fun number(v: Any?): Int? = (v as? Number)?.toInt()

private fun categories(v: Any?): List<Category> = strings(v).mapNotNull(Category::orNull)

private fun categoryRecord(v: Any?): Map<String, List<Category>> {
    val out = LinkedHashMap<String, List<Category>>()
    val map = v as? Map<*, *> ?: return out
    for ((key, value) in map) if (key is String && value is List<*>) out[key] = categories(value)
    return out
}

private fun stringRecord(v: Any?): Map<String, String> {
    val out = LinkedHashMap<String, String>()
    val map = v as? Map<*, *> ?: return out
    for ((key, value) in map) if (key is String && value is String && value.isNotEmpty()) out[key] = value
    return out
}

private fun torznabList(v: Any?): List<TorznabConfig> {
    val list = v as? List<*> ?: return emptyList()
    return list.mapNotNull { entry ->
        val x = entry as? Map<*, *> ?: return@mapNotNull null
        val id = x["id"] as? String ?: return@mapNotNull null
        val name = x["name"] as? String ?: return@mapNotNull null
        val url = x["url"] as? String ?: return@mapNotNull null
        TorznabConfig(id, name, url, categories(x["categories"]))
    }
}

private fun clearanceList(v: Any?): List<Clearance> {
    val list = v as? List<*> ?: return emptyList()
    return list.mapNotNull { entry ->
        val x = entry as? Map<*, *> ?: return@mapNotNull null
        val host = (x["host"] as? String)?.lowercase()?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
        val userAgent = (x["userAgent"] as? String)?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
        Clearance(host, userAgent, (x["at"] as? Number)?.toLong() ?: 0)
    }
}

/**
 * Tolerant parse: unknown or missing fields fall back to defaults. `enabled` missing means "seed
 * from defaults". [legacyRecents] is the old recents key, read only when nothing was saved yet.
 */
internal fun normalizeSearchPrefs(
    raw: Map<String, Any?>?,
    legacyRecents: List<String> = emptyList(),
    catalog: List<ProviderInfo> = SEARCH_PROVIDERS,
): SearchPrefs {
    val o = raw ?: emptyMap()
    val defaultEnabled = catalog.filter { it.enabledByDefault }.map { it.id }
    val recents = (if (o["recents"] is List<*>) strings(o["recents"]) else legacyRecents).take(MAX_RECENTS)
    // Switch on each later default once for installs that saved a source list before it existed.
    val savedAdded = strings(o["defaultsAdded"])
    val hadList = o["enabled"] is List<*>
    val enabled = (if (hadList) strings(o["enabled"]) else defaultEnabled).toMutableList()
    for (id in LATER_DEFAULTS) {
        if (hadList && id !in savedAdded && id !in enabled) enabled.add(id)
    }
    val defaultsAdded = (savedAdded + LATER_DEFAULTS).distinct()
    // Switch off each removed default once for installs that saved a list while it was on.
    val savedRemoved = strings(o["defaultsRemoved"])
    for (id in REMOVED_DEFAULTS) {
        if (hadList && id !in savedRemoved) enabled.remove(id)
    }
    val defaultsRemoved = (savedRemoved + REMOVED_DEFAULTS).distinct()
    // An install that was never saved already has the new default; a saved one on "Most shared" moves once.
    val sortSaved = SortKey.orNull(o["sort"] as? String) ?: SortKey.BEST
    val migrated = o["sortMigrated"] == true || o.isEmpty()
    val sort = if (!migrated && sortSaved == SortKey.SEEDERS) SortKey.BEST else sortSaved
    val wait = number(o["waitSeconds"])
    val limit = number(o["limit"])
    val lines = number(o["resultNameLines"])
    val dismissed = (o["fixHintDismissedAt"] as? Number)?.toDouble()
    return SearchPrefs(
        enabled = enabled,
        useFor = categoryRecord(o["useFor"]),
        // A source the user added has its own address and never a mirror.
        mirrorOverride = stringRecord(o["mirrorOverride"]).filterKeys { !it.startsWith("torznab:") },
        adult = o["adult"] == true,
        adultInAll = o["adultInAll"] == true,
        trustedUploadersOnly = o["trustedUploadersOnly"] != false,
        warnUnsafe = o["warnUnsafe"] != false,
        watchRiskySources = o["watchRiskySources"] == true,
        waitSeconds = if (wait == 5 || wait == 15) wait else 8,
        limit = if (limit == 25 || limit == 100) limit else 50,
        hideDead = o["hideDead"] != false,
        resultNameLines = if (lines == 0 || lines == 1 || lines == 3) lines else 2,
        sort = sort,
        lastCategory = Category.orNull(o["lastCategory"] as? String) ?: Category.ALL,
        recents = recents,
        torznab = torznabList(o["torznab"]),
        clearances = clearanceList(o["clearances"]),
        needsCheck = strings(o["needsCheck"]).distinct(),
        fixHintDismissedAt = if (dismissed != null && dismissed.isFinite() && dismissed > 0) dismissed.toLong() else 0,
        defaultsAdded = defaultsAdded,
        defaultsRemoved = defaultsRemoved,
        sortMigrated = true,
    )
}

/**
 * The stored payload with the fields that changed between [prev] and [next] written into it.
 *
 * It is a read-modify-write of the one payload the app already keeps: every other key (the
 * clearances, a field this host does not know) stays exactly as it was. While the React Native
 * screen still runs, both stores cache the prefs in memory; one writer per field is the rule
 * until the JavaScript store is retired.
 */
internal fun searchPrefsJson(raw: String?, prev: SearchPrefs, next: SearchPrefs): String {
    val parsed = if (raw.isNullOrBlank()) emptyMap() else Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
    val out = LinkedHashMap<String, Any?>(parsed)
    fun put(key: String, before: Any?, after: Any?) {
        if (before != after) out[key] = after
    }
    put("enabled", prev.enabled, next.enabled)
    put("useFor", prev.useFor.mapValues { it.value.map(Category::wire) }, next.useFor.mapValues { it.value.map(Category::wire) })
    put("mirrorOverride", prev.mirrorOverride, next.mirrorOverride)
    put("adult", prev.adult, next.adult)
    put("adultInAll", prev.adultInAll, next.adultInAll)
    put("trustedUploadersOnly", prev.trustedUploadersOnly, next.trustedUploadersOnly)
    put("warnUnsafe", prev.warnUnsafe, next.warnUnsafe)
    put("watchRiskySources", prev.watchRiskySources, next.watchRiskySources)
    put("waitSeconds", prev.waitSeconds, next.waitSeconds)
    put("limit", prev.limit, next.limit)
    put("hideDead", prev.hideDead, next.hideDead)
    put("resultNameLines", prev.resultNameLines, next.resultNameLines)
    put("sort", prev.sort.wire, next.sort.wire)
    put("lastCategory", prev.lastCategory.wire, next.lastCategory.wire)
    put("recents", prev.recents, next.recents)
    put("torznab", prev.torznab.map(::torznabJson), next.torznab.map(::torznabJson))
    put("clearances", prev.clearances.map(::clearanceJson), next.clearances.map(::clearanceJson))
    put("needsCheck", prev.needsCheck, next.needsCheck)
    put("fixHintDismissedAt", prev.fixHintDismissedAt, next.fixHintDismissedAt)
    put("defaultsAdded", prev.defaultsAdded, next.defaultsAdded)
    put("defaultsRemoved", prev.defaultsRemoved, next.defaultsRemoved)
    put("sortMigrated", prev.sortMigrated, next.sortMigrated)
    return Json.toJson(out)
}

private fun torznabJson(t: TorznabConfig): Map<String, Any?> =
    linkedMapOf("id" to t.id, "name" to t.name, "url" to t.url, "categories" to t.categories.map(Category::wire))

private fun clearanceJson(c: Clearance): Map<String, Any?> =
    linkedMapOf("host" to c.host, "userAgent" to c.userAgent, "at" to c.at)

/** The payload after the one-time migrations, with the list they produced and their flags saved. */
internal fun migratedSearchPrefsJson(raw: String, prefs: SearchPrefs): String {
    val out = LinkedHashMap<String, Any?>(Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap())
    out["enabled"] = prefs.enabled
    out["defaultsAdded"] = prefs.defaultsAdded
    out["defaultsRemoved"] = prefs.defaultsRemoved
    out["sort"] = prefs.sort.wire
    out["sortMigrated"] = true
    return Json.toJson(out)
}
