package com.maglev.engine.browser.passwords

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

class DiskStoreFileTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun inaccessibleParentIsNotAnEmptyVault() {
        val invalid = folder.newFile("not-a-directory")
        val file = DiskStoreFile(invalid, JvmStorePaths) { }
        val vault = PasswordVault(file, FakeCrypto())
        assertEquals(PwCode.BUSY, codeOf { vault.summary() })
        assertEquals(PwCode.BUSY, codeOf { vault.clear(0) })
        assertTrue(invalid.isFile)
    }

    @Test fun failedUnlinkIsNotConfirmedAbsence() {
        val invalid = folder.newFile("not-a-directory")
        val file = DiskStoreFile(invalid, JvmStorePaths) { }
        try {
            file.delete()
            throw AssertionError("ENOTDIR must not count as a successful unlink")
        } catch (_: IOException) { }
        assertTrue(invalid.isFile)
    }

    @Test fun transientInspectionFailureCannotAuthorizeClearOrPoisonTheEmptyCache() {
        val dir = folder.newFolder("inspection")
        val keys = FakeCrypto()
        val disk = DiskStoreFile(dir, JvmStorePaths) { }
        PasswordVault(disk, keys).add(Account("https://one.example", null, "one"), Secret("synthetic"))
        val bytes = disk.read()
        var fault = true
        val paths = object : StorePaths by JvmStorePaths {
            override fun present(file: File): Boolean {
                if (fault && file.name == "store") throw IOException("inspection")
                return JvmStorePaths.present(file)
            }
        }
        val vault = PasswordVault(DiskStoreFile(dir, paths) { }, keys)
        assertEquals(PwCode.BUSY, codeOf { vault.summary() })
        fault = false
        assertEquals(PwCode.CLEAR_CHANGED, codeOf { vault.clear(0) })
        val expected = vault.summary().rev
        fault = true
        assertEquals(PwCode.BUSY, codeOf { vault.clear(expected) })
        assertArrayEquals(bytes, disk.read())
        assertFalse(disk.oldSignInsCleared())
        fault = false
        assertEquals(1, vault.clear(expected))
    }

    @Test fun targetUnlinkFailureLeavesTheOriginalReadableAndTheOldCopyBlocked() {
        val dir = folder.newFolder("unlink")
        val keys = FakeCrypto()
        val paths = object : StorePaths by JvmStorePaths {
            override fun unlinkIfPresent(file: File) {
                if (file.name == "store") throw IOException("unlink")
                JvmStorePaths.unlinkIfPresent(file)
            }
        }
        val disk = DiskStoreFile(dir, paths) { }
        val vault = PasswordVault(disk, keys)
        vault.add(Account("https://one.example", null, "one"), Secret("synthetic"))
        val bytes = disk.read()
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clear(vault.summary().rev) })
        assertArrayEquals(bytes, disk.read())
        val reopen = PasswordVault(DiskStoreFile(dir, JvmStorePaths) { }, keys)
        assertEquals(1, reopen.summary().saved)
        assertEquals(PwCode.BUSY, codeOf { reopen.oldClearPending() })
        assertEquals(PwCode.WRITE_FAILED, codeOf { reopen.acknowledgeOldClear() })
        assertEquals(1, reopen.clear(reopen.summary().rev))
        assertTrue(reopen.oldClearPending())
    }

    @Test fun failedPostDeleteSyncNeverReusesTheCachedVault() {
        for (failedSync in 3..8) {
            val dir = File(folder.root, "passwords-$failedSync")
            var calls = 0
            var fault = false
            val file = DiskStoreFile(dir, JvmStorePaths) { if (fault && ++calls == failedSync) throw IOException("sync") }
            val crypto = FakeCrypto()
            val vault = PasswordVault(file, crypto)
            vault.add(Account("https://one.example", null, "old"), Secret("synthetic"))
            val late = vault.expect(Account("https://one.example", null, "old"), Secret("synthetic"), PasswordVault.BY_PAGE)
            fault = true
            assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clear(vault.summary().rev) })
            assertNull(file.read())
            assertEquals(PwCode.OFFER_GONE, codeOf { vault.put(late) })
            fault = false
            vault.add(Account("https://two.example", null, "new"), Secret("synthetic"))
            assertEquals(listOf("new"), PasswordVault(file, crypto).list().map { it.username })
        }
    }

    @Test fun aWriteReplacesTheWholeFileAndLeavesNoOther() {
        val dir = File(folder.root, "passwords")
        val file = DiskStoreFile(dir, JvmStorePaths)
        assertNull(file.read())
        file.write(byteArrayOf(1, 2, 3))
        file.write(byteArrayOf(4))
        assertArrayEquals(byteArrayOf(4), file.read())
        assertEquals(listOf("store"), dir.list()!!.toList())
        file.delete()
        file.delete()
        assertNull(file.read())
    }

    /** Until the folder is on storage, a power cut can bring the old file back. */
    @Test fun aWriteLastsOnlyOnceTheFolderIsOnStorage() {
        val dir = File(folder.root, "passwords")
        var seen: ByteArray? = null
        assertTrue(DiskStoreFile(dir, JvmStorePaths) { if (it == dir) seen = File(it, "store").readBytes() }.write(byteArrayOf(1)))
        assertArrayEquals("the new file has its name by then", byteArrayOf(1), seen)
        val file = DiskStoreFile(dir, JvmStorePaths) { throw IOException("sync") }
        assertFalse(file.write(byteArrayOf(2)))
        assertArrayEquals("it is written all the same", byteArrayOf(2), file.read())
    }

    @Test fun halfAFileFromACrashIsNeverRead() {
        val dir = File(folder.root, "passwords").apply { mkdirs() }
        File(dir, "store.tmp").writeBytes(byteArrayOf(9))
        val file = DiskStoreFile(dir, JvmStorePaths)
        assertNull(file.read())
        file.write(byteArrayOf(1))
        assertArrayEquals(byteArrayOf(1), file.read())
    }

    @Test fun migrationClearMarkerSurvivesStoreDeletionAndReopening() {
        val dir = File(folder.root, "passwords")
        var synced = false
        val file = DiskStoreFile(dir, JvmStorePaths) { if (it == dir) synced = File(it, "old-sign-ins-cleared").exists() }
        file.write(byteArrayOf(1))
        file.markOldSignInsCleared()
        file.delete()
        file.finishOldSignInsClear()
        assertTrue("the marker is named before its folder is synced", synced)
        assertTrue(DiskStoreFile(dir, JvmStorePaths).oldSignInsCleared())
        assertNull(file.read())
    }

    @Test fun migrationClearMarkerReportsFolderSyncFailure() {
        val dir = File(folder.root, "passwords")
        val file = DiskStoreFile(dir, JvmStorePaths) { throw IllegalStateException("sync") }
        try {
            file.markOldSignInsCleared()
            throw AssertionError("a marker without a durable folder must not succeed")
        } catch (_: IOException) {
            // Clear must stop before deleting the encrypted store.
        }
        try {
            DiskStoreFile(dir, JvmStorePaths).oldSignInsCleared()
            throw AssertionError("a visible but unconfirmed marker must not authorize cleanup")
        } catch (_: IOException) {
            // The old list stays until Clear is completed safely.
        }
    }

    @Test fun oldListCleanupRemainsPendingUntilItsAcknowledgementIsDurable() {
        val dir = File(folder.root, "passwords")
        val file = DiskStoreFile(dir, JvmStorePaths) { }
        assertFalse(file.oldSignInsCleanupPending())
        file.markOldSignInsCleared()
        file.delete()
        file.finishOldSignInsClear()
        assertTrue(DiskStoreFile(dir, JvmStorePaths) { }.oldSignInsCleanupPending())
        file.ackOldSignInsClear()
        assertFalse(DiskStoreFile(dir, JvmStorePaths) { }.oldSignInsCleanupPending())
        assertTrue(file.oldSignInsCleared())
    }

    @Test fun failedAcknowledgementAfterCreatingItsMarkerStaysPendingOnRestart() {
        val dir = File(folder.root, "passwords")
        val file = DiskStoreFile(dir, JvmStorePaths) { }
        file.markOldSignInsCleared()
        file.delete()
        file.finishOldSignInsClear()
        var syncs = 0
        val failing = DiskStoreFile(dir, JvmStorePaths) { if (++syncs == 3) throw IOException("sync") }
        try {
            failing.ackOldSignInsClear()
            throw AssertionError("unconfirmed acknowledgement must fail")
        } catch (_: IOException) { }
        assertTrue("a visible but unconfirmed acknowledgement stays pending", DiskStoreFile(dir, JvmStorePaths) { }.oldSignInsCleanupPending())
        file.ackOldSignInsClear()
        assertFalse(DiskStoreFile(dir, JvmStorePaths) { }.oldSignInsCleanupPending())
    }

    @Test fun aLaterClearCannotReuseThePreviousCleanupAcknowledgement() {
        val dir = File(folder.root, "passwords")
        val file = DiskStoreFile(dir, JvmStorePaths) { }
        file.markOldSignInsCleared()
        file.delete()
        file.finishOldSignInsClear()
        file.ackOldSignInsClear()
        file.write(byteArrayOf(7))
        file.markOldSignInsCleared()
        try {
            DiskStoreFile(dir, JvmStorePaths) { }.oldSignInsCleanupPending()
            throw AssertionError("an unfinished second Clear must not authorize cleanup")
        } catch (_: IOException) { }
        file.delete()
        file.finishOldSignInsClear()
        assertTrue("the next Clear has its own cleanup", DiskStoreFile(dir, JvmStorePaths) { }.oldSignInsCleanupPending())
        assertNull(file.read())
    }

    @Test fun aFirstWriteAndARewriteSyncTheParentDirectory() {
        val dir = File(folder.root, "passwords")
        val synced = mutableListOf<File>()
        val file = DiskStoreFile(dir, JvmStorePaths) { synced += it }
        assertTrue(file.write(byteArrayOf(1)))
        assertTrue("the new folder's parent must be durable", folder.root in synced)
        synced.clear()
        assertTrue(file.write(byteArrayOf(2)))
        assertTrue("a retry must also sync a folder created by an earlier failed write", folder.root in synced)
    }

    @Test fun aFailedParentSyncCannotAcknowledgeTheFirstWriteOrItsRetry() {
        val dir = File(folder.root, "passwords")
        var failParent = true
        val file = DiskStoreFile(dir, JvmStorePaths) { if (it == folder.root && failParent) throw IOException("parent sync") }
        assertFalse(file.write(byteArrayOf(1)))
        assertFalse(file.write(byteArrayOf(2)))
        failParent = false
        assertTrue(file.write(byteArrayOf(3)))
        assertArrayEquals(byteArrayOf(3), file.read())
    }

    @Test fun anInterruptedClearCannotAuthorizeCleanupUntilClearIsRetried() {
        val dir = File(folder.root, "passwords")
        var failAfterMarker = true
        val file = DiskStoreFile(dir, JvmStorePaths) {
            if (failAfterMarker && File(dir, "old-sign-ins-cleared").exists()) throw IOException("sync")
        }
        file.write(byteArrayOf(1))
        file.markOldSignInsCleared()
        file.delete()
        try {
            file.finishOldSignInsClear()
            throw AssertionError("finish must report a failed sync")
        } catch (_: IOException) { }
        try {
            DiskStoreFile(dir, JvmStorePaths).oldSignInsCleared()
            throw AssertionError("a pending clear must preserve the old copy")
        } catch (_: IOException) { }
        failAfterMarker = false
        file.markOldSignInsCleared()
        file.delete()
        file.finishOldSignInsClear()
        assertTrue(DiskStoreFile(dir, JvmStorePaths).oldSignInsCleared())
    }
}
