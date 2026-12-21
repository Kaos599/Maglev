package com.maglev.engine.ui.screens.debrid

import com.maglev.engine.ui.data.DebridFile
import com.maglev.engine.ui.data.DebridRow
import com.maglev.engine.ui.data.DownloadRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The detail screen's decisions against app/debrid/[id].tsx and the parts it reads. */
class DebridDetailLogicTest {
    private fun job(
        id: String = "j1",
        phase: String = "downloading",
        service: String = "torbox",
        files: List<DebridFile> = emptyList(),
        errorCode: String? = null,
        addedByMaglev: Boolean? = null,
        totalSize: Long? = null,
    ): DebridRow =
        DebridRow(
            id = id,
            service = service,
            name = "Show",
            phase = phase,
            cloudProgress = null,
            noPeers = false,
            totalSize = totalSize,
            errorCode = errorCode,
            errorMessage = null,
            retryAtMs = null,
            stillOnService = false,
            addedByMaglev = addedByMaglev,
            addedAt = 1,
            files = files,
        )

    private fun download(
        id: String = "d1",
        state: String = "downloading",
        size: Long? = 100,
        downloaded: Long = 25,
        debridJobId: String? = "j1",
        pausedBy: String? = null,
        stalled: Boolean = false,
        etaSeconds: Long = 10,
        fileMissing: Boolean = false,
        downBps: Long = 5,
    ): DownloadRow =
        DownloadRow(
            id = id,
            name = "file",
            state = state,
            pausedBy = pausedBy,
            urlDisplay = "",
            size = size,
            downloaded = downloaded,
            downBps = downBps,
            etaSeconds = etaSeconds,
            resumable = true,
            folder = "",
            addedAt = 0,
            errorCode = null,
            errorMessage = null,
            copyPending = false,
            copyFailed = false,
            fileMissing = fileMissing,
            muxNeeded = false,
            muxProgress = null,
            notStarted = false,
            allowedAnyway = false,
            debridJobId = debridJobId,
            stalled = stalled,
            notice = null,
            segmentsActive = 0,
            segmentsMobile = 0,
            stream = null,
            finishedAt = 0,
        )

    @Test
    fun `the page waits for the first list, then shows the job or says it is gone`() {
        assertTrue(debridDetailState("j1", emptyList(), emptyList(), listsLive = false) is DebridDetailState.Loading)
        assertTrue(debridDetailState("j1", emptyList(), emptyList(), listsLive = true) is DebridDetailState.Missing)
        assertTrue(debridDetailState(null, listOf(job()), emptyList(), listsLive = false) is DebridDetailState.Missing)
        // An empty route param is no id, even before the first list.
        assertTrue(debridDetailState("", listOf(job()), emptyList(), listsLive = false) is DebridDetailState.Missing)
        val ready = debridDetailState("j1", listOf(job()), listOf(download(), download(id = "d2", debridJobId = null)), listsLive = true)
        assertEquals(listOf("d1"), (ready as DebridDetailState.Ready).row.children.map { it.id })
    }

    @Test
    fun `a cancelled job is not shown`() {
        assertTrue(debridDetailState("j1", listOf(job(phase = "cancelled")), emptyList(), listsLive = true) is DebridDetailState.Missing)
        assertTrue(debridDetailState("j1", listOf(job(phase = "cancelled")), emptyList(), listsLive = false) is DebridDetailState.Loading)
    }

    @Test
    fun `the banner is the question or the stopped phase's error`() {
        assertNull(debridErrorBanner(job(phase = "ask"), freePlan = false))
        assertEquals("TorBox refused this torrent", debridErrorBanner(job(phase = "failed", errorCode = "DEBRID_REFUSED"), freePlan = false)?.title)
        // A stopped phase with no code reads its own code.
        assertEquals("Your TorBox account is full", debridErrorBanner(job(phase = "limit"), freePlan = false)?.title)
        // Free plan names the size cap.
        assertTrue(debridErrorBanner(job(phase = "failed", errorCode = "DEBRID_TOO_LARGE"), freePlan = true)?.body?.contains("10 GB") == true)
        assertNull(debridErrorBanner(job(phase = "downloading"), freePlan = false))
    }

    @Test
    fun `the buttons leave out the menu, the list and the header`() {
        val ask = debridActions(DebridJobRow(job(phase = "ask"), emptyList()))
        assertEquals(listOf(DebridActionKind.Fetch, DebridActionKind.Maglev), screenButtons(ask, doneOne = false).map { it.kind })
        val done = debridActions(DebridJobRow(job(phase = "done"), listOf(download(state = "finished"))))
        assertEquals(listOf(DebridActionKind.Open), screenButtons(done, doneOne = true).map { it.kind })
        assertNull(headerAction(ask))
        assertEquals(DebridActionKind.Pause, headerAction(debridActions(DebridJobRow(job(), listOf(download()))))?.kind)
        assertEquals(DebridActionKind.Resume, headerAction(debridActions(DebridJobRow(job(), listOf(download(state = "paused")))))?.kind)
    }

    @Test
    fun `doneOne needs one finished file that is still there`() {
        val row = DebridJobRow(job(phase = "done"), listOf(download(state = "finished")))
        assertTrue(doneOne(row))
        assertFalse(doneOne(row.copy(children = listOf(download(state = "finished", fileMissing = true)))))
        assertFalse(doneOne(row.copy(children = listOf(download(state = "finished"), download(id = "d2", state = "finished")))))
        assertFalse(doneOne(row.copy(job = job(phase = "downloading"))))
    }

    @Test
    fun `the percent is a dash when the number would be a guess`() {
        assertEquals("42%", progressText(42, false, "downloading", false))
        assertEquals("—", progressText(0, true, "downloading", false))
        assertEquals("—", progressText(0, false, "ask", false))
        assertEquals("—", progressText(0, false, "failed", true))
        assertEquals("100%", progressText(100, false, "done", false))
    }

    @Test
    fun `the bar label says the percent or that it is in progress`() {
        assertEquals("Downloading, 42 percent", progressAccessibilityLabel("Downloading", false, 42))
        assertEquals("Downloading, in progress", progressAccessibilityLabel("Downloading", true, 0))
    }

    @Test
    fun `a folder line says skipped, all, or part with sizes only when known`() {
        assertEquals(FolderLine("Skipped · 100 B · 2 files", true), folderLine(100, 0, 0, 2))
        assertEquals(FolderLine("100 B · 2 files", false), folderLine(100, 2, 100, 2))
        assertEquals(FolderLine("50 B of 100 B · 1 of 2 files", false), folderLine(100, 1, 50, 2))
        assertEquals(FolderLine("1 of 2 files", false), folderLine(100, 1, 50, 2, sizesKnown = false))
        assertEquals(FolderLine("Skipped · 100 B · 2 videos", true), folderLine(100, 0, 0, 2, noun = "videos"))
    }

    @Test
    fun `a folder's spoken line ends in its tick state`() {
        assertEquals("Season 1, folder, 3 files, all ticked", folderSpoken("Season 1", 3, 3))
        assertEquals("Season 1, folder, 3 files, none ticked", folderSpoken("Season 1", 3, 0))
        assertEquals("Season 1, folder, 3 files, 1 of 3 ticked", folderSpoken("Season 1", 3, 1))
        assertEquals("Season 1, folder, 3 videos, all ticked", folderSpoken("Season 1", 3, 3, noun = "videos"))
        assertEquals("Season 1, folder, 3 files, all ticked, extra", folderSpoken("Season 1", 3, 3, extra = "extra"))
    }

    @Test
    fun `the choose bar says bytes when known and a count otherwise`() {
        assertEquals("1.0 KB of 2.0 KB selected", filesBarTitle(2, 1024, 2048, 2, sizesKnown = true))
        assertEquals("2 of 3 selected", filesBarTitle(2, 1024, 2048, 3, sizesKnown = false))
        assertEquals("2 of 3 files", filesBarSubtitle(2, 3, sizesKnown = true))
        assertNull(filesBarSubtitle(2, 3, sizesKnown = false))
    }

    @Test
    fun `the select-all box speaks what it acts on`() {
        assertEquals("Deselect all files", filesBarBoxLabel(false, false, "", TickState.All))
        assertEquals("Select all files", filesBarBoxLabel(false, false, "", TickState.Some))
        assertEquals("Deselect all files in Season 1", filesBarBoxLabel(false, true, "Season 1", TickState.All))
        assertEquals("Select all matching files", filesBarBoxLabel(true, false, "", TickState.None))
        assertEquals("Deselect all matching files", filesBarBoxLabel(true, false, "", TickState.All))
    }

    @Test
    fun `the match line names the count and the kind`() {
        assertNull(filesBarMatchLine(false, false, false, 0, 0, null))
        assertEquals("3 matches", filesBarMatchLine(true, true, false, 0, 3, null))
        assertEquals("2 matches · Videos only", filesBarMatchLine(true, true, false, 0, 2, ShowKind.Video))
        assertEquals("Videos only", filesBarMatchLine(true, false, false, 0, 2, ShowKind.Video))
    }

    @Test
    fun `a file row is skipped, waiting, or its child's percent`() {
        val skipped = fileLine(DebridFile("k", "a.mkv", 10, chosen = false, downloadId = null), null)
        assertEquals("Not downloading · 10 B", skipped.subtitle)
        assertTrue(skipped.disabled)
        val waiting = fileLine(DebridFile("k", "a.mkv", null, chosen = true, downloadId = null), null)
        assertEquals("Waiting for a link", waiting.subtitle)
        assertNull(waiting.value)
        val running = fileLine(DebridFile("k", "a.mkv", 100, chosen = true, downloadId = "d1"), download())
        assertEquals("25%", running.value)
        assertEquals("d1", running.openId)
        assertTrue(running.subtitle.startsWith("<1 min left"))
    }

    @Test
    fun `a child line covers the states a debrid child reaches`() {
        assertEquals("Getting info", childLead(download(state = "resolving")))
        assertEquals("Queued", childLead(download(state = "queued")))
        assertEquals("Waiting for the server", childLead(download(stalled = true)))
        assertEquals("Connecting to the server", childLead(download(downBps = 0, downloaded = 0, etaSeconds = -1)))
        assertEquals("Paused", childLead(download(state = "paused")))
        assertEquals("Waiting for Wi-Fi", childLead(download(state = "paused", pausedBy = "wifi_only")) { if (it == "wifi_only") "Waiting for Wi-Fi" else null })
        assertEquals("Finishing", childLead(download(state = "verifying")))
        assertEquals("Done", childLead(download(state = "finished")))
        assertEquals("Getting a fresh link", childLead(download(state = "needs_link")))
        assertEquals("Download failed", childLead(download(state = "error")))
    }

    @Test
    fun `a free plan is only named when that account says so`() {
        val accounts = listOf(DebridAccountInfo("torbox", connected = true, plan = "free"), DebridAccountInfo("alldebrid", connected = false, plan = "free"))
        assertTrue(freePlan(accounts, "torbox"))
        assertFalse(freePlan(accounts, "alldebrid"))
        assertFalse(freePlan(accounts, "realdebrid"))
        assertFalse(freePlan(listOf(DebridAccountInfo("torbox", connected = true, plan = "paid")), "torbox"))
    }

    @Test
    fun `the remove note follows what the engine said about the service copy`() {
        assertNull(debridRemoveNote("torbox", "downloading", null))
        assertEquals("It's also removed from TorBox.", debridRemoveNote("torbox", "downloading", true))
        assertNull(debridRemoveNote("torbox", "done", true))
        assertEquals("It stays on TorBox, because it was there before you sent it.", debridRemoveNote("torbox", "downloading", false))
    }

    @Test
    fun `a failed call never repeats the engine's text`() {
        assertEquals("Too big for your TorBox plan", debridFailText("DEBRID_TOO_LARGE", "torbox"))
        assertEquals("Couldn't do that. Try again.", debridFailText(null, "torbox"))
        assertEquals("Couldn't do that. Try again.", debridFailText("SOMETHING_NEW", "torbox"))
    }

    @Test
    fun `the retry minute rounds up and never reads zero`() {
        assertEquals("TorBox isn't answering. Trying again in 2 min.", DebridRowCopy.notAnswering("torbox", 120_000, 0))
        assertEquals("TorBox isn't answering. Trying again in 1 min.", DebridRowCopy.notAnswering("torbox", 1, 0))
        assertEquals("TorBox isn't answering", DebridRowCopy.notAnswering("torbox", null, 0))
    }

    @Test
    fun `the remove sheet's size is what the children hold on disk`() {
        assertEquals(30L, sizedBytes(listOf(download(downloaded = 10), download(id = "d2", downloaded = 20))))
    }

    @Test
    fun `remove drops every child of an over job, else the finished ones`() {
        val kids = listOf(download(id = "a", state = "finished"), download(id = "b", state = "downloading"), download(id = "c", state = "paused"))
        assertEquals(listOf("a", "b", "c"), removeDownloadIds(kids, over = true))
        assertEquals(listOf("a"), removeDownloadIds(kids, over = false))
    }
}
