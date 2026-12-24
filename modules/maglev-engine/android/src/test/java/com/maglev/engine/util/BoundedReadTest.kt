package com.maglev.engine.util

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.InputStream

class BoundedReadTest {
    @Test
    fun aReplyUpToTheLimitIsReadWhole() {
        val bytes = ByteArray(40_000) { (it % 251).toByte() }
        assertArrayEquals(bytes, readAtMost(ByteArrayInputStream(bytes), bytes.size))
    }

    @Test
    fun anEndlessReplyIsDroppedAtTheLimit() {
        var taken = 0
        val endless = object : InputStream() {
            override fun read(): Int = 0
            override fun read(b: ByteArray, off: Int, len: Int): Int = len.also { taken += it }
        }
        assertNull(readAtMost(endless, 100_000))
        assertTrue(taken < 200_000)
    }
}
