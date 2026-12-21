package com.maglev.engine.ui.screens.settings.backup

import kotlin.math.max
import kotlin.math.roundToLong

/**
 * The Backup screen's pure model and decisions, with no Android or Compose types:
 * the parts of utils/backup/format.ts and utils/backup/statsOption.ts the screen reads, the
 * preview sentence, the restore result lines and the relative time.
 *
 * [BackupFile] is a read of an already-parsed backup file (the host parses and migrates the
 * JSON exactly as utils/backup/migrate.ts does, and hands the body here). This layer never
 * writes a backup or applies one: that is the host's, through [BackupHost].
 */

/** The kv keys a backup carries that this screen reads. The full list is PREF_KEYS in utils/backup/format.ts. */
internal object BackupPrefKeys {
    const val SEARCH = "maglev.search.prefs.v2"
    const val FEEDS = "maglev.feeds.list.v1"
    const val FEED_AUTOMATION = "maglev.feeds.automation.v1"
    const val SCHEDULE = "maglev.schedule.v1"
    const val ASSISTANT = "maglev.assistant.prefs.v1"
    const val BOOKMARKS = "maglev.browser.bookmarks.v1"
    const val WATCH = "maglev.watch.v1"
}

/**
 * One restore part. The first seven are the file's parts, in BACKUP_PARTS order; [STATS] is the
 * Backup screen's own optional tick and is never offered as a file part.
 */
internal enum class BackupPart(val wire: String, val label: String, val inBackupParts: Boolean = true) {
    SETTINGS("settings", BackupCopy.Parts.settings),
    SEARCH("search", BackupCopy.Parts.search),
    FEEDS("feeds", BackupCopy.Parts.feeds),
    SCHEDULE("schedule", BackupCopy.Parts.schedule),
    ASSISTANT("assistant", BackupCopy.Parts.assistant),
    TORRENTS("torrents", BackupCopy.Parts.torrents),
    DOWNLOADS("downloads", BackupCopy.Parts.downloads),
    STATS("stats", BackupCopy.IncludeStats.restore, inBackupParts = false),
    ;

    companion object {
        /** BACKUP_PARTS: the parts a backup offers, in the file's order. */
        val fileParts: List<BackupPart> = entries.filter { it.inBackupParts }

        fun fromWire(wire: String?): BackupPart? = entries.firstOrNull { it.wire == wire }
    }
}

/**
 * One parsed backup file, read from its JSON body. Only the fields this screen decides on are
 * exposed; [body] is the whole parsed document, which the host restores from.
 *
 * The counts are the file's own arrays: a torrent entry the parser dropped is already gone from
 * them, exactly as utils/backup/migrate.ts returns them.
 */
internal class BackupFile(val body: Map<String, Any?> = emptyMap()) {
    val created: Long = (body["created"] as? Number)?.toLong() ?: 0

    /** The parser always gives `settings` a value (null or an object); not-null is the same rule as `b.settings !== null`. */
    val hasSettings: Boolean = body["settings"] != null

    val prefs: Map<String, Any?> =
        (body["prefs"] as? Map<*, *>)?.entries?.associate { it.key.toString() to it.value } ?: emptyMap()

    val torrents: Int = (body["torrents"] as? List<*>)?.size ?: 0
    val downloads: Int = (body["downloads"] as? List<*>)?.size ?: 0
    val hasStats: Boolean = body["stats"] != null

    /** Debrid services connected on the old phone, by id; names only, a key never travels. */
    val debridServices: List<String> = strings(body["debridServices"])

    /** Type folders whose saved names were invalid and reverted to defaults while the file was read. */
    val resetSortFolders: List<String> = strings(body["resetSortFolders"])

    private fun strings(value: Any?): List<String> = (value as? List<*>)?.filterIsInstance<String>() ?: emptyList()
}

/** The summary previewSentence speaks. Same fields as BackupPreview in utils/backup/format.ts. */
internal data class BackupPreview(
    val torrents: Int = 0,
    val downloads: Int = 0,
    val hasSettings: Boolean = false,
    val searchSources: Int = 0,
    val feeds: Int = 0,
    val hasSchedule: Boolean = false,
    val hasAssistant: Boolean = false,
    val bookmarks: Int = 0,
    val created: Long = 0,
)

/** previewCounts in utils/backup/format.ts. */
internal fun previewCounts(b: BackupFile): BackupPreview {
    val search = b.prefs[BackupPrefKeys.SEARCH]
    var sources = 0
    if (search is Map<*, *>) {
        val enabledList = search["enabled"] as? List<*>
        val enabled = enabledList?.size ?: 0
        val own = (search["torznab"] as? List<*>)?.size ?: 0
        // A custom source is also listed in `enabled` as `torznab:<id>` when it is on; count each source once.
        val ids = LinkedHashSet<String>()
        enabledList?.forEach { if (it is String) ids += it }
        (search["torznab"] as? List<*>)?.forEach { t ->
            if (t is Map<*, *> && t["id"] is String) ids += "torznab:${t["id"]}"
        }
        sources = if (ids.isNotEmpty()) ids.size else enabled + own
    }
    val feeds = b.prefs[BackupPrefKeys.FEEDS]
    val marks = b.prefs[BackupPrefKeys.BOOKMARKS]
    return BackupPreview(
        torrents = b.torrents,
        downloads = b.downloads,
        hasSettings = b.hasSettings,
        searchSources = sources,
        feeds = (feeds as? List<*>)?.size ?: 0,
        hasSchedule = b.prefs.containsKey(BackupPrefKeys.SCHEDULE),
        hasAssistant = b.prefs.containsKey(BackupPrefKeys.ASSISTANT),
        bookmarks = (marks as? List<*>)?.size ?: 0,
        created = b.created,
    )
}

/** previewSentence in utils/backup/format.ts: "This backup has 12 torrents, 3 downloads and your settings." */
internal fun previewSentence(p: BackupPreview): String {
    val parts = mutableListOf<String>()
    if (p.torrents > 0) parts += BackupCopy.torrentCount(p.torrents)
    if (p.downloads > 0) parts += BackupCopy.downloadCount(p.downloads)
    if (p.hasSettings) parts += BackupCopy.yourSettings
    if (p.searchSources > 0) parts += BackupCopy.searchSourceCount(p.searchSources)
    if (p.feeds > 0) parts += BackupCopy.feedCount(p.feeds)
    if (p.bookmarks > 0) parts += BackupCopy.bookmarkCount(p.bookmarks)
    if (parts.isEmpty()) return BackupCopy.previewEmpty
    val last = parts.removeAt(parts.lastIndex)
    return BackupCopy.previewHas(if (parts.isNotEmpty()) "${parts.joinToString(", ")} and $last" else last)
}

/** The parts a backup actually holds, so an empty one is not offered (availableParts in app/settings/backup.tsx). */
internal fun availableParts(b: BackupFile): List<BackupPart> {
    val p = previewCounts(b)
    return BackupPart.fileParts.filter { part ->
        when (part) {
            BackupPart.SETTINGS -> p.hasSettings
            BackupPart.SEARCH -> p.searchSources > 0
            BackupPart.FEEDS ->
                p.feeds > 0 ||
                    b.prefs.containsKey(BackupPrefKeys.FEED_AUTOMATION) ||
                    b.prefs.containsKey(BackupPrefKeys.WATCH)
            BackupPart.SCHEDULE -> p.hasSchedule
            BackupPart.ASSISTANT -> p.hasAssistant
            BackupPart.TORRENTS -> p.torrents > 0
            BackupPart.DOWNLOADS -> p.downloads > 0
            // The screen's own tick is offered apart from the file's parts.
            BackupPart.STATS -> false
        }
    }
}

/** Whether the picked file carries a stats section worth offering (statsOption.ts hasStats). */
internal fun hasStats(b: BackupFile): Boolean = b.hasStats

/** The parts to restore: the ticked ones, plus stats only when the file has them and they are ticked (statsOption.ts restoreParts). */
internal fun restoreParts(b: BackupFile, ticked: List<BackupPart>, statsTicked: Boolean): List<BackupPart> {
    val parts = ticked.toMutableList()
    if (statsTicked && hasStats(b)) parts += BackupPart.STATS
    return parts
}

/**
 * What a restore did, as the Done section reads it: the fields of RestoreResult in
 * utils/backup/import.ts the lines and the Start all button use.
 */
internal data class RestoreSummary(
    val torrentsAdded: Int = 0,
    val torrentsSkipped: Int = 0,
    val torrentsFailed: Int = 0,
    val downloadsAdded: Int = 0,
    val downloadsSkipped: Int = 0,
    val downloadsFailed: Int = 0,
    /** Video-site downloads handed to the queue: their pages are read and added afterwards. */
    val downloadsQueued: Int = 0,
    /** Video-site downloads an old backup kept no page link for. */
    val downloadsExpired: Int = 0,
    /** Debrid services connected on the old phone and not here. */
    val debridSignIn: List<String> = emptyList(),
    val defaultFolderCount: Int = 0,
    /** Engine ids added by this restore: what Start all resumes. */
    val addedTorrentIds: List<String> = emptyList(),
    val addedDownloadIds: List<String> = emptyList(),
    val addedQueueIds: List<String> = emptyList(),
    val resetSortFolders: List<String> = emptyList(),
) {
    /** Whether there is anything for Start all to resume. */
    val addedAny: Boolean get() = addedTorrentIds.size + addedDownloadIds.size + addedQueueIds.size > 0
}

/** The done lines of app/settings/backup.tsx, in its order, each already ending in a full stop where RN adds one. */
internal fun doneLines(r: RestoreSummary): List<String> {
    val lines = mutableListOf<String>()

    fun row(part: BackupPart, added: Int, skipped: Int, failed: Int) {
        if (added + skipped + failed <= 0) return
        val text = StringBuilder("${part.label}: ${BackupCopy.added(added)}")
        if (skipped > 0) text.append(", ${BackupCopy.skipped(skipped)}")
        if (failed > 0) text.append(", ${BackupCopy.failed(failed)}")
        lines += "$text."
    }
    row(BackupPart.TORRENTS, r.torrentsAdded, r.torrentsSkipped, r.torrentsFailed)
    row(BackupPart.DOWNLOADS, r.downloadsAdded, r.downloadsSkipped, r.downloadsFailed)
    if (r.downloadsQueued > 0) lines += "${BackupCopy.queued(r.downloadsQueued)}."
    if (r.downloadsExpired > 0) lines += "${BackupCopy.expired(r.downloadsExpired)}."
    for (service in r.debridSignIn) lines += "${BackupCopy.signInAgain(debridName(service))}."
    if (r.defaultFolderCount > 0) lines += "${BackupCopy.defaultFolder(r.defaultFolderCount)}."
    if (r.resetSortFolders.isNotEmpty()) {
        lines += BackupCopy.sortFoldersReset(r.resetSortFolders.map(::sortFolderName))
    }
    return lines
}

/** The debrid service's shown name (utils/debridCopy.ts DEBRID_NAMES); an unknown id reads as itself. */
internal fun debridName(service: String): String =
    when (service) {
        "torbox" -> "TorBox"
        "alldebrid" -> "AllDebrid"
        "realdebrid" -> "Real-Debrid"
        "offcloud" -> "Offcloud"
        else -> service
    }

/** The default folder name for a type-folder id (modules/maglev-engine/src/sortFolders.ts DEFAULT_SORT_FOLDERS). */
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

internal fun sortFolderName(id: String): String = DEFAULT_SORT_FOLDERS[id] ?: id

/** relativeTime in utils/feeds.ts: a short "when" for the last backup. */
internal fun relativeTime(ts: Long?, now: Long): String {
    if (ts == null) return ""
    val seconds = max(0L, ((now - ts) / 1000.0).roundToLong())
    if (seconds < 60) return BackupCopy.justNow
    val minutes = seconds / 60
    if (minutes < 60) return BackupCopy.minutesAgo(minutes)
    val hours = minutes / 60
    if (hours < 24) return BackupCopy.hoursAgo(hours)
    val days = hours / 24
    if (days < 30) return BackupCopy.daysAgo(days)
    val months = days / 30
    if (months < 12) return BackupCopy.monthsAgo(months)
    return BackupCopy.yearsAgo(months / 12)
}
