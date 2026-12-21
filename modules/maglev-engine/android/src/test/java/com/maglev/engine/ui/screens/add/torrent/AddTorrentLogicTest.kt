package com.maglev.engine.ui.screens.add.torrent

import com.maglev.engine.storage.Admission
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.TorrentRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure Add Torrent rules: source parsing, sizes, labels, the file tree and its view, space
 * maths, and the engine answers. The expected values in the parsing and size tests come from the
 * React Native functions, run once against the same inputs.
 */
class AddTorrentLogicTest {
    // ---- what a piece of text is --------------------------------------------------------------

    @Test
    fun `a magnet keeps its hash and decoded name`() {
        val p = parseSource("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Hello+World")
        assertEquals(ParsedKind.Magnet, p?.kind)
        assertEquals("0123456789abcdef0123456789abcdef01234567", p?.infoHash)
        assertEquals("Hello World", p?.name)
    }

    @Test
    fun `a bare info hash is read as the magnet it means`() {
        val p = parseSource("0123456789abcdef0123456789abcdef01234567")
        assertEquals(ParsedKind.Magnet, p?.kind)
        assertEquals("0123456789abcdef0123456789abcdef01234567", p?.infoHash)
        assertNull(p?.name)
        assertEquals(
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
            infoHashToMagnet("0123456789abcdef0123456789abcdef01234567"),
        )
    }

    @Test
    fun `a base32 hash becomes hex`() {
        assertEquals("0123456789abcdef0123456789abcdef01234567", normalizeInfoHash("AERUKZ4JVPG66AJDIVTYTK6N54ASGRLH"))
        // Letters outside 2-7 are not base32; 40 hex wins first.
        assertEquals("0123456789ABCDEF0123456789ABCDEF01234567".lowercase(), normalizeInfoHash("0123456789ABCDEF0123456789ABCDEF01234567"))
        assertNull(normalizeInfoHash("not a hash"))
    }

    @Test
    fun `a torrent address or path is a torrent source with a stable placeholder hash`() {
        for (source in listOf("https://x.test/a.torrent", "file:///tmp/a.torrent", "/tmp/a.torrent", "content://x/a.torrent")) {
            val p = parseSource(source)
            assertEquals(source, ParsedKind.Torrent, p?.kind)
            assertEquals(source, "a", p?.name)
            assertEquals(source, 40, p?.infoHash?.length)
            assertEquals(source, p?.infoHash, parseSource(source)?.infoHash)
        }
    }

    @Test
    fun `a plain web link is not a torrent source`() {
        assertNull(parseSource("https://x.test/a.zip"))
        assertNull(parseSource("hello"))
        assertNull(parseSource("magnet:?xt=urn:btih:BAD"))
        assertNull(parseSource(""))
    }

    @Test
    fun `the placeholder hash is the TypeScript pseudoHash`() {
        assertEquals("d3febac014c6ece992162e4a892a8eb3c5ac7984", pseudoHash("https://x.test/a.torrent"))
    }

    @Test
    fun `a download link is http and not a torrent`() {
        assertTrue(isDownloadLink("https://x.test/a.zip"))
        assertFalse(isDownloadLink("https://x.test/a.torrent"))
        assertFalse(isDownloadLink("magnet:?xt=urn:btih:aa"))
        assertFalse(isDownloadLink("not a link"))
    }

    // ---- sizes and time ----------------------------------------------------------------------

    @Test
    fun `formatBytes matches constants-format`() {
        val cases =
            mapOf(
                0L to "0 B",
                -5L to "0 B",
                1L to "1 B",
                1023L to "1023 B",
                1024L to "1.0 KB",
                1536L to "1.5 KB",
                999_999L to "977 KB",
                1_048_576L to "1.0 MB",
                999L * 1024 * 1024 to "999 MB",
                1024L * 1024 * 1024 to "1.0 GB",
                1024L * 1024 * 1024 * 3 / 2 to "1.5 GB",
                1024L * 1024 * 1024 * 1024 to "1.0 TB",
            )
        for ((bytes, text) in cases) assertEquals("$bytes", text, formatBytes(bytes))
    }

    @Test
    fun `the resolve clock is minutes and seconds`() {
        assertEquals("00:00", clock(0))
        assertEquals("00:05", clock(5_000))
        assertEquals("02:05", clock(125_000))
        assertEquals("60:00", clock(3_600_000))
    }

    @Test
    fun `Start now appears after five seconds`() {
        assertFalse(startNowVisible(4_999))
        assertTrue(startNowVisible(5_000))
    }

    @Test
    fun `the resolve line names peers or trackers`() {
        assertEquals("Asking trackers…", resolveActivityLine(dht = false, peersFound = 3))
        assertEquals("Looking for people sharing it", resolveActivityLine(dht = true, peersFound = 0))
        assertEquals("Looking for people sharing it · trying 1 address", resolveActivityLine(dht = true, peersFound = 1))
        assertEquals("Looking for people sharing it · trying 12 addresses", resolveActivityLine(dht = true, peersFound = 12))
    }

    // ---- the phases --------------------------------------------------------------------------

    @Test
    fun `every phase keeps its React Native name`() {
        val wires = listOf("input", "validating", "invalid", "resolving", "timeout", "error", "duplicate", "preview", "adding", "added", "debrid")
        assertEquals(wires, AddTorrentPhase.entries.map { it.wire })
        for (w in wires) assertEquals(w, AddTorrentPhase.fromWire(w)?.wire)
        assertNull(AddTorrentPhase.fromWire("nope"))
        assertTrue(AddTorrentPhase.Preview.showsFiles)
        assertTrue(AddTorrentPhase.Adding.showsFiles)
        assertFalse(AddTorrentPhase.Input.showsFiles)
        assertTrue(AddTorrentPhase.Resolving.resolving)
        assertTrue(AddTorrentPhase.Validating.resolving)
    }

    // ---- the file tree -----------------------------------------------------------------------

    private val files =
        listOf(
            TorrentFile(0, "Show/Season 1/Episode 2.mkv", 200),
            TorrentFile(1, "Show/Season 1/Episode 10.mkv", 100),
            TorrentFile(2, "Show/Season 2/Episode 1.srt", 50),
            TorrentFile(3, "Show/cover.jpg", 25),
        )

    @Test
    fun `the tree skips the one top folder and keeps relative paths`() {
        val tree = buildTree(files)
        assertEquals("Show", tree.root)
        assertTrue(tree.hasFolders)
        assertEquals("Season 1/Episode 2.mkv", tree.rel[0])
        assertEquals(375, tree.top.bytes)
        assertEquals(4, tree.top.all.size)
        assertEquals(setOf("", "Season 1", "Season 2"), tree.dirs.keys)
        assertEquals(300, tree.dirs.getValue("Season 1").bytes)
    }

    @Test
    fun `a flat list has no folders`() {
        val tree = buildTree(listOf(TorrentFile(0, "a.mkv", 1), TorrentFile(1, "b.mkv", 2)))
        assertEquals("", tree.root)
        assertFalse(tree.hasFolders)
    }

    @Test
    fun `tick state, totals and the box`() {
        val all = files
        assertEquals(TickState.None, tickState(all, emptySet()))
        assertEquals(TickState.Some, tickState(all, setOf(0)))
        assertEquals(TickState.All, tickState(all, setOf(0, 1, 2, 3)))
        assertEquals(TickTotals(2, 300), tickTotals(all, setOf(0, 1)))
        assertEquals(setOf(0, 1, 2, 3), toggleFiles(setOf(0), all))
        assertEquals(emptySet<Int>(), toggleFiles(setOf(0, 1, 2, 3), all))
        assertEquals(setOf(0, 1, 2), toggleFiles(setOf(0, 1), listOf(files[2], files[0])))
    }

    @Test
    fun `names sort the way people count`() {
        assertTrue(compareNames("Episode 2", "Episode 10") < 0)
        assertEquals(0, compareNames("Episode 10", "Episode 10"))
        // Same words ignoring case: the RN falls back to the exact strings, where lower case sorts after upper.
        assertEquals(1, compareNames("episode 10", "Episode 10"))
        assertTrue(compareNames("b", "a") > 0)
        assertEquals(listOf("Episode 2.mkv", "Episode 10.mkv"), listOf(files[0], files[1]).map { it.path.split('/').last() }.sortedWith { a, b -> compareNames(a, b) })
    }

    @Test
    fun `the view browses folders with an up row and a box over the folder`() {
        val tree = buildTree(files)
        val top = buildView(tree, FileViewOptions())
        assertEquals(listOf("Season 1", "Season 2"), top.rows.filterIsInstance<FileListRow.Folder>().map { it.node.name })
        assertEquals(listOf("cover.jpg"), top.rows.filterIsInstance<FileListRow.FileItem>().map { it.label })
        assertTrue(top.rows.none { it is FileListRow.Up })

        val inside = buildView(tree, FileViewOptions(dir = "Season 1"))
        assertTrue(inside.rows.first() is FileListRow.Up)
        assertEquals(2, inside.visible.size)
        assertEquals("Season 1", inside.dir)
        assertFalse(inside.flat)
    }

    @Test
    fun `a search flattens the list and a Show chip filters inside folders`() {
        val tree = buildTree(files)
        val searched = buildView(tree, FileViewOptions(query = "episode"))
        assertTrue(searched.flat)
        assertEquals(3, searched.rows.size)
        assertEquals(3, searched.matched.size)

        val videoOnly = buildView(tree, FileViewOptions(show = ShowKind.Video))
        assertFalse(videoOnly.flat)
        assertEquals(2, videoOnly.counts.getValue(ShowKind.Video))
        assertEquals(1, videoOnly.counts.getValue(ShowKind.Subtitles))
        assertEquals(1, videoOnly.counts.getValue(ShowKind.Image))
    }

    // ---- the lines ---------------------------------------------------------------------------

    @Test
    fun `the folder line says skipped, all or a part`() {
        assertEquals(FolderLine("Skipped · 375 B · 4 files", true), folderLine(375, TickTotals(0, 0), 4))
        assertEquals(FolderLine("375 B · 4 files", false), folderLine(375, TickTotals(4, 375), 4))
        assertEquals(FolderLine("300 B of 375 B · 2 of 4 files", false), folderLine(375, TickTotals(2, 300), 4))
        assertEquals(FolderLine("Skipped · 4 videos", true), folderLine(375, TickTotals(0, 0), 4, sizesKnown = false, noun = "videos"))
    }

    @Test
    fun `the folder spoken label names its state`() {
        assertEquals("Season 1, folder, 2 files, all ticked", folderSpoken("Season 1", 2, 2))
        assertEquals("Season 1, folder, 2 files, none ticked", folderSpoken("Season 1", 2, 0))
        assertEquals("Season 1, folder, 2 files, 1 of 2 ticked", folderSpoken("Season 1", 2, 1))
        assertEquals("Season 1, folder, 2 videos, all ticked", folderSpoken("Season 1", 2, 2, noun = "videos"))
    }

    @Test
    fun `the bar label is the selection or the first word`() {
        assertEquals("Select a file to start", startLabel(0, 0))
        assertEquals("Start download · 1.0 MB", startLabel(3, 1_048_576))
        assertEquals("1.0 MB · 2 files", metaLine(1_048_576, 2))
        assertEquals("1 file", AddTorrentCopy.files(1))
    }

    // ---- space -------------------------------------------------------------------------------

    @Test
    fun `admissionFree keeps the storage reserve once`() {
        // Unknown total: the 500 MB floor, less the 200 MB Admission keeps itself.
        assertEquals(300L * 1024 * 1024, admissionFree(600L * 1024 * 1024, null, null))
        // A small target wins over a big folder.
        assertEquals(0L, admissionFree(600L * 1024 * 1024, null, 100L * 1024 * 1024))
        // A 256 GB phone reserves 1 GB (the cap), so 800 MB comes off 10 GB.
        assertEquals(10L * 1024 * 1024 * 1024 - (1024L - 200L) * 1024 * 1024, admissionFree(10L * 1024 * 1024 * 1024, 256L * 1024 * 1024 * 1024, null))
    }

    @Test
    fun `room, bar and overshoot follow the budget`() {
        assertEquals(50, roomBytes(100, 2))
        assertEquals(100, roomBytes(100, 1))
        assertEquals(0, roomBytes(-5, 1))
        assertEquals(1024L * 1024, overBytes(5, 3))
        assertEquals(3L * 1024 * 1024, overBytes(3L * 1024 * 1024 + 1, 1024L * 1024))
        assertEquals(1024L * 1024, overBytes(1, 1))
    }

    @Test
    fun `biggest first untick leaves one file and is stable`() {
        val list = listOf(TorrentFile(0, "a", 100), TorrentFile(1, "b", 300), TorrentFile(2, "c", 300))
        assertEquals(setOf(0), untickBiggestUntilFits(list, setOf(0, 1, 2), 150))
        assertEquals(setOf(1), untickBiggestUntilFits(list, setOf(1), 10))
        assertTrue(fitsWithoutFile(300, 200, 150, 2))
        assertFalse(fitsWithoutFile(300, 200, 150, 1))
        assertFalse(fitsWithoutFile(300, 200, 50, 2))
    }

    @Test
    fun `pending need counts unfinished work through Admission`() {
        val torrent =
            TorrentRow(
                id = "t", name = "t", state = "DOWNLOADING", pausedBy = null, finished = false,
                downloadSpeedBytes = 0, uploadSpeedBytes = 0, progressPercent = 0.0, downloadedBytes = 100,
                uploadedBytes = 0, totalSizeBytes = 500, etaSeconds = -1, peersConnected = 0, peersMobile = 0,
                peersTotal = null, seedsConnected = null, ratio = 0.0, seedDurationSeconds = 0, notStarted = false,
                allowedAnyway = false, error = null, outputFolder = "/d", addedAt = 0, downLimitBps = 0, upLimitBps = 0,
                stopWhenDone = null, moveProgress = null, health = null, includedBytes = 400, allSkipped = false,
                mainFile = null, readyFiles = null, missingFiles = 0, takingOver = false, heldBytes = 0, webSeeds = 0,
                resolvingSecs = null, activeSecs = 0, finishedAt = 0, sessionBytes = 0, bytesWifi = 0, bytesMobile = 0,
                boostMobileBytes = 0, stalledSecs = null, sortedInto = null, sortFallback = false, copyFailed = false,
                stats = null,
            )
        val download =
            DownloadRow(
                id = "d", name = "d", state = "downloading", pausedBy = null, urlDisplay = "u", size = 1000,
                downloaded = 250, downBps = 0, etaSeconds = -1, resumable = true, folder = "/d", addedAt = 0,
                errorCode = null, errorMessage = null, copyPending = false, copyFailed = false, fileMissing = false,
                muxNeeded = false, muxProgress = null, notStarted = false, allowedAnyway = false, debridJobId = null,
                stalled = false, notice = null, segmentsActive = 0, segmentsMobile = 0, stream = null, finishedAt = 0,
            )
        // 400 - 100 still to write for the torrent, 1000 - 250 for the download.
        assertEquals(1050L, pendingNeedOf(listOf(torrent), listOf(download)))
        assertEquals(0, pendingNeedOf(emptyList(), emptyList()))
        assertEquals(0L, Admission.torrentNeed(true, 400, 100))
    }

    // ---- the engine's answers ----------------------------------------------------------------

    @Test
    fun `a metadata answer becomes the preview model`() {
        val meta =
            metadataOf(
                mapOf(
                    "ok" to true,
                    "info_hash" to "AABB",
                    "name" to "Show",
                    "total_bytes" to 300,
                    "files" to listOf(mapOf("index" to 0, "path" to "Show/a.mkv", "length" to 300)),
                ),
            )
        assertEquals(TorrentMeta("aabb", "Show", 300, listOf(TorrentFile(0, "Show/a.mkv", 300))), meta)
        assertNull(metadataOf(mapOf("ok" to false, "code" to "METADATA_TIMEOUT")))
        assertNull(metadataOf(mapOf("ok" to true, "files" to emptyList<Any>())))
        // A missing total falls back to the files' own sizes.
        assertEquals(300L, metadataOf(mapOf("ok" to true, "info_hash" to "aa", "files" to listOf(mapOf("index" to 0, "path" to "a", "length" to 300))))?.totalBytes)
    }

    @Test
    fun `free space is read from the host answer`() {
        assertEquals(
            FreeSpace(100, 200, "staging", 90, "/data"),
            freeSpaceOf(mapOf("ok" to true, "freeBytes" to 100, "totalBytes" to 200, "mode" to "staging", "targetFreeBytes" to 90, "path" to "/data")),
        )
        assertEquals("direct", freeSpaceOf(mapOf("ok" to true, "freeBytes" to 5))?.mode)
        assertNull(freeSpaceOf(mapOf("ok" to false, "code" to "INTERNAL")))
        assertNull(freeSpaceOf(mapOf("ok" to true)))
    }

    @Test
    fun `the review handoff is one-time and keeps the latest four`() {
        val ids = (1..5).map { AddLinksHandoff.put("text $it") }
        // Five puts keep the latest four: the first is gone before anyone takes it.
        assertNull(AddLinksHandoff.take(ids[0]))
        assertEquals("text 2", AddLinksHandoff.take(ids[1]))
        // Taken once: the second read is empty.
        assertNull(AddLinksHandoff.take(ids[1]))
        assertEquals("text 5", AddLinksHandoff.take(ids[4]))
    }

    @Test
    fun `engine failures keep their code and plain reason`() {
        val stopped = mapOf("ok" to false, "code" to "NOT_INITIALIZED", "message" to "Engine isn't running yet")
        assertNull(failureCode(mapOf("ok" to true)))
        assertEquals("NOT_INITIALIZED", failureCode(stopped))
        assertTrue(isEngineStopped(stopped))
        assertFalse(isEngineStopped(mapOf("ok" to false, "code" to "PERMISSION")))
        assertEquals("It couldn't be started again.", engineStoppedBody(stopped))
        assertEquals("A real reason", engineStoppedBody(mapOf("ok" to false, "code" to "NOT_INITIALIZED", "debug_message" to "A real reason")))
    }
}
