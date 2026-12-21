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
