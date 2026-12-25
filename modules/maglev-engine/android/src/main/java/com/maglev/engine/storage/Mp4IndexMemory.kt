package com.maglev.engine.storage

import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

/**
 * Whether the index of a plain MP4 fits in memory, looked up before Media3 opens the file.
 *
 * Media3's `Mp4Extractor` reads the whole index at once and turns it into arrays with an entry for every picture and piece of
 * sound. 12 hours at 60 frames a second and their sound keep 142 MB that way, and Android gives an app 192 to 512 MB for
 * everything. Running out there is not only the join's problem: whatever any other thread of Maglev allocates next fails
 * too, and Android closes the app. The sizes below are what Media3 1.11.1 allocates in `BoxParser.parseStbl` and
 * `Mp4Extractor.calculateAccumulatedSampleSizes`; LongPartTest compares them with what it really keeps.
 *
 * Fragmented MP4, WebM and MPEG-TS are read a piece at a time. Their index is empty or absent, so they always fit.
 */
internal object Mp4IndexMemory {
    /** Bytes of memory: [opening] at most while Media3 reads the index, of which [open] stay until the file is closed. */
    class Need(val opening: Long, val open: Long)

    /** Place (8), size (4), time (8) and flags (4) of a sample. */
    private const val TABLES = 24L

    /** The tables, and for each sample the bytes to read before it (8). */
    private const val PER_SAMPLE = TABLES + 8

    /** The number of a key frame, in the array that stays. */
    private const val PER_KEY = 4L

    /** The same number while it is collected in a growing list of objects, twice when the track has edits. */
    private const val KEY_SCRATCH = 64L

    private val FIRST_BOXES = setOf("ftyp", "styp", "moov", "mdat", "free", "skip", "wide", "pnot")

    private class Box(val name: String, val start: Long, val body: Long, val end: Long)

    /**
     * False when opening [file] would leave the rest of Maglev too little memory: a quarter of the heap stays free, or as
     * much as the index itself when that is less, so a short video is never refused. The position in [file] doesn't move.
     */
    fun fits(file: FileChannel): Boolean {
        val need = need(file) ?: return true
        val wanted = need.opening + minOf(need.opening, Runtime.getRuntime().maxMemory() / 4)
        if (wanted <= free()) return true
        // What nobody uses any more still counts as taken until it is collected.
        Runtime.getRuntime().gc()
        return wanted <= free()
    }

    private fun free(): Long = Runtime.getRuntime().let { it.maxMemory() - (it.totalMemory() - it.freeMemory()) }

    /** Null when [file] is not an MP4 or can't be read: opening it says what is wrong. */
    fun need(file: FileChannel): Need? = try {
        val top = boxes(file, 0, file.size())
        val moov = if (top.firstOrNull()?.name in FIRST_BOXES) top.firstOrNull { it.name == "moov" } else null
        moov?.let { needOf(file, it) }
    } catch (_: IOException) {
        null
    }

    private fun needOf(file: FileChannel, moov: Box): Need {
        var open = 0L
        var scratch = 0L
        for (trak in inside(file, moov).filter { it.name == "trak" }) {
            val table = listOf("mdia", "minf", "stbl").fold<String, Box?>(trak) { box, name -> box?.let { child(file, it, name) } } ?: continue
            var samples = 0L
            var keys = 0L
            for (box in inside(file, table)) {
                // Both forms of the size table have the count behind the version and one more field.
                if (box.name == "stsz" || box.name == "stz2") samples = maxOf(samples, number(file, box.body + 8))
                if (box.name == "stss") keys = maxOf(keys, number(file, box.body + 4))
            }
            keys = minOf(keys, samples)
            open += samples * PER_SAMPLE + keys * PER_KEY
            // Edits are applied to a copy of the track's tables.
            val copy = if (child(file, trak, "edts") != null) samples * TABLES else 0L
            scratch = maxOf(scratch, copy + keys * KEY_SCRATCH)
        }
        // The boxes themselves stay in memory until every table is made from them.
        return Need(moov.end - moov.start + open + scratch, open)
    }

    private fun inside(file: FileChannel, box: Box): Sequence<Box> = boxes(file, box.body, box.end)

    private fun child(file: FileChannel, box: Box, name: String): Box? = inside(file, box).firstOrNull { it.name == name }

    /** The boxes between [from] and [to]. Only their headers are read. */
    private fun boxes(file: FileChannel, from: Long, to: Long): Sequence<Box> = sequence {
        var at = from
        while (to - at >= 8) {
            val head = bytes(file, at, 8) ?: break
            val short = head.getInt(0).toLong() and 0xFFFFFFFFL
            // 1 means the size follows in 64 bits, 0 that the box goes on to the end.
            val long = if (short == 1L) bytes(file, at + 8, 8) ?: break else null
            val header = if (long == null) 8 else 16
            val size = long?.getLong(0) ?: if (short == 0L) to - at else short
            if (size < header || size > Long.MAX_VALUE - at) break
            yield(Box(String(head.array(), 4, 4, Charsets.ISO_8859_1), at, at + header, at + size))
            at += size
        }
    }

    private fun number(file: FileChannel, at: Long): Long = (bytes(file, at, 4)?.getInt(0) ?: 0).toLong() and 0xFFFFFFFFL

    private fun bytes(file: FileChannel, at: Long, n: Int): ByteBuffer? {
        val b = ByteBuffer.allocate(n)
        while (b.hasRemaining()) if (file.read(b, at + b.position()) < 0) return null
        return b
    }
}
