package com.maglev.engine

import java.io.ByteArrayInputStream
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class FileCheckTest {
    @Test fun knownDigest() {
        val result = FileCheck.read("abc".byteInputStream(), 3)
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", result.sha256)
        assertEquals(3L, result.bytes)
        assertEquals("", result.kind)
    }

    @Test fun handlesShortReadsAndLargeFiles() {
        val input = object : ByteArrayInputStream(ByteArray(1_000_000) { 97 }) {
            override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, len.coerceAtMost(111))
        }
        val result = FileCheck.read(input, 1_000_000)
        assertEquals("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0", result.sha256)
        assertEquals(1_000_000L, result.bytes)
    }

    @Test fun refusesWrongLengthOrStalledStream() {
        for (size in listOf(0L, 2L, 4L)) {
            assertThrows(IOException::class.java) { FileCheck.read("123".byteInputStream(), size) }
        }
        val stalled = object : ByteArrayInputStream(byteArrayOf(1)) {
            override fun read(b: ByteArray, off: Int, len: Int) = 0
        }
        assertThrows(IOException::class.java) { FileCheck.read(stalled, 1) }
    }

    @Test fun signatureAcrossReadBoundaries() {
        for ((text, kind) in mapOf(
            "PK\u0003\u0004" to "ZIP", "%PDF-1.4" to "PDF", "GIF89a" to "GIF",
            " <HTML lang='en'>" to "HTML", "MZ" to "Windows executable",
            "RIFF1234WEBP" to "WebP", "RIFF1234WAVE" to "", "P" to "", "PK" to "",
        )) {
            val input = object : ByteArrayInputStream(text.toByteArray()) {
                override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, 1)
            }
            assertEquals(text, kind, FileCheck.read(input, text.length.toLong()).kind)
        }
    }
}
