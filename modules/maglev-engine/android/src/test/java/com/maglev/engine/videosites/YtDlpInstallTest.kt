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

    @Test fun onlyACompiledFileMadeFromTheCheckedCopyIsAccepted() {
        val python = "python3.12/11300000"
        val record = YtDlpCompiled.recordOf(
            org.json.JSONObject().put("compiled", org.json.JSONObject().put("source", "aa").put("python", python).put("sha", "cc").put("tries", 1)),
        )
        assertTrue(YtDlpCompiled.accepts(record, "aa", "aa", python, "cc"))
        // An update or a rollback put another copy in place, or the updater no longer vouches for this one.
        assertFalse(YtDlpCompiled.accepts(record, "bb", "bb", python, "cc"))
        assertFalse(YtDlpCompiled.accepts(record, "aa", "bb", python, "cc"))
        assertFalse(YtDlpCompiled.accepts(record, "", "aa", python, "cc"))
        assertFalse(YtDlpCompiled.accepts(record, "", "", python, "cc"))
        // An app update brought another Python.
        assertFalse(YtDlpCompiled.accepts(record, "aa", "aa", "python3.13/11300000", "cc"))
        assertFalse(YtDlpCompiled.accepts(record, "aa", "aa", null, "cc"))
        // The compiled file changed, can't be read, or was never finished.
        assertFalse(YtDlpCompiled.accepts(record, "aa", "aa", python, "dd"))
        assertFalse(YtDlpCompiled.accepts(record, "aa", "aa", python, null))
        val counted = YtDlpCompiled.Record("aa", python, "", 1)
        assertFalse(YtDlpCompiled.accepts(counted, "aa", "aa", python, ""))
        assertFalse(YtDlpCompiled.accepts(null, "aa", "aa", python, "cc"))
        assertNull(YtDlpCompiled.recordOf(org.json.JSONObject()))
    }

    @Test fun anotherBundledPythonHasAnotherName() {
        val home = java.nio.file.Files.createTempDirectory("python-home").toFile()
        try {
            val bundle = File(home, "libpython.zip.so").apply { writeText("12345") }
            assertNull(YtDlpCompiled.pythonId(home, bundle))
            assertTrue(File(home, "lib/python3.12").mkdirs())
            File(home, "lib/libpython3.12.so").writeText("")
            assertEquals("python3.12/5", YtDlpCompiled.pythonId(home, bundle))
            bundle.appendText("6")
            assertEquals("python3.12/6", YtDlpCompiled.pythonId(home, bundle))
            assertNull(YtDlpCompiled.pythonId(home, File(home, "absent")))
        } finally {
            home.deleteRecursively()
        }
    }

    @Test fun onlyABreakTheCheckedCopyDoesNotShareRejectsTheCompiledOne() {
        val broke = "Traceback (most recent call last):\n  File \"yt_dlp/x.py\", line 1\nzipimport.ZipImportError: module load failed"
        assertTrue(YtDlpCompiled.brokeOff(broke))
        assertFalse(YtDlpCompiled.brokeOff("ERROR: [generic] Unsupported URL: https://example.com/"))
        assertFalse(YtDlpCompiled.brokeOff(broke + "\nERROR: unable to download video data"))
        assertFalse(YtDlpCompiled.brokeOff(null))
        assertTrue(YtDlpCompiled.brokeOff("Traceback (most recent call last):\n  File \"x\", line 1\nEOFError: marshal data too short\n"))
        assertTrue(YtDlpCompiled.brokeOff("libpython.so: can't open file '/x/yt-dlp.compiled': [Errno 2] No such file or directory\n"))
        // The site has answered by then: reading again would only ask it, and your account, twice.
        assertFalse(YtDlpCompiled.brokeOff("Traceback (most recent call last):\n  File \"yt_dlp/cookies.py\", line 1323, in save\nOSError: [Errno 28] No space left on device\n"))
        assertTrue(YtDlpCompiled.blamesCompiled(null))
        assertTrue(YtDlpCompiled.blamesCompiled(YoutubeDLException("ERROR: [generic] Unsupported URL")))
        assertFalse(YtDlpCompiled.blamesCompiled(YoutubeDLException(broke)))
        assertFalse(YtDlpCompiled.blamesCompiled(InterruptedException()))
        val missing = File("absent-reader-test", "libpython.so")
        val cannotStart = assertThrows(IOException::class.java) { ProcessBuilder(missing.absolutePath).start() }
        assertFalse(YtDlpCompiled.blamesCompiled(YoutubeDLException(cannotStart)))
    }

    /** The library offers no other way to run a second file. If an update of it drops the field, nothing is compiled. */
    @Test fun theLibraryStillKeepsItsPathWhereMaglevSetsIt() {
        val field = com.yausername.youtubedl_android.YoutubeDL::class.java.getDeclaredField("ytdlpPath")
        assertEquals(File::class.java, field.type)
    }

    @Test fun puttingTheCompiledFileInPlaceNeverWaitsForARead() {
        val backup = File("absent-reader-test", "reader.prev")
        val entered = CountDownLatch(1)
        val leave = CountDownLatch(1)
        val pool = java.util.concurrent.Executors.newSingleThreadExecutor()
        try {
            val read = pool.submit<String> {
                YtDlpInstall.reading(backup) { entered.countDown(); check(leave.await(10, TimeUnit.SECONDS)); "read" }
            }
            assertTrue(entered.await(3, TimeUnit.SECONDS))
            assertTrue(YtDlpInstall.readsRunning())
            assertNull(YtDlpInstall.ifIdle { error("replaced a file under a read") })
            // Nothing is left waiting in line, so another read still gets in.
            assertEquals("second", YtDlpInstall.reading(backup) { "second" })
            leave.countDown()
            assertEquals("read", read.get(3, TimeUnit.SECONDS))
            assertEquals("placed", YtDlpInstall.ifIdle { "placed" })
        } finally {
            leave.countDown()
            pool.shutdownNow()
        }
    }

    @Test fun startupRemovesOnlyHalfWrittenCompiledFiles() {
        val dir = java.nio.file.Files.createTempDirectory("reader-dir").toFile()
        try {
            val kept = listOf("yt-dlp", "yt-dlp.compiled", "yt-dlp.prev").map { File(dir, it).apply { writeText("x") } }
            val half = File(dir, "yt-dlp.compiled.123.tmp").apply { writeText("x") }
            YtDlpCompiled.sweep(dir)
            assertTrue(kept.all { it.isFile })
            assertFalse(half.exists())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun aChangedFileIsHashedAgain() {
        val f = File.createTempFile("reader", ".zip")
        try {
            val cache = YtDlpInstall.HashCache()
            f.writeText("first")
            assertEquals(YtDlpInstall.sha256("first".byteInputStream()), cache.of(f))
            f.writeText("second one")
            assertEquals(YtDlpInstall.sha256("second one".byteInputStream()), cache.of(f))
            assertTrue(f.delete())
            assertNull(cache.of(f))
        } finally {
            f.delete()
        }
    }

    /** The real script on a small program packed the way yt-dlp is: a first line for the shell, then a zip of source. */
    @Test fun theCompiledFileRunsLikeTheOneItWasMadeFrom() {
        org.junit.Assume.assumeTrue("needs python3", runCatching { python(listOf("--version")).first == 0 }.getOrDefault(false))
        val dir = java.nio.file.Files.createTempDirectory("reader-compile").toFile()
        try {
            val source = File(dir, "reader")
            source.outputStream().use { out ->
                out.write("#!/usr/bin/env python3\n".toByteArray())
                java.util.zip.ZipOutputStream(out).use { zip ->
                    for ((name, text) in listOf(
                        "pkg/__init__.py" to "from pkg.words import hello\n\ndef main():\n    print(hello())\n",
                        "pkg/words.py" to "def hello():\n    return 'hello'\n",
                        "pkg/newer.py" to "def (:\n",
                        "pkg/data.js" to "data",
                        "__main__.py" to "import pkg\npkg.main()\n",
                    )) {
                        zip.putNextEntry(java.util.zip.ZipEntry(name))
                        zip.write(text.toByteArray())
                        zip.closeEntry()
                    }
                }
            }
            val sha = source.inputStream().use { YtDlpInstall.sha256(it) }
            val target = File(dir, "compiled")
            // Any other bytes than the checked ones are refused before anything is written.
            assertNotEquals(0, python(YtDlpCompiled.compileArgs(source, target, "0".repeat(64))).first)
            assertFalse(target.exists())

            val made = python(YtDlpCompiled.compileArgs(source, target, sha))
            assertEquals(made.second, 0, made.first)
            val names = java.util.zip.ZipFile(target).use { zip -> zip.entries().asSequence().map { it.name }.toSet() }
            // A module this Python can't compile keeps its source, as does the entry point.
            assertEquals(setOf("pkg/__init__.pyc", "pkg/words.pyc", "pkg/newer.py", "pkg/data.js", "__main__.py"), names)
            assertEquals(0 to "hello", python(listOf(source.path)))
            assertEquals(0 to "hello", python(listOf(target.path)))
            assertEquals(sha, source.inputStream().use { YtDlpInstall.sha256(it) })
            // It never writes over a file that is already there.
            assertNotEquals(0, python(YtDlpCompiled.compileArgs(source, target, sha)).first)
        } finally {
            dir.deleteRecursively()
        }
    }

    private fun python(args: List<String>): Pair<Int, String> {
        val p = ProcessBuilder(listOf("python3") + args).redirectErrorStream(true).start()
        p.outputStream.close()
        val out = p.inputStream.bufferedReader().use { it.readText() }
        return p.waitFor() to out.trim()
    }
}
