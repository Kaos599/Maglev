package com.maglev.engine.ui.screens.browser.bookmarks

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.maglev.engine.util.ZipEntryText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream

/** utils/browser/bookmarkTransfer.ts IMPORT_MAX_BYTES: the biggest bookmarks HTML read. */
private const val IMPORT_MAX_BYTES = 10 * 1024 * 1024

/**
 * The system pickers behind [BookmarkFiles]: OpenDocument for a bookmarks file (HTML or a
 * Safari ZIP), CreateDocument for the export. Reading and writing run on the IO dispatcher; the
 * answer comes back on the main thread.
 *
 * The React Native export picks a folder and creates the file in it; a document picker picks the
 * file itself, so the "can't save into Download" failure never happens here (Download is a fine
 * place for a document the person chose). The notice for it stays in the copy table all the same.
 */
@Composable
internal fun rememberBookmarkFiles(): BookmarkFiles {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var pendingImport by remember { mutableStateOf<((BookmarkFileRead) -> Unit)?>(null) }
    var pendingExport by remember { mutableStateOf<((BookmarkFileWrite) -> Unit)?>(null) }
    var exportHtml by remember { mutableStateOf("") }
    var exportCount by remember { mutableIntStateOf(0) }

    val importLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            val answer = pendingImport
            pendingImport = null
            if (answer != null) {
                if (uri == null) {
                    answer(BookmarkFileRead.Cancelled)
                } else {
                    scope.launch {
                        val read = withContext(Dispatchers.IO) { readBookmarkFile(context, uri) }
                        answer(read)
                    }
                }
            }
        }
    val exportLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/html")) { uri ->
            val answer = pendingExport
            pendingExport = null
            if (answer != null) {
                if (uri == null) {
                    answer(BookmarkFileWrite.Cancelled)
                } else {
                    val html = exportHtml
                    val count = exportCount
                    scope.launch {
                        val write = withContext(Dispatchers.IO) { writeBookmarkFile(context, uri, html, count) }
                        answer(write)
                    }
                }
            }
        }

    return object : BookmarkFiles {
        override fun pick(onResult: (BookmarkFileRead) -> Unit) {
            pendingImport = onResult
            try {
                // The same types bookmarkTransfer asks the document picker for.
                importLauncher.launch(
                    arrayOf("text/html", "application/zip", "application/x-zip-compressed", "application/octet-stream", "*/*"),
                )
            } catch (_: Exception) {
                // No picker app answered: the same line as an unreadable file, with another try.
                pendingImport = null
                onResult(BookmarkFileRead.Failed(BookmarkFileFailure.Unreadable))
            }
        }

        override fun save(html: String, fileName: String, count: Int, onResult: (BookmarkFileWrite) -> Unit) {
            exportHtml = html
            exportCount = count
            pendingExport = onResult
            try {
                exportLauncher.launch(fileName)
            } catch (_: Exception) {
                pendingExport = null
                onResult(BookmarkFileWrite.Failed(BookmarkWriteFailure.Picker))
            }
        }
    }
}

/**
 * Reads the picked file the way bookmarkTransfer.readAsset does: the size first, then the text,
 * and a ZIP (by name, type, or a "PK" start) through the one ZIP reader. A non-web file is still
 * returned as text: the bookmark parser decides whether it is a bookmarks file.
 */
private fun readBookmarkFile(context: Context, uri: Uri): BookmarkFileRead {
    val resolver = context.contentResolver
    var name = ""
    var size: Long? = null
    try {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val nameAt = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (nameAt >= 0 && !c.isNull(nameAt)) name = c.getString(nameAt)
                val sizeAt = c.getColumnIndex(OpenableColumns.SIZE)
                if (sizeAt >= 0 && !c.isNull(sizeAt)) size = c.getLong(sizeAt)
            }
        }
    } catch (_: Exception) {
        // A provider may refuse the query; the address can still be read.
    }
    val mime = try {
        resolver.getType(uri)
    } catch (_: Exception) {
        null
    }
    val looksZip = name.endsWith(".zip", ignoreCase = true) || mime?.contains("zip", ignoreCase = true) == true
    if (!looksZip) {
        if (size != null && size > IMPORT_MAX_BYTES) return BookmarkFileRead.Failed(BookmarkFileFailure.TooBig)
        if (size == 0L) return BookmarkFileRead.Failed(BookmarkFileFailure.Empty)
        val html =
            try {
                resolver.openInputStream(uri)?.use { readText(it, IMPORT_MAX_BYTES.toLong()) }
                    ?: return BookmarkFileRead.Failed(BookmarkFileFailure.Unreadable)
            } catch (_: TooBig) {
                return BookmarkFileRead.Failed(BookmarkFileFailure.TooBig)
            } catch (_: Exception) {
                return BookmarkFileRead.Failed(BookmarkFileFailure.Unreadable)
            }
        if (html.isEmpty()) return BookmarkFileRead.Failed(BookmarkFileFailure.Empty)
        // A ZIP renamed or sent without a name still starts with "PK".
        if (!html.startsWith("PK")) return BookmarkFileRead.Text(html)
    }
    val zip = ZipEntryText.read(context, uri.toString(), "Bookmarks", IMPORT_MAX_BYTES.toLong())
    return when {
        zip["ok"] == true -> (zip["text"] as? String)?.let { BookmarkFileRead.Text(it) } ?: BookmarkFileRead.Failed(BookmarkFileFailure.Unreadable)
        zip["code"] == "ZIP_ENTRY_NOT_FOUND" -> BookmarkFileRead.Failed(BookmarkFileFailure.ZipNoEntry)
        zip["code"] == "ZIP_ENTRY_TOO_BIG" -> BookmarkFileRead.Failed(BookmarkFileFailure.TooBig)
        zip["code"] == "ZIP_UNREADABLE" -> BookmarkFileRead.Failed(BookmarkFileFailure.ZipUnreadable)
        else -> BookmarkFileRead.Failed(BookmarkFileFailure.Unreadable)
    }
}

/** The text read, or [TooBig] past the limit; one more byte than allowed is enough to stop. */
private class TooBig : Exception()

private fun readText(input: InputStream, limit: Long): String {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(16 * 1024)
    var total = 0L
    while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        total += n
        if (total > limit) throw TooBig()
        out.write(buffer, 0, n)
    }
    return out.toString(Charsets.UTF_8.name())
}

private fun writeBookmarkFile(context: Context, uri: Uri, html: String, count: Int): BookmarkFileWrite =
    try {
        val out = context.contentResolver.openOutputStream(uri, "wt") ?: return BookmarkFileWrite.Failed(BookmarkWriteFailure.Folder)
        out.use { it.write(html.toByteArray(Charsets.UTF_8)) }
        BookmarkFileWrite.Saved(count)
    } catch (_: Exception) {
        BookmarkFileWrite.Failed(BookmarkWriteFailure.Folder)
    }
