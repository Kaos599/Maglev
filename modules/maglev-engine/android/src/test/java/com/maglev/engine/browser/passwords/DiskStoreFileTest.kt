package com.maglev.engine.browser.passwords

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class DiskStoreFileTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun aWriteReplacesTheWholeFileAndLeavesNoOther() {
        val dir = File(folder.root, "passwords")
        val file = DiskStoreFile(dir)
        assertNull(file.read())
        file.write(byteArrayOf(1, 2, 3))
        file.write(byteArrayOf(4))
        assertArrayEquals(byteArrayOf(4), file.read())
        assertEquals(listOf("store"), dir.list()!!.toList())
        file.delete()
        file.delete()
        assertNull(file.read())
    }

    @Test fun halfAFileFromACrashIsNeverRead() {
        val dir = File(folder.root, "passwords").apply { mkdirs() }
        File(dir, "store.tmp").writeBytes(byteArrayOf(9))
        val file = DiskStoreFile(dir)
        assertNull(file.read())
        file.write(byteArrayOf(1))
        assertArrayEquals(byteArrayOf(1), file.read())
    }
}
