package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** What an index will take in memory is read from the file's boxes. A site can send any boxes it likes. */
class Mp4IndexMemoryTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun box(name: String, body: ByteArray = ByteArray(0), claims: Int = 8 + body.size): ByteArray =
        ByteBuffer.allocate(8 + body.size).putInt(claims).put(name.toByteArray(Charsets.ISO_8859_1)).put(body).array()

    private fun track(samples: Int, extra: ByteArray = ByteArray(0)): ByteArray {
        val sizes = box("stsz", ByteBuffer.allocate(12).putInt(8, samples).array())
        return box("trak", extra + box("mdia", box("minf", box("stbl", sizes))))
    }

    /** Tracks of 16 bytes whose only box says it is 2 GB large. */
    private fun hostileTracks(n: Int): ByteArray {
        val one = box("trak", box("mdia", claims = Int.MAX_VALUE))
        return ByteArrayOutputStream(n * one.size).also { o -> repeat(n) { o.write(one) } }.toByteArray()
    }

    private fun file(vararg boxes: ByteArray): File = tmp.newFile().also { f -> f.outputStream().use { o -> boxes.forEach { o.write(it) } } }

    private fun need(vararg boxes: ByteArray): Mp4IndexMemory.Need? = FileInputStream(file(*boxes)).use { Mp4IndexMemory.need(it.channel) }

    private fun open(f: File, read: () -> Unit) = FileInputStream(f).use { Mp4IndexMemory.whenItFits(it.channel, read) }

    /** Searched to the end of the file, each of these tracks would be looked through all that follow it. */
    @Test(timeout = 60_000) fun aBoxEndsWhereTheBoxAroundItEnds() {
        assertEquals(32_000L, need(box("moov", hostileTracks(4_000) + track(1_000)))?.open)
    }

    @Test(timeout = 60_000) fun anIndexOfEndlessBoxesIsRefusedSoon() {
        val f = file(box("moov", hostileTracks(200_000) + track(1_000)))
        assertThrows(StreamMuxer.NoMemory::class.java) { open(f) { throw AssertionError("opened") } }
    }

    /** Media3 reads the whole index at once, also one that lists no pictures. This one is as large as all the memory there is. */
    @Test fun aLargeIndexWithoutPicturesIsRefusedToo() {
        val f = file(box("moov", claims = 0)) // 0: it goes on to the end of the file
        RandomAccessFile(f, "rw").use { it.setLength(Runtime.getRuntime().maxMemory()) }
        assertThrows(StreamMuxer.NoMemory::class.java) { open(f) { throw AssertionError("opened") } }
    }

    @Test fun anEditListTakesANewListOfTimes() {
        val plain = need(box("moov", track(100_000)))!!
        val edited = need(box("moov", track(100_000, extra = box("edts", box("elst", ByteArray(20))))))!!
        assertEquals(plain.open, edited.open)
        // 36 bytes are the two boxes themselves.
        assertEquals(8 * 100_000L + 36, edited.opening - plain.opening)
    }

    @Test fun theIndexIsFoundInEveryFileMedia3Opens() {
        val moov = box("moov", track(1_000))
        for (first in listOf(box("ftyp", ByteArray(8)), box("uuid", ByteArray(100)), box("free", claims = 4), box("mdat", ByteArray(9)))) {
            assertEquals(String(first, 4, 4), 32_000L, need(first, moov)?.open)
        }
        assertEquals("inside the index too", 32_000L, need(box("moov", box("free", claims = 0x7) + track(1_000)))?.open)
        assertEquals("not an mp4", null, need(ByteArray(188) { 0x47 }))
    }

    /** Two that look at the same free memory would both take it. */
    @Test fun filesWithAnIndexOpenOneAtATime() {
        val f = file(box("moov", track(1_000)))
        val inside = AtomicInteger()
        val most = AtomicInteger()
        val joins = List(4) {
            thread {
                open(f) {
                    val now = inside.incrementAndGet()
                    most.updateAndGet { maxOf(it, now) }
                    Thread.sleep(50)
                    inside.decrementAndGet()
                }
            }
        }
        joins.forEach { it.join() }
        assertEquals(1, most.get())
    }

    /** A stream can take long to open, and needs little memory. */
    @Test(timeout = 60_000) fun aFileWithoutAnIndexDoesNotWait() {
        val plain = file(box("moov", track(1_000)))
        val pieces = file(box("moov", track(0)))
        var opened = false
        open(plain) { thread { open(pieces) { opened = true } }.join() }
        assertTrue(opened)
    }
}
