package com.maglev.engine.ui.screens.download

import com.maglev.engine.ui.data.ActiveBlock
import com.maglev.engine.ui.data.AudioConvert
import com.maglev.engine.ui.data.DownloadStream
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.ExistingFileRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The download page's pure decisions, checked against the rules of the TypeScript sources it ports. */
class DownloadLogicTest {
    private fun row(
        state: String = "downloading",
        pausedBy: String? = null,
        size: Long? = 1000,
        downloaded: Long = 250,
        downBps: Long = 0,
        etaSeconds: Long = -1,
        resumable: Boolean = true,
        errorCode: String? = null,
        httpStatus: Int? = null,
        errorMessage: String? = null,
        finishedAt: Long = 0,
        activeSecs: Long = 0,
        existing: ExistingFileRow? = null,
        debridJobId: String? = null,
        secretLink: Boolean = false,
        pageUrl: String? = null,
        fromRead: Boolean = false,
        stream: DownloadStream? = null,
        keepsPause: Boolean = false,
        unprovenWhole: Boolean = false,
        linkNotKept: Boolean = false,
        notStarted: Boolean = false,
        stalled: Boolean = false,
        copyPending: Boolean = false,
        copyFailed: Boolean = false,
        fileMissing: Boolean = false,
        sortFallback: Boolean = false,
        sortedInto: String? = null,
        notice: String? = null,
        muxProgress: Int? = null,
        audioFormat: String? = null,
        downLimitBps: Long = 0,
        addedAt: Long = 0,
        urlDisplay: String = "https://example.com/file.zip",
        name: String = "file.zip",
        folder: String = "/storage/emulated/0/Download/Maglev",
        segmentsActive: Int = 0,
        segmentsMobile: Int = 0,
    ) = DownloadRow(
        id = "d1",
        name = name,
        state = state,
        pausedBy = pausedBy,
        urlDisplay = urlDisplay,
        size = size,
        downloaded = downloaded,
        downBps = downBps,
        etaSeconds = etaSeconds,
        resumable = resumable,
        folder = folder,
        addedAt = addedAt,
        errorCode = errorCode,
        errorMessage = errorMessage,
        copyPending = copyPending,
        copyFailed = copyFailed,
        fileMissing = fileMissing,
        muxNeeded = false,
        muxProgress = muxProgress,
        notStarted = notStarted,
        allowedAnyway = false,
        debridJobId = debridJobId,
        stalled = stalled,
        notice = notice,
        segmentsActive = segmentsActive,
        segmentsMobile = segmentsMobile,
        stream = stream,
        finishedAt = finishedAt,
        existing = existing,
        secretLink = secretLink,
        pageUrl = pageUrl,
        fromRead = fromRead,
        unprovenWhole = unprovenWhole,
        keepsPause = keepsPause,
        linkNotKept = linkNotKept,
        downLimitBps = downLimitBps,
        sortedInto = sortedInto,
        sortFallback = sortFallback,
        errorHttpStatus = httpStatus,
        activeSecs = activeSecs,
        audioConvert = audioFormat?.let { AudioConvert(format = it, kbps = 0, title = "", artist = "", coverPath = "", album = null, track = null, trackTotal = null, asIs = false) },
    )

    // ---- formatters -----------------------------------------------------------------------------

    @Test
    fun bytesUseOneDecimalBelowHundred() {
        assertEquals("0 B", formatBytes(0))
        assertEquals("512 B", formatBytes(512))
        assertEquals("1.0 KB", formatBytes(1024))
        assertEquals("3.2 MB", formatBytes(3_355_443))
        assertEquals("412 MB", formatBytes(432_013_312))
    }

    @Test
    fun speedKeepsThreeSignificantDigits() {
        assertEquals("0 B/s", formatSpeed(0))
        assertEquals("2.00 MB/s", formatSpeed(2_097_152))
        assertEquals("125 MB/s", formatSpeed(131_072_000))
    }

    @Test
    fun etaLabelsAreCoarseAndBandTheSameWay() {
        assertEquals("<1 min", etaLabel(30))
        assertEquals("3 min", etaLabel(185))
        assertEquals("1 h 5 min", etaLabel(3900))
        assertEquals("over a day", etaLabel(90_000))
        assertEquals("42s", formatEta(42))
        assertEquals("3m 5s", formatEta(185))
        assertEquals("2h 10m", formatEta(7800))
    }

    @Test
    fun tookAndDoneLead() {
        assertEquals("2 min 41 s", fmtTook(161))
        assertEquals("Done in 2 min 41 s", doneLead(161, 1_700_000_000))
        assertEquals("Done", doneLead(0, 0))
        assertEquals("Done in under 1 s", doneLead(0, 1_700_000_000))
    }

    @Test
    fun limitsUseTheSameWordsAsSettings() {
        assertEquals("Unlimited", formatLimit(0))
        assertEquals("512 KB/s", formatLimit(524_288))
        assertEquals("5 MB/s", formatLimit(5_242_880))
        assertEquals("7.5 MB/s", formatLimit(7_864_320))
        assertEquals("No limit", formatLimitMb(Double.POSITIVE_INFINITY))
        assertEquals(5_242_880L, mbToBps(5.0))
        assertEquals(0L, mbToBps(Double.POSITIVE_INFINITY))
        assertEquals(5.0, bpsToMb(5_242_880), 0.0001)
        assertEquals(2.5, parseMb("2,5")!!, 0.0001)
        assertNull(parseMb("0"))
        assertNull(parseMb("1001"))
        assertNull(parseMb("abc"))
    }

    @Test
    fun pathsDropTheStoragePrefix() {
        assertEquals("Download/Maglev", friendlyPath("/storage/emulated/0/Download/Maglev"))
        assertEquals("Download/Maglev", friendlyPath("/sdcard/Download/Maglev"))
        assertEquals("Maglev", rootFolderLeaf("Download/Maglev"))
        assertEquals("Maglev", rootFolderLeaf(""))
    }

    // ---- progress -------------------------------------------------------------------------------

    @Test
    fun progressIsClampedAndFinishedIsOne() {
        assertEquals(0.25, downloadProgress(row(size = 1000, downloaded = 250)), 0.0001)
        assertEquals(1.0, downloadProgress(row(state = "finished", size = 1000, downloaded = 999)), 0.0001)
        assertEquals(0.0, downloadProgress(row(size = null, downloaded = 500)), 0.0001)
    }

    @Test
    fun unknownSizeAndIndeterminateStates() {
        assertTrue(isSizeUnknown(row(size = null)))
        assertFalse(isSizeUnknown(row(state = "finished", size = null)))
        assertTrue(isIndeterminate(row(state = "resolving")))
        assertTrue(isIndeterminate(row(state = "verifying")))
        assertTrue(isIndeterminate(row(state = "downloading", size = null)))
        assertFalse(isIndeterminate(row(state = "downloading", size = 1000)))
    }

    @Test
    fun percentNeverReadsHundredUnlessFinished() {
        assertEquals("25%", percentText(row(size = 1000, downloaded = 250)))
        assertEquals("99%", percentText(row(size = 1000, downloaded = 999)))
        assertEquals("100%", percentText(row(state = "finished", size = 1000, downloaded = 1000)))
        assertEquals("—", percentText(row(size = null)))
    }

    @Test
    fun barToneFollowsTheCard() {
        assertEquals(BarTone.Download, barTone(row()))
        assertEquals(BarTone.Paused, barTone(row(state = "paused")))
        assertEquals(BarTone.Error, barTone(row(state = "error")))
        assertEquals(BarTone.Seed, barTone(row(state = "finished")))
        assertEquals(BarTone.Error, barTone(row(state = "finished", copyFailed = true)))
        assertEquals(BarTone.Download, barTone(row(state = "finished", copyPending = true)))
    }

    // ---- status ---------------------------------------------------------------------------------

    @Test
    fun downloadingWhileFlowingSaysTheSpeed() {
        val s = downloadStatus(row(downBps = 2_097_152, size = 1000, downloaded = 500, etaSeconds = 180), etaWords = "3 min")
        assertEquals("3 min left", s.lead)
        assertEquals("50%", s.pct)
        assertEquals("2.00 MB/s", s.value)
        assertEquals(DownloadTone.Download, s.tone)
    }

    @Test
    fun stalledSaysWaitingForTheServer() {
        val s = downloadStatus(row(stalled = true))
        assertEquals("Waiting for the server", s.lead)
        assertEquals(DownloadTone.Muted, s.tone)
    }

    @Test
    fun offlineWinsOverAStall() {
        val s = downloadStatus(row(stalled = true), listOf(ActiveBlock("offline")))
        assertEquals("No internet connection", s.lead)
    }

    @Test
    fun aPausedRuleSaysItsOwnWords() {
        assertEquals("Waiting for Wi-Fi", downloadStatus(row(state = "paused", pausedBy = "wifi_only")).lead)
        assertEquals("Paused", downloadStatus(row(state = "paused", pausedBy = "user")).lead)
        assertEquals("Storage full", downloadStatus(row(state = "paused", pausedBy = "storage_full")).lead)
    }

    @Test
    fun aNeedsLinkStateSaysHowToContinue() {
        assertEquals("Link expired · Paste new link", downloadStatus(row(state = "needs_link")).lead)
        assertEquals("Needs sign-in · Paste new link", downloadStatus(row(state = "needs_link", errorCode = "AUTH_REQUIRED")).lead)
        assertEquals("Site refused · Paste new link", downloadStatus(row(state = "needs_link", errorCode = "LINK_REFUSED")).lead)
        assertEquals("Getting a fresh link from TorBox", downloadStatus(row(state = "needs_link", debridJobId = "j1"), debridService = "torbox").lead)
    }

    @Test
    fun finishedSaysDoneIn() {
        val s = downloadStatus(row(state = "finished", finishedAt = 1_700_000_000, activeSecs = 161))
        assertEquals("Done in 2 min 41 s", s.lead)
        assertEquals(DownloadTone.Accent, s.tone)
    }

    @Test
    fun anErrorUsesItsPlainMessage() {
        assertEquals(DownloadCopy.lanAddressText, downloadStatus(row(state = "error", errorCode = "LAN_ADDRESS")).lead)
        assertEquals("Can't write to folder", downloadStatus(row(state = "error", errorCode = "PERMISSION")).lead)
        assertEquals("File doesn't match the checksum", downloadStatus(row(state = "error", errorCode = "CHECKSUM_MISMATCH")).lead)
    }

    // ---- captions -------------------------------------------------------------------------------

    @Test
    fun captionsExplainOnlyWhereTheLineIsShort() {
        assertEquals("Waiting for the server", downloadCaption(row(stalled = true)))
        assertEquals(DownloadCopy.folderGoneText, downloadCaption(row(state = "paused", pausedBy = "storage_unavailable")))
        assertNull(downloadCaption(row()))
        assertNotNull(downloadCaption(row(state = "error", errorCode = "NOT_A_FILE")))
    }

    // ---- actions --------------------------------------------------------------------------------

    @Test
    fun actionsFollowTheState() {
        assertEquals(listOf(DownloadActionKind.Pause), downloadActions(row()).map { it.kind })
        assertEquals(listOf(DownloadActionKind.Resume), downloadActions(row(state = "paused", pausedBy = "user")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.ResumeAnyway, DownloadActionKind.OpenNetworkSettings), downloadActions(row(state = "paused", pausedBy = "wifi_only")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.Pause), downloadActions(row(state = "queued")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.Open), downloadActions(row(state = "finished")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.DownloadAgain, DownloadActionKind.Remove), downloadActions(row(state = "finished", fileMissing = true)).map { it.kind })
        assertEquals(emptyList<DownloadActionKind>(), downloadActions(row(state = "finished", copyPending = true)).map { it.kind })
    }

    @Test
    fun aNeedsLinkOffersTheFieldAndARestartOnlyWhenWhole() {
        assertEquals(listOf(DownloadActionKind.NewLink), downloadActions(row(state = "needs_link")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.NewLink, DownloadActionKind.Restart), downloadActions(row(state = "needs_link", unprovenWhole = true)).map { it.kind })
        assertEquals(listOf(DownloadActionKind.Resume, DownloadActionKind.FreshLink, DownloadActionKind.NewLink), downloadActions(row(state = "needs_link", keepsPause = true, fromRead = true)).map { it.kind })
    }

    @Test
    fun aDebridFileGetsAFreshLinkFromItsJob() {
        assertEquals(listOf(DownloadActionKind.FreshLink), downloadActions(row(state = "needs_link", debridJobId = "j1")).map { it.kind })
    }

    @Test
    fun aPermissionErrorPicksAFolderAndRetries() {
        assertEquals(listOf(DownloadActionKind.PickFolder, DownloadActionKind.Retry), downloadActions(row(state = "error", errorCode = "PERMISSION")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.Retry), downloadActions(row(state = "error", errorCode = "NETWORK")).map { it.kind })
        assertEquals(listOf(DownloadActionKind.Restart), downloadActions(row(state = "error", errorCode = "FILE_CHANGED")).map { it.kind })
    }

    @Test
    fun newLinkIsOnlyForLinksThatCanTakeOne() {
        assertTrue(needsNewLink(row(state = "needs_link")))
        assertFalse(needsNewLink(row(state = "needs_link", debridJobId = "j1")))
        assertTrue(needsNewLink(row(state = "error", errorCode = "AUTH_REQUIRED")))
        assertFalse(needsNewLink(row(state = "error", errorCode = "NETWORK")))
    }

    // ---- remove / link problem ------------------------------------------------------------------

    @Test
    fun removeCopySaysWhatHappensToTheFile() {
        val finished = removeCopy(row(state = "finished"))
        assertEquals("Remove (keep file)", finished.keepLabel)
        assertEquals("Remove and delete file", finished.deleteLabel)
        assertTrue(finished.canDelete)
        val partial = removeCopy(row())
        assertEquals("Remove (keep partial file)", partial.keepLabel)
        assertTrue(partial.canDelete)
        val gone = removeCopy(row(state = "finished", fileMissing = true))
        assertEquals("Remove from list", gone.keepLabel)
        assertFalse(gone.canDelete)
        assertEquals("The file is already gone from your device.", gone.subtitle)
    }

    @Test
    fun linkProblemNamesTheReason() {
        assertEquals("Link expired" to "The server no longer accepts this link.", linkProblem(row(state = "needs_link")))
        assertEquals("Needs sign-in" to DownloadCopy.authBody, linkProblem(row(state = "needs_link", errorCode = "AUTH_REQUIRED")))
        assertEquals("Site refused" to DownloadCopy.linkRefusedText, linkProblem(row(state = "needs_link", errorCode = "LINK_REFUSED")))
        assertNull(linkProblem(row(state = "downloading")))
    }

    // ---- link text ------------------------------------------------------------------------------

    @Test
    fun hostIsTheHostAlone() {
        assertEquals("example.com", sourceHost("https://example.com/a/b?q=1"))
        assertEquals("example.com", sourceHost("https://user:pass@example.com/a"))
        assertEquals("example.com", sourceHost("example.com/a"))
    }

    @Test
    fun shownLinkPrefersThePageForARead() {
        val d = row(urlDisplay = "https://cdn.example.com/stream", pageUrl = "https://youtube.com/watch?v=abc&token=secret", fromRead = true)
        assertEquals("https://youtube.com/watch?v=abc", shownLink(d) { true })
        assertEquals("https://cdn.example.com/stream", shownLink(row(urlDisplay = "https://cdn.example.com/stream", pageUrl = "https://youtube.com/watch")) { false })
    }

    @Test
    fun scrubKeepsHarmlessQueryAndDropsSecrets() {
        assertEquals("https://a.example/x?b=1", scrubUrl("https://a.example/x?b=1&token=abc"))
        assertEquals("https://a.example/x", scrubUrl("https://u:p@a.example/x"))
    }

    // ---- reasons --------------------------------------------------------------------------------

    @Test
    fun reasonsCarryTheSettingThatChangesThem() {
        val wifi = reasonFor("wifi_only")!!
        assertEquals("Waiting for Wi-Fi", wifi.short)
        assertEquals("/settings/network", wifi.settingRoute)
        assertTrue(wifi.override)
        val offline = reasonFor("offline")!!
        assertNull(offline.settingLabel)
        assertFalse(offline.override)
        val queued = reasonFor("queued", queueLimit = 3)!!
        assertEquals("Queued · 3 at a time", queued.short)
        assertEquals("3 downloads run at a time. This one starts when one finishes.", queued.body)
        val battery = reasonFor("battery", listOf(ActiveBlock("battery", thresholdPct = 15, levelPct = 9)))!!
        assertEquals("Battery below 15%", battery.title)
        assertTrue(battery.body.contains("It's at 9%."))
        assertNull(reasonFor("not_a_rule"))
        assertNull(reasonFor(null))
    }

    @Test
    fun aWifiHoldWithNoNetworkReadsAsOffline() {
        val blocks = listOf(ActiveBlock("offline"))
        assertEquals("offline", displayHold("wifi_only", blocks))
        assertEquals("wifi_only", displayHold("wifi_only", emptyList()))
        assertFalse(wifiOverrideAllowed(blocks))
        assertTrue(wifiOverrideAllowed(emptyList()))
    }

    @Test
    fun reasonsForItemListsEveryRuleAndTheQueue() {
        val item = HeldItem(finished = false, paused = true, queued = false, downloading = false, pausedBy = "wifi_only")
        val keys = reasonsForItem(item, listOf(ActiveBlock("wifi_only"), ActiveBlock("charging_only")), queueLimit = 3).map { it.key }
        assertEquals(listOf("wifi_only", "charging_only"), keys)
        assertEquals(emptyList<String>(), reasonsForItem(item.copy(finished = true), listOf(ActiveBlock("wifi_only")), null).map { it.key })
        assertEquals(listOf("queued"), reasonsForItem(HeldItem(false, false, true, false), emptyList(), 3).map { it.key })
    }

    // ---- change link ----------------------------------------------------------------------------

    @Test
    fun onlyAPlainRunningOrPausedFileCanTakeALink() {
        assertTrue(canUpdateLink(row(state = "downloading")))
        assertTrue(canUpdateLink(row(state = "paused", pausedBy = "user")))
        assertFalse(canUpdateLink(row(state = "paused", pausedBy = "storage_full")))
        assertFalse(canUpdateLink(row(state = "downloading", stream = DownloadStream("hls", 1, 2))))
        assertFalse(canUpdateLink(row(state = "finished")))
    }

    @Test
    fun relinkOutcomeIsTheEnginesVerdict() {
        assertEquals(RelinkOutcome.Updated, relinkOutcome(true, null, "paused"))
        assertTrue(relinkOutcome(false, "FILE_CHANGED", "paused") is RelinkOutcome.Choose)
        assertEquals(DownloadCopy.differentFile, (relinkOutcome(false, "FILE_CHANGED", "downloading") as RelinkOutcome.Error).message)
        assertEquals(DownloadCopy.linkBlocked, (relinkOutcome(false, "BLOCKED", "paused") as RelinkOutcome.Error).message)
        assertEquals(DownloadCopy.linkFailed, (relinkOutcome(false, "NETWORK", "paused") as RelinkOutcome.Error).message)
    }

    @Test
    fun changeIsHeldByWifiAndVpn() {
        assertEquals(DownloadCopy.heldWifi, changeHeldReason(row(state = "paused", pausedBy = "wifi_only"), emptyList()))
        assertEquals(DownloadCopy.heldOffline, changeHeldReason(row(state = "paused", pausedBy = "wifi_only"), listOf(ActiveBlock("offline"))))
        assertEquals(DownloadCopy.heldVpn, changeHeldReason(row(state = "paused", pausedBy = "vpn_required"), emptyList()))
        assertNull(changeHeldReason(row(state = "paused", pausedBy = "user"), emptyList()))
    }

    @Test
    fun slowStartsOnTheFirstSlowTickAndClearsWhenItRecovers() {
        assertEquals(1000L, advanceSlow(null, "downloading", 10, false, 1000))
        assertEquals(1000L, advanceSlow(1000, "downloading", 10, false, 2000))
        assertNull(advanceSlow(1000, "downloading", SLOW_BPS, false, 2000))
        assertEquals(1000L, advanceSlow(null, "downloading", 10, true, 1000))
    }

    // ---- why / flow -----------------------------------------------------------------------------

    @Test
    fun theFlowClockHoldsTheSpeedSlotAndCountsQuiet() {
        val t1 = advanceFlow(null, downloading = true, speedBytes = 100, now = 1000)
        assertEquals(1000L, t1.lastFlowAt)
        assertTrue(flowHold(t1, 2000))
        assertFalse(flowHold(t1, 1000 + QUIET_MS))
        val t2 = advanceFlow(t1, downloading = true, speedBytes = 0, now = 2000)
        assertEquals(2000L, t2.quietSince)
        assertEquals(500L, quietMs(t2, 2500))
        assertEquals(1500L, lastDataAgoMs(t2, 2500))
        val fresh = advanceFlow(t2, downloading = true, speedBytes = 50, now = 3000)
        assertNull(fresh.quietSince)
    }

    @Test
    fun theEtaLabelKeepsItselfWithinABand() {
        assertEquals("3 min", stableEtaLabel(185, null))
        assertEquals("3 min", stableEtaLabel(190, "3 min"))
        assertEquals("4 min", stableEtaLabel(260, "3 min"))
        assertEquals("<1 min", stableEtaLabel(20, "3 min"))
    }

    @Test
    fun theWhyBlockSaysWhoAndHowLong() {
        val connecting = linkWhy("connecting", "example.com", true, 65_000, null)
        assertEquals("Why it hasn't started", connecting.title)
        assertEquals("Waiting for example.com to send the file.", connecting.sentence)
        assertEquals(listOf("Server" to "example.com", "Trying for" to "1:05"), connecting.stats.map { it.label to it.value })
        val waiting = linkWhy("waiting", "example.com", false, 10_000, 30_000)
        assertEquals("Why it stopped", waiting.title)
        assertEquals(DownloadCopy.cantResume, waiting.note)
        assertEquals(listOf("Server" to "example.com", "Last data" to "30 s ago"), waiting.stats.map { it.label to it.value })
    }

    @Test
    fun theQueueLimitFallsBackToThree() {
        assertEquals(3, queueLimitOf(null))
        assertEquals(3, queueLimitOf(0))
        assertEquals(5, queueLimitOf(5))
    }
}
