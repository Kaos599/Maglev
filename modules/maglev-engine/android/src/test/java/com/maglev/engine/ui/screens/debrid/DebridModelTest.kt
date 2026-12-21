package com.maglev.engine.ui.screens.debrid

import com.maglev.engine.ui.data.DebridFile
import com.maglev.engine.ui.data.DebridRow
import com.maglev.engine.ui.data.DownloadRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The debrid row model against components/transfers/model.ts and utils/debridCopy.ts. */
class DebridModelTest {
    private fun job(
        phase: String = "downloading",
        service: String = "torbox",
        files: List<DebridFile> = emptyList(),
        totalSize: Long? = null,
        cloudProgress: Double? = null,
        errorCode: String? = null,
        retryAtMs: Long? = null,
        noPeers: Boolean = false,
        addedByMaglev: Boolean? = null,
    ): DebridRow =
        DebridRow(
            id = "j1",
            service = service,
            name = "Show",
            phase = phase,
            cloudProgress = cloudProgress,
            noPeers = noPeers,
            totalSize = totalSize,
            errorCode = errorCode,
            errorMessage = null,
            retryAtMs = retryAtMs,
            stillOnService = false,
            addedByMaglev = addedByMaglev,
            addedAt = 1,
            files = files,
        )

    private fun file(
        key: String,
        size: Long?,
        chosen: Boolean = true,
        downloadId: String? = null,
    ): DebridFile = DebridFile(key, key, size, chosen, downloadId)

    private fun download(
        id: String = "d1",
        state: String = "downloading",
        size: Long? = 100,
        downloaded: Long = 25,
        downBps: Long = 10,
        pausedBy: String? = null,
        debridJobId: String? = "j1",
        finishedAt: Long = 0,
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
            etaSeconds = 10,
            resumable = true,
            folder = "",
            addedAt = 0,
            errorCode = null,
            errorMessage = null,
            copyPending = false,
            copyFailed = false,
            fileMissing = false,
            muxNeeded = false,
            muxProgress = null,
            notStarted = false,
            allowedAnyway = false,
            debridJobId = debridJobId,
            stalled = false,
            notice = null,
            segmentsActive = 0,
            segmentsMobile = 0,
            stream = null,
            finishedAt = finishedAt,
        )

    @Test
    fun `totals prefer the chosen files' size, then the one torrent's, then the children`() {
        val files = listOf(file("a", 40), file("b", 60), file("c", 100, chosen = false))
        assertEquals(100L, debridTotals(job(files = files), emptyList()).size)
        // Several files with one unknown size: no chosen sum and no torrent fallback, so the children decide (none here).
        assertEquals(0L, debridTotals(job(files = files + file("d", null), totalSize = 500), emptyList()).size)
        // One file only: its size may be unknown and the torrent's size still counts.
        assertEquals(70L, debridTotals(job(files = listOf(file("only", null)), totalSize = 70), emptyList()).size)
        // Nothing known from files: the children's own sizes.
        assertEquals(90L, debridTotals(job(files = emptyList()), listOf(download(size = 90))).size)
    }

    @Test
    fun `totals add what the children hold and keep an unknown eta at -1`() {
        val t = debridTotals(job(files = listOf(file("a", 200))), listOf(download(size = 100, downloaded = 50, downBps = 10)))
        assertEquals(50L, t.downloaded)
        assertEquals(15L, t.eta)
        // A finished child counts its whole size, whatever `downloaded` says.
        assertEquals(100L, debridTotals(job(), listOf(download(state = "finished", size = 100, downloaded = 3))).downloaded)
        assertEquals(-1L, debridTotals(job(), listOf(download(downBps = 0))).eta)
        // Nothing left: no time left to give.
        assertEquals(-1L, debridTotals(job(files = listOf(file("a", 10))), listOf(download(downloaded = 10))).eta)
    }

    @Test
    fun `progress is the service's, then the bytes`() {
        assertEquals(1.0, debridProgress(DebridJobRow(job(phase = "done"), emptyList())), 0.0)
        assertEquals(0.5, debridProgress(DebridJobRow(job(phase = "cloud", cloudProgress = 0.5), emptyList())), 0.0)
        assertEquals(0.0, debridProgress(DebridJobRow(job(phase = "cloud"), emptyList())), 0.0)
        assertEquals(0.25, debridProgress(DebridJobRow(job(files = listOf(file("a", 100))), listOf(download(downloaded = 25)))), 0.0)
        assertEquals(0.0, debridProgress(DebridJobRow(job(), emptyList())), 0.0)
    }

    @Test
    fun `the bar tells a question from a stop and a fetch from a run`() {
        assertEquals(DebridBarTone.Download, debridBar(DebridJobRow(job(phase = "checking"), emptyList())).tone)
        assertTrue(debridBar(DebridJobRow(job(phase = "checking"), emptyList())).indeterminate)
        assertEquals(DebridBarTone.Download, debridBar(DebridJobRow(job(phase = "cloud", cloudProgress = 0.4), emptyList())).tone)
        assertFalse(debridBar(DebridJobRow(job(phase = "cloud", cloudProgress = 0.4), emptyList())).indeterminate)
        assertTrue(debridBar(DebridJobRow(job(phase = "cloud"), emptyList())).indeterminate)
        assertEquals(DebridBarTone.Seed, debridBar(DebridJobRow(job(phase = "done"), emptyList())).tone)
        assertEquals(1f, debridBar(DebridJobRow(job(phase = "done"), emptyList())).progress)
        assertEquals(DebridBarTone.Error, debridBar(DebridJobRow(job(phase = "failed"), emptyList())).tone)
        assertEquals(DebridBarTone.Paused, debridBar(DebridJobRow(job(phase = "ask"), emptyList())).tone)
        // A run with no child yet has no honest amount.
        assertTrue(debridBar(DebridJobRow(job(phase = "downloading"), emptyList())).indeterminate)
        // Every child paused: the bar reads paused.
        assertEquals(DebridBarTone.Paused, debridBar(DebridJobRow(job(), listOf(download(state = "paused")))).tone)
    }

    @Test
    fun `the status line keeps the phase words and the via service`() {
        val choose = debridStatus(DebridJobRow(job(phase = "choose", files = listOf(file("a", 100))), emptyList()), "—")
        assertEquals("Ready on TorBox · Choose files", choose.lead)
        assertEquals("100 B", choose.value)
        assertEquals("via TorBox", choose.amount)
        assertEquals(StatusTone.Accent, choose.tone)
        assertTrue(choose.cloud)

        val done = debridStatus(DebridJobRow(job(phase = "done"), emptyList()), "—")
        assertEquals("Downloaded", done.lead)
        assertEquals("Downloaded · via TorBox", done.text)
    }

    @Test
    fun `a failed job says the error table's title`() {
        val failed = debridStatus(DebridJobRow(job(phase = "failed", errorCode = "DEBRID_REFUSED"), emptyList()), "—")
        assertEquals("TorBox refused this torrent", failed.lead)
        assertEquals(StatusTone.Danger, failed.tone)
    }

    @Test
    fun `a service that is not answering says when it tries again`() {
        val s = debridStatus(DebridJobRow(job(phase = "cloud", errorCode = "DEBRID_UNAVAILABLE", retryAtMs = 120_000), emptyList()), "—", nowMs = 0)
        assertEquals("TorBox isn't answering. Trying again in 2 min.", s.lead)
        assertEquals(StatusTone.Muted, s.tone)
        // A finished job never shows the retry note.
        val done = debridStatus(DebridJobRow(job(phase = "done", errorCode = "DEBRID_UNAVAILABLE", retryAtMs = 120_000), emptyList()), "—", nowMs = 0)
        assertEquals("Downloaded", done.lead)
    }

    @Test
    fun `a paused run names the hold the caller knows, else Paused`() {
        val row = DebridJobRow(job(files = listOf(file("a", 100))), listOf(download(state = "paused", pausedBy = "wifi_only")))
        assertEquals("Paused", debridStatus(row, "—").lead)
        assertEquals("Waiting for Wi-Fi", debridStatus(row, "—", pauseReason = { if (it == "wifi_only") "Waiting for Wi-Fi" else null }).lead)
        val offline = DebridJobRow(job(), listOf(download(state = "paused", pausedBy = "offline")))
        assertEquals("Waiting for a connection", debridStatus(offline, "—").lead)
    }

    @Test
    fun `actions follow the phase, the error table and the files`() {
        fun kinds(row: DebridJobRow) = debridActions(row).map { it.kind }
        assertEquals(listOf(DebridActionKind.Fetch, DebridActionKind.Maglev, DebridActionKind.Remove), kinds(DebridJobRow(job(phase = "ask"), emptyList())))
        assertEquals(listOf(DebridActionKind.Retry, DebridActionKind.Maglev, DebridActionKind.Remove), kinds(DebridJobRow(job(phase = "limit"), emptyList())))
        assertEquals(listOf(DebridActionKind.Resend, DebridActionKind.Maglev, DebridActionKind.Remove), kinds(DebridJobRow(job(phase = "failed", errorCode = "DEBRID_GONE"), emptyList())))
        assertEquals(listOf(DebridActionKind.Remove), kinds(DebridJobRow(job(phase = "failed", errorCode = "INVALID_SOURCE"), emptyList())))
        assertEquals(listOf(DebridActionKind.Pause, DebridActionKind.Remove), kinds(DebridJobRow(job(), listOf(download()))))
        assertEquals(listOf(DebridActionKind.Resume, DebridActionKind.Remove), kinds(DebridJobRow(job(), listOf(download(state = "paused")))))
        assertEquals(listOf(DebridActionKind.Open, DebridActionKind.Share, DebridActionKind.Remove), kinds(DebridJobRow(job(phase = "done"), listOf(download(state = "finished")))))
        assertEquals(listOf(DebridActionKind.OpenFolder, DebridActionKind.Remove), kinds(DebridJobRow(job(phase = "done"), listOf(download(), download(id = "d2")))))
        assertTrue(kinds(DebridJobRow(job(phase = "removing"), emptyList())).isEmpty())
        assertEquals("Fetch it on TorBox", debridActions(DebridJobRow(job(phase = "ask"), emptyList())).first().label)
    }

    @Test
    fun `the archive line counts the chosen archives by extension`() {
        val files =
            listOf(
                file("a.rar", 1),
                file("b.rar", 1),
                file("c.zip", 1),
                file("d.zip", 1, chosen = false),
                file("e.mkv", 1),
            )
        assertEquals("Saved as they came: 2 .rar files.", debridArchiveLine(job(phase = "done", files = files)))
        assertEquals("Saved as they came: 1 .zip file.", debridArchiveLine(job(phase = "done", files = listOf(file("c.ZIP", 1)))))
        assertNull(debridArchiveLine(job(phase = "done", files = listOf(file("e.mkv", 1)))))
    }
}
