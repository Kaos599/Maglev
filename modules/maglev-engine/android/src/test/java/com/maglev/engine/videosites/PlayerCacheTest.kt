package com.maglev.engine.videosites

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PlayerCacheTest {
    @get:Rule val temp = TemporaryFolder()

    @Test
    fun trimsOldEntriesAfterTheLastProcessExits() {
        val cache = PlayerCache(8)
        val dir = temp.newFolder()
        val scripts = File(dir, "scripts").apply { mkdir() }
        val older = File(scripts, "older").apply { writeText("12345678"); setLastModified(1000) }
        val newer = File(scripts, "newer").apply { writeText("abcdefgh"); setLastModified(2000) }

        assertTrue(cache.acquire())
        assertTrue(cache.acquire())
        cache.release(dir)
        assertTrue(older.exists())
        cache.release(dir)
        assertFalse(older.exists())
        assertTrue(newer.exists())
    }

    @Test
    fun clearingDoesNotDeleteFilesFromARunningProcess() {
        val cache = PlayerCache()
        val dir = temp.newFolder()
        assertTrue(cache.acquire())
        cache.clear(dir)
        assertTrue(dir.isDirectory)
        assertFalse(cache.acquire())
        cache.release(dir)
        assertFalse(dir.exists())
        assertTrue(cache.acquire())
        cache.release(dir)
    }
}
