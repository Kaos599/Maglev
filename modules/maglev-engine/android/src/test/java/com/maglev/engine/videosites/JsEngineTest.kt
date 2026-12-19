package com.maglev.engine.videosites

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class JsEngineTest {
    private class FakeProcess(
        private val input: InputStream,
        private val onDestroy: () -> Unit = {},
    ) : Process() {
        var destroyed = false
            private set

        override fun getOutputStream(): OutputStream = ByteArrayOutputStream()
        override fun getInputStream(): InputStream = input
        override fun getErrorStream(): InputStream = ByteArrayInputStream(ByteArray(0))
        override fun waitFor(): Int = 1
        override fun exitValue(): Int = 1
        override fun destroy() {
            destroyed = true
            onDestroy()
        }

        override fun waitFor(timeout: Long, unit: TimeUnit): Boolean {
            throw NoSuchMethodError("Process.waitFor(long, TimeUnit) requires API 26")
        }

        override fun destroyForcibly(): Process {
            throw NoSuchMethodError("Process.destroyForcibly() requires API 26")
        }
    }

    @Test fun theOptionNeedsYtDlp2025_11_12OrNewer() {
        assertFalse(JsEngine.knowsOption("2025.11.11"))
        assertTrue(JsEngine.knowsOption("2025.11.12"))
        assertTrue(JsEngine.knowsOption("2025.11.12.123456"))
        assertTrue(JsEngine.knowsOption("2026.1.1"))
        assertTrue(JsEngine.knowsOption(" 2025.12.01 "))
        assertFalse(JsEngine.knowsOption("2024.12.31"))
    }

    @Test fun aVersionIsReadFromTheLeadingDigitsOfEachPart() {
        assertTrue(JsEngine.knowsOption("2025.11.12+dev"))
        assertTrue(JsEngine.knowsOption("2025.11.13-nightly"))
        assertFalse(JsEngine.knowsOption("2025.11.11+dev"))
    }

    @Test fun noVersionOrGarbageMeansNoOption() {
        assertFalse(JsEngine.knowsOption(null))
        assertFalse(JsEngine.knowsOption(""))
        assertFalse(JsEngine.knowsOption("garbage"))
        assertFalse(JsEngine.knowsOption("2025.11"))
        assertFalse(JsEngine.knowsOption("a.b.c"))
        assertFalse(JsEngine.knowsOption("2025.x.12"))
    }

    @Test fun theHelpTextMustNameQuickJsAsYtDlpReadsIt() {
        assertTrue(JsEngine.looksLikeQuickJs("QuickJS version 2025-04-26\nusage: qjs [options] [file [args]]\n"))
        assertTrue(JsEngine.looksLikeQuickJs("QuickJS-ng version 0.10.1\nusage: qjs [options] [file [args]]\n"))
        assertFalse(JsEngine.looksLikeQuickJs("CANNOT LINK EXECUTABLE \"libqjs.so\": library not found"))
        assertFalse(JsEngine.looksLikeQuickJs(""))
        assertFalse(JsEngine.looksLikeQuickJs(null))
    }

    @Test fun probeProcessReadsQuickJsHelpWithoutApi26Calls() {
        val output = "QuickJS version 2025-04-26\nusage: qjs [options] [file [args]]\n"
        val process = FakeProcess(ByteArrayInputStream(output.toByteArray(Charsets.UTF_8)))
        assertTrue(JsEngine.probeProcess(process, timeoutMs = 1000))
        assertTrue(process.destroyed)
    }

    @Test fun probeProcessRejectsNonQuickJsOutputAndDestroysProcess() {
        val output = "CANNOT LINK EXECUTABLE \"libqjs.so\": library not found\n"
        val process = FakeProcess(ByteArrayInputStream(output.toByteArray(Charsets.UTF_8)))
        assertFalse(JsEngine.probeProcess(process, timeoutMs = 1000))
        assertTrue(process.destroyed)
    }

    @Test fun probeProcessTimesOutAndDestroysHangingProcess() {
        val unblocked = CountDownLatch(1)
        val hangingStream = object : InputStream() {
            override fun read(): Int {
                unblocked.await(5, TimeUnit.SECONDS)
                return -1
            }

            override fun read(b: ByteArray, off: Int, len: Int): Int {
                unblocked.await(5, TimeUnit.SECONDS)
                return -1
            }
        }
        val process = FakeProcess(hangingStream, onDestroy = { unblocked.countDown() })
        assertFalse(JsEngine.probeProcess(process, timeoutMs = 100))
        assertTrue(process.destroyed)
    }
}
