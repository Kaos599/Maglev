package com.maglev.engine.storage

import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.nio.file.Files
import java.nio.file.StandardOpenOption.CREATE_NEW
import java.nio.file.StandardOpenOption.WRITE
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class SafImportStagingTest {
    @get:Rule val folder = TemporaryFolder()

    private fun exclusive(dest: File): OutputStream =
        Files.newOutputStream(dest.toPath(), CREATE_NEW, WRITE)

    @Test fun destinationCreatedDuringCopyIsPreserved() {
        val dest = folder.root.resolve("movie")
        val existing = byteArrayOf(9, 8, 7)
        val copied = copySafImportToStaging(dest, 3, ::exclusive) {
            dest.writeBytes(existing)
            byteArrayOf(1, 2, 3).inputStream()
        }
        assertFalse(copied)
        assertArrayEquals(existing, dest.readBytes())
        assertEquals(setOf(dest), folder.root.listFiles()!!.toSet())
    }

    @Test fun importsUsingOnlyExclusiveCreation() {
        val dest = folder.root.resolve("movie")
        val other = folder.root.resolve("movie.maglev-read").also { it.writeText("other") }
        val imported = byteArrayOf(1, 2, 3)
        assertTrue(copySafImportToStaging(dest, 3, ::exclusive) { imported.inputStream() })
        assertArrayEquals(imported, dest.readBytes())
        assertEquals("other", other.readText())
        assertEquals(setOf(dest, other), folder.root.listFiles()!!.toSet())
    }

    @Test fun overlappingImportsKeepTheFirstCreatedFile() {
        val dest = folder.root.resolve("movie")
        val first = byteArrayOf(9, 8)
        val copied = copySafImportToStaging(dest, 2, ::exclusive) {
            assertTrue(copySafImportToStaging(dest, 2, ::exclusive) { first.inputStream() })
            byteArrayOf(1, 2).inputStream()
        }
        assertFalse(copied)
        assertArrayEquals(first, dest.readBytes())
        assertEquals(setOf(dest), folder.root.listFiles()!!.toSet())
    }

    @Test fun unavailableInputLeavesNoFile() {
        val dest = folder.root.resolve("movie")
        assertFalse(copySafImportToStaging(dest, 4, ::exclusive) { throw IOException("read failed") })
        assertFalse(copySafImportToStaging(dest, 4, ::exclusive) { null })
        assertTrue(folder.root.listFiles()!!.isEmpty())
    }

    @Test fun existingSymlinkIsNeverFollowedOrReplaced() {
        val target = folder.root.resolve("target").also { it.writeText("keep") }
        val dest = folder.root.resolve("movie")
        Files.createSymbolicLink(dest.toPath(), target.toPath())
        assertFalse(copySafImportToStaging(dest, 3, ::exclusive) { byteArrayOf(1, 2, 3).inputStream() })
        assertTrue(Files.isSymbolicLink(dest.toPath()))
        assertEquals("keep", target.readText())
    }

    @Test fun deniedCreationLeavesExistingEntriesAlone() {
        val dest = folder.root.resolve("movie").also { it.writeText("keep") }
        assertFalse(copySafImportToStaging(dest, 1, { throw IOException("permission denied") }) {
            byteArrayOf(1).inputStream()
        })
        assertEquals("keep", dest.readText())
    }

    @Test fun shortCopyLeavesPartialForRecheckAndRetryCannotOverwriteIt() {
        val dest = folder.root.resolve("movie")
        assertThrows(IOException::class.java) {
            copySafImportToStaging(dest, 4, ::exclusive) { byteArrayOf(1, 2).inputStream() }
        }
        assertArrayEquals(byteArrayOf(1, 2), dest.readBytes())
        assertFalse(copySafImportToStaging(dest, 4, ::exclusive) { byteArrayOf(1, 2, 3, 4).inputStream() })
        assertArrayEquals(byteArrayOf(1, 2), dest.readBytes())
    }

    @Test fun writeFailureNeverDeletesAReplacement() {
        val dest = folder.root.resolve("movie")
        val replacement = byteArrayOf(9, 9)
        assertThrows(IOException::class.java) {
            copySafImportToStaging(dest, 3, { file ->
                val stream = exclusive(file)
                object : OutputStream() {
                    override fun write(value: Int) {
                        stream.write(value)
                        stream.close()
                        Files.delete(file.toPath())
                        file.writeBytes(replacement)
                        throw IOException("disk full")
                    }
                    override fun write(bytes: ByteArray, offset: Int, length: Int) = write(bytes[offset].toInt())
                }
            }) { ByteArrayInputStream(byteArrayOf(1, 2, 3)) }
        }
        assertArrayEquals(replacement, dest.readBytes())
    }

    @Test fun oversizedInputNeverWritesBeyondExpectedLength() {
        val dest = folder.root.resolve("movie")
        assertThrows(IOException::class.java) {
            copySafImportToStaging(dest, 2, ::exclusive) { byteArrayOf(1, 2, 3).inputStream() }
        }
        assertArrayEquals(byteArrayOf(1, 2), dest.readBytes())
    }
}
