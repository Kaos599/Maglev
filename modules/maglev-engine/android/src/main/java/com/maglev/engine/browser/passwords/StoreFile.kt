package com.maglev.engine.browser.passwords

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Where the encrypted document lies. A write leaves the old document or the new one, never a part. */
internal interface StoreFile {
    /** Null when there is none. */
    @Throws(IOException::class)
    fun read(): ByteArray?

    /** False: it is written, but a power cut in the next moments could still bring the old document back. */
    @Throws(IOException::class)
    fun write(bytes: ByteArray): Boolean

    /** Make a previously renamed document durable, or report that it remains unconfirmed. */
    @Throws(IOException::class)
    fun confirmWrite()

    @Throws(IOException::class)
    fun delete()

    /** A clear keeps this non-secret marker after the encrypted document and its keys are removed. */
    @Throws(IOException::class)
    fun oldSignInsCleared(): Boolean

    @Throws(IOException::class)
    fun markOldSignInsCleared()

    @Throws(IOException::class)
    fun finishOldSignInsClear()

    @Throws(IOException::class)
    fun oldSignInsCleanupPending(): Boolean

    @Throws(IOException::class)
    fun ackOldSignInsClear()

    @Throws(IOException::class)
    fun oldSignInsReviewPending(): Boolean

    @Throws(IOException::class)
    fun finishOldSignInsReview()
}

/** Only a missing path is absence. File.exists() also returns false on inspection errors. */
internal interface StorePaths {
    fun present(file: File): Boolean
    fun unlinkIfPresent(file: File)
}

private object AndroidStorePaths : StorePaths {
    private inline fun ifPresent(operation: () -> Unit): Boolean = try {
        operation()
        true
    } catch (e: ErrnoException) {
        if (e.errno != OsConstants.ENOENT) throw IOException("password storage", e)
        false
    }

    override fun present(file: File) = ifPresent {
        if (!OsConstants.S_ISREG(Os.lstat(file.path).st_mode)) throw IOException("unexpected file type")
    }

    override fun unlinkIfPresent(file: File) {
        ifPresent { Os.remove(file.path) }
    }
}

/** [dir] has to be inside the no-backup folder. */
internal class DiskStoreFile(
    private val dir: File,
    private val paths: StorePaths = AndroidStorePaths,
    private val syncFolder: (File) -> Unit = ::syncToStorage,
) : StoreFile {
    private val target = File(dir, "store")
    private val temp = File(dir, "store.tmp")
    private val oldCleared = File(dir, "old-sign-ins-cleared")
    private val oldClearing = File(dir, "old-sign-ins-clearing")
    private val oldClearAck = File(dir, "old-sign-ins-clear-ack")
    private val reviewed = File(dir, "old-sign-ins-clear-reviewed")
    private val oldClearAcking = File(dir, "old-sign-ins-clear-acking")

    private fun syncDirectories() {
        try {
            syncFolder(dir)
            syncFolder(dir.parentFile ?: throw IOException("parent"))
        } catch (e: Exception) { throw IOException("sync folder", e) }
    }

    override fun read(): ByteArray? = if (paths.present(target)) target.readBytes() else null

    override fun write(bytes: ByteArray): Boolean {
        if (!dir.isDirectory && !dir.mkdirs() && !dir.isDirectory) throw IOException("folder")
        try {
            FileOutputStream(temp).use { out ->
                out.write(bytes)
                out.fd.sync()
            }
            if (!temp.renameTo(target)) throw IOException("rename")
        } finally {
            temp.delete()
        }
        // The new name is in the folder, and that has to be on storage too.
        return try {
            syncDirectories()
            true
        } catch (_: Exception) {
            false
        }
    }

    override fun confirmWrite() = syncDirectories()

    override fun delete() {
        paths.unlinkIfPresent(temp)
        paths.unlinkIfPresent(target)
    }

    override fun oldSignInsCleared(): Boolean {
        // A failed or interrupted Clear cannot authorize deletion of the old copy.
        if (paths.present(oldClearing)) throw IOException("clear unfinished")
        return paths.present(oldCleared)
    }

    override fun markOldSignInsCleared() {
        if (!dir.isDirectory && !dir.mkdirs() && !dir.isDirectory) throw IOException("folder")
        FileOutputStream(oldClearing).use { it.fd.sync() }
        syncDirectories()
    }

    override fun finishOldSignInsClear() {
        if (!paths.present(oldClearing)) throw IOException("clear not started")
        // First make the deletion durable, then the completed marker, then remove the pending marker.
        syncDirectories()
        FileOutputStream(oldCleared).use { it.fd.sync() }
        syncDirectories()
        for (marker in listOf(oldClearAck, oldClearAcking, reviewed)) paths.unlinkIfPresent(marker)
        syncDirectories()
        paths.unlinkIfPresent(oldClearing)
        // Clear and its completed marker are already durable. If syncing this cleanup fails, the pending marker may
        // reappear after a power cut; that only holds back the old copy until Clear is retried.
        try { syncDirectories() } catch (_: IOException) { }
    }

    override fun oldSignInsCleanupPending(): Boolean {
        if (!oldSignInsCleared()) return false
        return paths.present(oldClearAcking) || (!paths.present(oldClearAck) && !paths.present(reviewed))
    }

    override fun ackOldSignInsClear() {
        if (!oldSignInsCleared()) throw IOException("clear not completed")
        if (!oldSignInsCleanupPending()) return
        FileOutputStream(oldClearAcking).use { it.fd.sync() }
        syncDirectories()
        FileOutputStream(oldClearAck).use { it.fd.sync() }
        syncDirectories()
        paths.unlinkIfPresent(oldClearAcking)
        // The acknowledgement is durable; a restored pending marker only causes safe cleanup to run again.
        try { syncDirectories() } catch (_: IOException) { }
    }

    // An existing acknowledgement, including one from an older build, still needs foreground review.
    override fun oldSignInsReviewPending(): Boolean =
        oldSignInsCleared() && !paths.present(oldClearAcking) && paths.present(oldClearAck)

    override fun finishOldSignInsReview() {
        if (!oldSignInsReviewPending()) throw IOException("clear not acknowledged")
        if (!oldClearAck.renameTo(reviewed)) throw IOException("clear review")
        // A power loss before the rename is durable can only request an extra review.
        try { syncDirectories() } catch (_: IOException) { }
    }
}

private fun syncToStorage(folder: File) {
    val fd = Os.open(folder.path, OsConstants.O_RDONLY, 0)
    try { Os.fsync(fd) } finally { Os.close(fd) }
}
