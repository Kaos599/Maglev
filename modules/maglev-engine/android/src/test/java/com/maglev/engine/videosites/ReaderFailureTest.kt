package com.maglev.engine.videosites

import com.yausername.youtubedl_android.YoutubeDLException
import java.io.File
import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class ReaderFailureTest {
    // The pinned library wraps ProcessBuilder.start failures with the cause and exits with stderr alone.
    private fun failedStart(path: File): YoutubeDLException {
        val failure = assertThrows(IOException::class.java) { ProcessBuilder(path.absolutePath).start() }
        return YoutubeDLException(failure)
    }

    @Test fun missingReaderWinsEvenWhenBothExecutablesFail() {
        val missing = File("absent-reader-test", "libpython.so")
        val python = failedStart(missing)
        val js = failedStart(File(missing.parentFile, "libqjs.so"))
        var calls = 0
        assertEquals(ReaderFailure.READER, readerFailure(python, true) { calls++; js.cause == null })
        assertEquals(0, calls)
    }

    @Test fun nonExecutableReaderDoesNotNeedYoutubeOrHistory() {
        val directory = File(System.getProperty("user.dir"))
        assertEquals(ReaderFailure.READER, readerFailure(failedStart(directory), false) { error("unexpected probe") })
    }

    @Test fun readerThatRanDoesNotInheritAnEarlierStartupError() {
        val exit = ProcessBuilder("/bin/sh", "-c", "echo 'Cannot run program' >&2; exit 1").start()
        assertEquals(1, exit.waitFor())
        val site = YoutubeDLException(exit.errorStream.bufferedReader().use { it.readText() })
        val failed = failedStart(File("absent-reader-test", "libqjs.so"))
        var calls = 0
        assertEquals(ReaderFailure.JAVASCRIPT, readerFailure(site, true) { calls++; failed.cause == null })
        assertEquals(1, calls)
        assertNull(readerFailure(site, true) { true })
        assertNull(readerFailure(site, false) { error("unexpected probe") })
        assertNull(readerFailure(IOException("connection failed"), false) { error("unexpected probe") })
    }
}
