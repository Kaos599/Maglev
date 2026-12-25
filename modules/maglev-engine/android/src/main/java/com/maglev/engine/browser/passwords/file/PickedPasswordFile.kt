package com.maglev.engine.browser.passwords.file

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.maglev.engine.util.readAtMost
import java.io.InputStream
import java.io.OutputStream
import java.util.Date

/** What happened to a password file the person asked to delete. Only [DELETED] may say it is gone. */
internal enum class FileDelete { DELETED, NOT_ALLOWED, FAILED }

/** What happened to an export. */
internal sealed class FileExport {
    class Done(val name: String) : FileExport()

    /** With [leftBehind], a piece of the file is still in the folder, and it can have passwords in it. */
    class Failed(val leftBehind: Boolean) : FileExport()
}

/**
 * The file the person picked, opened where it is. The picker hands over its content:// address with no copy made
 * (copyToCacheDirectory: false, as bookmarks do), and only that address comes from JavaScript: the bytes are read and
 * written here. Blocking, call from IO.
 */
internal object PickedPasswordFile {
    fun read(context: Context, uri: String): PasswordFile {
        val picked = contentUri(uri) ?: return PasswordFile.Refused(FileProblem.UNREADABLE)
        val (name, size) = nameAndSize(context, picked)
        return readFrom(name, size) { context.contentResolver.openInputStream(picked) }
    }

    /** Makes a new file in the folder the person picked. The file app numbers the name when it is taken. */
    fun export(context: Context, folderUri: String, logins: List<ExportLogin>, now: Date): FileExport {
        val folder = contentUri(folderUri) ?: return FileExport.Failed(leftBehind = false)
        val name = PasswordFileWriter.fileName(now)
        var made: Uri? = null
        return exportTo(
            logins,
            open = {
                val parent = if (DocumentsContract.isDocumentUri(context, folder)) folder
                else DocumentsContract.buildDocumentUriUsingTree(folder, DocumentsContract.getTreeDocumentId(folder))
                val file = DocumentsContract.createDocument(context.contentResolver, parent, "text/csv", name)
                made = file
                file?.let { context.contentResolver.openOutputStream(it, "w") }
            },
            // Some file apps answer with an id in place of the name.
            name = { made?.let { nameAndSize(context, it).first }?.takeIf { it.endsWith(".csv", ignoreCase = true) } ?: name },
            remove = { made?.let { delete(context, it) } ?: FileDelete.DELETED },
        )
    }

    fun delete(context: Context, uri: String): FileDelete = contentUri(uri)?.let { delete(context, it) } ?: FileDelete.FAILED

    private fun delete(context: Context, uri: Uri): FileDelete = deleteWith(
        allowed = { canDelete(context, uri) },
        delete = { DocumentsContract.deleteDocument(context.contentResolver, uri) },
    )

    /** [size] is what the file app says, null when it doesn't. The limit is counted again while reading. */
    internal fun readFrom(name: String?, size: Long?, open: () -> InputStream?): PasswordFile {
        if (size != null && size > PasswordFileReader.MAX_BYTES) return PasswordFile.Refused(FileProblem.TOO_BIG)
        // The reason isn't kept: some file apps put the file's name or address in it.
        val bytes = try {
            val input = open() ?: return PasswordFile.Refused(FileProblem.UNREADABLE)
            input.use { readAtMost(it, PasswordFileReader.MAX_BYTES) } ?: return PasswordFile.Refused(FileProblem.TOO_BIG)
        } catch (_: Exception) {
            return PasswordFile.Refused(FileProblem.UNREADABLE)
        }
        return try {
            PasswordFileReader.read(bytes, name)
        } finally {
            bytes.fill(0)
        }
    }

    /** A failed export is removed: half a file of passwords helps nobody. [remove] answers DELETED when nothing was made. */
    internal fun exportTo(
        logins: List<ExportLogin>,
        open: () -> OutputStream?,
        name: () -> String,
        remove: () -> FileDelete,
    ): FileExport {
        val written = try {
            open()?.use { PasswordFileWriter.write(logins, it) } != null
        } catch (_: Exception) {
            false
        }
        return if (written) FileExport.Done(name()) else FileExport.Failed(leftBehind = remove() != FileDelete.DELETED)
    }

    /** [allowed] is null when the file app doesn't say. */
    internal fun deleteWith(allowed: () -> Boolean?, delete: () -> Boolean): FileDelete = try {
        when {
            allowed() == false -> FileDelete.NOT_ALLOWED
            delete() -> FileDelete.DELETED
            else -> FileDelete.FAILED
        }
    } catch (_: SecurityException) {
        FileDelete.NOT_ALLOWED
    } catch (_: UnsupportedOperationException) {
        FileDelete.NOT_ALLOWED
    } catch (_: Exception) {
        // A missing file ends here too. File apps use the same error for other failures, so nothing is promised.
        FileDelete.FAILED
    }

    private fun contentUri(uri: String): Uri? = Uri.parse(uri).takeIf { it.scheme == "content" }

    private fun nameAndSize(context: Context, uri: Uri): Pair<String?, Long?> = try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (!c.moveToFirst()) null else {
                val name = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val size = c.getColumnIndex(OpenableColumns.SIZE)
                Pair(
                    if (name < 0 || c.isNull(name)) null else c.getString(name),
                    if (size < 0 || c.isNull(size)) null else c.getLong(size),
                )
            }
        } ?: Pair(null, null)
    } catch (_: Exception) {
        Pair(null, null)
    }

    private fun canDelete(context: Context, uri: Uri): Boolean? {
        if (!DocumentsContract.isDocumentUri(context, uri)) return false
        return try {
            context.contentResolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_FLAGS), null, null, null)?.use { c ->
                val flags = c.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS)
                if (flags < 0 || !c.moveToFirst() || c.isNull(flags)) null
                else c.getInt(flags) and DocumentsContract.Document.FLAG_SUPPORTS_DELETE != 0
            }
        } catch (_: Exception) {
            null
        }
    }
}
