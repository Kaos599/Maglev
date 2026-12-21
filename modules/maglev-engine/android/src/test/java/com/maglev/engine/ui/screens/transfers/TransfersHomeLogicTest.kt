package com.maglev.engine.ui.screens.transfers

import com.maglev.engine.ui.data.DebridRow
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.TorrentRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Transfers home's pure decisions: filters, counts, sorting, the merged list, the
 * not-started group, empty states, a link download's status and actions, and the formatters.
 *
 * The expected values are the TypeScript functions' own answers; scripts/test-compose-transfers.js
 * reads the format vectors in this file and re-runs them through constants/format.ts, so a
 * formatter that changes on either side fails the other.
 */
class TransfersHomeLogicTest {
    // ---- row builders: one named argument per field a test reads ----

    private fun torrent(
        id: String = "t1",
        name: String = "Ubuntu",
        state: String = "DOWNLOADING",
        pausedBy: String? = null,
        finished: Boolean = false,
        progressPercent: Double = 10.0,
        downloadSpeedBytes: Long = 0,
        uploadSpeedBytes: Long = 0,
        downloadedBytes: Long = 0,
        totalSizeBytes: Long = 1000,
        includedBytes: Long = 0,
        etaSeconds: Long = 100,
        ratio: Double = 0.0,
        peersConnected: Int = 0,
        addedAt: Long = 1000,
        finishedAt: Long = 0,
        health: String? = null,
        missingFiles: Int = 0,
        allSkipped: Boolean = false,
        notStarted: Boolean = false,
        activeSecs: Long = 0,
    ): TorrentRow =
        TorrentRow(
            id = id, name = name, state = state, pausedBy = pausedBy, finished = finished,
            downloadSpeedBytes = downloadSpeedBytes, uploadSpeedBytes = uploadSpeedBytes,
            progressPercent = progressPercent, downloadedBytes = downloadedBytes, uploadedBytes = 0,
            totalSizeBytes = totalSizeBytes, etaSeconds = etaSeconds, peersConnected = peersConnected, peersMobile = 0,
            peersTotal = null, seedsConnected = null, ratio = ratio, seedDurationSeconds = 0,
            notStarted = notStarted, allowedAnyway = false, error = null, outputFolder = "", addedAt = addedAt,
            downLimitBps = 0, upLimitBps = 0, stopWhenDone = null, moveProgress = null, health = health,
            includedBytes = includedBytes, allSkipped = allSkipped, mainFile = null, readyFiles = null,
            missingFiles = missingFiles, takingOver = false, heldBytes = downloadedBytes, webSeeds = 0,
            resolvingSecs = null, activeSecs = activeSecs, finishedAt = finishedAt, sessionBytes = 0, bytesWifi = 0,
            bytesMobile = 0, boostMobileBytes = 0, stalledSecs = null, sortedInto = null, sortFallback = false,
            copyFailed = false, stats = null,
        )

    private fun download(
        id: String = "d1",
        name: String = "clip.mp4",
        state: String = "downloading",
        pausedBy: String? = null,
        size: Long? = 1000,
        downloaded: Long = 100,
        downBps: Long = 0,
        etaSeconds: Long = 100,
        debridJobId: String? = null,
        copyPending: Boolean = false,
        copyFailed: Boolean = false,
        fileMissing: Boolean = false,
        notStarted: Boolean = false,
        errorCode: String? = null,
        errorMessage: String? = null,
        stalled: Boolean = false,
        addedAt: Long = 1000,
        finishedAt: Long = 0,
        stream: Boolean = false,
    ): DownloadRow =
        DownloadRow(
            id = id, name = name, state = state, pausedBy = pausedBy, urlDisplay = "https://example.com/$name",
            secretLink = false, size = size, downloaded = downloaded, downBps = downBps, etaSeconds = etaSeconds, resumable = true,
            folder = "", addedAt = addedAt, errorCode = errorCode, errorMessage = errorMessage, errorHttpStatus = null,
            copyPending = copyPending,
            copyFailed = copyFailed, fileMissing = fileMissing, muxNeeded = false, muxProgress = null,
            notStarted = notStarted, allowedAnyway = false, debridJobId = debridJobId, stalled = stalled, notice = null,
            segmentsActive = 1, segmentsMobile = 0,
            stream = if (stream) com.maglev.engine.ui.data.DownloadStream("hls", 1, 10) else null,
            finishedAt = finishedAt, activeSecs = 0, existing = null, pageUrl = null, fromRead = false,
            keepsPause = false, unprovenWhole = false, linkNotKept = false, audioConvert = null, sortFallback = false,
        )

    private fun debrid(id: String = "b1", phase: String = "downloading", totalSize: Long? = 1000): DebridRow =
        DebridRow(
            id = id, service = "torbox", name = "job", phase = phase, cloudProgress = null, noPeers = false,
            totalSize = totalSize, errorCode = null, errorMessage = null, retryAtMs = null, stillOnService = true,
            addedByMaglev = true, addedAt = 1000,
        )

    // ---- filters ----

    @Test
    fun everyFilterHoldsItsRows() {
        val downloading = torrent()
        val seeding = torrent(id = "t2", state = "SEEDING")
        val paused = torrent(id = "t3", state = "PAUSED", pausedBy = "user")
        val errored = torrent(id = "t4", state = "ERROR")

        assertTrue(matchesFilter(downloading, TransferFilter.All))
        assertTrue(matchesFilter(downloading, TransferFilter.Downloading))
        assertFalse(matchesFilter(downloading, TransferFilter.Seeding))
        assertTrue(matchesFilter(seeding, TransferFilter.Seeding))
        assertTrue("a seeding torrent is Done too", matchesFilter(seeding, TransferFilter.Done))
        assertTrue(matchesFilter(paused, TransferFilter.Paused))
        assertFalse("a paused torrent is not Done", matchesFilter(paused, TransferFilter.Done))
        assertTrue(matchesFilter(errored, TransferFilter.Errors))
    }

    @Test
    fun aFinishedSeedLimitStopIsDoneNotPaused() {
        val stopped = torrent(state = "PAUSED", pausedBy = "seed_limit", finished = true)
        assertFalse(matchesFilter(stopped, TransferFilter.Paused))
        assertTrue(matchesFilter(stopped, TransferFilter.Done))
    }

    @Test
    fun aSeedMeteredStopIsDoneNotPaused() {
        val metered = torrent(state = "PAUSED", pausedBy = "seed_metered", finished = true)
        assertFalse(matchesFilter(metered, TransferFilter.Paused))
        assertTrue(matchesFilter(metered, TransferFilter.Done))
    }

    @Test
    fun missingFilesNeverReadDone() {
        val gone = torrent(state = "SEEDING", health = "files_missing", missingFiles = 2)
        assertFalse(matchesFilter(gone, TransferFilter.Done))
        assertTrue(matchesFilter(gone, TransferFilter.Paused))
        assertTrue(matchesFilter(gone, TransferFilter.All))
    }

    @Test
    fun aDownloadSitsUnderItsOwnFilter() {
        val running = download()
        val waiting = download(state = "finished", copyPending = true)
        val copying = download(id = "d2", state = "finished", copyFailed = true)
        val done = download(id = "d3", state = "finished")
        val broken = download(id = "d4", state = "needs_link")
        val paused = download(id = "d5", state = "paused")

        assertTrue(downloadMatchesFilter(running, TransferFilter.Downloading))
        assertTrue("a copy still moving is Downloading", downloadMatchesFilter(waiting, TransferFilter.Downloading))
        assertFalse("a copy still moving is not Done", downloadMatchesFilter(waiting, TransferFilter.Done))
        assertTrue("a failed copy is an Error", downloadMatchesFilter(copying, TransferFilter.Errors))
        assertTrue(downloadMatchesFilter(done, TransferFilter.Done))
        assertTrue(downloadMatchesFilter(broken, TransferFilter.Errors))
        assertTrue(downloadMatchesFilter(paused, TransferFilter.Paused))
        assertFalse("a link download never seeds", downloadMatchesFilter(done, TransferFilter.Seeding))
    }

    @Test
    fun aDebridJobSitsUnderOneFilter() {
        val kids = listOf(download(state = "finished"))
        assertEquals(TransferFilter.Done, debridFilterOf(DebridItem(debrid(phase = "removing"), kids)))
        assertEquals(TransferFilter.Paused, debridFilterOf(DebridItem(debrid(phase = "ask"), emptyList())))
        assertEquals(TransferFilter.Errors, debridFilterOf(DebridItem(debrid(phase = "limit"), emptyList())))
        assertEquals(TransferFilter.Paused, debridFilterOf(DebridItem(debrid(), listOf(download(state = "paused")))))
        assertEquals(TransferFilter.Downloading, debridFilterOf(DebridItem(debrid(), listOf(download()))))
        assertFalse(debridMatchesFilter(DebridItem(debrid(), emptyList()), TransferFilter.Seeding))
    }

    @Test
    fun countsUseTheSameRuleAsTheList() {
        val counts =
            countByFilter(
                list = listOf(torrent(), torrent(id = "t2", state = "SEEDING"), torrent(id = "t3", state = "ERROR")),
                downloads = listOf(download(), download(id = "d2", state = "finished")),
                debrid = listOf(DebridItem(debrid(), listOf(download()))),
            )
        assertEquals(6, counts[TransferFilter.All])
        assertEquals(3, counts[TransferFilter.Downloading])
        assertEquals(1, counts[TransferFilter.Seeding])
        assertEquals(0, counts[TransferFilter.Paused])
        assertEquals(2, counts[TransferFilter.Done])
        assertEquals(1, counts[TransferFilter.Errors])
    }

    // ---- sorting ----

    @Test
    fun namesSortNaturally() {
        assertTrue(naturalCompare("Episode 2", "Episode 10") < 0)
        assertEquals(0, naturalCompare("Ubuntu", "ubuntu"))
        assertTrue(naturalCompare("a", "b") < 0)
    }

    @Test
    fun recentSortPutsTheNewestFirstAndUnknownTimesLast() {
        val older = torrent(id = "a", addedAt = 10)
        val newer = torrent(id = "b", addedAt = 20, finishedAt = 30)
        val noTime = torrent(id = "c", addedAt = 0, finishedAt = 0)
        val sorted = sortTorrents(listOf(older, noTime, newer), TransferSort(SortKey.Recent, SortDir.Desc))
        assertEquals(listOf("b", "a", "c"), sorted.map { it.id })
        val asc = sortTorrents(listOf(older, noTime, newer), TransferSort(SortKey.Recent, SortDir.Asc))
        assertEquals(listOf("a", "b", "c"), asc.map { it.id })
    }

    @Test
    fun anUnknownEtaSortsLastAscending() {
        val known = torrent(id = "a", etaSeconds = 10)
        val unknown = torrent(id = "b", etaSeconds = 0)
        val sorted = sortTorrents(listOf(unknown, known), TransferSort(SortKey.Eta, SortDir.Asc))
        assertEquals(listOf("a", "b"), sorted.map { it.id })
    }

    @Test
    fun theMergedListHasOneKeyPerRow() {
        val merged = mergeTransfers(
            torrents = listOf(torrent(id = "T")),
            downloads = listOf(download(id = "D")),
            sort = TransferSort(SortKey.Name, SortDir.Asc),
            debrid = listOf(DebridItem(debrid(id = "B"), emptyList())),
        )
        assertEquals(setOf("t:T", "d:D", "b:B"), merged.map { it.key }.toSet())
    }

    // ---- the list's grouping ----

    @Test
    fun notStartedRowsMoveToTheTopUnderOneHeader() {
        val items = listOf(TransferItem.Torrent(torrent(id = "a")), TransferItem.Download(download(id = "b", notStarted = true)))
        val rows = groupNotStarted(items)
        assertTrue(rows.first() is TransferListRow.NotStarted)
        val header = rows.first() as TransferListRow.NotStarted
        assertEquals(listOf(QueuedRow("download", "b")), header.rows)
        assertEquals(listOf("g:not-started", "d:b", "t:a"), rows.map { it.key })
    }

    @Test
    fun noNotStartedRowsKeepsTheList() {
        val items = listOf(TransferItem.Torrent(torrent()))
        assertEquals(listOf("t:t1"), groupNotStarted(items).map { it.key })
    }

    @Test
    fun theHeaderIsReusedWhileTheGroupHoldsTheSameRows() {
        val items = listOf(TransferItem.Download(download(id = "b", notStarted = true)))
        val first = groupNotStarted(items).first() as TransferListRow.NotStarted
        val second = groupNotStarted(items, first).first()
        assertTrue("same object, so the header does not redraw", first === second)
    }

    // ---- debrid pairing and finished rows ----

    @Test
    fun splitPairsChildrenAndKeepsTheRestPlain() {
        val split = splitDebridChildren(
            jobs = listOf(debrid(id = "job"), debrid(id = "cancelled", phase = "cancelled")),
            downloads = listOf(download(id = "kid", debridJobId = "job"), download(id = "orphan", debridJobId = "cancelled")),
        )
        assertEquals(listOf("job"), split.rows.map { it.job.id })
        assertEquals(listOf("kid"), split.rows.first().children.map { it.id })
        assertEquals("a cancelled job's children are ordinary rows", listOf("orphan"), split.plain.map { it.id })
    }

    @Test
    fun finishedRowsCountEachKind() {
        val done =
            finishedTransfers(
                list = listOf(torrent(state = "SEEDING"), torrent(id = "x", state = "ERROR")),
                downloads = listOf(download(state = "finished"), download(id = "y", state = "paused")),
                debrid = listOf(DebridItem(debrid(phase = "done"), emptyList())),
            )
        assertEquals(3, done.count)
        assertEquals(listOf("t1"), done.torrents)
        assertEquals(listOf("d1"), done.downloads)
        assertEquals(listOf("b1"), done.debrid)
    }

    // ---- empty states ----

    @Test
    fun theEmptyStateTeachesWhenThereIsNothing() {
        assertTrue(emptyStateOf(nothingHere = true, shownRows = 0, filter = TransferFilter.All, query = "") is TransfersEmpty.Teaching)
    }

    @Test
    fun noMatchSaysWhichFilterOrSearch() {
        val byFilter = emptyStateOf(false, 0, TransferFilter.Downloading, "") as TransfersEmpty.NoMatch
        assertEquals("No downloading transfers", byFilter.title)
        assertEquals("Pick another filter to see more.", byFilter.body)
        assertTrue(byFilter.filtering)
        val byQuery = emptyStateOf(false, 0, TransferFilter.All, "  ubuntu ") as TransfersEmpty.NoMatch
        assertEquals("No matching transfers", byQuery.title)
        assertEquals("Try a different search.", byQuery.body)
        assertNull(emptyStateOf(false, 2, TransferFilter.All, ""))
    }

    // ---- selection ----

    @Test
    fun selectionKeysCarryTheirKind() {
        assertEquals("t:abc", selectionKey('t', "abc"))
        val split = splitSelection(setOf("t:1", "d:2", "b:3", "t:4"))
        assertEquals(listOf("1", "4"), split.torrents)
        assertEquals(listOf("2"), split.downloads)
        assertEquals(listOf("3"), split.debrid)
        assertEquals(4, split.size)
    }

    // ---- clipboard ----

    @Test
    fun aCopiedMagnetIsOnlyNewWhenItIsNotAListedTorrent() {
        val magnet = "magnet:?xt=urn:btih:ABC123&dn=x"
        assertEquals("abc123", magnetHash(magnet))
        assertTrue(clipboardIsNew(magnet, dismissed = false, torrents = emptyList()))
        assertFalse("already in the list", clipboardIsNew(magnet, dismissed = false, torrents = listOf(torrent(id = "abc123"))))
        assertFalse("dismissed", clipboardIsNew(magnet, dismissed = true, torrents = emptyList()))
        assertFalse("nothing copied", clipboardIsNew(null, dismissed = false, torrents = emptyList()))
        assertNull(magnetHash("https://example.com/file.zip"))
    }

    // ---- layout decisions ----

    @Test
    fun theTopZoneAndTheClearRowFollowTheirThresholds() {
        assertTrue(atListTop(0f))
        assertTrue(atListTop(48f))
        assertFalse(atListTop(48.5f))
        assertFalse(stackClearRow(1.0f, 400))
        assertTrue(stackClearRow(1.29f, 400))
        assertTrue("1.15 on a narrow phone", stackClearRow(1.15f, 350))
        assertFalse(stackClearRow(1.15f, 360))
    }

    @Test
    fun cardHeightsFollowTheNameLines() {
        assertEquals(CardMinHeights(104, 36), cardMinHeights(2))
        assertEquals(CardMinHeights(122, 54), cardMinHeights(3))
        assertEquals("a full name reserves one line", CardMinHeights(86, 18), cardMinHeights(0))
        assertTrue(cardMinHeights(1, stackedActions = true).card >= STACKED_ACTIONS_MIN)
    }

    @Test
    fun theFileGlyphComesFromTheExtension() {
        assertEquals("file-video", downloadCardGlyph("movie.mkv", isStream = false))
        assertEquals("file-audio", fileGlyph("song.MP3"))
        assertEquals("file", fileGlyph("README"))
        assertEquals("a stream with no telling name is video", "file-video", downloadCardGlyph("stream", isStream = true))
    }

    // ---- formatters ----
    // These vectors are re-run through constants/format.ts by scripts/test-compose-transfers.js.

    @Test
    fun bytesFormatLikeTheTypeScript() {
        for ((value, expected) in BYTE_VECTORS) {
            assertEquals("formatBytes($value)", expected, formatBytes(value))
        }
    }

    @Test
    fun speedsFormatLikeTheTypeScript() {
        for ((value, expected) in SPEED_VECTORS) {
            assertEquals("formatSpeed($value)", expected, formatSpeed(value))
        }
    }

    @Test
    fun theEtaLabelHoldsWithinTenPercentOfTheSameStep() {
        assertEquals("<1 min", formatEtaLabel(30, null))
        assertEquals("2 min", formatEtaLabel(120, null))
        assertEquals("2 min", formatEtaLabel(125, "2 min"))
        assertEquals("3 min", formatEtaLabel(200, "2 min"))
        assertEquals("<1 min", formatEtaLabel(59, null))
        assertEquals("1 h 5 min", formatEtaLabel(3900, null))
        assertEquals("over a day", formatEtaLabel(90_000, null))
        assertEquals("—", formatEtaLabel(-1, null))
        assertEquals(30L, etaLabelSecs("<1 min"))
        assertEquals(120L, etaLabelSecs("2 min"))
    }

    @Test
    fun theCompactAmountKeepsOneUnitWhenItCan() {
        assertEquals("134/587 MB", formatCompactAmount(134L * 1024 * 1024, 587L * 1024 * 1024))
        assertEquals("820 MB/2.1 GB", formatCompactAmount(820L * 1024 * 1024, (2.1 * 1024 * 1024 * 1024).toLong()))
    }

    // ---- a link download's status ----

    @Test
    fun progressIsAReadableFraction() {
        val half = download(size = 2000, downloaded = 1000)
        assertEquals(0.5, downloadProgress(half), 0.0001)
        assertEquals("50 percent", downloadProgressLabel(half))
        val unknown = download(size = null, downloaded = 512)
        assertEquals(0.0, downloadProgress(unknown), 0.0001)
        assertTrue(isSizeUnknown(unknown))
        assertTrue(isIndeterminate(download(state = "resolving")))
        assertFalse(isIndeterminate(half))
        assertEquals("512 B so far", downloadProgressLabel(unknown))
        val done = download(state = "finished", size = 2048)
        assertEquals("done, 2.0 KB", downloadProgressLabel(done))
    }

    @Test
    fun aPausedRowSaysWhyAndKeepsItsPercent() {
        val paused = download(state = "paused", pausedBy = "user", downloaded = 500, size = 1000)
        val status = downloadStatus(paused)
        assertEquals("Paused", status.lead)
        assertEquals("50%", status.pct)
        assertEquals("500 B of 1000 B", status.value)
        assertEquals("muted", status.tone)
    }

    @Test
    fun aFlowingRowShowsTheSpeedAndAmount() {
        val running = download(downloaded = 100, size = 1000, downBps = 2048)
        val status = downloadStatus(running, etaLabel = "2 min")
        assertEquals("2 min left", status.lead)
        assertEquals("download", status.tone)
        assertEquals("2.00 KB/s", status.value)
        assertEquals("100 B of 1000 B", status.amount)
        assertEquals("speed", status.slot)
    }

    @Test
    fun aFinishedRowSaysDoneAndItsSize() {
        val status = downloadStatus(download(state = "finished", size = 2048))
        assertEquals("Done", status.lead)
        assertEquals("2.0 KB", status.value)
        assertEquals("accent", status.tone)
        val missing = downloadStatus(download(state = "finished", fileMissing = true, size = 10))
        assertEquals("File deleted outside Maglev", missing.lead)
        assertEquals("danger", missing.tone)
    }

    @Test
    fun anErrorRowSaysThePlainLine() {
        val status = downloadStatus(download(state = "error", errorCode = "NOT_A_FILE"))
        assertEquals("This link opens a web page, not a file", status.lead)
        assertEquals("danger", status.tone)
    }

    @Test
    fun theCardLabelCarriesNameStatusAndProgress() {
        val d = download(name = "clip.mp4", size = 100, downloaded = 50)
        val label = downloadCardLabel(d, downloadStatus(d))
        assertEquals("clip.mp4, Downloading · 50% · 50 B of 100 B, 50 percent", label)
        assertTrue(downloadCardLabel(d, downloadStatus(d), selectionMode = true, selected = true).endsWith(", selected"))
    }

    // ---- a link download's actions ----

    @Test
    fun theFirstActionIsTheCardButton() {
        assertEquals("Resume", downloadAction(download(state = "paused", pausedBy = "storage_full"))?.label)
        assertEquals("Pause", downloadAction(download())?.label)
        assertEquals("Retry", downloadAction(download(state = "error", errorCode = "NETWORK"))?.label)
        assertNull("a moving copy has no button", downloadAction(download(state = "finished", copyPending = true)))
        assertEquals("Open", downloadAction(download(state = "finished"))?.label)
    }

    @Test
    fun aGovernanceHoldOffersTheOverrideThenTheSetting() {
        val wifi = download(state = "paused", pausedBy = "wifi_only")
        assertEquals("Download now on mobile data", downloadAction(wifi)?.label)
        val ctx = BlockContext(blocks = listOf(ActiveBlock("vpn_required")))
        val actions = downloadActions(wifi, ctx)
        assertEquals("a second rule blocks the override", "Change in Settings", actions.first().label)
        assertEquals("/settings/network", actions.first().route)
    }

    @Test
    fun aSettingsActionKnowsItsRoute() {
        assertEquals("/settings/storage", actionRoute(DownloadActionKind.PickFolder, null))
        assertEquals("/settings/network", actionRoute(DownloadActionKind.OpenNetworkSettings, null))
        assertEquals("/settings/power", actionRoute(DownloadActionKind.OpenNetworkSettings, "/settings/power"))
        assertEquals("/free-space", actionRoute(DownloadActionKind.FreeSpace, null))
        assertNull(actionRoute(DownloadActionKind.Pause, null))
    }

    @Test
    fun everyErrorCodeLandsInItsKind() {
        assertEquals(ErrorKind.FolderGone, errorKind("STORAGE_UNAVAILABLE"))
        assertEquals(ErrorKind.AuthRequired, errorKind("AUTH_REQUIRED"))
        assertEquals(ErrorKind.ShareNoFile, errorKind("SHARE_GONE"))
        assertEquals(ErrorKind.Other, errorKind("SOMETHING_NEW"))
    }

    // ---- why a transfer is held ----

    @Test
    fun aHoldReasonIsTheTableLine() {
        assertEquals("Queued · 3 at a time", reasonFor("queued", BlockContext(queueLimit = 3))?.short)
        assertEquals("Queued", reasonFor("queued")?.short)
        assertEquals("No internet connection", reasonFor("offline")?.short)
        assertEquals("Storage full", reasonFor("storage_full")?.short)
        assertEquals("Waiting for Wi-Fi", reasonFor("wifi_only")?.short)
        assertEquals("Battery below 15%", reasonFor("battery", BlockContext(blocks = listOf(ActiveBlock("battery", thresholdPct = 15, levelPct = 10))))?.short)
        assertNull(reasonFor("not-a-hold"))
        assertNull(reasonFor(null))
    }

    @Test
    fun aWifiHoldWithNoNetworkNamesTheOfflineWait() {
        assertEquals("offline", displayHold("wifi_only", listOf(ActiveBlock("offline"))))
        assertEquals("wifi_only", displayHold("wifi_only", emptyList()))
        assertFalse(wifiOverrideAllowed(listOf(ActiveBlock("vpn_required"))))
        assertTrue(wifiOverrideAllowed(listOf(ActiveBlock("seed_metered"))))
    }

    // ---- the torrent and debrid card lines ----

    @Test
    fun aTorrentLineSaysWhatItIsDoing() {
        assertEquals("Done · Seeding", torrentSummary(torrent(state = "SEEDING")).lead)
        assertEquals("All files skipped", torrentSummary(torrent(state = "PAUSED", allSkipped = true)).lead)
        assertEquals("No internet connection", torrentSummary(torrent(state = "DOWNLOADING"), BlockContext(blocks = listOf(ActiveBlock("offline")))).lead)
        assertEquals("Connecting to peers", torrentSummary(torrent(state = "DOWNLOADING", downloadedBytes = 0)).lead)
        assertEquals("Connected to 2 peers, waiting for data", connectingLead(torrent(peersConnected = 2)))
        assertEquals("Queued", torrentSummary(torrent(state = "QUEUED")).lead)
        val finished = torrent(state = "PAUSED", pausedBy = "user", finished = true, downloadedBytes = 1000, totalSizeBytes = 1000, activeSecs = 60, finishedAt = 99)
        assertEquals("Done · Paused", torrentSummary(finished).lead)
    }

    @Test
    fun aFinishedLeadUsesTheEngineTime() {
        assertEquals("Done", doneLead(0, 0))
        assertEquals("Done in under 1 s", doneLead(0, 5))
        assertEquals("Done in 2 min 41 s", doneLead(161, 5))
        assertEquals("2 h 5 min", fmtTook(7500))
    }

    @Test
    fun aDebridLineNamesTheService() {
        val adding = debridStatus(DebridItem(debrid(phase = "adding"), emptyList()))
        assertEquals("Sending to TorBox", adding.lead)
        assertEquals("via TorBox", adding.value)
        assertTrue(adding.cloud)
        assertEquals("Downloaded", debridStatus(DebridItem(debrid(phase = "done"), emptyList())).lead)
        assertEquals("Your TorBox account is full", debridStatus(DebridItem(debrid(phase = "limit"), emptyList())).lead)
    }

    @Test
    fun onlyALinkIsAddable() {
        assertTrue(isAddableLink("magnet:?xt=urn:btih:abc"))
        assertTrue(isAddableLink("  https://example.com/file.zip "))
        assertFalse(isAddableLink("hello"))
        assertFalse(isAddableLink("https://"))
        assertFalse(isAddableLink("ftp://example.com/x"))
        assertFalse(isAddableLink("https://example.com/a b"))
    }

    private companion object {
        /** value to expected, shared with scripts/test-compose-transfers.js. */
        val BYTE_VECTORS = listOf(
            0L to "0 B",
            1L to "1 B",
            1024L to "1.0 KB",
            1536L to "1.5 KB",
            1048576L to "1.0 MB",
            432013312L to "412 MB",
            2254857830L to "2.1 GB",
        )
        val SPEED_VECTORS = listOf(
            0L to "0 B/s",
            512L to "512 B/s",
            1024L to "1.00 KB/s",
            2048L to "2.00 KB/s",
            625000L to "610 KB/s",
            2097152L to "2.00 MB/s",
        )
    }
}
