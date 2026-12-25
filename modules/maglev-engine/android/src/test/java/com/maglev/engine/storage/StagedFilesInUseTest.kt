package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Two torrents of one release can use the same files in Maglev's own folder. Freeing one's first copy must leave the other's. */
class StagedFilesInUseTest {
    private val root = Files.createTempDirectory("staging").toFile()
    private val folder = File(root, "Show").also { it.mkdirs() }
    private val names = listOf("a.mkv", "b.mkv")

    init {
        for (name in names) File(folder, name).writeBytes(ByteArray(10))
    }

    private fun path(name: String) = File(folder, name).path

    @Test fun whatAnotherTorrentUsesStays() {
        val compared = mutableListOf<String>()
        val freed = StorageManager.freeUnused(root, folder, names, { files -> files.filterTo(HashSet()) { it == path("a.mkv") } }) { rel, _ ->
            compared += rel
            true
        }
        assertEquals(10L, freed)
        assertTrue(File(folder, "a.mkv").exists())
        assertFalse(File(folder, "b.mkv").exists())
        assertEquals("a file that stays is not read", listOf("b.mkv"), compared)
    }

    @Test fun aTorrentAddedDuringTheComparisonKeepsItsFile() {
        var added = false
        val freed = StorageManager.freeUnused(root, folder, names, { files -> if (added) files.toSet() else emptySet() }) { rel, _ ->
            added = rel == "b.mkv"
            true
        }
        assertEquals(10L, freed)
        assertTrue(File(folder, "b.mkv").exists())
    }

    @Test fun nothingIsFreedWhenTheEngineCannotSay() {
        assertEquals(0L, StorageManager.freeUnused(root, folder, names, { it.toSet() }) { _, _ -> true })
        assertTrue(names.all { File(folder, it).exists() })
    }

    @Test fun aCopyThatDoesNotMatchStaysAsBefore() {
        assertEquals(0L, StorageManager.freeUnused(root, folder, names, { emptySet() }) { _, _ -> false })
        assertTrue(names.all { File(folder, it).exists() })
    }
}
