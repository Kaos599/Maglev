package com.maglev.engine.storage

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.File

/**
 * Android's "all files access" (Android 11 and later). Without it an app can make files by path only inside Download and
 * Documents, so any other picked folder needs a second copy. A build can leave the permission out of its manifest
 * (plugins/withAllFilesAccess.js); the access is then never offered.
 */
object AllFilesAccess {
    const val PERMISSION = "android.permission.MANAGE_EXTERNAL_STORAGE"
    const val UNAVAILABLE = "unavailable"
    const val OFF = "off"
    const val ON = "on"

    /** Where every app may make files of any type. "Android" holds the app's own folders. */
    private val OPEN_TO_ALL = setOf("download", "documents", "android")

    @Volatile private var declared: Boolean? = null

    private fun declared(c: Context): Boolean = declared ?: run {
        @Suppress("DEPRECATION")
        val asked = c.packageManager.getPackageInfo(c.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions
        (asked?.contains(PERMISSION) == true).also { declared = it }
    }

    fun granted(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()

    fun state(c: Context): String = state(Build.VERSION.SDK_INT, { declared(c) }, ::granted)

    internal fun state(sdk: Int, declared: () -> Boolean, granted: () -> Boolean): String = try {
        when {
            sdk < Build.VERSION_CODES.R || !declared() -> UNAVAILABLE
            granted() -> ON
            else -> OFF
        }
    } catch (_: Exception) {
        // Android may answer on the next foreground check. A failed query is no evidence of an exemption.
        OFF
    }

    /** True for a folder in shared storage where Android 11 and later refuses new files without the access. */
    fun needs(path: String): Boolean {
        val parts = path.split('/').filter { it.isNotEmpty() }
        if (parts.firstOrNull() != "storage" || parts.size < 2) return false
        // /storage/emulated/<user>/... and /storage/self/primary/... name the phone, /storage/<card>/... a card.
        val top = parts.getOrNull(if (parts[1] == "emulated" || parts[1] == "self") 3 else 2) ?: return true
        return top.lowercase() !in OPEN_TO_ALL
    }

    /** What to save for a picked folder: written directly once the access is there and a file can really be made. */
    internal fun writesDirectly(path: String?, granted: Boolean, writable: (String) -> Boolean): Boolean =
        path != null && granted && writable(path)

    /**
     * True when Android refuses new files in [folder] for want of the access. Files that are there stay readable and
     * writable, so only a new one tells. Any other failure, such as a read-only card, is not the access's to mend, and the
     * engine judges the same way (folder_access.rs).
     */
    fun closed(folder: String): Boolean = closed(folder, Build.VERSION.SDK_INT, granted()) { refusesNewFile(File(it)) }

    internal fun closed(folder: String, sdk: Int, granted: Boolean, refuses: (String) -> Boolean): Boolean =
        sdk >= Build.VERSION_CODES.R && !granted && needs(folder) && refuses(folder)

    internal fun isRefusal(errno: Int): Boolean = errno == EPERM || errno == EACCES

    /** A file call that failed, by path or through a folder's app. */
    internal fun isFileFailure(e: Throwable): Boolean = generateSequence(e) { it.cause }.take(5)
        .any { it is SecurityException || it is java.io.IOException || it is ErrnoException }

    /**
     * Runs [work] where nothing above it catches what it throws. A folder can close between a check and the call: a failed
     * file call then ends only this work, after [failed]. Anything else is a bug and still shows as one. Caught here and
     * not by a thread's own handler, because Android counts what reaches that one as a crash.
     */
    internal inline fun catchingFileFailure(failed: () -> Unit = {}, work: () -> Unit) {
        try {
            work()
        } catch (e: Throwable) {
            if (!isFileFailure(e)) throw e
            // The class only: a read's own text can hold the account's cookies.
            Log.w("AllFilesAccess", "a file call failed: ${e.javaClass.simpleName}")
            failed()
        }
    }

    private const val EPERM = 1
    private const val EACCES = 13

    /**
     * The folder, or its nearest parent that is there, on the same drive. Null when the drive is not there: a card that is
     * out is not a closed folder, and Android refuses every file in /storage itself.
     */
    internal fun folderToTry(folder: String, isDir: (String) -> Boolean): String? {
        val parts = folder.split('/').filter { it.isNotEmpty() }
        val root = if (parts.getOrNull(1) == "emulated" || parts.getOrNull(1) == "self") 3 else 2
        return (parts.size downTo root).map { "/" + parts.take(it).joinToString("/") }.firstOrNull(isDir)
    }

    /** Tries in the folder or its nearest parent that is there, and makes no folder. */
    private fun refusesNewFile(folder: File): Boolean {
        val dir = folderToTry(folder.path) { File(it).isDirectory } ?: return false
        val probe = File(dir, ".maglev-write-test-${java.util.UUID.randomUUID()}")
        return try {
            val flags = OsConstants.O_CREAT or OsConstants.O_EXCL or OsConstants.O_WRONLY
            Os.close(Os.open(probe.absolutePath, flags, 384)) // 0600
            probe.delete()
            false
        } catch (e: ErrnoException) {
            isRefusal(e.errno)
        } catch (_: SecurityException) {
            true
        }
    }
}
