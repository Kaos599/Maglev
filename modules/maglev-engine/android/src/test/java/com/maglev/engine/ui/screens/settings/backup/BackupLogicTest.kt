package com.maglev.engine.ui.screens.settings.backup

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Backup screen's pure decisions, against the same cases utils/backup/format.ts and the
 * React Native screen answer: the preview sentence, which parts are offered, what a restore
 * asks for, the done lines and the relative time.
 */
class BackupLogicTest {
    private fun backup(
        settings: Boolean = false,
        prefs: Map<String, Any?> = emptyMap(),
        torrents: Int = 0,
        downloads: Int = 0,
        stats: Boolean = false,
        debrid: List<String> = emptyList(),
        resetSortFolders: List<String> = emptyList(),
    ) = BackupFile(
        mapOf(
            "created" to 1_700_000_000_000L,
            "settings" to if (settings) mapOf("appearance" to emptyMap<String, Any?>()) else null,
            "prefs" to prefs,
            "torrents" to List(torrents) { emptyMap<String, Any?>() },
            "downloads" to List(downloads) { emptyMap<String, Any?>() },
            "stats" to if (stats) mapOf("days" to 3) else null,
            "debridServices" to debrid,
            "resetSortFolders" to resetSortFolders,
        ),
    )

    @Test
    fun `the preview sentence lists what the file holds`() {
        assertEquals("This backup is empty.", previewSentence(BackupPreview()))
        assertEquals("This backup has 1 torrent.", previewSentence(BackupPreview(torrents = 1)))
        assertEquals(
            "This backup has 12 torrents, 3 downloads and your settings.",
            previewSentence(BackupPreview(torrents = 12, downloads = 3, hasSettings = true)),
        )
        assertEquals(
            "This backup has 2 search sources and 1 feed.",
            previewSentence(BackupPreview(searchSources = 2, feeds = 1)),
        )
        assertEquals("This backup has 4 bookmarks.", previewSentence(BackupPreview(bookmarks = 4)))
    }

    @Test
    fun `preview counts read the file's own arrays`() {
        val b = backup(settings = true, prefs = mapOf(BackupPrefKeys.FEEDS to listOf("a", "b"), BackupPrefKeys.SCHEDULE to mapOf("on" to true)), torrents = 2, downloads = 5)
        val p = previewCounts(b)
        assertEquals(2, p.torrents)
        assertEquals(5, p.downloads)
        assertTrue(p.hasSettings)
        assertEquals(2, p.feeds)
        assertTrue(p.hasSchedule)
        assertFalse(p.hasAssistant)
        assertEquals(1_700_000_000_000L, p.created)
    }

    @Test
    fun `a search source listed in enabled and in torznab counts once`() {
        val search =
            mapOf(
                "enabled" to listOf("torznab:a", "prowlarr"),
                "torznab" to listOf(mapOf("id" to "a"), mapOf("id" to "b")),
            )
        assertEquals(3, previewCounts(backup(prefs = mapOf(BackupPrefKeys.SEARCH to search))).searchSources)
    }

    @Test
    fun `without a usable id list the sources are enabled plus custom`() {
        val search = mapOf("enabled" to listOf(1, 2), "torznab" to listOf(mapOf("noId" to true)))
        assertEquals(3, previewCounts(backup(prefs = mapOf(BackupPrefKeys.SEARCH to search))).searchSources)
    }

    @Test
    fun `a search value that is not an object counts nothing`() {
        assertEquals(0, previewCounts(backup(prefs = mapOf(BackupPrefKeys.SEARCH to "oops"))).searchSources)
    }

    @Test
    fun `available parts are the ones the file holds, in file order`() {
        val b =
            backup(
                settings = true,
                prefs =
                    mapOf(
                        BackupPrefKeys.SEARCH to mapOf("enabled" to listOf("one")),
                        BackupPrefKeys.SCHEDULE to mapOf("on" to true),
                    ),
                torrents = 1,
            )
        assertEquals(
            listOf(BackupPart.SETTINGS, BackupPart.SEARCH, BackupPart.SCHEDULE, BackupPart.TORRENTS),
            availableParts(b),
        )
        assertEquals(emptyList<BackupPart>(), availableParts(backup()))
    }

    @Test
    fun `feeds are offered for their rules or watched titles even with no feed list`() {
        val rules = backup(prefs = mapOf(BackupPrefKeys.FEED_AUTOMATION to mapOf("on" to true)))
        val watched = backup(prefs = mapOf(BackupPrefKeys.WATCH to listOf("show")))
        assertEquals(listOf(BackupPart.FEEDS), availableParts(rules))
        assertEquals(listOf(BackupPart.FEEDS), availableParts(watched))
        assertEquals(emptyList<BackupPart>(), availableParts(backup(prefs = mapOf("other" to 1))))
    }

    @Test
    fun `stats are restored only when the file has them and they are ticked`() {
        val withStats = backup(stats = true)
        val without = backup()
        assertTrue(hasStats(withStats))
        assertFalse(hasStats(without))
        assertEquals(listOf(BackupPart.SETTINGS, BackupPart.STATS), restoreParts(withStats, listOf(BackupPart.SETTINGS), statsTicked = true))
        assertEquals(listOf(BackupPart.SETTINGS), restoreParts(withStats, listOf(BackupPart.SETTINGS), statsTicked = false))
        assertEquals(listOf(BackupPart.SETTINGS), restoreParts(without, listOf(BackupPart.SETTINGS), statsTicked = true))
    }

    @Test
    fun `the file parts keep BACKUP_PARTS order and the stats part is not one of them`() {
        assertEquals(
            listOf("settings", "search", "feeds", "schedule", "assistant", "torrents", "downloads"),
            BackupPart.fileParts.map { it.wire },
        )
        assertEquals(BackupPart.STATS, BackupPart.fromWire("stats"))
        assertEquals(null, BackupPart.fromWire("nope"))
    }

    @Test
    fun `done lines read the restore result in the RN order`() {
        assertEquals(emptyList<String>(), doneLines(RestoreSummary()))
        val lines =
            doneLines(
                RestoreSummary(
                    torrentsAdded = 2,
                    torrentsSkipped = 1,
                    torrentsFailed = 3,
                    downloadsAdded = 1,
                    downloadsQueued = 2,
                    downloadsExpired = 1,
                    debridSignIn = listOf("realdebrid", "unknownservice"),
                    defaultFolderCount = 2,
                    resetSortFolders = listOf("videos", "music"),
                ),
            )
        assertEquals(
            listOf(
                "Torrents: 2 added, 1 already here, skipped, 3 couldn't be added.",
                "Downloads: 1 added.",
                "2 video downloads are being read and will show in Downloads when they are ready.",
                "1 download couldn't be restored because its link expired.",
                "Sign in again to Real-Debrid.",
                "Sign in again to unknownservice.",
                "2 saved to the default folder, because the old folder isn't on this phone.",
                "Restored. Some folder names weren't valid, so Videos, Music went back to their defaults.",
            ),
            lines,
        )
    }

    @Test
    fun `one queued download is singular and one reset folder names its default`() {
        assertEquals(
            listOf(
                "1 video download is being read and will show in Downloads when it is ready.",
                "2 downloads couldn't be restored because their links expired.",
                "Restored. One folder name wasn't valid, so Images went back to its default.",
            ),
            doneLines(
                RestoreSummary(
                    downloadsQueued = 1,
                    downloadsExpired = 2,
                    resetSortFolders = listOf("images"),
                ),
            ),
        )
    }

    @Test
    fun `start all is offered only when the restore added something`() {
        assertFalse(RestoreSummary().addedAny)
        assertTrue(RestoreSummary(addedTorrentIds = listOf("t1")).addedAny)
        assertTrue(RestoreSummary(addedDownloadIds = listOf("d1")).addedAny)
        assertTrue(RestoreSummary(addedQueueIds = listOf("q1")).addedAny)
    }

    @Test
    fun `relative time follows the feed helper`() {
        val now = 1_700_000_000_000L
        assertEquals("", relativeTime(null, now))
        assertEquals("just now", relativeTime(now - 30_000, now))
        assertEquals("1 min ago", relativeTime(now - 60_000, now))
        assertEquals("59 min ago", relativeTime(now - 59 * 60_000, now))
        assertEquals("1 h ago", relativeTime(now - 60 * 60_000, now))
        assertEquals("23 h ago", relativeTime(now - 23 * 3_600_000, now))
        assertEquals("1 d ago", relativeTime(now - 24 * 3_600_000, now))
        assertEquals("29 d ago", relativeTime(now - 29L * 86_400_000, now))
        assertEquals("1 mo ago", relativeTime(now - 30L * 86_400_000, now))
        assertEquals("11 mo ago", relativeTime(now - 11L * 30 * 86_400_000, now))
        assertEquals("1 y ago", relativeTime(now - 12L * 30 * 86_400_000, now))
        // A future timestamp never reads negative.
        assertEquals("just now", relativeTime(now + 5_000, now))
    }

    @Test
    fun `the saved file name gets a break point after every dash and dot`() {
        assertEquals(
            "maglev-\u200B2026-\u200B12-\u200B21.\u200Bmaglev-\u200Bbackup.\u200Bjson",
            BackupCopy.exportDoneName("maglev-2026-12-21.maglev-backup.json"),
        )
    }

    @Test
    fun `debrid names and sort folders fall back to the id`() {
        assertEquals("TorBox", debridName("torbox"))
        assertEquals("Real-Debrid", debridName("realdebrid"))
        assertEquals("premiumize", debridName("premiumize"))
        assertEquals("Videos", sortFolderName("videos"))
        assertEquals("mystery", sortFolderName("mystery"))
    }
}
