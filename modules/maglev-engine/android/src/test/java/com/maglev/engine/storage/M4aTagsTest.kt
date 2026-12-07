package com.maglev.engine.storage

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets

/** Pure JVM checks for iTunes `udta/meta/ilst` M4A tagging and chunk-offset shifting. */
class M4aTagsTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun box(type: ByteArray, payload: ByteArray): ByteArray =
        ByteBuffer.allocate(8 + payload.size).order(ByteOrder.BIG_ENDIAN).apply {
            putInt(8 + payload.size)
            put(type)
            put(payload)
        }.array()

    private fun box(type: String, payload: ByteArray): ByteArray =
        box(type.toByteArray(StandardCharsets.US_ASCII), payload)

    private fun makeStco(offset: Int): ByteArray =
        box(
            "stco",
            ByteBuffer.allocate(12).order(ByteOrder.BIG_ENDIAN).apply {
                putInt(0) // version + flags
                putInt(1) // count
                putInt(offset)
            }.array(),
        )

    private fun makeFakeMp4(moovFirst: Boolean): Pair<File, Int> {
        val ftyp = box("ftyp", ByteArray(8))
        val mdatPayload = byteArrayOf(0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88.toByte())
        val mdat = box("mdat", mdatPayload)
        // Build moov containing mvhd + trak(mdia(minf(stbl(stco))))
        val mvhd = box("mvhd", ByteArray(16))
        val dummyStco = makeStco(0)
        val dummyTrak = box("trak", box("mdia", box("minf", box("stbl", dummyStco))))
        val moovSize = 8 + mvhd.size + dummyTrak.size
        val mdatDataOffset = if (moovFirst) ftyp.size + moovSize + 8 else ftyp.size + 8
        val realTrak = box("trak", box("mdia", box("minf", box("stbl", makeStco(mdatDataOffset)))))
        val moov = box("moov", mvhd + realTrak)
        val out = ByteArrayOutputStream().apply {
            write(ftyp)
            if (moovFirst) {
                write(moov)
                write(mdat)
            } else {
                write(mdat)
                write(moov)
            }
        }.toByteArray()
        val f = tmp.newFile(if (moovFirst) "faststart.m4a" else "eof.m4a")
        f.writeBytes(out)
        return f to mdatDataOffset
    }

    private fun findAllStcoOffsets(bytes: ByteArray): List<Int> {
        val out = ArrayList<Int>()
        var i = 0
        while (i + 20 <= bytes.size) {
            if (bytes[i + 4] == 's'.code.toByte() &&
                bytes[i + 5] == 't'.code.toByte() &&
                bytes[i + 6] == 'c'.code.toByte() &&
                bytes[i + 7] == 'o'.code.toByte()
            ) {
                val bb = ByteBuffer.wrap(bytes, i + 12, 8).order(ByteOrder.BIG_ENDIAN)
                val count = bb.getInt()
                if (count >= 1) out += bb.getInt()
                break
            }
            i++
        }
        return out
    }

    private fun parseIlstItems(bytes: ByteArray): Map<String, ByteArray> {
        val ilstPos = indexOf(bytes, "ilst".toByteArray(StandardCharsets.US_ASCII))
        assertTrue("missing ilst", ilstPos >= 4)
        val ilstSize = ByteBuffer.wrap(bytes, ilstPos - 4, 4).order(ByteOrder.BIG_ENDIAN).getInt()
        val start = ilstPos + 4
        val end = ilstPos - 4 + ilstSize
        val result = LinkedHashMap<String, ByteArray>()
        var pos = start
        while (pos + 8 <= end) {
            val itemSize = ByteBuffer.wrap(bytes, pos, 4).order(ByteOrder.BIG_ENDIAN).getInt()
            val name = String(bytes, pos + 4, 4, StandardCharsets.ISO_8859_1)
            val dataLen = ByteBuffer.wrap(bytes, pos + 8, 4).order(ByteOrder.BIG_ENDIAN).getInt()
            assertEquals("data", String(bytes, pos + 12, 4, StandardCharsets.US_ASCII))
            // Keep the full `data` payload (type[4] + locale[4] + value)
            result[name] = bytes.copyOfRange(pos + 16, pos + 8 + dataLen)
            pos += itemSize
        }
        return result
    }

    private fun indexOf(haystack: ByteArray, needle: ByteArray): Int {
        outer@ for (i in 0..haystack.size - needle.size) {
            for (j in needle.indices) if (haystack[i + j] != needle[j]) continue@outer
            return i
        }
        return -1
    }

    @Test fun writesAllTagsIntoMoovAtEofWithoutTouchingMdatOffset() {
        val (src, oldOffset) = makeFakeMp4(moovFirst = false)
        val cover = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1, 2, 3)
        M4aTags.write(src, M4aTags.Spec("Track One", "Artist Name", "Album Title", 3, 12, cover))
        val out = src.readBytes()
        val items = parseIlstItems(out)
        assertEquals(setOf("\u00A9nam", "\u00A9ART", "\u00A9alb", "trkn", "covr"), items.keys)

        fun utf8(raw: ByteArray): String {
            assertEquals(1, ByteBuffer.wrap(raw, 0, 4).order(ByteOrder.BIG_ENDIAN).getInt())
            return String(raw, 8, raw.size - 8, StandardCharsets.UTF_8)
        }
        assertEquals("Track One", utf8(items["\u00A9nam"]!!))
        assertEquals("Artist Name", utf8(items["\u00A9ART"]!!))
        assertEquals("Album Title", utf8(items["\u00A9alb"]!!))

        val trkn = ByteBuffer.wrap(items["trkn"]!!).order(ByteOrder.BIG_ENDIAN)
        assertEquals(0, trkn.getInt()) // binary type
        assertEquals(0, trkn.getInt()) // locale
        assertEquals(0.toShort(), trkn.getShort())
        assertEquals(3.toShort(), trkn.getShort())
        assertEquals(12.toShort(), trkn.getShort())

        val covr = items["covr"]!!
        assertEquals(13, ByteBuffer.wrap(covr, 0, 4).order(ByteOrder.BIG_ENDIAN).getInt())
        assertArrayEquals(cover, covr.copyOfRange(8, covr.size))
        assertEquals(listOf(oldOffset), findAllStcoOffsets(out))
    }

    @Test fun shiftsStcoOffsetsWhenFaststartMoovPrecedesMdat() {
        val (src, oldOffset) = makeFakeMp4(moovFirst = true)
        val oldLen = src.length()
        M4aTags.write(src, M4aTags.Spec("Song", "Band", "LP", 1, 8))
        val delta = (src.length() - oldLen).toInt()
        assertTrue(delta > 0)
        val newOffsets = findAllStcoOffsets(src.readBytes())
        assertEquals(listOf(oldOffset + delta), newOffsets)
        assertFalse(M4aTags.Spec("", "").let { !it.isEmpty })
    }
}
