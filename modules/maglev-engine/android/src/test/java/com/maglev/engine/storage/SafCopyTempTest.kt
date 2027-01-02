package com.maglev.engine.storage

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class SafCopyTempTest {
    @Test fun refusalSurvivesUnrelatedSettingsChangesAndRestart() {
        val saved = mapOf("picked:p" to "A", "copy_too_big:dl:x" to "A",
            "expanded_selection:t" to "/stage/sub", "copied_ids" to setOf("t|/stage/sub|A"),
            "copy_too_big:t" to "A")
        for (prefs in listOf(saved + ("tree_uri" to "B"), saved)) {
            val rejected = StorageManager.copySpace("/stage", prefs.toMap()) { 80L }.second
            assertTrue("dl:x|/stage/.picked/p" in rejected)
            assertTrue("t|expanded:/stage/sub" in rejected)
            assertFalse("dl:x|" in rejected)
        }
    }

    @Test fun expandedFiguresAndPermanentRefusalsFollowTheOriginalTree() {
        val prefs = mapOf("copied_ids" to setOf("a|/stage/sub|A"), "expanded_selection:a" to "/stage/sub",
            "tree_uri" to "B", "picked:p" to "A", "copy_too_big:a" to "A",
            "copy_too_big:dl:x" to "B", "copy_too_big:y" to "C")
        val snapshot = StorageManager.copySpace("/stage", prefs) { if (it == "A") 3L else 80L }
        assertEquals(mapOf("a|/stage/sub" to 3L), snapshot.first)
        assertEquals(setOf("a|expanded:/stage/sub", "a|/stage/.picked/p", "dl:x|"), snapshot.second)
        val revoked = StorageManager.copySpace("/stage", prefs - "copy_too_big:a") { null }
        assertEquals(-2L, revoked.first["a|/stage/sub"])
        assertEquals(setOf("dl:x|"), revoked.second)
    }

    @Test fun resumeReceiptsExcludeReopenedSelectionsAndKeepTheirOriginalDrive() {
        val bindings = mapOf("copied_ids" to setOf("dl:a|/stage/a|A", "b|/stage/b|B", "c|/stage/c|C"),
            "expanded_selection:b" to "/stage/b", "expanded_selection:c" to "/stage/other")
        val snapshot = StorageManager.copyReceipts(bindings) { "/storage/$it/folder" }
        assertEquals(setOf("dl:a|/stage/a", "c|/stage/c"), snapshot.first)
        assertEquals(mapOf("b|/stage/b" to "b"), snapshot.second)
    }

    @Test fun onlyConfirmedRevocationWaitsForPermission() {
        val failures = CopyFailures()
        assertFalse(failures.revoked { true })
        assertFalse(failures.revoked { throw IllegalStateException("provider busy") })
        for (id in listOf("dl:file", "torrent")) {
            val hold = failures.revoked { false }
            failures.note(id, 60000, if (hold) "B" else null, oneOff = true)
            assertFalse(failures.hasTimedRetry(1))
            failures.picked("A")
            assertTrue(failures.waiting(id, 60001))
            failures.picked("B")
            assertFalse(failures.waiting(id, 60001))
        }
    }

    @Test fun onlyTimedRetriesHoldTheServiceUntilTheNextEligiblePoll() {
        val failures = CopyFailures()
        failures.restore("lost")
        failures.note("picker", 60001, "tree")
        assertFalse(failures.hasTimedRetry(1))
        failures.note("dl:file", 60001, null)
        assertTrue(failures.hasTimedRetry(60000))
        assertFalse(failures.waiting("dl:file", 60001))
        assertFalse(failures.hasTimedRetry(60001))
        failures.note("torrent", 120001, null)
        assertTrue(failures.hasTimedRetry(60001))
        failures.forget("torrent")
        assertFalse(failures.hasTimedRetry(60001))
    }

    @Test fun destinationDriveSurvivesDifferentRootsAndTheDefault() {
        val prefs = mapOf("picked:a" to "/storage/AB-CD/A", "picked:b" to "/storage/ab-cd/B",
            "picked:c" to "/storage/emulated/0/C", "tree_uri" to "/storage/AB-CD/default")
        val drives = StorageManager.targetDrives("/stage", prefs) { it }
        assertEquals(mapOf("" to "ab-cd", "/stage/.picked/a" to "ab-cd", "/stage/.picked/b" to "ab-cd",
            "/stage/.picked/c" to "internal"), drives)
    }

    @Test fun restartRebuildsSeparatePickedFiguresWithoutReadingTheDefault() {
        val prefs = mapOf("picked:a" to "A", "picked:b" to "B", "picked:c" to "lost", "tree_uri" to "A")
        val figures = StorageManager.pickedSpaces("/phone/Staging", prefs) { tree ->
            when (tree) {
                "A" -> 80L
                "B" -> 0L
                else -> null
            }
        }
        assertEquals(mapOf("/phone/Staging/.picked/a" to 80L, "/phone/Staging/.picked/b" to 0L), figures)
    }

    @Test fun defaultTreeAloneUsesItsPersistedGrant() {
        val tree = "content://cloud/tree/drive"
        val settings = mapOf("tree_uri" to tree, "tree_mode" to "staging")
        var reads = 0
        val available = StorageManager.treeSpaceReader({ reads++; setOf(tree) }) { -1L }
        assertTrue(StorageManager.pickedSpaces("/stage", settings, available).isEmpty())
        assertEquals(-1L, StorageManager.stagedFree(settings, available))
        assertEquals(1, reads)

        val revoked = StorageManager.treeSpaceReader({ emptySet() }) { error("cannot measure a revoked tree") }
        assertEquals(-2L, StorageManager.stagedFree(settings, revoked))
    }

    @Test fun defaultAndOneOffSharingATreeMeasureOncePerSnapshot() {
        val tree = "content://local/tree/sdcard"
        val bindings = mapOf("tree_uri" to tree, "picked:p" to tree)
        var reads = 0
        var measurements = 0
        val available = StorageManager.treeSpaceReader({ reads++; setOf(tree) }) { measurements++; 37L }
        assertEquals(0, reads)
        assertEquals(mapOf("/stage/.picked/p" to 37L), StorageManager.pickedSpaces("/stage", bindings, available))
        assertEquals(37L, StorageManager.stagedFree(bindings, available))
        assertEquals(1, reads)
        assertEquals(1, measurements)
    }

    @Test fun stagedDownloadsKeepTheRoomForTheirCopyInADirectFolder() {
        for (mode in listOf("staging", "direct")) {
            val prefs = mapOf("tree_uri" to "/storage/emulated/0/Torrents", "tree_mode" to mode)
            assertEquals(7L, StorageManager.stagedFree(prefs) { 7L })
            assertEquals(-2L, StorageManager.stagedFree(prefs) { null })
        }
        assertEquals(null, StorageManager.stagedFree(emptyMap<String, Any>()) { 7L })
    }

    @Test fun restartMeasuresTheConfirmedLinkTreeAfterSwitchingOrClearingSettings() {
        val original = "/storage/A/original"
        val key = DownloadTree.key(original)
        val binding = "download:$key"
        val saved = mapOf("download_tree:$key" to original, "download_tree:wrong" to "/storage/B/stray",
            "copy_too_big:dl:x" to original)
        for (prefs in listOf(saved, saved + ("tree_uri" to "/storage/B/default"))) {
            val figures = StorageManager.pickedSpaces("/stage", prefs) { if (it == original) 5L else 80L }
            assertEquals(mapOf(binding to 5L), figures)
            assertEquals(emptyMap<String, Long>(), StorageManager.pickedSpaces("/stage", prefs) { null })
            assertEquals("a", StorageManager.targetDrives("/stage", prefs) { it }[binding])
            assertEquals(setOf("dl:x|$binding"), StorageManager.copySpace("/stage", prefs) { null }.second)
        }
    }

    @Test fun linkNoticeRequiresPublicationAndSurvivesLossOfThePreviousState() {
        assertFalse(StorageManager.linkCompleted(null, false))
        assertTrue(StorageManager.linkCompleted(null, true))
        assertTrue(StorageManager.linkCompleted("copying", false))
        assertFalse(StorageManager.linkCompleted("finished", true))
        assertTrue(StorageManager.linkCompleted("downloading", false))
    }

    @Test fun expandingTheSelectionReopensEvenAnEqualSizeSwap() {
        val files = listOf(mapOf("index" to 0L, "included" to true), mapOf("index" to 1L, "included" to false))
        fun priorities(first: String, second: String) =
            listOf(mapOf("index" to 0, "priority" to first), mapOf("index" to 1, "priority" to second))
        assertFalse(StorageManager.expandsSelection(files, priorities("first", "skip")))
        assertTrue(StorageManager.expandsSelection(files, priorities("normal", "normal")))
        assertTrue(StorageManager.expandsSelection(files, priorities("skip", "normal")))
        assertTrue(StorageManager.expandsSelection(files, emptyList()))
    }

    @Test fun bothSelectionApisRecheckOnlyASmallerLargestFile() {
        val files = listOf(5L, 1L, 6L).mapIndexed { i, size ->
            mapOf("index" to i, "length" to (size shl 30), "included" to (i != 2))
        }
        fun skip(vararg ids: Int) = ids.map { mapOf("index" to it, "priority" to "skip") }
        assertTrue(StorageManager.selectionShrinks(files, skip(0, 2), null))
        assertTrue(StorageManager.selectionShrinks(files, emptyList(), setOf(1)))
        assertFalse(StorageManager.selectionShrinks(files, skip(0), null)) // omitted 6 GiB file becomes normal
        assertFalse(StorageManager.selectionShrinks(files, skip(1, 2), null))
        assertFalse(StorageManager.selectionShrinks(files, emptyList(), setOf(1, 2)))
        assertFalse(StorageManager.selectionShrinks(files, skip(2), null))
    }

    @Test fun shrinkingTheSelectionRetiresOnlyAnObsoleteSizeRefusal() {
        val files = listOf(5L, 1L, 6L).mapIndexed { i, size ->
            mapOf("index" to i, "length" to (size shl 30), "included" to (i != 2))
        }
        assertTrue(StorageManager.removedLargest(files, setOf(0)))
        val skippedUnknown = files.take(2) + listOf(files[2] - "length")
        assertTrue(StorageManager.removedLargest(skippedUnknown, setOf(0)))
        assertFalse(StorageManager.selectionShrinks(skippedUnknown, emptyList(), setOf(1, 2)))
        assertFalse(StorageManager.removedLargest(files, setOf(1)))
        assertFalse(StorageManager.removedLargest(files, setOf(2)))
        assertFalse(StorageManager.removedLargest(files + files[0].plus("index" to 3), setOf(0)))
        assertTrue(StorageManager.expandsSelection(files, emptyList(), setOf(0, 2)))
        assertFalse(StorageManager.expandsSelection(files, emptyList(), setOf(0)))
    }

    @Test fun oldReceiptPinsTheTreeButCannotPublishAnExpandedSelection() {
        val saved = setOf("t|/stage|A")
        val original = StorageManager.receiptIndex(saved)["t|/stage"]
        assertEquals("A", original)
        assertFalse(StorageManager.coversSelection(original, "A", "/stage", "/stage"))
        assertFalse(StorageManager.coversSelection(original, "B", "/stage", null))
        assertTrue(StorageManager.coversSelection(original, "A", "/stage", null))
    }

    @Test fun publicationSurvivesRestartAndDoesNotFollowTheNextPick() {
        val saved = setOf("dl:1|/stage|A", "torrent|/stage/Show|B")
        for (next in listOf("C", null)) {
            fun target(id: String, folder: String) = StorageManager.receiptIndex(saved.toSet())["$id|$folder"] ?: next
            assertEquals("A", target("dl:1", "/stage"))
            assertEquals("B", target("torrent", "/stage/Show"))
            assertEquals(next, target("torrent", "/stage"))
            assertEquals(next, target("dl:10", "/stage"))
        }
    }

    @Test fun clearingDefaultCannotPublishAnUncopiedFile() {
        val receipts = StorageManager.publishedPaths(setOf("dl:1|/stage|A", "torrent|/stage/Show|B"))
        for (id in listOf("dl:2", "other")) {
            assertTrue(StorageManager.destinationLost(id, "/stage", null, receipts))
            assertFalse(StorageManager.destinationLost(id, "/stage", "A", receipts))
        }
        assertFalse(StorageManager.destinationLost("dl:1", "/stage", null, receipts))
        assertFalse(StorageManager.destinationLost("torrent", "/stage/Show", null, receipts))
        assertTrue(StorageManager.destinationLost("torrent", "/stage", null, receipts))
    }

    @Test fun resetNoticeDoesNotReleaseAnExistingHold() {
        val failures = CopyFailures()
        assertTrue(failures.restore("fresh"))
        assertFalse(failures.restore("fresh"))
        assertFalse(failures.waiting("fresh", 0))
        failures.note("held", 100, "A")
        assertFalse(failures.restore("held"))
        assertTrue(failures.waiting("held", 101))
    }

    @Test fun pickingTreeReopensOnlyItsShortCopies() {
        val failures = CopyFailures()
        failures.note("dl:1", 100, "A")
        failures.note("torrent", 100, "A")
        failures.note("dl:2", 100, "B")
        failures.note("dl:3", 100, null)
        assertTrue(failures.waiting("dl:1", 101))
        failures.note("default", 100, "A", oneOff = false)
        failures.picked("C")
        assertTrue(failures.waiting("default", 101))
        failures.picked()
        assertFalse(failures.waiting("default", 10))
        assertTrue(failures.waiting("dl:1", 101))
        assertTrue(failures.waiting("torrent", 101))
        failures.picked("A")
        assertFalse(failures.waiting("dl:1", 10))
        assertFalse(failures.waiting("torrent", 10))
        assertTrue(failures.waiting("dl:2", 101))
        assertTrue(failures.waiting("dl:3", 10))
    }

    @Test fun retryHidesStaleFailureWithoutLosingNotificationHistory() {
        val failures = CopyFailures()
        assertTrue(failures.note("dl:1", 100, null))
        assertTrue(failures.showFailure("dl:1", running = false))
        assertFalse(failures.waiting("dl:1", 100))
        assertFalse(failures.showFailure("dl:1", running = true))
        assertFalse(failures.note("dl:1", 200, null))
        assertTrue(failures.showFailure("dl:1", running = false))
        assertTrue(failures.forget("dl:1"))
        assertFalse(failures.showFailure("dl:1", running = false))
    }

    @Test fun restartBetweenPublicationAndCleanupCanResolveRecordedPath() {
        val dir = java.nio.file.Files.createTempDirectory("restart").toFile()
        try {
            val src = java.io.File(dir, "source").apply { writeText("whole") }
            val dest = StorageManager.reservePhoneFile(dir, "phone")
            var receipt: Pair<String, Long>? = null
            StorageManager.moveRecorded(src, dest, { path, size, _ ->
                receipt = path to size
                true
            }, rename = { _, _ -> false }, removeSource = {
                val (path, size) = requireNotNull(receipt)
                assertTrue(src.isFile)
                assertTrue(StorageManager.publishedMove(java.io.File(path), size))
                false
            })
            assertTrue(dest.isFile)
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun phoneMoveRequiresRecordAndHidesPartialCopies() {
        val dir = java.nio.file.Files.createTempDirectory("recover").toFile()
        try {
            val src = java.io.File(dir, "source").apply { writeText("whole") }
            val dest = StorageManager.reservePhoneFile(dir, "phone")
            assertFalse(StorageManager.moveRecorded(src, dest, { _, _, _ -> false }))
            assertEquals("whole", src.readText())
            assertFalse(dest.exists())
            val next = StorageManager.reservePhoneFile(dir, "phone")
            var recorded = false
            assertTrue(StorageManager.moveRecorded(src, next, { path, size, _ ->
                assertEquals(next.absolutePath, path)
                assertTrue(src.isFile)
                assertFalse(StorageManager.publishedMove(next, size))
                recorded = true
                true
            }))
            assertTrue(recorded)
            assertTrue(StorageManager.publishedMove(next, 5L))
            assertEquals("whole", next.readText())
            assertFalse(src.exists())
        } finally {
            dir.deleteRecursively()
        }
    }

    /** An empty file whose name was not saved yet would stay in Download/Maglev after a kill. */
    @Test fun aReservedNameIsSavedBeforeItsFileExists() {
        val dir = java.nio.file.Files.createTempDirectory("reserve").toFile()
        try {
            java.io.File(dir, "phone").writeText("other")
            val saved = mutableListOf<String>()
            val dest = StorageManager.reservePhoneFile(dir, "phone") {
                assertFalse(it.exists())
                saved += it.name
                true
            }
            assertTrue(dest.isFile)
            assertEquals(listOf(dest.name), saved)
            assertTrue(runCatching { StorageManager.reservePhoneFile(dir, "next") { false } }.isFailure)
            assertEquals(setOf("phone", dest.name), dir.list()?.toSet())
        } finally {
            dir.deleteRecursively()
        }
    }

    /** Process death runs no finally block, so the test writes what it leaves: half a scratch file and the empty name. */
    @Test fun aMoveCutOffByProcessDeathLeavesNothingBehind() {
        val dir = java.nio.file.Files.createTempDirectory("cutoff").toFile()
        try {
            val src = java.io.File(dir, "source").apply { writeText("whole") }
            var saved = ""
            assertFalse(StorageManager.moveRecorded(src, StorageManager.reservePhoneFile(dir, "phone"), { _, _, path ->
                saved = path
                false
            }))
            val scratch = java.io.File(saved)
            assertEquals(dir, scratch.parentFile)
            scratch.writeText("who")
            val dest = StorageManager.reservePhoneFile(dir, "phone")
            assertTrue(StorageManager.clearCutOffMove(dest, scratch, 5L))
            assertEquals(listOf("source"), dir.list()?.toList())
            assertEquals("whole", src.readText())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun aCutOffMoveRetriesWhileTheEmptyReservationCannotBeDeleted() {
        val dir = java.nio.file.Files.createTempDirectory("cutoff-retry").toFile()
        try {
            var allowDeletion = false
            val dest = object : File(dir, "phone") {
                override fun delete() = allowDeletion && super.delete()
            }
            assertTrue(dest.createNewFile())
            val scratch = File(dir, ".maglev-a.tmp")

            assertFalse(StorageManager.clearCutOffMove(dest, scratch, 5L))
            assertTrue(dest.isFile)
            assertFalse(scratch.exists())

            allowDeletion = true
            assertTrue(StorageManager.clearCutOffMove(dest, scratch, 5L))
            assertFalse(dest.exists())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun clearingACutOffMoveAcceptsAReservationAlreadyGone() {
        val dir = java.nio.file.Files.createTempDirectory("cutoff-gone").toFile()
        try {
            val dest = object : File(dir, "phone") {
                override fun delete(): Boolean {
                    super.delete()
                    return false
                }
            }
            val scratch = File(dir, ".maglev-a.tmp")
            assertTrue(StorageManager.clearCutOffMove(dest, scratch, 5L))
            assertTrue(dest.createNewFile())
            assertTrue(StorageManager.clearCutOffMove(dest, scratch, 5L))
            assertFalse(dest.exists())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun clearingACutOffMoveKeepsNonEmptyFilesAndWaitsForItsFolder() {
        val dir = java.nio.file.Files.createTempDirectory("finished").toFile()
        try {
            val dest = java.io.File(dir, "phone").apply { writeText("whole") }
            assertTrue(StorageManager.clearCutOffMove(dest, java.io.File(dir, ".maglev-a.tmp"), 5L))
            assertEquals("whole", dest.readText())
            val unrelated = File(dir, "unrelated").apply { writeText("leave this file") }
            assertTrue(StorageManager.clearCutOffMove(unrelated, File(dir, ".maglev-a.tmp"), 5L))
            assertEquals("leave this file", unrelated.readText())
            val away = java.io.File(dir, "away")
            assertFalse(StorageManager.clearCutOffMove(java.io.File(away, "phone"), java.io.File(away, ".maglev-a.tmp"), 5L))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun failedCleanupLeavesBothCompleteAndReportsIt() {
        val dir = java.nio.file.Files.createTempDirectory("cleanup").toFile()
        try {
            val src = java.io.File(dir, "source").apply { writeText("whole") }
            val dest = StorageManager.reservePhoneFile(dir, "phone")
            var warned = false
            assertTrue(StorageManager.moveRecorded(src, dest, { _, _, _ -> true },
                rename = { _, _ -> false }, removeSource = { false }, cleanupFailed = { warned = true }))
            assertTrue(warned)
            assertEquals("whole", src.readText())
            assertEquals("whole", dest.readText())
            assertFalse(StorageManager.publishedMove(dest, 6L))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun `staged picks survive a new default and missing bindings never redirect`() {
        val root = "/private/Staging"
        val saved = mapOf("a" to "card/Movies", "b" to "card/Music")
        fun resolve(path: String) = StorageManager.resolveTree(root, path, "new default", saved::get)
        assertEquals("card/Movies", resolve("$root/.picked/a/film"))
        assertEquals("card/Music", resolve("$root/.picked/b"))
        assertNull(resolve("$root/.picked/gone"))
        assertEquals("new default", resolve("$root/normal"))
    }

    @Test
    fun `concurrent moves reserve different names and preserve earlier files`() {
        val dir = java.nio.file.Files.createTempDirectory("move").toFile()
        val original = java.io.File(dir, "movie.mp4")
        original.writeText("original")
        try {
            val first = StorageManager.reservePhoneFile(dir, original.name)
            val second = StorageManager.reservePhoneFile(dir, original.name)
            assertTrue(first.exists() && second.exists())
            assertNotEquals(first, second)
            assertEquals("original", original.readText())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun `temp names carry the marker and a tag, and a provider extension after it is still recognised`() {
        val tagged = SafCopyTemp.tempName("movie.mp4", "ab12cd34")
        assertEquals("movie.mp4.ab12cd34.maglev.tmp", tagged)
        assertNotEquals(tagged, SafCopyTemp.tempName("movie.mp4", "ffffffff"))
        assertTrue(SafCopyTemp.isTempName(tagged))
        assertTrue(SafCopyTemp.isTempName("$tagged.mp4"))
        assertFalse(SafCopyTemp.isTempName("movie.mp4"))
        assertFalse(SafCopyTemp.isTempName(null))
    }

    @Test
    fun `a copy the card can't hold or has no room for gets plain words, other failures none`() {
        assertEquals(SafCopyTemp.TOO_BIG, SafCopyTemp.driveFailure("write failed: EFBIG (File too large)", null))
        assertEquals(SafCopyTemp.TOO_BIG, SafCopyTemp.driveFailure(null, SafCopyTemp.EFBIG))
        assertEquals(SafCopyTemp.NO_SPACE, SafCopyTemp.driveFailure("write failed: ENOSPC (No space left on device)", null))
        assertEquals(SafCopyTemp.NO_SPACE, SafCopyTemp.driveFailure("Something", SafCopyTemp.ENOSPC))
        assertNull(SafCopyTemp.driveFailure("open failed: EACCES (Permission denied)", 13))
        assertNull(SafCopyTemp.driveFailure(null, null))
        assertEquals("Your SD card is full.", SafCopyTemp.NO_SPACE)
    }

    @Test
    fun `a leftover temp file never causes FreeName to number the real file`() {
        val taken = setOf(SafCopyTemp.tempName("movie.mp4", "ab12cd34"))
        assertEquals("movie.mp4", FreeName.pick("movie.mp4") { it in taken })
    }

    private class FakeNode(
        var name: String,
        val isDir: Boolean = false,
        val writable: Boolean = true,
    ) {
        val children = ArrayList<FakeNode>()
        var listCalls = 0
        var deleteCalls = 0
        var deleteResult = true

        fun add(child: FakeNode): FakeNode {
            children.add(child)
            return child
        }
    }

    @Test
    fun `resolves shared parent once and lists directory once across multi-file copy`() {
        val root = FakeNode("root", isDir = true)
        val videos = root.add(FakeNode("Videos", isDir = true))
        val show = videos.add(FakeNode("Show", isDir = true))
        show.add(FakeNode("ep1.mkv"))
        show.add(FakeNode("ep2.mkv"))
        show.add(FakeNode("ep3.mkv"))

        val cache = SafTreeCache<FakeNode>()
        var rootLoads = 0
        var findFallbacks = 0

        fun resolve(path: String): FakeNode? {
            val loadedRoot = cache.getOrLoadRoot { rootLoads++; root } ?: return null
            val parts = path.split('/').filter { it.isNotEmpty() }
            var cur = loadedRoot
            var curKey = ""
            for (seg in parts.dropLast(1)) {
                val cached = cache.getDir(curKey, seg)
                if (cached != null) {
                    cur = cached.node
                    curKey = cached.canonicalKey
                    continue
                }
                val found = cache.findChildIgnoreCase(
                    dirKey = curKey,
                    name = seg,
                    listChildren = { cur.listCalls++; cur.children.toTypedArray() },
                    nameOf = { it.name },
                    fallback = { findFallbacks++; null },
                ) ?: return null
                val dir = cache.putDir(curKey, seg, found.node, found.name)
                cur = dir.node
                curKey = dir.canonicalKey
            }
            val leaf = parts.last()
            return cache.findChildIgnoreCase(
                dirKey = curKey,
                name = leaf,
                listChildren = { cur.listCalls++; cur.children.toTypedArray() },
                nameOf = { it.name },
                fallback = { findFallbacks++; null },
            )?.node
        }

        assertEquals("ep1.mkv", resolve("Videos/Show/ep1.mkv")?.name)
        assertEquals("ep2.mkv", resolve("videos/show/ep2.mkv")?.name)
        assertEquals("ep3.mkv", resolve("VIDEOS/SHOW/ep3.mkv")?.name)

        assertEquals(1, rootLoads)
        assertEquals(1, root.listCalls)
        assertEquals(1, videos.listCalls)
        assertEquals(1, show.listCalls)
        assertEquals(0, findFallbacks)
    }

    @Test
    fun `FreeName pick uses cached children and tracks creates renames and deletes`() {
        val dir = FakeNode("Videos", isDir = true)
        dir.add(FakeNode("movie.mkv"))

        val cache = SafTreeCache<FakeNode>()
        var findFallbacks = 0

        fun pickName(desired: String): String = FreeName.pick(desired) { candidate ->
            cache.hasChildIgnoreCase(
                dirKey = "videos",
                name = candidate,
                listChildren = { dir.listCalls++; dir.children.toTypedArray() },
                nameOf = { it.name },
                fallback = { findFallbacks++; false },
            )
        }

        // First pick lists once and avoids the existing file.
        val first = pickName("movie.mkv")
        assertEquals("movie (1).mkv", first)
        assertEquals(1, dir.listCalls)
        assertEquals(0, findFallbacks)

        // Placing a temp file then renaming it to `first` updates the cache without re-listing.
        val tmpName = SafCopyTemp.tempName(first, "abcd1234")
        val tmp = FakeNode(tmpName)
        cache.putChild("videos", tmpName, tmp)
        val placed = FakeNode(first)
        cache.removeChild("videos", tmpName)
        cache.putChild("videos", first, placed)

        // Case-insensitive collision is detected from the cache with zero extra list calls.
        val second = pickName("Movie.mkv")
        assertEquals("Movie (2).mkv", second)
        assertEquals(1, dir.listCalls)
        assertEquals(0, findFallbacks)

        // Deleting `first` frees that name again without re-listing.
        cache.removeChild("videos", first)
        assertEquals("Movie (1).mkv", pickName("Movie.mkv"))
        assertEquals(1, dir.listCalls)
    }

    @Test
    fun `exact match wins over case-insensitive match and survives sibling removal`() {
        val dir = FakeNode("root", isDir = true)
        val lower = dir.add(FakeNode("note.txt"))
        val upper = dir.add(FakeNode("Note.txt"))
        val cache = SafTreeCache<FakeNode>()

        val exactUpper = cache.findChildIgnoreCase(
            dirKey = "",
            name = "Note.txt",
            listChildren = { dir.listCalls++; dir.children.toTypedArray() },
            nameOf = { it.name },
            fallback = { null },
        )
        assertSame(upper, exactUpper?.node)

        val exactLower = cache.findChildExact(
            dirKey = "",
            name = "note.txt",
            listChildren = { dir.listCalls++; dir.children.toTypedArray() },
            nameOf = { it.name },
            fallback = { null },
        )
        assertSame(lower, exactLower?.node)

        // Removing `note.txt` promotes `Note.txt` for case-insensitive lookup.
        cache.removeChild("", "note.txt")
        val afterRemove = cache.findChildIgnoreCase(
            dirKey = "",
            name = "note.txt",
            listChildren = { dir.listCalls++; dir.children.toTypedArray() },
            nameOf = { it.name },
            fallback = { null },
        )
        assertSame(upper, afterRemove?.node)
        assertEquals(1, dir.listCalls)
    }

    @Test
    fun `failed listing is not cached and falls back`() {
        val cache = SafTreeCache<FakeNode>()
        val fallbackNode = FakeNode("a.txt")
        var listAttempts = 0
        var fallbackCalls = 0

        val first = cache.findChildIgnoreCase(
            dirKey = "dir",
            name = "a.txt",
            listChildren = { listAttempts++; null },
            nameOf = { it.name },
            fallback = { fallbackCalls++; SafTreeCache.Entry(fallbackNode, fallbackNode.name) },
        )
        assertSame(fallbackNode, first?.node)

        val second = cache.findChildIgnoreCase(
            dirKey = "dir",
            name = "a.txt",
            listChildren = { listAttempts++; arrayOf(fallbackNode) },
            nameOf = { it.name },
            fallback = { fallbackCalls++; null },
        )
        assertSame(fallbackNode, second?.node)
        assertEquals(2, listAttempts)
        assertEquals(1, fallbackCalls)
    }

    @Test
    fun `provider-renamed directory caches both requested and actual keys and invalidates together`() {
        val cache = SafTreeCache<FakeNode>()
        val dir = FakeNode("My_Show", isDir = true)

        val stored = cache.putDir("videos", "My:Show", dir, "My_Show")
        assertEquals("videos/my_show", stored.canonicalKey)
        assertSame(dir, cache.getDir("videos", "My:Show")?.node)
        assertSame(dir, cache.getDir("videos", "My_Show")?.node)

        cache.invalidateDir("videos/my_show")
        assertNull(cache.getDir("videos", "My:Show"))
        assertNull(cache.getDir("videos", "My_Show"))
    }

    @Test
    fun `removeChild by alias key invalidates canonical directory and nested entries`() {
        val cache = SafTreeCache<FakeNode>()
        val show = FakeNode("My_Show", isDir = true)
        val season = FakeNode("Season 1", isDir = true)

        cache.putDir("videos", "My:Show", show, "My_Show")
        cache.putDir("videos/my_show", "Season 1", season, "Season 1")
        cache.findChildIgnoreCase(
            dirKey = "videos/my_show",
            name = "ep1.mkv",
            listChildren = { arrayOf(season) },
            nameOf = { it.name },
            fallback = { null },
        )
        assertTrue(cache.hasListing("videos/my_show"))

        cache.removeChild("videos", "My:Show")
        assertNull(cache.getDir("videos", "My:Show"))
        assertNull(cache.getDir("videos", "My_Show"))
        assertNull(cache.getDir("videos/my_show", "Season 1"))
        assertFalse(cache.hasListing("videos/my_show"))
    }

    @Test
    fun `invalidateChildren refreshes listing once so concurrent writer files are seen`() {
        val dir = FakeNode("Videos", isDir = true)
        dir.add(FakeNode("movie.mkv"))

        val cache = SafTreeCache<FakeNode>()
        fun pickName(desired: String): String = FreeName.pick(desired) { candidate ->
            cache.hasChildIgnoreCase(
                dirKey = "videos",
                name = candidate,
                listChildren = { dir.listCalls++; dir.children.toTypedArray() },
                nameOf = { it.name },
                fallback = { false },
            )
        }

        assertEquals("Movie (1).mkv", pickName("Movie.mkv"))
        assertEquals(1, dir.listCalls)

        // Simulate another job creating "Movie (1).mkv" behind this cache's back.
        dir.add(FakeNode("Movie (1).mkv"))
        cache.invalidateChildren("videos")
        assertFalse(cache.hasListing("videos"))

        assertEquals("Movie (2).mkv", pickName("Movie.mkv"))
        assertEquals(2, dir.listCalls)
    }

    @Test
    fun `evaluateTypeFoldersUsable calls listFiles once for all seven type folders`() {
        val root = FakeNode("root", isDir = true)
        root.add(FakeNode("videos", isDir = true, writable = true))
        root.add(FakeNode("Music", isDir = true, writable = false))
        root.add(FakeNode("Documents", isDir = false, writable = true)) // file blocking folder
        root.add(FakeNode("archives", isDir = true, writable = false))
        root.add(FakeNode("Archives", isDir = true, writable = true)) // exact match wins

        val names = listOf("Videos", "Music", "Documents", "Archives", "Apps", "Images", "Other")
        var fallbackCalls = 0
        val result = evaluateTypeFoldersUsable(
            names = names,
            listChildren = { root.listCalls++; root.children.toTypedArray() },
            nameOf = { it.name },
            isWritableDir = { it.isDir && it.writable },
            findFallback = { fallbackCalls++; null },
        )

        assertEquals(1, root.listCalls)
        assertEquals(0, fallbackCalls)
        assertEquals(true, result["Videos"]) // matched `videos`
        assertEquals(false, result["Music"]) // read-only directory
        assertEquals(false, result["Documents"]) // regular file in the way
        assertEquals(true, result["Archives"]) // exact writable match wins over `archives`
        assertEquals(true, result["Apps"]) // absent
        assertEquals(true, result["Images"]) // absent
        assertEquals(true, result["Other"]) // absent
    }

    @Test
    fun `evaluateTypeFoldersUsable falls back when listFiles returns null`() {
        val music = FakeNode("Music", isDir = false)
        val result = evaluateTypeFoldersUsable(
            names = listOf("Videos", "Music"),
            listChildren = { null },
            nameOf = { it.name },
            isWritableDir = { it.isDir && it.writable },
            findFallback = { if (it == "Music") music else null },
        )
        assertEquals(true, result["Videos"])
        assertEquals(false, result["Music"])
    }

    @Test
    fun `deletePathInTree walks upward on retained ancestors without re-walking from root`() {
        val root = FakeNode("root", isDir = true)
        val a = root.add(FakeNode("a", isDir = true))
        val b = a.add(FakeNode("b", isDir = true))
        val c = b.add(FakeNode("c", isDir = true))
        val file = c.add(FakeNode("ep1.mkv"))

        var findChildCalls = 0
        val deletedKeys = ArrayList<String>()

        val ok = deletePathInTree(
            root = root,
            relativePath = "a/b/c/ep1.mkv",
            findChild = { dir, _, seg ->
                findChildCalls++
                dir.children.firstOrNull { it.name.equals(seg, ignoreCase = true) }
                    ?.let { SafTreeCache.Entry(it, it.name) }
            },
            deleteNode = { node ->
                node.deleteCalls++
                if (node.deleteResult) {
                    listOf(root, a, b, c).forEach { it.children.remove(node) }
                }
                node.deleteResult
            },
            isEmptyDir = { it.isDir && it.children.isEmpty() },
            onDeleted = { deletedKeys.add(it.relKey) },
        )

        assertTrue(ok)
        // Exactly 4 downward lookups (a, b, c, ep1.mkv) — zero re-walks from root!
        assertEquals(4, findChildCalls)
        assertEquals(listOf("a/b/c/ep1.mkv", "a/b/c", "a/b", "a"), deletedKeys)
        assertEquals(1, file.deleteCalls)
        assertEquals(1, c.deleteCalls)
        assertEquals(1, b.deleteCalls)
        assertEquals(1, a.deleteCalls)
        assertEquals(0, root.deleteCalls)
    }

    @Test
    fun `deletePathInTree stops ascending at a non-empty parent and handles missing or empty path`() {
        val root = FakeNode("root", isDir = true)
        val a = root.add(FakeNode("a", isDir = true))
        val b = a.add(FakeNode("b", isDir = true))
        val ep1 = b.add(FakeNode("ep1.mkv"))
        val ep2 = b.add(FakeNode("ep2.mkv"))

        val deleted = ArrayList<String>()
        val ok = deletePathInTree(
            root = root,
            relativePath = "a/b/ep1.mkv",
            findChild = { dir, _, seg ->
                dir.children.firstOrNull { it.name.equals(seg, ignoreCase = true) }
                    ?.let { SafTreeCache.Entry(it, it.name) }
            },
            deleteNode = { node ->
                listOf(root, a, b).forEach { it.children.remove(node) }
                true
            },
            isEmptyDir = { it.isDir && it.children.isEmpty() },
            onDeleted = { deleted.add(it.relKey) },
        )
        assertTrue(ok)
        assertEquals(listOf("a/b/ep1.mkv"), deleted)
        assertTrue(b.children.contains(ep2))
        assertEquals(1, a.children.size)

        // Failed file delete returns false and leaves ancestors untouched.
        ep2.deleteResult = false
        val failed = deletePathInTree(
            root = root,
            relativePath = "a/b/ep2.mkv",
            findChild = { dir, _, seg ->
                dir.children.firstOrNull { it.name.equals(seg, ignoreCase = true) }
                    ?.let { SafTreeCache.Entry(it, it.name) }
            },
            deleteNode = { it.deleteResult },
            isEmptyDir = { it.isDir && it.children.isEmpty() },
        )
        assertFalse(failed)

        // Empty path never deletes root.
        assertTrue(
            deletePathInTree(
                root = root,
                relativePath = "",
                findChild = { _, _, _ -> null },
                deleteNode = { it.deleteCalls++; true },
                isEmptyDir = { true },
            ),
        )
        assertEquals(0, root.deleteCalls)
    }

    @Test
    fun `caches tree accessibility once per unique tree URI per pass`() {
        val cache = DownloadFileCheck.TreeCheckCache()
        val treeChecks = HashMap<String, Int>()
        val docChecks = HashMap<String, Int>()

        fun checkTree(key: String, accessible: Boolean): () -> Boolean = {
            treeChecks[key] = (treeChecks[key] ?: 0) + 1
            accessible
        }

        fun checkDoc(id: String, exists: Boolean?): () -> Boolean? = {
            docChecks[id] = (docChecks[id] ?: 0) + 1
            exists
        }

        assertEquals(
            DownloadFileCheck.Seen.PRESENT,
            DownloadFileCheck.checkDocumentWithCache("tree://a", cache, checkTree("tree://a", true), checkDoc("1", true)),
        )
        assertEquals(
            DownloadFileCheck.Seen.ABSENT,
            DownloadFileCheck.checkDocumentWithCache("tree://a", cache, checkTree("tree://a", true), checkDoc("2", false)),
        )
        assertEquals(
            DownloadFileCheck.Seen.UNKNOWN,
            DownloadFileCheck.checkDocumentWithCache("tree://a", cache, checkTree("tree://a", true), checkDoc("3", null)),
        )
        assertEquals(
            DownloadFileCheck.Seen.PRESENT,
            DownloadFileCheck.checkDocumentWithCache("tree://b", cache, checkTree("tree://b", true), checkDoc("4", true)),
        )

        // Doc "2" returns false so cached tree accessibility is re-checked once to rule out mid-pass unmount.
        assertEquals(2, treeChecks["tree://a"])
        assertEquals(1, treeChecks["tree://b"])
        assertEquals(1, docChecks["1"])
        assertEquals(1, docChecks["2"])
        assertEquals(1, docChecks["3"])
        assertEquals(1, docChecks["4"])
    }

    @Test
    fun `inaccessible tree caches false and skips document queries`() {
        val cache = DownloadFileCheck.TreeCheckCache()
        var treeChecks = 0
        var docChecks = 0

        val first = DownloadFileCheck.checkDocumentWithCache(
            treeKey = "tree://revoked",
            treeCache = cache,
            checkTreeAccessible = { treeChecks++; false },
            checkDocExists = { docChecks++; true },
        )
        val second = DownloadFileCheck.checkDocumentWithCache(
            treeKey = "tree://revoked",
            treeCache = cache,
            checkTreeAccessible = { treeChecks++; true },
            checkDocExists = { docChecks++; true },
        )

        assertEquals(DownloadFileCheck.Seen.UNKNOWN, first)
        assertEquals(DownloadFileCheck.Seen.UNKNOWN, second)
        assertEquals(1, treeChecks)
        assertEquals(0, docChecks)
    }

    @Test
    fun `mid-pass inaccessible tree re-checks on absent doc caches false and returns UNKNOWN`() {
        val cache = DownloadFileCheck.TreeCheckCache()
        var treeAccessible = true
        var treeChecks = 0
        var docChecks = 0

        val first = DownloadFileCheck.checkDocumentWithCache(
            treeKey = "tree://sd",
            treeCache = cache,
            checkTreeAccessible = { treeChecks++; treeAccessible },
            checkDocExists = { docChecks++; true },
        )
        assertEquals(DownloadFileCheck.Seen.PRESENT, first)
        assertEquals(1, treeChecks)

        // Simulate SD card unmounted mid-pass.
        treeAccessible = false
        val second = DownloadFileCheck.checkDocumentWithCache(
            treeKey = "tree://sd",
            treeCache = cache,
            checkTreeAccessible = { treeChecks++; treeAccessible },
            checkDocExists = { docChecks++; false },
        )
        assertEquals(DownloadFileCheck.Seen.UNKNOWN, second)
        assertEquals(2, treeChecks)
        assertEquals(2, docChecks)

        // Subsequent checks see cached false and skip document IPC completely.
        val third = DownloadFileCheck.checkDocumentWithCache(
            treeKey = "tree://sd",
            treeCache = cache,
            checkTreeAccessible = { treeChecks++; true },
            checkDocExists = { docChecks++; false },
        )
        assertEquals(DownloadFileCheck.Seen.UNKNOWN, third)
        assertEquals(2, treeChecks)
        assertEquals(2, docChecks)
    }

    @Test
    fun `null cache checks tree accessibility on every call`() {
        var treeChecks = 0
        repeat(2) {
            assertEquals(
                DownloadFileCheck.Seen.PRESENT,
                DownloadFileCheck.checkDocumentWithCache(
                    treeKey = "tree://a",
                    treeCache = null,
                    checkTreeAccessible = { treeChecks++; true },
                    checkDocExists = { true },
                ),
            )
        }
        assertEquals(2, treeChecks)
    }

    @Test
    fun `writes first entry when no record exists`() {
        val out = StorageManager.updateCopiedFilesJson(
            raw = null,
            recordedTree = null,
            tree = "tree://a",
            rel = "a.mkv",
            actualRel = "Videos/a.mkv",
            wasCopiedInTree = { false },
        )
        assertNotNull(out)
        assertEquals("Videos/a.mkv", JSONObject(out!!).getString("a.mkv"))
    }

    @Test
    fun `skips write when same tree already maps rel to actualRel`() {
        val out = StorageManager.updateCopiedFilesJson(
            raw = """{"a.mkv":"Videos/a.mkv"}""",
            recordedTree = "tree://a",
            tree = "tree://a",
            rel = "a.mkv",
            actualRel = "Videos/a.mkv",
            wasCopiedInTree = { error("should not be called when recordedTree is present") },
        )
        assertNull(out)
    }

    @Test
    fun `adds new mapping when same tree differs`() {
        val out = StorageManager.updateCopiedFilesJson(
            raw = """{"a.mkv":"Videos/a.mkv"}""",
            recordedTree = "tree://a",
            tree = "tree://a",
            rel = "b.mkv",
            actualRel = "Videos/b (1).mkv",
            wasCopiedInTree = { false },
        )
        assertNotNull(out)
        val obj = JSONObject(out!!)
        assertEquals("Videos/a.mkv", obj.getString("a.mkv"))
        assertEquals("Videos/b (1).mkv", obj.getString("b.mkv"))
    }

    @Test
    fun `drops old entries when recordedTree belongs to a different folder`() {
        val out = StorageManager.updateCopiedFilesJson(
            raw = """{"a.mkv":"Videos/a.mkv"}""",
            recordedTree = "tree://old",
            tree = "tree://new",
            rel = "b.mkv",
            actualRel = "b.mkv",
            wasCopiedInTree = { false },
        )
        assertNotNull(out)
        val obj = JSONObject(out!!)
        assertEquals(1, obj.length())
        assertEquals("b.mkv", obj.getString("b.mkv"))
    }

    @Test
    fun `replaces corrupt JSON cleanly`() {
        val out = StorageManager.updateCopiedFilesJson(
            raw = "{not-json",
            recordedTree = "tree://old",
            tree = "tree://new",
            rel = "a.mkv",
            actualRel = "a.mkv",
            wasCopiedInTree = { false },
        )
        assertNotNull(out)
        assertEquals("a.mkv", JSONObject(out!!).getString("a.mkv"))
    }

    @Test
    fun `consults wasCopiedInTree for legacy records with null recordedTree`() {
        var checked = 0
        val same = StorageManager.updateCopiedFilesJson(
            raw = """{"a.mkv":"a.mkv"}""",
            recordedTree = null,
            tree = "tree://a",
            rel = "b.mkv",
            actualRel = "b.mkv",
            wasCopiedInTree = { checked++; true },
        )
        assertNotNull(same)
        val sameObj = JSONObject(same!!)
        assertEquals(2, sameObj.length())
        assertEquals(1, checked)

        val diff = StorageManager.updateCopiedFilesJson(
            raw = """{"a.mkv":"a.mkv"}""",
            recordedTree = null,
            tree = "tree://b",
            rel = "b.mkv",
            actualRel = "b.mkv",
            wasCopiedInTree = { checked++; false },
        )
        assertNotNull(diff)
        val diffObj = JSONObject(diff!!)
        assertEquals(1, diffObj.length())
        assertTrue(diffObj.has("b.mkv"))
        assertEquals(2, checked)
    }

    @Test
    fun `an empty listing is used once and never kept`() {
        val cache = SafTreeCache<FakeNode>()
        var lists = 0
        repeat(2) {
            assertNull(
                cache.findChildIgnoreCase(
                    dirKey = "videos",
                    name = "movie.mkv",
                    listChildren = { lists++; emptyArray() },
                    nameOf = { it.name },
                    fallback = { error("an empty answer is not a failed one") },
                ),
            )
            assertFalse(cache.hasListing("videos"))
        }
        // The folder is listed again each time, so a file that shows up later is found.
        assertEquals(2, lists)
        val late = FakeNode("movie.mkv")
        assertSame(
            late,
            cache.findChildIgnoreCase("videos", "movie.mkv", { lists++; arrayOf(late) }, { it.name }, { null })?.node,
        )
        assertTrue(cache.hasListing("videos"))
    }
}
