package com.maglev.engine.ui.data

import com.maglev.engine.debrid.DebridService
import com.maglev.engine.util.Json

/**
 * What the Settings hub shows, read from the same saved payloads the React Native screen's
 * hooks read (app/(tabs)/settings.tsx). One holder, one read of each key: a row never keeps its
 * own copy, so the hub, the Appearance screen and the tab bar can never disagree.
 *
 * The display strings (a summary, a limit label) are not made here: this is the data, and
 * SettingsHubLogic turns it into rows. Engine facts (storage, permissions) arrive from
 * [EngineStatusStore] and are copied in by the screen.
 */
internal data class HubData(
    // --- the one settings payload (maglev_settings) ---
    val mode: String = DEFAULT_MODE,
    val accent: String = DEFAULT_ACCENT,
    val downloadLimit: Long = 0,
    val uploadLimit: Long = 0,
    val maxActiveDownloads: Int = 3,
    val batteryCutoff: Int = 20,
    val chargingOnly: Boolean = false,
    val wifiOnly: Boolean = false,
    val downloadFolderName: String? = null,
    /** The chosen folder's mode (`posix` or `staging`), so a Save-to knows whether a subfolder can be named. */
    val downloadFolderMode: String? = null,
    /** settings.storage.defaultPath: the root when the engine has not answered a storage path yet. */
    val defaultStoragePath: String = "/storage/emulated/0/Download/Maglev",
    val sortByTypeEnabled: Boolean = true,
    val sortFolders: Map<String, String> = DEFAULT_SORT_FOLDERS,
    val savedFolders: List<String> = emptyList(),
    val subtitlesOn: Boolean = true,
    val debridEnabled: Boolean = false,
    val debridDownloadWith: String = "maglev",
    // --- the auxiliary prefs, one key each, exactly as the RN hooks keep them ---
    val browserAdBlock: Boolean = true,
    val videoType: String = "video",
    val streamQuality: String = "1080",
    val audioQuality: String = "best",
    val audioFormat: String = "best",
    val mp3Bitrate: String = "variable",
    /** Null when no search prefs are saved: the default provider list is not known here. */
    val searchEnabled: Int? = null,
    val feedEnabled: Boolean = false,
    val feedInterval: Int = 30,
    val feedRules: Int = 0,
    val downloadParts: Int = 8,
    val scheduleEnabled: Boolean = false,
    val scheduleRules: List<ScheduleRuleValue> = emptyList(),
    val watchCount: Int = 0,
    val updateAutoCheck: Boolean = true,
    val keepStats: Boolean = true,
    val debridServices: List<String> = emptyList(),
    val debridSignIn: Boolean = false,
    val appVersion: String = "",
    /** The "More below" pill was dismissed once; it never shows again. */
    val moreHintSeen: Boolean = false,
    // --- engine answers and other host state, copied in by the screen ---
    val assistantOn: Boolean = false,
    val storage: EngineStorage? = null,
    val permissions: EnginePermissions? = null,
    val configWarning: String? = null,
)

/** The part of a schedule rule the hub's summary line names. */
internal data class ScheduleRuleValue(val action: String, val start: String, val end: String)

// The keys are the React Native hooks' own; the comments name where each is read.
/** The seven type folder names a new install has (sortFolders.ts DEFAULT_SORT_FOLDERS). */
internal val DEFAULT_SORT_FOLDERS: Map<String, String> =
    linkedMapOf(
        "videos" to "Videos",
        "music" to "Music",
        "documents" to "Documents",
        "archives" to "Archives",
        "apps" to "Apps",
        "images" to "Images",
        "other" to "Other",
    )

/** utils/prefs/browser.ts KEY. */
internal const val BROWSER_PREFS_KEY = "maglev.browser.prefs.v1"

/** utils/prefs/search.ts KEY. */
internal const val SEARCH_PREFS_KEY = "maglev.search.prefs.v2"

/** utils/prefs/feedAutomation.ts KEY. */
internal const val FEEDS_AUTOMATION_KEY = "maglev.feeds.automation.v1"

/** utils/prefs/schedule.ts KEY. */
internal const val SCHEDULE_KEY = "maglev.schedule.v1"

/** utils/watch/storeCore.ts WATCH_KEY: a JSON array of watched titles. */
internal const val WATCHES_KEY = "maglev.watch.v1"

/** utils/prefs/update.ts KEY. */
internal const val UPDATE_PREFS_KEY = "maglev.update.prefs.v1"

/** utils/stats/prefs.ts STATS_PREFS_KEY. */
internal const val STATS_PREFS_KEY = "maglev.stats.prefs.v1"

/** utils/prefs/linkDownloads.ts KEY. */
internal const val LINK_DOWNLOADS_KEY = "maglev.linkDownloads.prefs.v1"

/** utils/prefs/moreHint.ts MORE_HINT_KEY: "1" once the "More below" pill was dismissed. */
internal const val MORE_HINT_KEY = "maglev.settings.moreHintSeen.v2"

/** A saved payload as a map, or null when it is missing or unreadable (the hook's defaults then). */
internal fun prefsObject(raw: String?): Map<String, Any?>? {
    if (raw.isNullOrBlank()) return null
    val parsed = Json.parseObject(raw)
    return if (parsed["ok"] == false) null else parsed
}

private fun Map<String, Any?>.string(key: String): String? = this[key] as? String

private fun Map<String, Any?>.bool(key: String): Boolean? = this[key] as? Boolean

private fun Map<String, Any?>.int(key: String): Int? = (this[key] as? Number)?.toInt()

private fun Map<String, Any?>.long(key: String): Long? = (this[key] as? Number)?.toLong()

private fun Map<String, Any?>.objectAt(key: String): Map<String, Any?>? {
    @Suppress("UNCHECKED_CAST")
    return this[key] as? Map<String, Any?>
}

/**
 * The fields the hub reads from the one settings payload. Every other field of the payload is
 * untouched: this only reads (nothing is written for a row that only shows a value).
 */
internal fun hubPayload(data: HubData, body: Map<String, Any?>, systemLight: Boolean = false): HubData {
    val appearance = appearanceOf(body, systemLight)
    val bandwidth = body.objectAt("bandwidth")
    val power = body.objectAt("power")
    val network = body.objectAt("network")
    val subtitles = body.objectAt("subtitles")
    val debrid = body.objectAt("debrid")
    val folder = body.objectAt("downloadFolder")
    val storage = body.objectAt("storage")
    val sort = storage?.objectAt("sortByType")
    return data.copy(
        mode = appearance.mode,
        accent = appearance.accent,
        downloadLimit = bandwidth?.long("downloadLimitBytesPerSec") ?: data.downloadLimit,
        uploadLimit = bandwidth?.long("uploadLimitBytesPerSec") ?: data.uploadLimit,
        maxActiveDownloads = bandwidth?.int("maxActiveDownloads") ?: data.maxActiveDownloads,
        batteryCutoff = power?.int("batteryCutoffThreshold") ?: data.batteryCutoff,
        chargingOnly = power?.bool("downloadOnlyWhileCharging") ?: data.chargingOnly,
        wifiOnly = network?.bool("wifiOnly") ?: data.wifiOnly,
        downloadFolderName = folder?.string("displayName"),
        downloadFolderMode = folder?.string("mode"),
        defaultStoragePath = storage?.string("defaultPath") ?: data.defaultStoragePath,
        sortByTypeEnabled = sort?.bool("enabled") ?: data.sortByTypeEnabled,
        sortFolders = sortFoldersOf(sort) ?: data.sortFolders,
        savedFolders = (storage?.get("savedFolders") as? List<*>)?.filterIsInstance<String>() ?: data.savedFolders,
        subtitlesOn = subtitles?.bool("enabled") ?: data.subtitlesOn,
        debridEnabled = debrid?.bool("enabled") ?: data.debridEnabled,
        debridDownloadWith = debrid?.string("downloadWith") ?: data.debridDownloadWith,
    )
}

/** The type folder names a saved Sort by type has; an unknown id keeps its default name. */
private fun sortFoldersOf(sort: Map<String, Any?>?): Map<String, String>? {
    val raw = sort?.objectAt("folders") ?: return null
    return DEFAULT_SORT_FOLDERS.mapValues { (id, fallback) -> raw.string(id)?.takeIf { it.isNotBlank() } ?: fallback }
}

/** utils/prefs/browser.ts: only the fields the hub's Video sites and Browser rows show. */
internal fun hubBrowserPrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    return data.copy(
        // `o.adBlock !== false`: missing means on.
        browserAdBlock = o.bool("adBlock") ?: true,
        videoType = o.string("videoType") ?: "video",
        streamQuality = o.string("streamQuality") ?: "1080",
        audioQuality = o.string("audioQuality") ?: "best",
        audioFormat = o.string("audioFormat") ?: "best",
        mp3Bitrate = o.string("mp3Bitrate") ?: "variable",
    )
}

/** utils/prefs/search.ts: the number of sources switched on, when a list is saved. */
internal fun hubSearchPrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    val enabled = o["enabled"] as? List<*> ?: return data
    return data.copy(searchEnabled = enabled.count { it is String })
}

/** utils/prefs/feedAutomation.ts: the same tolerant fields as normalize(). */
internal fun hubFeedPrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    val interval = o.int("intervalMins")
    return data.copy(
        feedEnabled = o.bool("enabled") == true,
        feedInterval = if (interval == 15 || interval == 60) interval else 30,
        feedRules = (o["rules"] as? List<*>).orEmpty().count { it is Map<*, *> && it["id"] is String },
    )
}

/** utils/prefs/schedule.ts: normalize() keeps only rules with an id, a start, an end and a valid action. */
internal fun hubSchedulePrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    val time = Regex("^([01]\\d|2[0-3]):([0-5]\\d)$")
    val rules =
        (o["rules"] as? List<*>).orEmpty().mapNotNull { item ->
            val rule = item as? Map<*, *> ?: return@mapNotNull null
            val start = rule["start"] as? String ?: return@mapNotNull null
            val end = rule["end"] as? String ?: return@mapNotNull null
            if (rule["id"] !is String || !time.matches(start) || !time.matches(end)) return@mapNotNull null
            ScheduleRuleValue(if (rule["action"] == "limit") "limit" else "pause", start, end)
        }
    return data.copy(scheduleEnabled = o.bool("enabled") == true, scheduleRules = rules)
}

/** utils/watch/storeCore.ts: the saved array's length, counting only entries normalize keeps (an id and a query), up to 20. */
internal fun hubWatchPrefs(data: HubData, raw: String?): HubData {
    if (raw.isNullOrBlank()) return data
    val count =
        Json.parseArray(raw).count {
            it is Map<*, *> && (it["id"] as? String)?.isNotEmpty() == true && (it["query"] as? String)?.trim()?.isNotEmpty() == true
        }
    return data.copy(watchCount = count.coerceAtMost(MAX_WATCHES))
}

/** utils/watch/logic.ts MAX_WATCHES. */
internal const val MAX_WATCHES = 20

/** utils/prefs/update.ts: `updateAutoCheck !== false` in normalize(). */
internal fun hubUpdatePrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    return data.copy(updateAutoCheck = o.bool("updateAutoCheck") ?: true)
}

/** utils/stats/prefs.ts: keepStats keeps its default unless a boolean was saved. */
internal fun hubStatsPrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    return data.copy(keepStats = o.bool("keepStats") ?: true)
}

/** utils/prefs/linkDownloads.ts: only one of the offered counts (1, 2, 4, 8, 16, 32), else the default 8. */
internal fun hubLinkPrefs(data: HubData, raw: String?): HubData {
    val o = prefsObject(raw) ?: return data
    val parts = o.int("downloadParts")
    return data.copy(downloadParts = if (parts != null && parts in PART_CHOICES) parts else 8)
}

/** utils/prefs/linkDownloads.ts PART_CHOICES. */
internal val PART_CHOICES = setOf(1, 2, 4, 8, 16, 32)

/** utils/prefs/moreHint.ts: the flag is the exact string "1". */
internal fun hubMoreHint(data: HubData, raw: String?): HubData = data.copy(moreHintSeen = raw == "1")

/** A debrid account answer as the hub's row reads it (DebridAccounts.accounts). */
internal fun debridRowOf(accounts: List<Map<String, Any?>>): Pair<List<String>, Boolean> {
    val connected = accounts.filter { it["connected"] == true }
    val names = connected.mapNotNull { DebridService.fromWire(it["service"] as? String ?: return@mapNotNull null)?.label }
    return names to connected.any { it["state"] == "sign_in" }
}

