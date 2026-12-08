package com.maglev.engine.platform.filesystem

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The filesystem functions the TypeScript facade calls (`platform/filesystem.ts`).
 *
 * They live apart from `MaglevEngineModule.definition()`, which is at the JVM's 64 KB method
 * limit, in the same way as the clipboard and haptics group.
 *
 * `Function` is used where expo-file-system answered synchronously, because the call sites read
 * those values during normal code (`file.exists`, `file.delete()`, `Paths.cache`); `AsyncFunction`
 * is used for reading, writing and downloading.
 */
internal fun ModuleDefinitionBuilder.fileSystemFunctions(context: () -> Context?) {
    // Paths.cache and Paths.document are read synchronously, so this one has to answer now.
    Function("fileSystemPaths") {
        val c = context() ?: return@Function emptyMap<String, String>()
        FileSystem.paths(c)
    }

    Function("fileSystemExists") { path: String ->
        FileSystem.exists(path)
    }

    Function("fileSystemCreate") { path: String, overwrite: Boolean, intermediates: Boolean ->
        FileSystem.create(path, overwrite, intermediates)
        true
    }

    Function("fileSystemDelete") { path: String ->
        FileSystem.delete(path)
    }

    Function("fileSystemMkdir") { path: String, intermediates: Boolean ->
        FileSystem.makeDirectory(path, intermediates)
    }

    AsyncFunction("fileSystemReadText") { path: String, promise: Promise ->
        try {
            promise.resolve(FileSystem.readText(path))
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't read the file", t)
        }
    }

    AsyncFunction("fileSystemWriteText") { path: String, text: String, promise: Promise ->
        try {
            FileSystem.writeText(path, text)
            promise.resolve(null)
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't write the file", t)
        }
    }

    AsyncFunction("fileSystemWriteBytes") { path: String, bytes: List<Int>, promise: Promise ->
        try {
            FileSystem.writeBytes(path, ByteArray(bytes.size) { bytes[it].toByte() })
            promise.resolve(null)
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't write the file", t)
        }
    }

    AsyncFunction("fileSystemDownload") { url: String, targetPath: String, idempotent: Boolean, promise: Promise ->
        try {
            promise.resolve(FileSystem.download(url, targetPath, idempotent))
        } catch (t: Throwable) {
            promise.reject("IO", t.message ?: "Couldn't download the file", t)
        }
    }
}
