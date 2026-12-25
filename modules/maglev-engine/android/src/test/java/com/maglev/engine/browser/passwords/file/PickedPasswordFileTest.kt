package com.maglev.engine.browser.passwords.file

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** Every site, name and password here is made up. */
class PickedPasswordFileTest {
    private val csv = "url,username,password\nhttps://shop.example,anna,blue-kettle-41\n".toByteArray()
    private val logins = listOf(ExportLogin("https://shop.example", "anna", "blue-kettle-41"))

    private fun problem(file: PasswordFile) = (file as PasswordFile.Refused).problem

    @Test fun aPickedFileIsReadWhole() {
        val file = PickedPasswordFile.readFrom("passwords.csv", csv.size.toLong()) { ByteArrayInputStream(csv) }
        assertEquals("blue-kettle-41", (file as PasswordFile.Read).logins.single().password)
        // No name and no size: some file apps don't say.
        assertTrue(PickedPasswordFile.readFrom(null, null) { ByteArrayInputStream(csv) } is PasswordFile.Read)
    }

    @Test fun aHugeFileIsNotOpened() {
        var opened = false
        val file = PickedPasswordFile.readFrom("film.mkv", 4_000_000_000L) { opened = true; ByteArrayInputStream(csv) }
        assertEquals(FileProblem.TOO_BIG, problem(file))
        assertFalse(opened)
    }

    @Test fun aFileThatHidesItsSizeStopsAtTheLimit() {
        var taken = 0L
        val endless = object : InputStream() {
            override fun read(): Int = 'a'.code
            override fun read(b: ByteArray, off: Int, len: Int): Int = len.also { taken += it }
        }
        assertEquals(FileProblem.TOO_BIG, problem(PickedPasswordFile.readFrom(null, 0) { endless }))
        assertTrue(taken < 2L * PasswordFileReader.MAX_BYTES)
    }

    @Test fun aFileThatDoesNotOpenSaysSo() {
        assertEquals(FileProblem.UNREADABLE, problem(PickedPasswordFile.readFrom(null, null) { null }))
        for (error in listOf(IOException("passwords.csv"), SecurityException("no"), IllegalStateException("odd"))) {
            assertEquals(FileProblem.UNREADABLE, problem(PickedPasswordFile.readFrom(null, null) { throw error }))
        }
    }

    @Test fun anExportIsWrittenAndClosed() {
        var closed = false
        val out = object : ByteArrayOutputStream() {
            override fun close() { closed = true }
        }
        val done = PickedPasswordFile.exportTo(logins, { out }, { "passwords.csv" }) { throw AssertionError("removed") }
        assertEquals("passwords.csv", (done as FileExport.Done).name)
        assertTrue(closed)
        val want = ByteArrayOutputStream().also { PasswordFileWriter.write(logins, it) }.toByteArray()
        assertArrayEquals(want, out.toByteArray())
    }

    @Test fun aFailedExportIsRemovedAndSaysWhenItCouldNotBe() {
        fun full(): OutputStream = object : OutputStream() {
            override fun write(b: Int) { throw IOException("full") }
        }
        for ((removed, leftBehind) in listOf(FileDelete.DELETED to false, FileDelete.NOT_ALLOWED to true, FileDelete.FAILED to true)) {
            val failed = PickedPasswordFile.exportTo(logins, { full() }, { "" }) { removed } as FileExport.Failed
            assertEquals(removed.name, leftBehind, failed.leftBehind)
        }
    }

    @Test fun aDiskThatFillsOnClosingIsAFailureToo() {
        val out = object : ByteArrayOutputStream() {
            override fun close() { throw IOException("full") }
        }
        assertTrue(PickedPasswordFile.exportTo(logins, { out }, { "" }) { FileDelete.DELETED } is FileExport.Failed)
    }

    /** The file app can make the file and then refuse to open it: the empty one goes too. */
    @Test fun aFileThatWasMadeAndNeverOpenedIsRemoved() {
        var removed = 0
        val remove = { removed++; FileDelete.DELETED }
        assertTrue(PickedPasswordFile.exportTo(logins, { null }, { "" }, remove) is FileExport.Failed)
        assertTrue(PickedPasswordFile.exportTo(logins, { throw IOException("gone") }, { "" }, remove) is FileExport.Failed)
        assertEquals(2, removed)
    }

    @Test fun deletingTellsWhatHappened() {
        fun delete(allowed: Boolean?, delete: () -> Boolean) = PickedPasswordFile.deleteWith({ allowed }, delete)
        assertEquals(FileDelete.DELETED, delete(true) { true })
        assertEquals(FileDelete.DELETED, delete(null) { true })
        assertEquals(FileDelete.FAILED, delete(true) { false })
        assertEquals(FileDelete.NOT_ALLOWED, delete(false) { throw AssertionError("tried") })
        assertEquals(FileDelete.NOT_ALLOWED, delete(null) { throw SecurityException("no") })
        assertEquals(FileDelete.NOT_ALLOWED, delete(null) { throw UnsupportedOperationException("no") })
        assertEquals(FileDelete.FAILED, delete(true) { throw FileNotFoundException("gone") })
        assertEquals(FileDelete.FAILED, delete(true) { throw IllegalStateException("odd") })
    }
}
