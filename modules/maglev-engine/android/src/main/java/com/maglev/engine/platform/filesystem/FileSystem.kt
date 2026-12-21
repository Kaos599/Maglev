package com.maglev.engine.platform.filesystem

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * The file work behind the TypeScript filesystem facade (`platform/filesystem.ts`).
 *
 * Paths arrive as plain absolute paths, without a `file://` scheme: the facade strips the
 * scheme before it calls here. Only the app's own folders and the files it was handed are
 * touched, with java.io.File for local work and HttpURLConnection for a download.
 */
object FileSystem {

    /** The two folders expo-file-system's `Paths` exposed. */
    fun paths(context: Context): Map<String, String> = linkedMapOf(
        "cache" to context.cacheDir.absolutePath,
        "document" to context.filesDir.absolutePath,
    )

    fun exists(path: String): Boolean = File(path).exists()

    /**
     * Makes the file (never a folder). [intermediates] makes missing parents too, and
     * [overwrite] replaces a file that is already there instead of failing.
     */
    fun create(path: String, overwrite: Boolean, intermediates: Boolean) {
        val file = File(path)
        if (intermediates) file.parentFile?.mkdirs()
        if (file.exists()) {
            if (!overwrite) throw IOException("A file named ${file.name} is already there")
            if (file.isDirectory) throw IOException("${file.name} is a folder, not a file")
            if (!file.delete()) throw IOException("Couldn't replace ${file.name}")
        }
        if (!file.createNewFile()) throw IOException("Couldn't make ${file.name}")
    }

    /** Removes a file, or a folder and everything in it. A path that is already gone counts as removed. */
    fun delete(path: String): Boolean {
        val file = File(path)
        return !file.exists() || file.deleteRecursively()
    }

    /** Makes the folder. Returns false when the path is a file or the system refused. */
    fun makeDirectory(path: String, intermediates: Boolean): Boolean {
        val dir = File(path)
        if (dir.exists()) return dir.isDirectory
        return if (intermediates) dir.mkdirs() else dir.mkdir()
    }

    private fun isContent(path: String): Boolean = path.startsWith("content://")

    /** Bytes of a file or a content address; -1 when the provider does not say. */
    fun size(context: Context, path: String): Long {
        if (!isContent(path)) return File(path).length()
        val uri = Uri.parse(path)
        val fromFd = try {
            context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
        } catch (t: Throwable) {
            -1L
        }
        if (fromFd >= 0) return fromFd
        return try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else -1L
            } ?: -1L
        } catch (t: Throwable) {
            -1L
        }
    }

    fun readText(context: Context, path: String): String {
        if (!isContent(path)) return File(path).readText(Charsets.UTF_8)
        val stream = context.contentResolver.openInputStream(Uri.parse(path))
            ?: throw IOException("Couldn't read the file")
        return stream.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    /**
     * Writes [text] as a new document named [name] in the folder [treeUri] (a SAF tree the user
     * picked). Returns the new document's address.
     */
    fun writeTextToTree(context: Context, treeUri: String, name: String, mime: String, text: String): String {
        val tree = Uri.parse(treeUri)
        val doc = DocumentsContract.createDocument(context.contentResolver, tree, mime, name)
            ?: throw IOException("Couldn't make $name in that folder")
        val stream = context.contentResolver.openOutputStream(doc)
            ?: throw IOException("Couldn't write $name")
        stream.use { it.write(text.toByteArray(Charsets.UTF_8)) }
        return doc.toString()
    }

    fun writeText(path: String, text: String) {
        val file = File(path)
        file.parentFile?.mkdirs()
        file.writeText(text, Charsets.UTF_8)
    }

    fun writeBytes(path: String, bytes: ByteArray) {
        val file = File(path)
        file.parentFile?.mkdirs()
        file.writeBytes(bytes)
    }

    /**
     * Fetches [url] into [targetPath], following redirects. A non-2xx answer is an error and
     * leaves no file behind. [idempotent] allows replacing a file that is already there, as
     * expo-file-system's option of the same name did.
     *
     * When [targetPath] is a folder, the file is named from the link's last path segment.
     * Returns the plain path that was written, its type and its size.
     */
    fun download(url: String, targetPath: String, idempotent: Boolean): Map<String, Any?> {
        var target = File(targetPath)
        if (target.isDirectory) target = File(target, fileNameFor(url))
        if (target.exists() && !idempotent) throw IOException("A file named ${target.name} is already there")
        target.parentFile?.mkdirs()
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
            instanceFollowRedirects = true
            requestMethod = "GET"
        }
        try {
            val code = connection.responseCode
            if (code !in 200..299) throw IOException("The server answered $code")
            connection.inputStream.use { input ->
                target.outputStream().use { output -> input.copyTo(output) }
            }
            return linkedMapOf(
                "uri" to target.absolutePath,
                "mimeType" to (connection.contentType ?: ""),
                "size" to target.length().toDouble(),
            )
        } catch (t: Throwable) {
            // A half-written file would look like a finished picture or torrent.
            target.delete()
            throw t
        } finally {
            connection.disconnect()
        }
    }

    private fun fileNameFor(url: String): String {
        val last = url.substringBefore('#').substringBefore('?').trimEnd('/').substringAfterLast('/')
        // The link decides this name, so it must never be a path of its own: ".." would write
        // outside the folder the caller chose, and a NUL is invalid in a file name.
        val name = last.replace('\u0000', '_')
        return if (name.isBlank() || name == "." || name == "..") "download" else name
    }
}
