package com.maglev.engine.videosites

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.ReentrantReadWriteLock
import java.io.File
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class ExtractorWorkerTest {
    private class Fake : ExtractorWorker.Process {
        var closed = false
        override fun match(url: String): Boolean = url.endsWith("/video")
        override fun stop() { }
        override fun close(): Boolean { closed = true; return true }
    }

    @Test fun reusesWorkerAndStopsItBeforeInvalidationReturns() {
        val made = mutableListOf<Fake>()
        val worker = ExtractorWorker { Fake().also { made.add(it) } }
        worker.reserve("a")
        assertEquals(ExtractorWorker.Answer.SPECIFIC, worker.match("a", "https://example.test/video"))
        worker.reserve("b")
        assertEquals(ExtractorWorker.Answer.UNKNOWN, worker.match("b", "https://example.test/page"))
        assertEquals(1, made.size)
        worker.invalidate()
        assertTrue(made[0].closed)
        worker.reserve("c")
        assertEquals(ExtractorWorker.Answer.SPECIFIC, worker.match("c", "https://example.test/video"))
        assertEquals(2, made.size)
    }

    @Test fun cancellationBeforeStartDoesNotCreateAWorker() {
        val created = AtomicInteger()
        val worker = ExtractorWorker { created.incrementAndGet(); Fake() }
        worker.reserve("a")
        assertTrue(worker.cancel("a"))
        assertEquals(ExtractorWorker.Answer.CANCELLED, worker.match("a", "https://example.test/video"))
        assertEquals(0, created.get())
    }

    @Test fun cancellationDuringStartupDoesNotSendTheUrl() {
        val starting = CountDownLatch(1)
        val release = CountDownLatch(1)
        val calls = AtomicInteger()
        val worker = ExtractorWorker {
            starting.countDown()
            release.await()
            object : ExtractorWorker.Process {
                override fun match(url: String): Boolean { calls.incrementAndGet(); return true }
                override fun stop() { }
                override fun close(): Boolean = true
            }
        }
        worker.reserve("a")
        var answer: ExtractorWorker.Answer? = null
        val matching = Thread { answer = worker.match("a", "https://example.test/video") }.apply { start() }
        assertTrue(starting.await(2, TimeUnit.SECONDS))
        assertTrue(worker.cancel("a"))
        release.countDown()
        matching.join(2000)
        assertEquals(ExtractorWorker.Answer.CANCELLED, answer)
        assertEquals(0, calls.get())
    }

    @Test fun cancelledWaitReturnsWhileStartupIsStillBlocked() {
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val cancelled = AtomicBoolean(false)
        var answer: ExtractorWorker.Answer? = null
        val waiting = Thread {
            answer = waitForExtractor(5000, { cancelled.get() }, { cancelled.set(true) }) {
                started.countDown()
                release.await()
                ExtractorWorker.Answer.SPECIFIC
            }
        }.apply { start() }
        try {
            assertTrue(started.await(2, TimeUnit.SECONDS))
            cancelled.set(true)
            waiting.join(2000)
            assertFalse(waiting.isAlive)
            assertEquals(ExtractorWorker.Answer.CANCELLED, answer)
        } finally { release.countDown() }
    }

    @Test fun startupDeadlineCancelsAndDiscardsLateAnswer() {
        val release = CountDownLatch(1)
        val cancelled = AtomicBoolean(false)
        try {
            val answer = waitForExtractor(10, { cancelled.get() }, { cancelled.set(true) }) {
                release.await()
                ExtractorWorker.Answer.SPECIFIC
            }
            assertEquals(ExtractorWorker.Answer.UNKNOWN, answer)
            assertTrue(cancelled.get())
        } finally { release.countDown() }
    }

    @Test fun alreadyCancelledWaitReleasesItsReservationWithoutStarting() {
        val cleanup = AtomicInteger()
        val started = AtomicInteger()
        val answer = waitForExtractor(1000, { true }, {}, { cleanup.incrementAndGet() }) {
            started.incrementAndGet()
            ExtractorWorker.Answer.SPECIFIC
        }
        assertEquals(ExtractorWorker.Answer.CANCELLED, answer)
        assertEquals(1, cleanup.get())
        assertEquals(0, started.get())
    }

    @Test fun cancellingTheWaitDoesNotReleaseAnInFlightReaderLock() {
        val lock = ReentrantReadWriteLock()
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val finished = CountDownLatch(1)
        val cancelled = AtomicBoolean(false)
        val waiting = Thread {
            waitForExtractor(5000, { cancelled.get() }, { cancelled.set(true) }) {
                lock.readLock().lock()
                try { started.countDown(); release.await(); ExtractorWorker.Answer.CANCELLED }
                finally { lock.readLock().unlock(); finished.countDown() }
            }
        }.apply { start() }
        try {
            assertTrue(started.await(2, TimeUnit.SECONDS))
            cancelled.set(true)
            waiting.join(2000)
            assertFalse(waiting.isAlive)
            val took = lock.writeLock().tryLock()
            if (took) lock.writeLock().unlock()
            assertFalse(took)
        } finally { release.countDown() }
        assertTrue(finished.await(2, TimeUnit.SECONDS))
        assertTrue(lock.writeLock().tryLock())
        lock.writeLock().unlock()
    }

    @Test fun duplicateHolderDoesNotReplaceTheOriginalRequest() {
        val worker = ExtractorWorker { Fake() }
        assertTrue(worker.reserve("a"))
        assertFalse(worker.reserve("a"))
        assertTrue(worker.cancel("a"))
        assertEquals(ExtractorWorker.Answer.CANCELLED, worker.match("a", "https://example.test/video"))
    }

    @Test fun pendingRequestsHaveABoundAndReleaseTheirSlot() {
        val worker = ExtractorWorker { Fake() }
        repeat(8) { assertTrue(worker.reserve("id$it")) }
        assertFalse(worker.reserve("overflow"))
        assertEquals(ExtractorWorker.Answer.SPECIFIC, worker.match("id0", "https://example.test/video"))
        assertTrue(worker.reserve("new"))
    }

    @Test fun cancellationDuringMatchClosesWorkerAndDiscardsLateAnswer() {
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val worker = ExtractorWorker {
            object : ExtractorWorker.Process {
                override fun match(url: String): Boolean { started.countDown(); release.await(); return true }
                override fun stop() { release.countDown() }
                override fun close(): Boolean { release.countDown(); return true }
            }
        }
        worker.reserve("a")
        var answer: ExtractorWorker.Answer? = null
        val thread = Thread { answer = worker.match("a", "https://example.test/video") }
        thread.start()
        assertTrue(started.await(2, TimeUnit.SECONDS))
        assertTrue(worker.cancel("a"))
        thread.join(2000)
        assertFalse(thread.isAlive)
        assertEquals(ExtractorWorker.Answer.CANCELLED, answer)
    }

    @Test fun cancellationSignalsWithoutWaitingForExit() {
        val started = CountDownLatch(1)
        val stopped = CountDownLatch(1)
        val closeAllowed = CountDownLatch(1)
        val returned = CountDownLatch(1)
        val worker = ExtractorWorker {
            object : ExtractorWorker.Process {
                override fun match(url: String): Boolean { started.countDown(); stopped.await(); return true }
                override fun stop() { stopped.countDown() }
                override fun close(): Boolean { closeAllowed.await(); return true }
            }
        }
        worker.reserve("a")
        val matching = Thread { worker.match("a", "https://example.test/video") }.apply { start() }
        assertTrue(started.await(2, TimeUnit.SECONDS))
        val cancelling = Thread { worker.cancel("a"); returned.countDown() }.apply { start() }
        try { assertTrue(returned.await(2, TimeUnit.SECONDS)) } finally { closeAllowed.countDown() }
        cancelling.join(2000)
        matching.join(2000)
        assertFalse(matching.isAlive)
    }

    @Test fun aReplyAfterTheDeadlineIsNotUsed() {
        val release = CountDownLatch(1)
        val worker = ExtractorWorker(10) {
            object : ExtractorWorker.Process {
                override fun match(url: String): Boolean { release.await(); return true }
                override fun stop() { release.countDown() }
                override fun close(): Boolean { release.countDown(); return true }
            }
        }
        worker.reserve("a")
        assertEquals(ExtractorWorker.Answer.UNKNOWN, worker.match("a", "https://example.test/video"))
    }

    @Test fun invalidationWaitsForTheMatchThenClosesTheWorker() {
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val closed = CountDownLatch(1)
        val worker = ExtractorWorker {
            object : ExtractorWorker.Process {
                override fun match(url: String): Boolean { started.countDown(); release.await(); return true }
                override fun stop() { }
                override fun close(): Boolean { closed.countDown(); return true }
            }
        }
        worker.reserve("a")
        val matching = Thread { worker.match("a", "https://example.test/video") }.apply { start() }
        assertTrue(started.await(2, TimeUnit.SECONDS))
        val invalidating = Thread { worker.invalidate() }.apply { start() }
        assertFalse(closed.await(50, TimeUnit.MILLISECONDS))
        release.countDown()
        matching.join(2000)
        invalidating.join(2000)
        assertTrue(closed.await(2, TimeUnit.SECONDS))
    }

    @Test fun successfulInvalidationAfterAFailedStopAllowsMatchingAgain() {
        val canExit = AtomicBoolean(false)
        val made = AtomicInteger()
        val worker = ExtractorWorker {
            if (made.incrementAndGet() != 1) Fake() else object : ExtractorWorker.Process {
                override fun match(url: String): Boolean = true
                override fun stop() { }
                override fun close(): Boolean = canExit.get()
            }
        }
        worker.reserve("a")
        assertEquals(ExtractorWorker.Answer.SPECIFIC, worker.match("a", "https://example.test/video"))
        assertFalse(worker.invalidate())

        worker.reserve("b")
        assertEquals(ExtractorWorker.Answer.UNKNOWN, worker.match("b", "https://example.test/video"))
        assertEquals(1, made.get())

        canExit.set(true)
        assertTrue(worker.invalidate())
        worker.reserve("c")
        assertEquals(ExtractorWorker.Answer.SPECIFIC, worker.match("c", "https://example.test/video"))
        assertEquals(2, made.get())
    }

    @Test fun aTimedOutMatchingThreadBlocksSwapsEvenAfterTheProcessExits() {
        val release = CountDownLatch(1)
        val started = CountDownLatch(1)
        val matchThread = AtomicReference<Thread>()
        val childExited = AtomicBoolean(false)
        val made = AtomicInteger()
        val worker = ExtractorWorker(1_000) {
            if (made.incrementAndGet() != 1) Fake() else object : ExtractorWorker.Process {
                override fun match(url: String): Boolean {
                    matchThread.set(Thread.currentThread())
                    started.countDown()
                    release.await()
                    return true
                }
                override fun stop() { }
                override fun close(): Boolean = childExited.get()
            }
        }
        try {
            worker.reserve("a")
            assertEquals(ExtractorWorker.Answer.UNKNOWN, worker.match("a", "https://example.test/video"))
            assertTrue(started.await(2, TimeUnit.SECONDS))
            assertFalse(worker.invalidate())
            childExited.set(true)
            assertFalse(worker.invalidate())

            worker.reserve("b")
            assertEquals(ExtractorWorker.Answer.UNKNOWN, worker.match("b", "https://example.test/video"))
            assertEquals(1, made.get())
        } finally { release.countDown() }

        val previous = checkNotNull(matchThread.get())
        previous.join(2000)
        assertFalse(previous.isAlive)
        worker.reserve("c")
        assertEquals(ExtractorWorker.Answer.SPECIFIC, worker.match("c", "https://example.test/video"))
        assertEquals(2, made.get())
        assertTrue(worker.invalidate())
    }

    @Test fun aFailedStopCanBeRetried() {
        val child = object : java.lang.Process() {
            var attempts = 0
            override fun getOutputStream() = ByteArrayOutputStream()
            override fun getInputStream() = ByteArrayInputStream(byteArrayOf())
            override fun getErrorStream() = ByteArrayInputStream(byteArrayOf())
            override fun waitFor() = 0
            override fun exitValue(): Int { if (attempts < 2) throw IllegalThreadStateException(); return 0 }
            override fun destroy() { attempts++; if (attempts == 1) throw SecurityException() }
        }
        val process = ExtractorProcess(child)
        assertThrows(SecurityException::class.java) { process.stop() }
        assertTrue(process.close())
        assertEquals(2, child.attempts)
    }

    @Test fun realProcessCarriesMultipleRequestsWithoutEchoingAddresses() {
        val root = Files.createTempDirectory("maglev-reader-test").toFile()
        try {
            val pkg = File(root, "yt_dlp").apply { mkdirs() }
            File(pkg, "__init__.py").writeText("")
            File(pkg, "extractor.py").writeText("""
                class Fixture:
                    @classmethod
                    def ie_key(cls): return 'Fixture'
                    @classmethod
                    def suitable(cls, url): return url.endswith('/video')
                def gen_extractor_classes(): return [Fixture]
            """.trimIndent())
            val script = listOf(File("src/main/assets/extractor-worker.py"),
                File("modules/maglev-engine/android/src/main/assets/extractor-worker.py")).first { it.isFile }
            val child = ProcessBuilder("python3", "-u", script.absolutePath, root.absolutePath)
                .apply { environment()["PYTHONDONTWRITEBYTECODE"] = "1" }.start()
            val process = ExtractorProcess(child)
            try {
                assertTrue(process.match("https://example.test/video"))
                assertFalse(process.match("https://example.test/page"))
                assertTrue(process.close())
                child.exitValue() // Throws if the child is still running.
            } finally { process.close() }
        } finally { root.deleteRecursively() }
    }

    @Test fun bundledReaderMatchesItsOwnFixtureWhenAvailable() {
        val reader = System.getenv("MAGLEV_TEST_READER")?.let(::File)
        assumeTrue(reader?.isFile == true)
        val code = """
            import sys
            sys.path.insert(0, sys.argv[1])
            from yt_dlp.extractor import gen_extractor_classes
            for cls in gen_extractor_classes()[:300]:
                for test in cls.get_testcases():
                    u = test.get('url')
                    if isinstance(u, str) and u.startswith(('https://', 'http://')):
                        print(u); sys.exit(0)
            sys.exit(1)
        """.trimIndent()
        val fixture = ProcessBuilder("python3", "-c", code, reader!!.absolutePath)
            .apply { environment()["PYTHONDONTWRITEBYTECODE"] = "1" }.start()
        val url = fixture.inputStream.bufferedReader().readText().trim()
        assertEquals(0, fixture.waitFor())
        assertTrue(url.startsWith("http"))
        val script = listOf(File("src/main/assets/extractor-worker.py"),
            File("modules/maglev-engine/android/src/main/assets/extractor-worker.py")).first { it.isFile }
        val child = ProcessBuilder("python3", "-u", script.absolutePath, reader.absolutePath)
            .apply { environment()["PYTHONDONTWRITEBYTECODE"] = "1" }.start()
        val process = ExtractorProcess(child)
        try {
            assertTrue(process.match(url))
            assertFalse(process.match("https://example.test/page"))
        } finally { process.close() }
    }
}
