package com.maglev.engine.browser.passwords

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

    @Throws(IOException::class)
    fun delete()
}

/** [dir] has to be inside the no-backup folder. */
internal class DiskStoreFile(private val dir: File, private val syncFolder: (File) -> Unit = ::syncToStorage) : StoreFile {
    private val target = File(dir, "store")
    private val temp = File(dir, "store.tmp")

    override fun read(): ByteArray? = if (target.exists()) target.readBytes() else null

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
            syncFolder(dir)
            true
        } catch (_: Exception) {
            false
        }
    }

    override fun delete() {
        temp.delete()
        if (target.exists() && !target.delete()) throw IOException("delete")
    }
}

private fun syncToStorage(folder: File) {
    val fd = Os.open(folder.path, OsConstants.O_RDONLY, 0)
    try { Os.fsync(fd) } finally { Os.close(fd) }
}
