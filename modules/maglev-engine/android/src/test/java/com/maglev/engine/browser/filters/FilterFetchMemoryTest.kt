package com.maglev.engine.browser.filters

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.security.MessageDigest

class FilterFetchMemoryTest {
    @Test fun stagedDigestMatchesTheBytesWrittenForTextAndAssets() {
        val dest = kotlin.io.path.createTempFile().toFile()
        val text = "a".repeat(8191) + "🚆\r\n日本語\ud800"
        val raw = byteArrayOf(0, 0xff.toByte(), 13, 10)
        try {
            val textHash = FilterFetch.writeHashed(dest) { output ->
                output.bufferedWriter(Charsets.UTF_8).use { it.write(text) }
            }
            assertArrayEquals(text.toByteArray(Charsets.UTF_8), dest.readBytes())
            assertEquals(sha256(dest.readBytes()), textHash)
            val rawHash = FilterFetch.writeHashed(dest) { raw.inputStream().use { i -> i.copyTo(it) } }
            assertArrayEquals(raw, dest.readBytes())
            assertEquals(sha256(raw), rawHash)
        } finally {
            dest.delete()
        }
    }

    @Test fun directResponsesStreamToDiskAndDecodeOnlyWhenAdmitted() {
        val dest = kotlin.io.path.createTempFile().toFile()
        val raw = "日本\r\n".toByteArray() + byteArrayOf(0xff.toByte())
        val blocked = java.util.concurrent.atomic.AtomicBoolean()
        val reply = java.util.concurrent.CompletableFuture<Result<Triple<Int, Unit?, Validators?>>>()
        FilterFetch.Prefetch(dest, blocked, reply).use { response ->
            // A cancelled consumer must not wait on an unfinished request.
            try {
                response.read("example.org") { false }
                fail("blocked response was read")
            } catch (_: FilterFetch.PolicyBlocked) {
            }
            dest.outputStream().use { FilterFetch.copyCapped(raw.inputStream(), it, "example.org") { true } }
            assertArrayEquals(raw, dest.readBytes())
            reply.complete(Result.success(Triple(200, Unit, Validators("tag", null))))
            assertEquals(String(raw, Charsets.UTF_8), response.read("example.org") { true }.second)
        }
        assertTrue(blocked.get())
        assertFalse(dest.exists())
    }

    @Test fun aPolicyHoldTakesPrecedenceOverACompletedNetworkFailure() {
        val dest = kotlin.io.path.createTempFile().toFile()
        val reply = java.util.concurrent.CompletableFuture.completedFuture(
            Result.failure<Triple<Int, Unit?, Validators?>>(FetchException("NETWORK", "request failed", "host")),
        )
        FilterFetch.Prefetch(dest, java.util.concurrent.atomic.AtomicBoolean(), reply).use { response ->
            var checks = 0
            try {
                response.readOrFetch("host", { ++checks == 1 }) { error("a held request must not retry") }
                fail("the completed network failure masked the hold")
            } catch (_: FilterFetch.PolicyBlocked) {
                assertEquals(2, checks)
            }
        }
    }

    @Test fun aDiskWriteFailureDiscardsTheStageAndRetriesTheDirectRequest() {
        val dest = kotlin.io.path.createTempFile().toFile()
        val failed = runCatching<Triple<Int, Unit?, Validators?>> {
            val unwritable = object : java.io.OutputStream() {
                override fun write(b: Int) { throw java.io.IOException("disk full") }
            }
            FilterFetch.copyCapped("list".byteInputStream(), unwritable, "host") { true }
            error("staging unexpectedly succeeded")
        }
        val reply = java.util.concurrent.CompletableFuture.completedFuture(failed)
        FilterFetch.Prefetch(dest, java.util.concurrent.atomic.AtomicBoolean(), reply).use { response ->
            var retries = 0
            val result = response.readOrFetch("host", { true }) {
                assertFalse(dest.exists())
                retries++
                Triple(200, "replacement list", null)
            }
            assertEquals("replacement list", result.second)
            assertEquals(1, retries)
        }
    }

    @Test fun stagedResponsesRejectRawBytesPastTheSameLimit() {
        val discard = object : java.io.OutputStream() {
            override fun write(b: Int) {}
            override fun write(bytes: ByteArray, offset: Int, length: Int) {}
        }
        FilterFetch.copyCapped(repeatedBytes(FilterFetch.MAX_BYTES), discard, "host") { true }
        try {
            FilterFetch.copyCapped(repeatedBytes(FilterFetch.MAX_BYTES + 1), discard, "host") { true }
            fail("oversized staged response was accepted")
        } catch (e: FetchException) {
            assertEquals("LIST_TOO_LARGE", e.code)
        }
    }

    private fun sha256(bytes: ByteArray) =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    @Test fun stagedDecodeRequiresTheExactLengthAndHandlesMalformedUtf8() {
        val bytes = byteArrayOf(0x61, 0xff.toByte(), 0xe2.toByte(), 0x82.toByte())
        fun staged(length: Long) = FilterFetch.readCapped(bytes.inputStream(), "host", length, staged = true)
        assertEquals(String(bytes, Charsets.UTF_8), staged(4))
        for (length in listOf(3L, 5L)) {
            try {
                staged(length)
                fail("a staged response changed size")
            } catch (_: java.io.IOException) {
                // The prefetch caller retries this as a direct request.
            }
        }
    }

    @Test fun streamingDecodeMatchesUtf8ReplacementEvenAcrossReads() {
        val bytes = byteArrayOf(0x61, 0xe2.toByte(), 0x82.toByte(), 0xac.toByte(), 0xff.toByte(), 0xe2.toByte(), 0x82.toByte())
        val input = object : ByteArrayInputStream(bytes) {
            override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, minOf(len, 1))
        }
        assertEquals(String(bytes, Charsets.UTF_8), FilterFetch.readCapped(input, "example.org"))
    }

    private fun repeatedBytes(size: Int): InputStream = object : InputStream() {
        var left = size
        override fun read(): Int = if (left-- > 0) 'a'.code else -1
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left <= 0) return -1
            val n = minOf(left, len)
            java.util.Arrays.fill(b, off, off + n, 'a'.code.toByte())
            left -= n
            return n
        }
    }

    @Test fun byteLimitAppliesBeforeDecoding() {
        for (hint in listOf(-1L, 1L, FilterFetch.MAX_BYTES.toLong())) {
            assertEquals(FilterFetch.MAX_BYTES, FilterFetch.readCapped(repeatedBytes(FilterFetch.MAX_BYTES), "host", hint).length)
        }
        assertEquals("aaa", FilterFetch.readCapped(repeatedBytes(3), "host", FilterFetch.MAX_BYTES.toLong()))
        try {
            FilterFetch.readCapped(repeatedBytes(FilterFetch.MAX_BYTES + 1), "host")
            fail("oversized input was accepted")
        } catch (e: FetchException) {
            assertEquals("LIST_TOO_LARGE", e.code)
            assertEquals("host", e.host)
        }
    }

    @Test fun includesKeepOrderingAndStripNestedAndUnsafePaths() {
        val urls = mutableListOf<String>()
        val text = "first\r\n!#include one.txt\r\n!#include ../bad.txt\r\nlast"
        val result = FilterFetch.expandIncludes(text, "https://example.org/", "example.org", { true }) { url ->
            urls.add(url)
            "sub\n!#include nested.txt\nend"
        }
        assertEquals(listOf("https://example.org/one.txt"), urls)
        assertEquals("first\n! *** one.txt ***\nsub\nend\nlast\n", result)
    }

    @Test fun includeCountAndCombinedByteCapsStayInForce() {
        val includes = (0..FilterFetch.MAX_INCLUDES).joinToString("\n") { "!#include $it.txt" }
        try {
            FilterFetch.expandIncludes(includes, "https://example.org/", "host", { true }) { "x" }
            fail("too many includes")
        } catch (e: FetchException) { assertEquals("LIST_TOO_LARGE", e.code) }
        try {
            FilterFetch.expandIncludes("!#include a.txt", "https://example.org/", "host", { true }) { "x".repeat(FilterFetch.MAX_BYTES) }
            fail("oversized expanded list")
        } catch (e: FetchException) { assertEquals("LIST_TOO_LARGE", e.code) }
    }
}
