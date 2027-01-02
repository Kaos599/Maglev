package com.maglev.engine.debrid

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.nio.file.Files

class TorrentStageTest {
    @Test fun freezesBytesAndDeletesAfterUse() {
        val dir = Files.createTempDirectory("torrent-stage").toFile()
        val bytes = "d4:infode".toByteArray()
        var name = ""
        TorrentStage.withCopy(dir, ByteArrayInputStream(bytes)) { file ->
            name = file.path
            assertArrayEquals(bytes, file.readBytes())
            assertTrue(file.name.endsWith(".torrent"))
        }
        assertFalse(java.io.File(name).exists())
        dir.deleteRecursively()
    }

    @Test fun rejectsOversizeAndCleansUp() {
        val dir = Files.createTempDirectory("torrent-stage").toFile()
        try {
            try {
                TorrentStage.withCopy(dir, ByteArrayInputStream(ByteArray(11)), 10) { }
                throw AssertionError("oversize input was accepted")
            } catch (_: IllegalArgumentException) { }
            assertTrue(dir.listFiles()!!.isEmpty())
        } finally { dir.deleteRecursively() }
    }
}
