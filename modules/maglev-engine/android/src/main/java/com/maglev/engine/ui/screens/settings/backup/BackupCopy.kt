package com.maglev.engine.ui.screens.settings.backup

/**
 * Every string the Backup screen shows, in the shape `backupCopy` has in constants/copy.ts:
 * the same words, the same order, nothing added. Enums hold no text of their own; they read
 * their label from here.
 *
 * The preview sentence and the done lines also live here: in the React Native app they come
 * from utils/backup/format.ts and the screen's own template strings, and this is their one
 * Kotlin home.
 */
internal object BackupCopy {
    const val title = "Backup and restore"

    /** The name of the queue a restore hands its video downloads to. */
    const val restoredQueueTitle = "Restored downloads"

    object Export {
        const val title = "Export backup"
        const val subtitle = "Save your settings, bookmarks and lists to one file."
    }

    object Restore {
        const val title = "Restore from backup"
        const val subtitle = "Pick a backup file from this phone."
    }

    object IncludeStats {
        const val title = "Include stats"
        const val restore = "Stats"
        const val note = "Stats include the names of what you downloaded and the sites they came from."
    }

    fun last(whenText: String): String = "Last backup $whenText"

    const val never = "No backup yet"
    const val secrets = "Passwords, API keys and tokens are never saved in a backup."
    const val notIncluded = "Downloaded files, browsing history, chat history and the crash log are not included."

    const val exportDone = "Backup saved"

    /** The file name goes in the body with break points after each dash and dot, so a narrow screen wraps it between words, not inside one. */
    fun exportDoneName(name: String): String = Regex("([-.])").replace(name, "$1\u200B")

    const val exportFailed = "Couldn't save the backup"
    const val exportFailedFolder = "That folder isn't there any more. Pick another one."
    const val exportFailedOther = "Try again, or pick another folder."
    const val readFailed = "Couldn't read that file"

    // Unused by the screen today, kept so the copy block stays one-to-one with constants/copy.ts.
    const val previewTitle = "Restore this backup"

    const val partsHeader = "What to restore"

    object Parts {
        const val settings = "Settings"
        const val search = "Search sources"
        const val feeds = "Feeds, rules and watched titles"
        const val schedule = "Schedule"
        const val assistant = "Assistant"
        const val torrents = "Torrents"
        const val downloads = "Downloads"
    }

    const val torrentsNote = "Torrents and downloads are added paused. Files are not in the backup, so Maglev checks the saved folder first."

    object SettingsConfirm {
        const val title = "Replace your settings?"
        const val body = "The settings in this backup replace the ones on this phone. Bookmarks are added to yours."
        const val action = "Replace and restore"
    }

    const val restoreAction = "Restore"
    const val restoring = "Restoring"
    const val doneTitle = "Restore finished"

    fun added(n: Int): String = "$n added"

    fun skipped(n: Int): String = "$n already here, skipped"

    fun failed(n: Int): String = "$n couldn't be added"

    fun queued(n: Int): String =
        if (n == 1) "1 video download is being read and will show in Downloads when it is ready"
        else "$n video downloads are being read and will show in Downloads when they are ready"

    fun expired(n: Int): String =
        if (n == 1) "1 download couldn't be restored because its link expired"
        else "$n downloads couldn't be restored because their links expired"

    fun signInAgain(name: String): String = "Sign in again to $name"

    const val openDebrid = "Open Debrid services"

    fun defaultFolder(n: Int): String = "$n saved to the default folder, because the old folder isn't on this phone"

    fun sortFoldersReset(defaults: List<String>): String =
        if (defaults.size == 1) {
            "Restored. One folder name wasn't valid, so " + defaults[0] + " went back to its default."
        } else {
            "Restored. Some folder names weren't valid, so " + defaults.joinToString(", ") + " went back to their defaults."
        }

    const val restartNote = "Some changes show after you restart Maglev."
    const val startAll = "Start all"

    fun started(n: Int): String = "Started $n"

    const val done = "Done"

    /** The screen's plain "Cancel" (a literal in app/settings/backup.tsx, not in backupCopy). */
    const val cancel = "Cancel"

    // ---- Preview sentence (utils/backup/format.ts previewSentence) ---------------------------

    const val yourSettings = "your settings"

    fun torrentCount(n: Int): String = count(n, "torrent", "torrents")

    fun downloadCount(n: Int): String = count(n, "download", "downloads")

    fun searchSourceCount(n: Int): String = count(n, "search source", "search sources")

    fun feedCount(n: Int): String = count(n, "feed", "feeds")

    fun bookmarkCount(n: Int): String = count(n, "bookmark", "bookmarks")

    private fun count(n: Int, one: String, many: String): String = "$n ${if (n == 1) one else many}"

    fun previewHas(items: String): String = "This backup has $items."

    const val previewEmpty = "This backup is empty."

    // ---- Last backup time (utils/feeds.ts relativeTime) --------------------------------------

    const val justNow = "just now"

    fun minutesAgo(n: Long): String = "$n min ago"

    fun hoursAgo(n: Long): String = "$n h ago"

    fun daysAgo(n: Long): String = "$n d ago"

    fun monthsAgo(n: Long): String = "$n mo ago"

    fun yearsAgo(n: Long): String = "$n y ago"
}
