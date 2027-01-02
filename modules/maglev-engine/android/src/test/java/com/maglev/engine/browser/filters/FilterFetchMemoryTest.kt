package com.maglev.engine.browser.filters

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.CompletableFuture
import java.util.concurrent.atomic.AtomicBoolean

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
        val staged = kotlin.io.path.createTempFile().toFile()
        val dest = kotlin.io.path.createTempFile().toFile()
        val raw = "日本\r\n".toByteArray() + byteArrayOf(0xff.toByte())
        val blocked = AtomicBoolean()
        val reply = CompletableFuture<Result<Triple<Int, Unit?, Validators?>>>()
        try {
            FilterFetch.Prefetch(staged, blocked, reply).use { response ->
                // A cancelled consumer must not wait on an unfinished request.
                try {
                    response.read<Unit>({ false }) { _, _, _ -> error("blocked response was consumed") }
                    fail("blocked response was read")
                } catch (_: FilterFetch.PolicyBlocked) {
                }
                staged.outputStream().use { FilterFetch.copyCapped(raw.inputStream(), it, "example.org") { true } }
                assertArrayEquals(raw, staged.readBytes())
                reply.complete(Result.success(Triple(200, Unit, Validators("tag", null))))
                val sha = response.read({ true }) { code, file, validators ->
                    assertEquals(200, code)
                    assertEquals(Validators("tag", null), validators)
                    assertEquals(staged, file)
                    FilterFetch.writeList(file!!, dest, "https://example.org/list.txt", "standard", "example.org", { true }, fromStaging = true)
                }
                val expected = String(raw, Charsets.UTF_8)
                assertEquals(expected, dest.readText(Charsets.UTF_8))
                assertEquals(sha256(expected.toByteArray(Charsets.UTF_8)), sha)
            }
            assertTrue(blocked.get())
            assertFalse(staged.exists())
        } finally {
            staged.delete()
            dest.delete()
        }
    }

    @Test fun aPolicyHoldTakesPrecedenceOverACompletedNetworkFailure() {
        val staged = kotlin.io.path.createTempFile().toFile()
        val reply = CompletableFuture.completedFuture(
            Result.failure<Triple<Int, Unit?, Validators?>>(FetchException("NETWORK", "request failed", "host")),
        )
        FilterFetch.Prefetch(staged, AtomicBoolean(), reply).use { response ->
            var checks = 0
            try {
                response.readOrFetch<Unit>(
                    allowed = { ++checks == 1 },
                    consume = { _, _, _ -> error("a failed response must not be consumed") },
                    fetch = { error("a held request must not retry") },
                )
                fail("the completed network failure masked the hold")
            } catch (_: FilterFetch.PolicyBlocked) {
                assertEquals(2, checks)
            }
        }
    }

    @Test fun aDiskWriteFailureDiscardsTheStageAndRetriesTheDirectRequest() {
        val staged = kotlin.io.path.createTempFile().toFile()
        val failed = runCatching<Triple<Int, Unit?, Validators?>> {
            val unwritable = object : java.io.OutputStream() {
                override fun write(b: Int) { throw java.io.IOException("disk full") }
            }
            FilterFetch.copyCapped("list".byteInputStream(), unwritable, "host") { true }
            error("staging unexpectedly succeeded")
        }
        val reply = CompletableFuture.completedFuture(failed)
        FilterFetch.Prefetch(staged, AtomicBoolean(), reply).use { response ->
            var retries = 0
            val result = response.readOrFetch(
                allowed = { true },
                consume = { _, _, _ -> error("failed stage must not be consumed") },
                fetch = {
                    assertFalse(staged.exists())
                    retries++
                    "replacement list"
                },
            )
            assertEquals("replacement list", result)
            assertEquals(1, retries)
        }
    }

    @Test fun missingPrefetchFileFallsBackToDirectFetch() {
        val staged = kotlin.io.path.createTempFile().toFile()
        staged.delete()
        val reply = CompletableFuture.completedFuture(Result.success(Triple<Int, Unit?, Validators?>(200, Unit, Validators("tag", null))))
        FilterFetch.Prefetch(staged, AtomicBoolean(), reply).use { response ->
            var retries = 0
            val result = response.readOrFetch(
                allowed = { true },
                consume = { _, _, _ -> error("missing stage must not be consumed") },
                fetch = {
                    retries++
                    "retried"
                },
            )
            assertEquals("retried", result)
            assertEquals(1, retries)
        }
    }

    @Test fun prefetch304ReturnsNullShaAndDeletesDestination() {
        val staged = kotlin.io.path.createTempFile().toFile()
        val dest = kotlin.io.path.createTempFile().toFile()
        val validators = Validators("\"abc\"", null)
        val reply = CompletableFuture.completedFuture(Result.success(Triple<Int, Unit?, Validators?>(304, null, validators)))
        val list = FilterList("test", "https://example.org/rules.txt", "standard", false, null, 1)
        try {
            dest.writeText("stale")
            FilterFetch.Prefetch(staged, AtomicBoolean(), reply, validators).use { prefetch ->
                val fetched = FilterFetch.fetch(list, validators, dest, prefetched = prefetch) { true }
                assertNull(fetched.sha)
                assertEquals(validators, fetched.validators)
                assertFalse(fetched.mirror)
                assertFalse(dest.exists())
            }
        } finally {
            staged.delete()
            dest.delete()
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

    @Test fun streamingWriteMatchesUtf8ReplacementAndPreservesLineEndings() {
        val raw = kotlin.io.path.createTempFile().toFile()
        val dest = kotlin.io.path.createTempFile().toFile()
        val bytes = byteArrayOf(0x61, 0x0d, 0x0a, 0xe2.toByte(), 0x82.toByte(), 0xac.toByte(), 0xff.toByte(), 0xe2.toByte(), 0x82.toByte())
        try {
            raw.writeBytes(bytes)
            for (format in listOf("standard", "hosts")) {
                val sha = FilterFetch.writeList(raw, dest, "https://example.org/list.txt", format, "example.org", { true })
                val expected = String(bytes, Charsets.UTF_8)
                assertEquals(expected, dest.readText(Charsets.UTF_8))
                assertEquals(sha256(expected.toByteArray(Charsets.UTF_8)), sha)
            }
        } finally {
            raw.delete()
            dest.delete()
        }
    }

    @Test fun htmlResponsesAreRejectedAndCleanUpDestination() {
        val raw = kotlin.io.path.createTempFile().toFile()
        val dest = kotlin.io.path.createTempFile().toFile()
        try {
            raw.writeText("  \n\t<!DOCTYPE html><html>blocked</html>")
            dest.writeText("stale")
            try {
                FilterFetch.writeList(raw, dest, "https://example.org/list.txt", "standard", "example.org", { true })
                fail("HTML response was accepted")
            } catch (e: FetchException) {
                assertEquals("LIST_INVALID", e.code)
                assertEquals("example.org", e.host)
                assertFalse(dest.exists())
            }
        } finally {
            raw.delete()
            dest.delete()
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

    @Test fun readCappedEnforcesSmallJsonByteLimit() {
        for (hint in listOf(-1L, 1L, FilterFetch.MAX_JSON_BYTES.toLong())) {
            assertEquals(FilterFetch.MAX_JSON_BYTES, FilterFetch.readCapped(repeatedBytes(FilterFetch.MAX_JSON_BYTES), "host", hint).length)
        }
        assertEquals("aaa", FilterFetch.readCapped(repeatedBytes(3), "host", FilterFetch.MAX_JSON_BYTES.toLong()))
        try {
            FilterFetch.readCapped(repeatedBytes(FilterFetch.MAX_JSON_BYTES + 1), "host")
            fail("oversized JSON input was accepted")
        } catch (e: FetchException) {
            assertEquals("LIST_TOO_LARGE", e.code)
            assertEquals("host", e.host)
        }
    }

    @Test fun includesKeepOrderingAndStripNestedAndUnsafePaths() {
        val raw = kotlin.io.path.createTempFile().toFile()
        val dest = kotlin.io.path.createTempFile().toFile()
        val urls = mutableListOf<String>()
        try {
            raw.writeText("first\r\n!#include one.txt\r\n!#include ../bad.txt\r\nlast")
            val sha = FilterFetch.writeList(raw, dest, "https://example.org/filters.txt", "standard", "example.org", { true }) { url, consume ->
                urls.add(url)
                consume("sub\n!#include nested.txt\nend".byteInputStream())
            }
            val expected = "first\n! *** one.txt ***\nsub\nend\nlast\n"
            assertEquals(listOf("https://example.org/one.txt"), urls)
            assertEquals(expected, dest.readText(Charsets.UTF_8))
            assertEquals(sha256(expected.toByteArray(Charsets.UTF_8)), sha)
        } finally {
            raw.delete()
            dest.delete()
        }
    }

    @Test fun includeCountAndCombinedByteCapsStayInForceAndCleanUpDest() {
        val raw = kotlin.io.path.createTempFile().toFile()
        val dest = kotlin.io.path.createTempFile().toFile()
        try {
            raw.writeText((0..FilterFetch.MAX_INCLUDES).joinToString("\n") { "!#include $it.txt" })
            try {
                FilterFetch.writeList(raw, dest, "https://example.org/filters.txt", "standard", "host", { true }) { _, consume ->
                    consume("x".byteInputStream())
                }
                fail("too many includes")
            } catch (e: FetchException) {
                assertEquals("LIST_TOO_LARGE", e.code)
                assertFalse(dest.exists())
            }

            raw.writeText("!#include a.txt")
            try {
                FilterFetch.writeList(raw, dest, "https://example.org/filters.txt", "standard", "host", { true }) { _, consume ->
                    consume(repeatedBytes(FilterFetch.MAX_BYTES))
                }
                fail("oversized expanded list")
            } catch (e: FetchException) {
                assertEquals("LIST_TOO_LARGE", e.code)
                assertFalse(dest.exists())
            }
        } finally {
            raw.delete()
            dest.delete()
        }
    }
}
