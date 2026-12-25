package com.maglev.engine.browser.passwords

import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Where the encrypted document lies. A write leaves the old document or the new one, never a part. */
internal interface StoreFile {
    /** Null when there is none. */
    @Throws(IOException::class)
    fun read(): ByteArray?

    @Throws(IOException::class)
    fun write(bytes: ByteArray)

    @Throws(IOException::class)
    fun delete()
}

/** [dir] has to be inside the no-backup folder. */
internal class DiskStoreFile(private val dir: File) : StoreFile {
    private val target = File(dir, "store")
    private val temp = File(dir, "store.tmp")

    override fun read(): ByteArray? = if (target.exists()) target.readBytes() else null

    override fun write(bytes: ByteArray) {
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
    }

    override fun delete() {
        temp.delete()
        if (target.exists() && !target.delete()) throw IOException("delete")
    }
}
