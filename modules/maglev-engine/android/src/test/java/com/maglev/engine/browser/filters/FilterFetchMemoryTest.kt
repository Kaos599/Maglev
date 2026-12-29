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

    private fun sha256(bytes: ByteArray) =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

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
