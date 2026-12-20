package com.maglev.engine.platform.docpicker

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.maglev.engine.host.JsPromise
import java.io.File

/**
 * One file pick at a time, answered in the shape expo-document-picker gave JS:
 * `{ canceled, assets: [{ uri, name, size, mimeType }] }`.
 *
 * The picker is a system screen, so the promise waits in [pending] until [deliver] gets the result
 * from the activity. A second request while one is open is refused rather than queued: the person
 * would see one screen and get two answers.
 */
internal object DocumentPicker {
    /** Request code the module's OnActivityResult checks. */
    const val REQUEST_CODE = 7422

    private var pending: JsPromise? = null
    private var pendingMultiple = false
    private var pendingCopy = true

    fun launch(
        activity: Activity?,
        types: List<String>,
        multiple: Boolean,
        copyToCacheDirectory: Boolean,
        promise: JsPromise,
    ) {
        if (pending != null) {
            promise.reject("PICKER_BUSY", "A file picker is already open", null)
            return
        }
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "There is no screen to open the file picker from", null)
            return
        }
        val mimeTypes = types.map { it.trim() }.filter { it.isNotEmpty() }.ifEmpty { listOf("*/*") }
        val intent = intentFor(mimeTypes, multiple)
        pending = promise
        pendingMultiple = multiple
        pendingCopy = copyToCacheDirectory
        try {
            activity.startActivityForResult(intent, REQUEST_CODE)
        } catch (t: Throwable) {
            pending = null
            promise.reject("PICKER_FAILED", "The file picker could not open", t)
        }
    }

    /** Builds the system picker intent with the contracts expo used for the same choices. */
    private fun intentFor(mimeTypes: List<String>, multiple: Boolean): Intent {
        if (!multiple && mimeTypes.size == 1) {
            return Intent(Intent.ACTION_GET_CONTENT)
                .setType(mimeTypes.first())
                .addCategory(Intent.CATEGORY_OPENABLE)
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toTypedArray())
            .addCategory(Intent.CATEGORY_OPENABLE)
        if (multiple) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        return intent
    }

    /** Answers the waiting promise from the activity result. Nothing to do when no pick is open. */
    fun deliver(context: Context?, resultCode: Int, data: Intent?) {
        val promise = pending ?: return
        pending = null
        val multiple = pendingMultiple
        val copy = pendingCopy
        if (resultCode != Activity.RESULT_OK) {
            promise.resolve(canceled())
            return
        }
        val uris = mutableListOf<Uri>()
        if (multiple) {
            val clip = data?.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) data?.data?.let { uris.add(it) }
        if (uris.isEmpty()) {
            promise.resolve(canceled())
            return
        }
        val c = context
        if (c == null) {
            promise.reject("NO_CONTEXT", "The app is not ready to read the file", null)
            return
        }
        promise.resolve(mapOf("canceled" to false, "assets" to uris.map { asset(c, it, copy) }))
    }

    private fun canceled(): Map<String, Any?> = mapOf("canceled" to true, "assets" to null)

    /** One expo asset: the URI (copied to the cache when asked), its name, size and MIME type. */
    private fun asset(context: Context, uri: Uri, copyToCache: Boolean): Map<String, Any?> {
        var name: String? = null
        var size: Long? = null
        try {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIndex >= 0 && !cursor.isNull(nameIndex)) name = cursor.getString(nameIndex)
                    val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
                }
            }
        } catch (_: Throwable) {
            // A provider may refuse the query; the URI still carries a name and can be read.
        }
        val displayName = name ?: uri.lastPathSegment?.substringAfterLast('/') ?: ""
        val mimeType = try {
            context.contentResolver.getType(uri)
        } catch (_: Throwable) {
            null
        }
        val finalUri = if (copyToCache) copyToCache(context, uri, displayName) ?: uri else uri
        val finalSize = if (copyToCache && finalUri.scheme == "file") File(finalUri.path ?: "").length() else size
        return mapOf(
            "uri" to finalUri.toString(),
            "name" to displayName,
            "size" to finalSize,
            "mimeType" to mimeType,
        )
    }

    /** Copies the picked file into the app cache so path readers keep working; null when it cannot. */
    private fun copyToCache(context: Context, uri: Uri, name: String): Uri? {
        return try {
            val dir = File(context.cacheDir, "picked").apply { mkdirs() }
            val safe = name.replace(Regex("[^A-Za-z0-9._-]"), "_").ifEmpty { "file" }
            val target = File(dir, "${System.nanoTime()}-$safe")
            val input = context.contentResolver.openInputStream(uri) ?: return null
            input.use { from -> target.outputStream().use { to -> from.copyTo(to) } }
            Uri.fromFile(target)
        } catch (_: Throwable) {
            null
        }
    }
}
