package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The telemetry mapping against the rules of snapshotMapping.ts: a missing number is 0 (never a
 * guess), a missing "measured" value stays null, progress and time left are clamped the same way,
 * and the totals count what the TypeScript aggregate counts.
 */
class TransfersStateTest {
    private fun snapshot(extra: Map<String, Any?> = emptyMap()): Map<String, Any?> = mapOf(
        "id" to "abc",
        "name" to "Ubuntu ISO",
        "state" to "DOWNLOADING",
        "pausedBy" to null,
        "finished" to false,
        "progressBytes" to 50,
        "totalBytes" to 200,
        "uploadedBytes" to 10,
        "downBps" to 5,
        "upBps" to 2,
        "peersLive" to 3,
        "peersSeen" to null,
        "ratio" to 0.5,
        "seedingSecs" to 0,
        "addedAt" to 1,
        "outputFolder" to "/Download/Maglev",
        "error" to null,
        "downLimitBps" to 0,
        "upLimitBps" to 0,
        "moveProgress" to null,
        "health" to null,
        "includedBytes" to 100,
        "resolvingSecs" to null,
    ) + extra

    @Test
    fun `totals count torrents like aggregateSnapshots`() {
        val state = transfersState(
            mapOf(
                "torrents" to listOf(
                    snapshot(mapOf("id" to "a", "downBps" to 5, "upBps" to 2, "state" to "DOWNLOADING")),
                    snapshot(mapOf("id" to "b", "downBps" to 7, "upBps" to 3, "state" to "SEEDING")),
                    snapshot(mapOf("id" to "c", "downBps" to 1, "upBps" to 1, "state" to "PAUSED")),
                ),
            ),
        )
        assertEquals(13L, state.totalDownloadSpeedBytes)
        assertEquals(6L, state.totalUploadSpeedBytes)
        assertEquals(1, state.activeDownloads)
        assertEquals(1, state.activeUploads)
        assertEquals(listOf("a", "b", "c"), state.torrents.map { it.id })
    }

    @Test
    fun `an empty payload is an empty state`() {
        val state = transfersState(emptyMap())
        assertTrue(state.torrents.isEmpty())
        assertTrue(state.downloads.isEmpty())
        assertTrue(state.debridJobs.isEmpty())
        assertEquals(0L, state.totalDownloadSpeedBytes)
        assertFalse(state.serviceBlocked)
    }

    @Test
    fun `progress is a percentage of the total, capped at 100`() {
        assertEquals(25.0, torrentRow(snapshot()).progressPercent, 0.0)
        assertEquals(0.0, torrentRow(snapshot(mapOf("progressBytes" to 5, "totalBytes" to 0))).progressPercent, 0.0)
        assertEquals(100.0, torrentRow(snapshot(mapOf("progressBytes" to 300, "totalBytes" to 200))).progressPercent, 0.0)
    }

    @Test
    fun `an unknown time left is 0, not -1`() {
        assertEquals(0L, torrentRow(snapshot(mapOf("etaSecs" to -1))).etaSeconds)
        assertEquals(42L, torrentRow(snapshot(mapOf("etaSecs" to 42))).etaSeconds)
        assertEquals(0L, torrentRow(snapshot()).etaSeconds)
    }

    @Test
    fun `peers seen stays null when nothing measured it`() {
        val row = torrentRow(snapshot())
        assertEquals(3, row.peersConnected)
        assertNull(row.peersTotal)
        assertNull(row.seedsConnected)
        assertEquals(0, row.peersMobile)
        assertEquals(7, torrentRow(snapshot(mapOf("peersSeen" to 7, "seedsLive" to 2, "peersMobile" to 4))).peersTotal)
        assertEquals(2, torrentRow(snapshot(mapOf("seedsLive" to 2))).seedsConnected)
    }

    @Test
    fun `flags are true only when true`() {
        val row = torrentRow(snapshot())
        assertFalse(row.notStarted)
        assertFalse(row.allSkipped)
        assertFalse(row.takingOver)
        assertFalse(row.sortFallback)
        assertFalse(row.copyFailed)
        val set = torrentRow(snapshot(mapOf("notStarted" to true, "allSkipped" to true, "sortFallback" to true)))
        assertTrue(set.notStarted)
        assertTrue(set.allSkipped)
        assertTrue(set.sortFallback)
    }

    @Test
    fun `move progress exists only while moving`() {
        assertNull(torrentRow(snapshot(mapOf("moveProgress" to 0.5))).moveProgress)
        assertEquals(0.5, torrentRow(snapshot(mapOf("state" to "MOVING", "moveProgress" to 0.5))).moveProgress)
        assertEquals(0.0, torrentRow(snapshot(mapOf("state" to "MOVING"))).moveProgress)
    }

    @Test
    fun `held bytes fall back to what was downloaded`() {
        assertEquals(50L, torrentRow(snapshot()).heldBytes)
        assertEquals(80L, torrentRow(snapshot(mapOf("heldBytes" to 80))).heldBytes)
    }

    @Test
    fun `a row keeps its error and health tags`() {
        val row = torrentRow(
            snapshot(
                mapOf(
                    "health" to "files_missing",
                    "error" to mapOf("code" to "DISK_FULL", "message" to "No room"),
                    "pausedBy" to "storage_full",
                ),
            ),
        )
        assertEquals("files_missing", row.health)
        assertEquals(TransferError("DISK_FULL", "No room"), row.error)
        assertEquals("storage_full", row.pausedBy)
    }

    @Test
    fun `a download keeps an unknown size null and reads its error`() {
        val row = downloadRow(
            mapOf(
                "id" to "d1",
                "name" to "clip.mp4",
                "state" to "error",
                "size" to null,
                "downloaded" to 12,
                "downBps" to 0,
                "eta" to -1,
                "error" to mapOf("code" to "NETWORK", "message" to "No connection"),
            ),
        )
        assertNull(row.size)
        assertEquals(12L, row.downloaded)
        assertEquals(-1L, row.etaSeconds)
        assertEquals("NETWORK", row.errorCode)
        assertEquals("No connection", row.errorMessage)
        assertEquals("clip.mp4", row.name)
    }

    @Test
    fun `a stream keeps its kind and segments`() {
        val row = downloadRow(
            mapOf(
                "segmentsActive" to 4,
                "segmentsMobile" to 2,
                "stream" to mapOf("kind" to "hls", "segmentsDone" to 3, "segmentsTotal" to 10),
            ),
        )
        assertEquals(4, row.segmentsActive)
        assertEquals(2, row.segmentsMobile)
        assertEquals(DownloadStream("hls", 3, 10), row.stream)
        assertNull(downloadRow(emptyMap()).stream)
    }

    @Test
    fun `a waiting download keeps the fields that decide its words`() {
        val row = downloadRow(
            mapOf(
                "secretLink" to true,
                "keepsPause" to true,
                "unprovenWhole" to true,
                "linkNotKept" to true,
                "pageUrl" to "https://example.com/watch",
                "fromRead" to true,
                "sortFallback" to true,
                "sortedInto" to "Video",
                "downLimitBps" to 2048,
                "boostOff" to true,
                "sessionBytes" to 1000,
                "bytesWifi" to 700,
                "bytesMobile" to 300,
                "activeSecs" to 12,
                "error" to mapOf("code" to "HTTP_STATUS", "message" to "Not found", "httpStatus" to 404),
            ),
        )
        assertTrue(row.secretLink)
        assertTrue(row.keepsPause)
        assertTrue(row.unprovenWhole)
        assertTrue(row.linkNotKept)
        assertTrue(row.fromRead)
        assertTrue(row.sortFallback)
        assertEquals("https://example.com/watch", row.pageUrl)
        assertEquals(12L, row.activeSecs)
        assertEquals("Video", row.sortedInto)
        assertEquals(2048L, row.downLimitBps)
        assertTrue(row.boostOff)
        assertEquals(1000L, row.sessionBytes)
        assertEquals(700L, row.bytesWifi)
        assertEquals(300L, row.bytesMobile)
        assertEquals(404, row.errorHttpStatus)
        val plain = downloadRow(emptyMap())
        assertFalse(plain.secretLink)
        assertFalse(plain.keepsPause)
        assertFalse(plain.unprovenWhole)
        assertFalse(plain.linkNotKept)
        assertFalse(plain.fromRead)
        assertFalse(plain.sortFallback)
        assertNull(plain.pageUrl)
        assertNull(plain.errorHttpStatus)
    }

    @Test
    fun `a file already in the folder keeps its summary and tracks`() {
        val row = downloadRow(
            mapOf(
                "existing" to mapOf(
                    "kind" to "part",
                    "own" to true,
                    "checked" to false,
                    "size" to 10,
                    "height" to 720,
                    "durationSecs" to 30,
                    "tracks" to listOf(mapOf("role" to "video", "done" to 3, "total" to 9, "unit" to "parts")),
                ),
            ),
        )
        assertEquals("part", row.existing?.kind)
        assertEquals(true, row.existing?.own)
        assertEquals(false, row.existing?.checked)
        assertEquals(10L, row.existing?.size)
        assertEquals(720, row.existing?.height)
        assertEquals(30L, row.existing?.durationSecs)
        assertEquals(listOf(ExistingTrack("video", 3, 9, "parts")), row.existing?.tracks)
        assertNull(downloadRow(emptyMap()).existing)
    }

    @Test
    fun `an audio conversion keeps what the row's copy reads`() {
        val row = downloadRow(
            mapOf(
                "audioConvert" to mapOf(
                    "format" to "mp3",
                    "kbps" to 320,
                    "title" to "Song",
                    "artist" to "Band",
                    "coverPath" to "/c.jpg",
                    "album" to "LP",
                    "track" to 2,
                    "trackTotal" to 8,
                    "asIs" to true,
                ),
            ),
        )
        assertEquals(AudioConvert("mp3", 320, "Song", "Band", "/c.jpg", "LP", 2, 8, true), row.audioConvert)
        assertNull(downloadRow(emptyMap()).audioConvert)
    }

    @Test
    fun `a debrid job with no addedByMaglev stays unknown`() {
        val row = debridRow(mapOf("id" to "j1", "service" to "torbox", "name" to "Show", "phase" to "cloud", "cloudProgress" to 0.5))
        assertNull(row.addedByMaglev)
        assertEquals(0.5, row.cloudProgress)
        assertEquals("cloud", row.phase)
        assertEquals(true, debridRow(mapOf("addedByMaglev" to true)).addedByMaglev)
    }

    @Test
    fun `the store publishes the mapped event and clears`() {
        val store = TransfersStore()
        assertEquals(TransfersState(), store.state.value)
        store.onTelemetry(mapOf("torrents" to listOf(snapshot(mapOf("downBps" to 9)))))
        assertEquals(9L, store.state.value.totalDownloadSpeedBytes)
        assertEquals(1, store.state.value.torrents.size)
        store.clear()
        assertEquals(TransfersState(), store.state.value)
    }
}
