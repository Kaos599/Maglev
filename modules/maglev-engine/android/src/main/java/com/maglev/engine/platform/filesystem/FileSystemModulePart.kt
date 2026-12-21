package com.maglev.engine.platform.filesystem

import android.content.Context
import com.maglev.engine.host.JsPromise

/**
 * The filesystem functions the TypeScript facade calls (`platform/filesystem.ts`).
 *
 * The synchronous ones stay synchronous, because the call sites read those values during
 * normal code (`file.exists`, `file.delete()`, `Paths.cache`); reading, writing and downloading
 * answer a promise.
 */
internal class FileSystemPart(private val context: () -> Context?) {
    // Paths.cache and Paths.document are read synchronously, so this one has to answer now.
    fun fileSystemPaths(): Map<String, String> {
        val c = context() ?: return emptyMap()
        return FileSystem.paths(c)
    }

    fun fileSystemExists(path: String): Boolean = FileSystem.exists(path)

    fun fileSystemCreate(path: String, overwrite: Boolean, intermediates: Boolean): Boolean {
        FileSystem.create(path, overwrite, intermediates)
        return true
    }

    fun fileSystemDelete(path: String): Boolean = FileSystem.delete(path)

    fun fileSystemMkdir(path: String, intermediates: Boolean): Boolean = FileSystem.makeDirectory(path, intermediates)

    fun fileSystemReadText(path: String, promise: JsPromise) {
        try {
            val c = context() ?: throw IllegalStateException("No activity")
            promise.resolve(FileSystem.readText(c, path))
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't read the file", t)
        }
    }

    // Synchronous like file.exists: the bookmarks import reads it while deciding what to do next.
    fun fileSystemSize(path: String): Double {
        val c = context() ?: return -1.0
        return FileSystem.size(c, path).toDouble()
    }

    fun fileSystemWriteTextToTree(treeUri: String, name: String, mime: String, text: String, promise: JsPromise) {
        try {
            val c = context() ?: throw IllegalStateException("No activity")
            promise.resolve(FileSystem.writeTextToTree(c, treeUri, name, mime, text))
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't write the file", t)
        }
    }

    fun fileSystemWriteText(path: String, text: String, promise: JsPromise) {
        try {
            FileSystem.writeText(path, text)
            promise.resolve(null)
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't write the file", t)
        }
    }

    fun fileSystemWriteBytes(path: String, bytes: List<Int>, promise: JsPromise) {
        try {
            FileSystem.writeBytes(path, ByteArray(bytes.size) { bytes[it].toByte() })
            promise.resolve(null)
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't write the file", t)
        }
    }

    fun fileSystemDownload(url: String, targetPath: String, idempotent: Boolean, promise: JsPromise) {
        try {
            promise.resolve(FileSystem.download(url, targetPath, idempotent))
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't download the file", t)
        }
    }
}
