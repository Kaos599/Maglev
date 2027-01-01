package com.maglev.engine.videosites

import com.maglev.engine.videosites.YtDlpInstall.Outcome
import com.maglev.engine.videosites.YtDlpInstall.TestRun
import com.yausername.youtubedl_android.YoutubeDLException
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Test

class YtDlpInstallTest {
    @Test fun handoffBeforeStartupFinishesRetiresOnlyTheSource() {
        for (destination in listOf("options", "job")) {
            val reserved = mutableSetOf("card", destination)
            val stopped = mutableSetOf<String>()
            assertTrue(retireReservation("card", reserved, stopped))
            assertEquals(setOf(destination), reserved)
            assertFalse(retireReservation("card", reserved, stopped))
            assertTrue(retireReservation(destination, reserved, stopped))
            assertTrue(reserved.isEmpty())
            assertEquals(setOf("card", destination), stopped)
        }
    }

    @Test fun droppingOneHoldDetachesWithoutReleasingTheSharedResult() {
        val lock = java.lang.Object()
        val done = CountDownLatch(1)
        val entered = CountDownLatch(2)
        val first = java.util.concurrent.atomic.AtomicBoolean(true)
        val pool = java.util.concurrent.Executors.newFixedThreadPool(2)
        try {
            val a = pool.submit<Boolean> { awaitRead(lock, done) { entered.countDown(); first.get() } }
            val b = pool.submit<Boolean> { awaitRead(lock, done) { entered.countDown(); true } }
            assertTrue(entered.await(2, TimeUnit.SECONDS))
            synchronized(lock) { first.set(false); lock.notifyAll() }
            assertFalse(a.get(2, TimeUnit.SECONDS))
            assertFalse(b.isDone)
            synchronized(lock) { done.countDown(); lock.notifyAll() }
            assertTrue(b.get(2, TimeUnit.SECONDS))
            assertFalse(awaitRead(lock, done) { false })
        } finally {
            synchronized(lock) { done.countDown(); lock.notifyAll() }
            pool.shutdownNow()
        }
    }

    @Test fun cancelledStartupWaiterLeavesSharedRecoveryRunning() {
        val lock = java.lang.Object()
        val startup = ReaderStartup(lock)
        val entered = CountDownLatch(1)
        val leave = CountDownLatch(1)
        val secondWaiting = CountDownLatch(1)
        val stop = java.util.concurrent.atomic.AtomicBoolean()
        val pool = java.util.concurrent.Executors.newFixedThreadPool(2)
        try {
            val first = pool.submit<Boolean> {
                startup.await({ stop.get() }) {
                    entered.countDown()
                    check(leave.await(10, TimeUnit.SECONDS))
                }
            }
            assertTrue(entered.await(3, TimeUnit.SECONDS))
            val second = pool.submit<Boolean> {
                startup.await({ secondWaiting.countDown(); false }) { error("started twice") }
            }
            assertTrue(secondWaiting.await(3, TimeUnit.SECONDS))
            synchronized(lock) { stop.set(true); lock.notifyAll() }
            assertFalse(first.get(2, TimeUnit.SECONDS))
            assertFalse(second.isDone)
            leave.countDown()
            assertTrue(second.get(3, TimeUnit.SECONDS))
        } finally {
            leave.countDown()
            pool.shutdownNow()
        }
    }

    @Test fun onlyAConfirmedBackupRemovalAllowsSuccess() {
        val root = java.nio.file.Files.createTempDirectory("reader-backup").toFile()
        val entry = File(root, "reader.prev")
        try {
            assertTrue(YtDlpInstall.discardBackup(entry))
            entry.writeText("previous copy")
            assertFalse(YtDlpInstall.discardBackup(root))
            assertTrue(YtDlpInstall.discardBackup(entry))
            assertFalse(entry.exists())
        } finally {
            entry.delete()
            root.delete()
        }
    }

    @Test fun pendingBackupPreventsExecutionUntilRecovery() {
        val backup = File.createTempFile("reader", ".prev")
        try {
            backup.writeText("known working version")
            assertThrows(YtDlpInstall.RestorePending::class.java) {
                YtDlpInstall.reading(backup) { error("launched an unverified reader") }
            }
            assertEquals("known working version", backup.readText())
            assertTrue(backup.delete())
            assertEquals("ready", YtDlpInstall.reading(backup) { "ready" })
        } finally {
            backup.delete()
        }
    }

    @Test fun restoreRequiresExecution() {
        val failed = TestRun(false, "new failed")
        val restored = YtDlpInstall.afterRestore(failed) { TestRun(true) }
        assertEquals(Outcome.ROLLED_BACK, restored.outcome)
        assertEquals("new failed", restored.reason)
        val neither = YtDlpInstall.afterRestore(failed) { TestRun(false, "old failed") }
        assertEquals(Outcome.UNAVAILABLE, neither.outcome)
        assertTrue(neither.reason!!.contains("old failed"))
    }

    @Test fun cancellationDoesNotStartAnotherProcessOrBlameTheRelease() {
        val stopped = TestRun(false, cancelled = true)
        assertEquals(Outcome.STOPPED, YtDlpInstall.afterRestore(stopped) { error("unexpected launch") }.outcome)
        val cannotStart = TestRun(false, blameless = true)
        assertEquals(Outcome.STOPPED, YtDlpInstall.afterRestore(cannotStart) { TestRun(true) }.outcome)
        assertEquals(Outcome.UNAVAILABLE, YtDlpInstall.afterRestore(cannotStart) { cannotStart }.outcome)
        assertEquals(Outcome.STOPPED, YtDlpInstall.afterRestore(TestRun(false)) { stopped }.outcome)
    }

    @Test fun wrappedLaunchFailureVerifiesRestoreWithoutBlacklistingTheRelease() {
        val missing = File("absent-reader-test", "libpython.so")
        val cause = assertThrows(IOException::class.java) { ProcessBuilder(missing.absolutePath).start() }
        val failed = YtDlpInstall.probeFailure(YoutubeDLException(cause), "0 s")
        assertFalse(failed.ok)
        assertEquals(Outcome.UNAVAILABLE, YtDlpInstall.afterRestore(failed) { failed }.outcome)
        assertEquals(Outcome.STOPPED, YtDlpInstall.afterRestore(failed) { TestRun(true) }.outcome)
    }

    @Test fun stderrAloneStillCountsAsAReleaseFailure() {
        val exit = ProcessBuilder("/bin/sh", "-c", "echo 'Cannot run program' >&2; exit 1").start()
        assertEquals(1, exit.waitFor())
        val error = YoutubeDLException(exit.errorStream.bufferedReader().use { it.readText() })
        val failed = YtDlpInstall.probeFailure(error, "0 s")
        assertEquals(Outcome.ROLLED_BACK, YtDlpInstall.afterRestore(failed) { TestRun(true) }.outcome)
    }

    @Test fun timeoutsAreAttributedToTheRightCopy() {
        val timed = TestRun(false, timedOut = true)
        val first = YtDlpInstall.afterRestore(timed) { TestRun(true) }
        assertEquals(Outcome.ROLLED_BACK, first.outcome)
        assertTrue(first.timedOut)
        val second = YtDlpInstall.afterRestore(TestRun(false)) { timed }
        assertEquals(Outcome.UNAVAILABLE, second.outcome)
        assertTrue(second.timedOut)
    }

    @Test fun matchingVersionMustBePrintedInFull() {
        assertFalse(YtDlpInstall.versionMatches("", null))
        assertFalse(YtDlpInstall.versionMatches("2026.12.060", "2026.12.06"))
        assertFalse(YtDlpInstall.versionMatches("error", null))
        assertTrue(YtDlpInstall.versionMatches("2026.12.06", "2026.12.06"))
        assertTrue(YtDlpInstall.versionMatches("2026.12.06", null))
    }

    @Test fun waitExpiresWithoutCancellingOrDuplicatingTheWorker() {
        val gate = CheckWait<String>()
        val release = CountDownLatch(1)
        val ended = CountDownLatch(1)
        try {
            assertNull(gate.await(30) {
                try { release.await(3, TimeUnit.SECONDS); "finished" } finally { ended.countDown() }
            })
            assertNull(gate.await(30) { "duplicate" })
            assertEquals(1L, ended.count)
        } finally {
            release.countDown()
        }
        assertTrue(ended.await(2, TimeUnit.SECONDS))
        assertEquals("next", CheckWait<String>().await(1000) { "next" })
    }
}
