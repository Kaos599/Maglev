package com.maglev.engine

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineHostPauseAllTest {
    private val key = "t:saf"
    private val tree = "content://test/selected"

    private class Disk(initialKeys: Set<String> = emptySet()) {
        var data = HostPauseAllState.Saved(keys = initialKeys)
        var writable = true

        fun open(restarted: Boolean = false) = HostPauseAllState(
            load = {
                if (!restarted) data else data.copy(imports = data.imports.mapValues { (_, plan) ->
                    plan.copy(resumeAt = plan.resumeAt?.let { 0L })
                })
            },
            save = { next -> if (writable) { data = next; true } else false },
        )
    }

    private fun begin(state: HostPauseAllState, forAll: Boolean = false): HostPauseAllState.Attempt {
        assertTrue(state.beginImport(key, tree, 4L, paused = false, forAll = forAll))
        assertTrue(state.confirmImport(key, 4L))
        return checkNotNull(state.claimImport(key, retry = false))
    }

    private fun ready(state: HostPauseAllState, attempt: HostPauseAllState.Attempt) {
        assertTrue(state.saveImportStep(key, attempt, HostPauseAllState.Step.READY))
    }

    @Test fun importThatFinishesBeforeThePauseWorkerStillHonorsTheTap() {
        val state = Disk().open()
        val pending = begin(state)
        ready(state, pending)

        assertEquals(false, state.finishImport(key, pending, 5L, stopping = false))
        assertEquals(setOf(key), state.keys())
    }

    @Test fun pauseAndResumeAllDuringImportLeaveTheStartToTheImport() {
        val state = Disk().open()
        val pending = begin(state)

        assertEquals(true, state.pauseImport(key))
        assertTrue(state.resumeImport(key, 5L))
        ready(state, pending)
        assertEquals(true, state.finishImport(key, pending, 5L, stopping = false))
        assertEquals(setOf(key), state.keys())
    }

    @Test fun manualPauseSupersedesADeferredResumeAllEvenBeforeTheNativeReply() {
        val disk = Disk()
        val state = disk.open()
        val pending = begin(state, forAll = true)
        assertTrue(state.resumeImport(key, 5L))
        assertTrue(state.pauseImportByHand(key))
        assertEquals(setOf(key), state.keys())
        assertTrue(disk.open(restarted = true).importPausedByHand(key))

        ready(state, pending)
        assertEquals(false, state.finishImport(key, pending, 5L, stopping = false))
        assertTrue(disk.data.keys.isEmpty())
    }

    @Test fun olderCompletionCannotSettleTheNewAttempt() {
        val state = Disk().open()
        val first = begin(state)
        state.releaseImport(key, first)
        val second = checkNotNull(state.claimImport(key, retry = true))

        assertFalse(state.saveImportStep(key, first, HostPauseAllState.Step.READY))
        assertEquals(null, state.finishImport(key, first, 4L, stopping = false))
        ready(state, second)
        assertEquals(true, state.finishImport(key, second, 4L, stopping = false))
    }

    @Test fun laterPauseAllWinsOverResumeAllDuringImport() {
        val state = Disk().open()
        val pending = begin(state, forAll = true)
        assertTrue(state.resumeImport(key, 4L))
        ready(state, pending)

        assertEquals(false, state.finishImport(key, pending, 5L, stopping = false))
        assertEquals(setOf(key), state.keys())
    }

    @Test fun ordinaryImportStartsOnlyAfterItsCheckSucceeds() {
        val state = Disk().open()
        val pending = begin(state)
        assertEquals(null, state.finishImport(key, pending, 4L, stopping = false))
        assertTrue(state.isImporting(key))
        assertEquals(null, state.claimImport(key, retry = true))

        ready(state, pending)
        assertEquals(true, state.finishImport(key, pending, 4L, stopping = false))
    }

    @Test fun failedCheckKeepsTheCheckAndAllowsAnExplicitRetry() {
        val disk = Disk()
        val state = disk.open()
        val pending = begin(state)
        assertTrue(state.saveImportStep(key, pending, HostPauseAllState.Step.CHECK))
        state.releaseImport(key, pending)

        assertEquals(null, state.claimImport(key, retry = false))
        val retry = checkNotNull(state.claimImport(key, retry = true))
        assertEquals(HostPauseAllState.Step.CHECK, retry.import.step)
        assertEquals(null, state.finishImport(key, retry, 4L, stopping = false))
        assertTrue(state.isImporting(key))
    }

    @Test fun restartRecoversTheTreeCheckAndActiveIntent() {
        val disk = Disk()
        val state = disk.open()
        val pending = begin(state)
        assertTrue(state.saveImportStep(key, pending, HostPauseAllState.Step.CHECK))

        val restarted = disk.open(restarted = true)
        val retry = checkNotNull(restarted.claimImport(key, retry = false))
        assertEquals(tree, retry.import.tree)
        assertEquals(HostPauseAllState.Step.CHECK, retry.import.step)
        ready(restarted, retry)
        assertEquals(true, restarted.finishImport(key, retry, 0L, stopping = false))
    }

    @Test fun restartKeepsThePauseByHandAndTheImportObligation() {
        val disk = Disk()
        val state = disk.open()
        begin(state)
        assertTrue(state.pauseImportByHand(key))

        val restarted = disk.open(restarted = true)
        val retry = checkNotNull(restarted.claimImport(key, retry = false))
        assertEquals(tree, retry.import.tree)
        assertEquals(null, retry.import.resumeAt)
        ready(restarted, retry)
        assertEquals(false, restarted.finishImport(key, retry, 0L, stopping = false))
        assertFalse(restarted.isImporting(key))
    }

    @Test fun failedPreferenceSaveHasNoPublishedImportOrBulkMark() {
        val disk = Disk()
        val state = disk.open()
        disk.writable = false

        assertFalse(state.beginImport(key, tree, 4L, paused = false, forAll = true))
        assertFalse(state.remember(setOf(key)))
        assertFalse(state.isImporting(key))
        assertTrue(state.keys().isEmpty())
        assertTrue(disk.open().keys().isEmpty())
    }

    @Test fun aFailedFinishRollsBackTheNewBulkMarkButKeepsTheImportGate() {
        val disk = Disk(setOf("t:older"))
        val state = disk.open()
        begin(state, forAll = true)

        assertTrue(state.abortImport(key, keepBulkMark = false))
        assertTrue(state.isImporting(key))
        val restarted = disk.open(restarted = true)
        assertEquals(setOf("t:older"), restarted.keys())
        assertEquals(null, checkNotNull(restarted.claimImport(key, retry = false)).import.resumeAt)
    }

    @Test fun concurrentTicketCompletionsKeepBothKeysInPreferences() {
        var disk = HostPauseAllState.Saved(setOf("t:old"))
        val savingFirst = CountDownLatch(1)
        val allowFirstSave = CountDownLatch(1)
        val secondStarted = CountDownLatch(1)
        val state = HostPauseAllState({ disk }, { next ->
            if (next.keys == setOf("t:old", "t:first")) {
                savingFirst.countDown()
                check(allowFirstSave.await(5, TimeUnit.SECONDS))
            }
            disk = next
            true
        })
        val workers = Executors.newFixedThreadPool(2)
        try {
            val first = workers.submit { state.remember(setOf("t:first")) }
            assertTrue(savingFirst.await(5, TimeUnit.SECONDS))
            val second = workers.submit {
                secondStarted.countDown()
                state.remember(setOf("t:second"))
            }
            assertTrue(secondStarted.await(5, TimeUnit.SECONDS))
            assertThrows(TimeoutException::class.java) { second.get(250, TimeUnit.MILLISECONDS) }
            allowFirstSave.countDown()
            first.get(5, TimeUnit.SECONDS)
            second.get(5, TimeUnit.SECONDS)

            assertEquals(setOf("t:old", "t:first", "t:second"), disk.keys)
        } finally {
            allowFirstSave.countDown()
            workers.shutdownNow()
        }
    }

    @Test fun mixedResumeResultsRemoveOnlyTheAcceptedRow() {
        val state = Disk(setOf("t:started", "t:failed", "d:waiting")).open()
        state.remember(setOf("t:hidden"))

        assertTrue(state.completeResume("t:started", mapOf("ok" to true)))
        assertFalse(state.completeResume("t:failed", mapOf("ok" to false)))
        assertFalse(state.completeResume("d:waiting", mapOf("ok" to false)))

        assertEquals(setOf("t:failed", "d:waiting", "t:hidden"), state.keys())
    }

    @Test fun retiredImportBulkMembershipSurvivesRestart() {
        val disk = Disk(setOf("t:other"))
        val state = disk.open()
        val attempt = begin(state)
        ready(state, attempt)
        assertEquals(true, state.finishImport(key, attempt, 4L, stopping = false))

        disk.writable = false
        assertFalse(state.rememberStagedBulkPause(key, attempt))
        assertEquals(setOf("t:other"), state.keys())
        disk.writable = true

        assertTrue(state.rememberStagedBulkPause(key, attempt))
        assertEquals(setOf("t:other", key), disk.open(restarted = true).keys())
        assertFalse(state.isImporting(key))
    }

    @Test fun manualPauseClearsRetiredImportBulkMarkBeforeNativeReply() {
        val disk = Disk(setOf("t:other"))
        val state = disk.open()
        val attempt = begin(state)
        ready(state, attempt)
        assertEquals(true, state.finishImport(key, attempt, 4L, stopping = false))
        assertTrue(state.rememberStagedBulkPause(key, attempt))

        assertTrue(state.pauseImportByHand(key))
        assertTrue(state.rememberStagedBulkPause(key, attempt))
        val restarted = disk.open(restarted = true)
        assertEquals(setOf("t:other"), restarted.keys())
        assertTrue(restarted.importPausedByHand(key))
    }

    @Test fun storageHandoffKeepsMembershipUntilTheEngineTakesOwnership() {
        val state = Disk(setOf("t:card", "t:space")).open()
        assertFalse(state.completeResume("t:card", mapOf("ok" to true, "value" to false), releaseToHealth = true))
        assertEquals(setOf("t:card", "t:space"), state.keys())
        assertTrue(state.completeResume("t:card", mapOf("ok" to true, "value" to true), releaseToHealth = true))
        assertTrue(state.completeResume("t:space", mapOf("ok" to true, "held" to true)))
        assertTrue(state.keys().isEmpty())
    }

    @Test fun shutdownDoesNotReleaseAWorkerStillInsideTheProvider() {
        val state = Disk().open()
        val pending = begin(state)
        state.retryImportsOnNextStart()

        assertEquals(null, state.claimImport(key, retry = true))
        state.releaseImport(key, pending)
        assertTrue(state.claimImport(key, retry = false) != null)
    }

    @Test fun aWorkerClaimedDuringShutdownCanBeRecoveredByTheNextPoll() {
        val state = Disk().open()
        state.retryImportsOnNextStart()
        val stale = begin(state)

        state.releaseImport(key, stale, retryNextPoll = true)
        assertTrue(state.claimImport(key, retry = false) != null)
    }

    @Test fun aRestartBetweenPrepareAndNativeConfirmationCannotArmTheImport() {
        val disk = Disk()
        val original = disk.open()
        assertTrue(original.beginImport(key, tree, 4L, paused = false, forAll = false))
        assertTrue(disk.data.imports.getValue(key).prepared)
        assertEquals(null, disk.data.imports.getValue(key).resumeAt)

        val recovered = disk.open(restarted = true)
        val copy = checkNotNull(recovered.claimImport(key, retry = false))
        ready(recovered, copy)
        assertEquals(false, recovered.finishImport(key, copy, 0L, stopping = false))
    }

    @Test fun confirmAfterALatePauseCommitsMembershipWithoutArming() {
        val disk = Disk()
        val state = disk.open()
        assertTrue(state.beginImport(key, tree, 4L, paused = false, forAll = false))
        assertTrue(state.confirmImport(key, 5L))
        assertEquals(setOf(key), disk.data.keys)
        assertFalse(disk.data.imports.getValue(key).prepared)
        assertEquals(null, disk.data.imports.getValue(key).resumeAt)
    }

    @Test fun failedRetirementDoesNotAllowNativeResume() {
        val disk = Disk()
        val state = disk.open()
        val copy = begin(state, forAll = true)
        assertTrue(state.resumeImport(key, 4L))
        ready(state, copy)
        disk.writable = false

        assertEquals(null, state.finishImport(key, copy, 4L, stopping = false))
        assertEquals(HostPauseAllState.Step.READY, disk.data.imports.getValue(key).step)
        assertEquals(setOf(key), disk.data.keys)

        disk.writable = true
        assertEquals(true, state.finishImport(key, copy, 4L, stopping = false))
        assertEquals(HostPauseAllState.Step.DONE, disk.data.imports.getValue(key).step)
        assertFalse(state.isImporting(key))
        assertTrue(state.retryCheckedImport(key, copy, null))
        assertTrue(state.isImporting(key))
    }

    @Test fun anUnjournaledImportStaysPausedAndRetriesTheOriginalTree() {
        val disk = Disk()
        val state = disk.open()
        disk.writable = false
        assertFalse(state.beginImport(key, tree, 4L, paused = false, forAll = false))
        state.retainUnjournaledImport(key, tree)
        assertTrue(state.isImporting(key))
        assertEquals(null, state.claimImport(key, retry = true))

        disk.writable = true
        val retry = checkNotNull(state.claimImport(key, retry = true))
        assertEquals(tree, retry.import.tree)
        assertEquals(null, retry.import.resumeAt)
        ready(state, retry)
        assertEquals(false, state.finishImport(key, retry, 4L, stopping = false))
    }

    @Test fun failedAbandonRollbackStillSuppressesThePreparedImportStart() {
        val disk = Disk()
        val state = disk.open()
        assertTrue(state.beginImport(key, tree, 4L, paused = false, forAll = true))
        disk.writable = false

        assertFalse(state.abortImport(key, keepBulkMark = false))
        assertTrue(state.isImporting(key))
        assertTrue(state.importPausedByHand(key))
        assertTrue(disk.data.imports.getValue(key).prepared)
        assertEquals(null, disk.data.imports.getValue(key).resumeAt)

        disk.writable = true
        val attempt = checkNotNull(state.claimImport(key, retry = true))
        ready(state, attempt)
        assertEquals(false, state.finishImport(key, attempt, 4L, stopping = false))
    }

    @Test fun recoveryWithoutTheOriginalTreeChecksStagedFilesAndLeavesTheRowPaused() {
        val state = Disk().open()
        assertTrue(state.recoverStagingCheck(key))
        val check = checkNotNull(state.claimImport(key, retry = true))
        assertEquals(HostPauseAllState.Step.CHECK, check.import.step)
        assertEquals("", check.import.tree)
        ready(state, check)
        assertEquals(false, state.finishImport(key, check, 0L, stopping = false))
    }

    @Test fun resumeOfARowFromAnOlderVersionChecksItFirstAndStartsItOnce() {
        val disk = Disk()
        val state = disk.open()
        assertTrue(state.recoverStagingCheck(key, 3L))
        val check = checkNotNull(state.claimImport(key, retry = true))
        assertEquals(HostPauseAllState.Step.CHECK, check.import.step)
        assertEquals("nothing starts unchecked", null, state.finishImport(key, check, 3L, stopping = false))
        ready(state, check)
        assertEquals(true, state.finishImport(key, check, 3L, stopping = false))
        // The record stays, so the next Resume goes straight through, also after a restart.
        assertTrue(disk.open(restarted = true).hasFinishedImport(key))
    }

    @Test fun aPauseDuringThatCheckKeepsTheRowPaused() {
        val byHand = Disk().open()
        assertTrue(byHand.recoverStagingCheck(key, 3L))
        val first = checkNotNull(byHand.claimImport(key, retry = true))
        assertTrue(byHand.pauseImportByHand(key))
        ready(byHand, first)
        assertEquals(false, byHand.finishImport(key, first, 3L, stopping = false))

        val byAll = Disk().open()
        assertTrue(byAll.recoverStagingCheck(key, 3L))
        val second = checkNotNull(byAll.claimImport(key, retry = true))
        ready(byAll, second)
        assertEquals(false, byAll.finishImport(key, second, 4L, stopping = false))
        assertEquals("Start all still covers it", setOf(key), byAll.keys())
    }

    @Test fun aRestartDuringThatCheckStillOwesTheStart() {
        val disk = Disk()
        assertTrue(disk.open().recoverStagingCheck(key, 3L))
        val restarted = disk.open(restarted = true)
        val check = checkNotNull(restarted.claimImport(key, retry = false))
        ready(restarted, check)
        assertEquals(true, restarted.finishImport(key, check, 0L, stopping = false))
    }

    @Test fun explicitForeignChoiceCannotRaceAnImportOwner() {
        val disk = Disk()
        val state = disk.open()
        val copy = begin(state)
        assertFalse(state.releaseImportForChoice(key))
        state.releaseImport(key, copy)
        assertTrue(state.releaseImportForChoice(key))

        assertFalse(state.isImporting(key))
        assertTrue(disk.open(restarted = true).hasFinishedImport(key))
        assertEquals(null, state.claimImport(key, retry = true))
    }

    @Test fun overlappingPauseAllAppliesAfterRestoreEvenWhileItIsChecking() {
        assertTrue(shouldPauseRestoredTorrent(4L, 5L, false, mapOf("state" to "CHECKING")))
    }

    @Test fun restoreLeavesExistingManualAndQueuePausesAlone() {
        val checking = mapOf("state" to "CHECKING")
        assertFalse(shouldPauseRestoredTorrent(4L, 4L, false, checking))
        assertFalse(shouldPauseRestoredTorrent(4L, 5L, true, checking))
        assertFalse(shouldPauseRestoredTorrent(4L, 5L, false, checking + ("paused_by" to "user")))
        assertFalse(shouldPauseRestoredTorrent(4L, 5L, false, checking + ("health" to "files_missing")))
    }

}
