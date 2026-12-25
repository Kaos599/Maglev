package com.maglev.engine.storage

import android.content.ContextWrapper
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The app's folder in shared storage is a system call to look up, and the list asks about every finished row. */
class StagingRootTest {
    @get:Rule val temporaryFolder = TemporaryFolder()

    private class Phone(val external: File, val internal: File) : ContextWrapper(null) {
        var mounted = true
        var lookups = 0

        override fun getExternalFilesDir(type: String?): File? {
            lookups++
            return external.takeIf { mounted }
        }

        override fun getFilesDir(): File = internal
    }

    // One test, in order: the remembered folder lives as long as the process.
    @Test fun aLongHistoryAsksForTheSharedFolderOnce() {
        val phone = Phone(temporaryFolder.newFolder("shared"), temporaryFolder.newFolder("private"))
        val shared = File(phone.external, "Staging")
        val private = File(phone.internal, "Staging")
        fun staging(folder: File) = StorageManager.isStagingPath(phone, folder.absolutePath)

        // Shared storage is not there yet: the private stand-in counts for now and is never remembered.
        phone.mounted = false
        assertEquals(private, StorageManager.stagingDir(phone))
        assertTrue(staging(private))
        assertFalse(staging(shared))

        phone.mounted = true
        assertTrue(staging(shared))
        assertFalse(staging(private))
        phone.lookups = 0
        repeat(300) { row ->
            assertTrue(staging(File(shared, "$row")))
            assertFalse(staging(File(phone.external, "Staging-$row")))
        }
        assertEquals("system calls for 300 finished rows", 0, phone.lookups)
        assertFalse("reading a path must not create the folder", shared.exists())

        // A writer still asks the system each time, and gets a folder that exists.
        assertEquals(shared, StorageManager.stagingDir(phone))
        assertTrue(shared.isDirectory)
        assertEquals(1, phone.lookups)

        // Once a writer had to use the private folder, its files have to count as staged too.
        phone.mounted = false
        assertTrue(staging(shared))
        assertEquals(private, StorageManager.stagingDir(phone))
        assertTrue(staging(File(private, "new")))
        phone.mounted = true
        assertTrue(staging(shared))
    }
}
