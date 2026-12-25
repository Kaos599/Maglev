package com.maglev.engine.storage

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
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

    private fun declared(c: Context): Boolean = declared ?: try {
        @Suppress("DEPRECATION")
        val asked = c.packageManager.getPackageInfo(c.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions
        (asked?.contains(PERMISSION) == true).also { declared = it }
    } catch (_: Exception) {
        false
    }

    fun granted(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()

    fun state(c: Context): String = when {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !declared(c) -> UNAVAILABLE
        granted() -> ON
        else -> OFF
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

    /** False when a download in [folder] would be refused by Android. The folder itself exists. */
    fun reachable(folder: String): Boolean = reachable(folder, Build.VERSION.SDK_INT, granted()) {
        // Asked afresh: an answer from before the access changed must not let a held download go.
        StorageManager.probeNow(File(it))
    }

    internal fun reachable(folder: String, sdk: Int, granted: Boolean, writable: (String) -> Boolean): Boolean =
        sdk < Build.VERSION_CODES.R || granted || !needs(folder) || writable(folder)
}
