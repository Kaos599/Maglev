package com.maglev.engine.service

import com.maglev.engine.canClearStagedFreeWitness
import com.maglev.engine.stagedDataGone
import com.maglev.engine.stagedFilesMissing
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class StagedCleanupTest {
    @get:Rule val files = TemporaryFolder()

    private val owners = CopyOwners()

    @Test fun delayedRemovalCannotDeletePayloadFromAnAlternateSourceOrPathAlias() {
        val staging = files.newFolder("staging")
        val payload = File(staging, "payload.bin").apply { writeText("old payload") }
        val alias = File(staging, "./payload.bin")

        // Removal publishes the old row's retirement before its delayed I/O step.
        val finishCleanup = owners.changeRows {
            val finish = reserveCleanup(owners.snapshot(), staging) ?: error("removal must reserve its cleanup")
            owners.retire("original-source", false) {}
            finish
        }

        val addedBeforeCleanup = start(alias.parentFile) {
            alias.writeText("new payload")
        }
        try {
            // Match the exact vulnerable ordering: the worker still holds the old path when it finally runs.
            payload.delete()
            assertFalse("the reservation survives the first delete until all cleanup completes", start(alias.parentFile) {})
        } finally {
            finishCleanup()
        }
        assertFalse("a different source must wait for cleanup of the same canonical target", addedBeforeCleanup)
        assertTrue(start(alias.parentFile) { alias.writeText("new payload") })
        assertEquals("new payload", payload.readText())
    }

    @Test fun cleanupClaimBeforeDurableFreedMarkerPreventsNativeResume() {
        val staging = files.newFolder("seed-limit")
        val finishCleanup = reserveCleanup(owners.snapshot(), staging) ?: error("cleanup must claim the row")
        var nativeResumes = 0
        val resumedBeforeCleanup = try {
            // The worker has claimed cleanup but has not yet been scheduled to persist the UI marker.
            start(staging) { nativeResumes++ }
        } finally {
            finishCleanup()
        }
        assertFalse("Resume must consult the reservation at dispatch", resumedBeforeCleanup)
        assertEquals(0, nativeResumes)
        assertTrue(start(staging) { nativeResumes++ })
        assertEquals(1, nativeResumes)
    }

    @Test fun resumeWinningInvalidatesThePollThatSawSeedLimitStop() {
        val staging = files.newFolder("stale-poll")
        val oldPoll = owners.snapshot()
        assertTrue(start(staging) {})
        val staleCleanup = reserveCleanup(oldPoll, staging)
        staleCleanup?.invoke()
        assertNull("the poll observed the row before Resume won admission", staleCleanup)
    }

    @Test fun pollReadDuringNativeResumeAlsoCannotClaimCleanup() {
        val staging = files.newFolder("during-start")
        val target = setOf(CopyOwners.fileTarget(staging))
        val during = owners.startRows(target) { owners.snapshot() }!!
        assertNull(owners.reserveCleanup(during, target))
    }

    @Test fun cancellationReleasesOnlyItsOwnTargetAndUnrelatedWorkCanProceed() {
        val first = setOf(CopyOwners.fileTarget(files.newFolder("cleaning")))
        val second = setOf(CopyOwners.fileTarget(files.newFolder("unrelated")))
        val cleanup = owners.reserveCleanup(null, first)!!
        assertNull(owners.startRows(first) { true })
        assertEquals(true, owners.startRows(second) { true })
        owners.cancelCleanup(cleanup)
        assertEquals(true, owners.startRows(first) { true })
    }

    @Test fun retiredCopyWorkerKeepsItsFenceAfterTheRemovalReturns() {
        val target = setOf(CopyOwners.fileTarget(files.newFolder("old-writer")))
        val work = owners.start(owners.snapshot(), "old-source", null, target)!!
        val cleanup = owners.reserveCleanup(null, target, awaitWork = work.key)!!
        owners.retire(work.key, true) {}
        owners.finishCleanup(cleanup)
        assertNull(owners.startRows(target) { true })
        owners.finish(work)
        assertEquals(true, owners.startRows(target) { true })
    }

    @Test fun opaqueProviderFencesOtherProvidersAndPublicPathsButNotPrivatePaths() {
        val opaque = setOf("opaque:provider.one")
        val cleanup = owners.reserveCleanup(null, opaque)!!
        assertNull(owners.startRows(setOf("opaque:provider.two")) { true })
        assertNull(owners.startRows(setOf(CopyOwners.fileTarget(files.newFolder("public")))) { true })
        val privateRoot = files.newFolder("private")
        val privatePath = CopyOwners.fileTarget(File(privateRoot, "payload"), listOf(privateRoot))
        assertEquals(true, owners.startRows(setOf(privatePath)) { true })
        owners.finishCleanup(cleanup)
    }

    @Test fun partialCleanupStillRequiresRecheckWhenALaterProbeIsUnavailable() {
        val dir = files.newFolder("partial")
        val first = File(dir, "first").apply { writeText("old") }
        File(dir, "second").writeText("old")
        val snapshot = mapOf("output_folder" to dir.path, "paused_by" to "seed_limit")
        val rows = listOf("first", "second").map { mapOf("path" to it, "included" to true) }
        val uncertain = try {
            check(first.delete())
            throw java.io.IOException("second provider operation failed")
        } catch (_: java.io.IOException) {
            true
        }
        assertFalse(canClearStagedFreeWitness(0, uncertain, previouslyFreed = false))
        assertFalse(canClearStagedFreeWitness(0, uncertain = false, previouslyFreed = true))
        assertTrue(canClearStagedFreeWitness(0, uncertain = false, previouslyFreed = false))
        assertNull(stagedFilesMissing(null, rows, { true }) { _, _ -> true })
        assertNull(stagedFilesMissing(snapshot - "output_folder", rows, { true }) { _, _ -> true })
        assertNull(stagedFilesMissing(snapshot, null, { true }) { _, _ -> true })
        assertNull(stagedFilesMissing(snapshot, rows, { true }) { _, _ -> null })
        assertEquals(true, stagedFilesMissing(snapshot, rows, { true }) { folder, path -> File(folder, path).isFile })
        assertEquals(false, stagedFilesMissing(snapshot, rows, { false }) { _, _ -> null })
        assertEquals(false, stagedFilesMissing(snapshot + ("paused_by" to "user"), rows, { true }) { _, _ -> null })
    }

    @Test fun pauseAllOnAFreedTorrentStillShowsThatItsDataIsGone() {
        val dir = files.newFolder("freed")
        File(dir, "kept").writeText("data")
        // Pause all has replaced the reason it stopped, so only the files say where the data went.
        val snapshot = mapOf("output_folder" to dir.path, "paused_by" to "user")
        fun row(path: String, progress: Long, included: Boolean = true) =
            mapOf("path" to path, "included" to included, "progress_bytes" to progress)
        val look = { folder: String, path: String -> File(folder, path).isFile as Boolean? }
        assertEquals(true, stagedDataGone(snapshot, listOf(row("kept", 4), row("freed", 4)), { true }, look))
        // Nothing was lost: a file not started yet, a skipped one, and a torrent with no file list yet.
        assertEquals(false, stagedDataGone(snapshot, listOf(row("kept", 4), row("new", 0), row("skipped", 4, false)), { true }, look))
        assertEquals(false, stagedDataGone(snapshot, null, { true }, look))
        assertEquals(false, stagedDataGone(snapshot, listOf(row("freed", 4)), { false }, look))
        assertNull(stagedDataGone(snapshot, listOf(row("freed", 4)), { true }) { _, _ -> null })
        assertNull(stagedDataGone(null, listOf(row("freed", 4)), { true }, look))
    }

    private fun reserveCleanup(poll: Any, target: File): (() -> Unit)? {
        val cleanup = owners.reserveCleanup(poll, setOf(CopyOwners.fileTarget(target))) ?: return null
        return { owners.finishCleanup(cleanup) }
    }

    private fun start(target: File, native: () -> Unit): Boolean =
        owners.startRows(setOf(CopyOwners.fileTarget(target)), native) != null
}
