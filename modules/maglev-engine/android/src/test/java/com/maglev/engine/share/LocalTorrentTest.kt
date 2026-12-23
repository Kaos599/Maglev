package com.maglev.engine.share

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LocalTorrentTest {
    @Test fun missingDirectoryAndRelativePathsStayOutOfTheParser() {
        assertNull(readableTorrentPath(null))
        assertNull(readableTorrentPath("sample.torrent"))
        assertNull(readableTorrentPath(File(".").absolutePath))
        assertNull(readableTorrentPath(File.createTempFile("missing", ".torrent").apply { delete() }.path))
    }

    @Test fun readableFilesStillGoToTheParserEvenWhenMalformed() {
        val file = File.createTempFile("test path", ".torrent")
        try {
            file.writeText("invalid")
            assertEquals(file.absolutePath, readableTorrentPath(file.absolutePath))
        } finally {
            file.delete()
        }
    }
}
