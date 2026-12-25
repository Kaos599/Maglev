package com.maglev.engine.browser.passwords.file

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.maglev.engine.util.readAtMost
import java.io.InputStream
import java.io.OutputStream

/** What happened to a password file the person asked to delete. Only [DELETED] may say it is gone. */
internal enum class FileDelete { DELETED, NOT_ALLOWED, FAILED }

/** What happened to an export. After [Failed] with [leftBehind] a piece of the file, with passwords in it, is still there. */
internal sealed class FileExport {
    class Done(val exported: Exported) : FileExport()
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

    /** Writes to a file the person just made or chose to replace. */
    fun export(context: Context, uri: String, logins: List<ExportLogin>): FileExport {
        val picked = contentUri(uri) ?: return FileExport.Failed(leftBehind = false)
        return exportTo(
            logins,
            // "t" empties a file that was there before: "w" alone keeps its tail on Android 10 and later.
            open = { context.contentResolver.openOutputStream(picked, "wt") },
            remove = { delete(context, uri) },
        )
    }

    fun delete(context: Context, uri: String): FileDelete {
        val picked = contentUri(uri) ?: return FileDelete.FAILED
        return deleteWith(
            allowed = { canDelete(context, picked) },
            delete = { DocumentsContract.deleteDocument(context.contentResolver, picked) },
        )
    }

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

    /** A failed export is removed: half a file of passwords helps nobody. */
    internal fun exportTo(logins: List<ExportLogin>, open: () -> OutputStream?, remove: () -> FileDelete): FileExport {
        var opened = false
        return try {
            val out = open() ?: return FileExport.Failed(leftBehind = false)
            opened = true
            FileExport.Done(out.use { PasswordFileWriter.write(logins, it) })
        } catch (_: Exception) {
            FileExport.Failed(leftBehind = opened && remove() != FileDelete.DELETED)
        }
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
