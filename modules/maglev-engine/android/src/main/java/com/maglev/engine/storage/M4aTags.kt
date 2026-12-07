package com.maglev.engine.storage

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets

/**
 * Writes iTunes metadata atoms (`udta/meta/ilst`) into an M4A/MP4 file's `moov` box without decoding or re-encoding
 * the audio. Supports both Media3-muxed files (`moov` at EOF) and faststart M4A files (`moov` before `mdat`) by shifting
 * `stco`/`co64` chunk offsets when needed. Pure JVM so unit tests can verify atom layout and playback offsets.
 */
internal object M4aTags {
    private const val DATA_TYPE_BINARY = 0
    private const val DATA_TYPE_UTF8 = 1
    private const val DATA_TYPE_JPEG = 13
    private const val DATA_TYPE_PNG = 14
    private const val MAX_COVER_BYTES = 120 * 1024
    private const val COPY_CHUNK = 64 * 1024

    class Spec(
        val title: String,
        val artist: String,
        val album: String = "",
        val trackNumber: Int = 0,
        val totalTracks: Int = 0,
        val cover: ByteArray = ByteArray(0),
    ) {
        val isEmpty: Boolean
            get() = title.isBlank() &&
                artist.isBlank() &&
                album.isBlank() &&
                trackNumber <= 0 &&
                coverDataType(cover) == null
    }

    /** Adds or replaces iTunes tags inside [file] using a temporary sibling file. */
    fun write(file: File, spec: Spec, durable: Boolean = false) {
        if (spec.isEmpty) return
        val parent = file.parentFile ?: throw IllegalStateException("M4A file has no parent folder")
        val tmp = File(parent, file.name + ".tag.tmp")
        tmp.delete()
        try {
            write(file, tmp, spec)
            if (durable) {
                FileOutputStream(tmp, true).use { it.fd.sync() }
            }
            if (!tmp.renameTo(file)) {
                if (file.exists() && !file.delete()) {
                    throw IllegalStateException("Could not replace M4A file with tagged copy")
                }
                if (!tmp.renameTo(file)) {
                    throw IllegalStateException("Could not move tagged M4A file into place")
                }
            }
        } finally {
            tmp.delete()
        }
    }

    /** Copies [source] to [dest], rewriting [source]'s `moov` box with the metadata from [spec]. */
    fun write(source: File, dest: File, spec: Spec) {
        RandomAccessFile(source, "r").use { raf ->
            val fileLen = raf.length()
            val moov = findBox(raf, 0L, fileLen, "moov")
                ?: throw IllegalStateException("M4A file has no moov box")
            val oldMoovPayloadStart = moov.offset + moov.headerSize
            val oldMoovEnd = moov.offset + moov.size

            val oldChildren = readChildren(raf, oldMoovPayloadStart, oldMoovEnd)
            val keptChildren = mutableListOf<ByteArray>()
            val udtaChildren = mutableListOf<ByteArray>()
            for (child in oldChildren) {
                if (child.type == "udta") {
                    for (uChild in readChildren(raf, child.offset + child.headerSize, child.offset + child.size)) {
                        if (uChild.type != "meta") {
                            udtaChildren += readExact(raf, uChild.offset, uChild.size.toInt())
                        }
                    }
                } else {
                    keptChildren += readExact(raf, child.offset, child.size.toInt())
                }
            }

            if (!spec.isEmpty) {
                udtaChildren += buildMetaBox(spec)
            }
            if (udtaChildren.isNotEmpty()) {
                keptChildren += wrapBox("udta", concat(udtaChildren))
            }

            // Compute size delta first: if `moov` came before `mdat`, every chunk offset pointing >= oldMoovEnd shifts.
            val payloadSize = keptChildren.sumOf { it.size.toLong() }
            val newMoovSize = 8L + payloadSize
            val delta = newMoovSize - moov.size
            val patchedChildren = if (delta != 0L && oldMoovEnd < fileLen) {
                keptChildren.map { boxBytes -> shiftBoxOffsets(boxBytes, oldMoovEnd, delta) }
            } else {
                keptChildren
            }
            val newMoov = wrapBox("moov", concat(patchedChildren))

            FileOutputStream(dest).use { out ->
                copyRange(raf, 0L, moov.offset, out)
                out.write(newMoov)
                if (oldMoovEnd < fileLen) {
                    copyRange(raf, oldMoovEnd, fileLen - oldMoovEnd, out)
                }
            }
        }
    }

    internal fun buildMetaBox(spec: Spec): ByteArray {
        val items = ArrayList<ByteArray>(5)
        if (spec.title.isNotEmpty()) items += textItem(byteArrayOf(0xA9.toByte(), 'n'.code.toByte(), 'a'.code.toByte(), 'm'.code.toByte()), spec.title)
        if (spec.artist.isNotEmpty()) items += textItem(byteArrayOf(0xA9.toByte(), 'A'.code.toByte(), 'R'.code.toByte(), 'T'.code.toByte()), spec.artist)
        if (spec.album.isNotEmpty()) items += textItem(byteArrayOf(0xA9.toByte(), 'a'.code.toByte(), 'l'.code.toByte(), 'b'.code.toByte()), spec.album)
        if (spec.trackNumber > 0) items += trackItem(spec.trackNumber, spec.totalTracks)
        coverDataType(spec.cover)?.let { dataType ->
            items += dataItem("covr".toByteArray(StandardCharsets.US_ASCII), dataType, spec.cover)
        }

        val ilst = wrapBox("ilst", concat(items))
        val hdlr = buildHdlrBox()
        val metaPayload = ByteBuffer.allocate(4 + hdlr.size + ilst.size).order(ByteOrder.BIG_ENDIAN).apply {
            putInt(0) // FullBox version + flags
            put(hdlr)
            put(ilst)
        }.array()
        return wrapBox("meta", metaPayload)
    }

    internal fun coverDataType(cover: ByteArray): Int? {
        if (cover.isEmpty() || cover.size > MAX_COVER_BYTES) return null
        if (cover.size >= 3 &&
            cover[0] == 0xFF.toByte() &&
            cover[1] == 0xD8.toByte() &&
            cover[2] == 0xFF.toByte()
        ) {
            return DATA_TYPE_JPEG
        }
        if (cover.size >= 8 &&
            cover[0] == 0x89.toByte() &&
            cover[1] == 'P'.code.toByte() &&
            cover[2] == 'N'.code.toByte() &&
            cover[3] == 'G'.code.toByte() &&
            cover[4] == 0x0D.toByte() &&
            cover[5] == 0x0A.toByte() &&
            cover[6] == 0x1A.toByte() &&
            cover[7] == 0x0A.toByte()
        ) {
            return DATA_TYPE_PNG
        }
        return null
    }

    private fun buildHdlrBox(): ByteArray {
        val payload = ByteBuffer.allocate(25).order(ByteOrder.BIG_ENDIAN).apply {
            putInt(0) // version + flags
            putInt(0) // component_type / pre_defined
            put("mdir".toByteArray(StandardCharsets.US_ASCII))
            put("appl".toByteArray(StandardCharsets.US_ASCII))
            putInt(0) // reserved[1]
            putInt(0) // reserved[2]
            put(0) // empty name null terminator
        }.array()
        return wrapBox("hdlr", payload)
    }

    private fun textItem(fourcc: ByteArray, value: String): ByteArray =
        dataItem(fourcc, DATA_TYPE_UTF8, value.toByteArray(StandardCharsets.UTF_8))

    private fun trackItem(trackNumber: Int, totalTracks: Int): ByteArray {
        val track = trackNumber.coerceIn(1, 65_535)
        val total = if (totalTracks > 0) totalTracks.coerceIn(0, 65_535) else 0
        val payload = ByteBuffer.allocate(8).order(ByteOrder.BIG_ENDIAN).apply {
            putShort(0)
            putShort(track.toShort())
            putShort(total.toShort())
            putShort(0)
        }.array()
        return dataItem("trkn".toByteArray(StandardCharsets.US_ASCII), DATA_TYPE_BINARY, payload)
    }

    private fun dataItem(fourcc: ByteArray, dataType: Int, value: ByteArray): ByteArray {
        val dataPayload = ByteBuffer.allocate(8 + value.size).order(ByteOrder.BIG_ENDIAN).apply {
            putInt(dataType)
            putInt(0) // locale
            put(value)
        }.array()
        val dataBox = wrapBox("data", dataPayload)
        return wrapBox(fourcc, dataBox)
    }

    private fun wrapBox(type: String, payload: ByteArray): ByteArray =
        wrapBox(type.toByteArray(StandardCharsets.US_ASCII), payload)

    private fun wrapBox(fourcc: ByteArray, payload: ByteArray): ByteArray {
        require(fourcc.size == 4) { "Invalid box fourcc length" }
        val total = 8L + payload.size
        require(total <= 0xFFFF_FFFFL) { "MP4 box exceeds 4 GiB" }
        return ByteBuffer.allocate(total.toInt()).order(ByteOrder.BIG_ENDIAN).apply {
            putInt(total.toInt())
            put(fourcc)
            put(payload)
        }.array()
    }

    private fun concat(chunks: List<ByteArray>): ByteArray {
        val out = ByteArrayOutputStream(chunks.sumOf { it.size })
        for (c in chunks) out.write(c)
        return out.toByteArray()
    }

    private data class Box(val offset: Long, val size: Long, val headerSize: Int, val type: String)

    private fun findBox(raf: RandomAccessFile, start: Long, end: Long, targetType: String): Box? {
        var pos = start
        while (pos + 8 <= end) {
            val box = readBoxHeader(raf, pos, end) ?: break
            if (box.type == targetType) return box
            pos += box.size
        }
        return null
    }

    private fun readChildren(raf: RandomAccessFile, start: Long, end: Long): List<Box> {
        val out = ArrayList<Box>()
        var pos = start
        while (pos + 8 <= end) {
            val box = readBoxHeader(raf, pos, end) ?: break
            out += box
            pos += box.size
        }
        return out
    }

    private fun readBoxHeader(raf: RandomAccessFile, offset: Long, end: Long): Box? {
        if (offset + 8 > end) return null
        raf.seek(offset)
        val rawSize = raf.readInt().toLong() and 0xFFFF_FFFFL
        val typeBytes = ByteArray(4)
        raf.readFully(typeBytes)
        val type = String(typeBytes, StandardCharsets.US_ASCII)
        var headerSize = 8
        val size = when (rawSize) {
            0L -> end - offset
            1L -> {
                if (offset + 16 > end) return null
                headerSize = 16
                raf.readLong()
            }
            else -> rawSize
        }
        if (size < headerSize || offset + size > end) return null
        return Box(offset, size, headerSize, type)
    }

    private fun readExact(raf: RandomAccessFile, offset: Long, len: Int): ByteArray {
        val buf = ByteArray(len)
        raf.seek(offset)
        raf.readFully(buf)
        return buf
    }

    private fun copyRange(raf: RandomAccessFile, offset: Long, length: Long, out: FileOutputStream) {
        if (length <= 0) return
        raf.seek(offset)
        val buf = ByteArray(COPY_CHUNK)
        var left = length
        while (left > 0) {
            val n = raf.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
            if (n < 0) throw IllegalStateException("Unexpected end of M4A file while copying")
            out.write(buf, 0, n)
            left -= n
        }
    }

    private val CONTAINERS = setOf("moov", "trak", "mdia", "minf", "stbl")

    private fun shiftBoxOffsets(box: ByteArray, threshold: Long, delta: Long): ByteArray {
        val copy = box.copyOf()
        shiftInPlace(copy, 0, copy.size, threshold, delta)
        return copy
    }

    private fun shiftInPlace(buf: ByteArray, start: Int, end: Int, threshold: Long, delta: Long) {
        if (start + 8 > end) return
        val bb = ByteBuffer.wrap(buf).order(ByteOrder.BIG_ENDIAN)
        var pos = start
        while (pos + 8 <= end) {
            val rawSize = bb.getInt(pos).toLong() and 0xFFFF_FFFFL
            val headerSize = if (rawSize == 1L) 16 else 8
            val sizeLong = when (rawSize) {
                0L -> (end - pos).toLong()
                1L -> if (pos + 16 <= end) bb.getLong(pos + 8) else break
                else -> rawSize
            }
            if (sizeLong < headerSize || pos + sizeLong > end) break
            val boxEnd = (pos + sizeLong).toInt()
            val type = String(buf, pos + 4, 4, StandardCharsets.US_ASCII)
            when (type) {
                "stco" -> {
                    if (pos + headerSize + 8 <= boxEnd) {
                        val count = bb.getInt(pos + headerSize + 4)
                        val tableStart = pos + headerSize + 8
                        for (i in 0 until count) {
                            val entryAt = tableStart + i * 4
                            if (entryAt + 4 > boxEnd) break
                            val cur = bb.getInt(entryAt).toLong() and 0xFFFF_FFFFL
                            if (cur >= threshold) {
                                val next = cur + delta
                                require(next in 0L..0xFFFF_FFFFL) { "stco offset out of range after tagging" }
                                bb.putInt(entryAt, next.toInt())
                            }
                        }
                    }
                }
                "co64" -> {
                    if (pos + headerSize + 8 <= boxEnd) {
                        val count = bb.getInt(pos + headerSize + 4)
                        val tableStart = pos + headerSize + 8
                        for (i in 0 until count) {
                            val entryAt = tableStart + i * 8
                            if (entryAt + 8 > boxEnd) break
                            val cur = bb.getLong(entryAt)
                            if (cur >= threshold) {
                                val next = cur + delta
                                require(next >= 0L) { "co64 offset negative after tagging" }
                                bb.putLong(entryAt, next)
                            }
                        }
                    }
                }
                in CONTAINERS -> shiftInPlace(buf, pos + headerSize, boxEnd, threshold, delta)
            }
            pos = boxEnd
        }
    }
}
