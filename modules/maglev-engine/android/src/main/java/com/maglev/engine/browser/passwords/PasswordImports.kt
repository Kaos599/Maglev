package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.passwords.file.ExportLogin
import com.maglev.engine.browser.passwords.file.FileDelete
import com.maglev.engine.browser.passwords.file.FileExport
import com.maglev.engine.browser.passwords.file.ImportPreview
import com.maglev.engine.browser.passwords.file.PasswordFile

/** The files the person picks. Blocking. */
internal interface PasswordFiles {
    fun read(uri: String): PasswordFile
    fun delete(uri: String): FileDelete
    fun export(folderUri: String, logins: List<ExportLogin>): FileExport
}

/**
 * One password file on its way in: what is in it waits here, in memory, until the person taps Import or closes the page.
 * Blocking, except [clear].
 */
internal class PasswordImports(private val vault: PasswordVault, private val files: PasswordFiles) {
    private class Open(val id: String, val uri: String, val found: PasswordFile.Read, val rev: Long, val preview: ImportPreview)

    private val lock = Any()
    private var waiting: Open? = null
    /** The file of an import that was applied: it may be deleted now. */
    private var applied: Pair<String, String>? = null
    private var made = 0

    fun open(uri: String): Map<String, Any?> {
        clear()
        val found = when (val file = files.read(uri)) {
            is PasswordFile.Refused -> fail(file.problem)
            is PasswordFile.Read -> file
        }
        val (rev, preview) = vault.preview(found)
        val next = synchronized(lock) { Open("i_${++made}", uri, found, rev, preview).also { waiting = it } }
        return map(next)
    }

    /** Would [apply] with "replace" change a saved password? Then the person unlocks first. */
    fun changesSaved(importId: String): Boolean = get(importId).preview.differs.isNotEmpty()

    fun apply(importId: String, replace: Boolean): Map<String, Any?> {
        val o = get(importId)
        val done = vault.importApply(o.rev, o.preview, replace)
        if (done == null) {
            val (rev, preview) = vault.preview(o.found)
            val next = Open(o.id, o.uri, o.found, rev, preview)
            synchronized(lock) { if (waiting === o) waiting = next }
            fail(PwCode.IMPORT_CHANGED, map(next))
        }
        synchronized(lock) {
            if (waiting === o) {
                waiting = null
                applied = o.id to o.uri
            }
        }
        return mapOf(
            "added" to done.added, "replaced" to done.replaced, "kept" to done.kept, "same" to done.same,
            "keepFileFirst" to done.keepFileFirst, "undo" to done.undo?.toMap(),
        )
    }

    fun deleteFile(importId: String): Map<String, Any?> {
        val uri = synchronized(lock) { applied?.takeIf { it.first == importId }?.second } ?: fail(PwCode.IMPORT_GONE)
        val result = when (files.delete(uri)) {
            FileDelete.DELETED -> "deleted"
            FileDelete.NOT_ALLOWED -> "notAllowed"
            FileDelete.FAILED -> "failed"
        }
        return mapOf("result" to result)
    }

    fun drop(importId: String): Unit = synchronized(lock) {
        if (waiting?.id == importId) waiting = null
        if (applied?.first == importId) applied = null
    }

    fun clear(): Unit = synchronized(lock) {
        waiting = null
        applied = null
    }

    private fun get(importId: String): Open = synchronized(lock) { waiting?.takeIf { it.id == importId } } ?: fail(PwCode.IMPORT_GONE)
    private fun map(o: Open): Map<String, Any?> = linkedMapOf<String, Any?>("importId" to o.id).also { it.putAll(o.preview.toMap()) }
}
