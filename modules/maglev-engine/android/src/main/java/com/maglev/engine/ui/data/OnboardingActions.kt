package com.maglev.engine.ui.data

import android.content.Context
import android.net.Uri
import com.maglev.engine.EngineHost
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.storage.GalleryHide
import com.maglev.engine.storage.SafStorageManager
import com.maglev.engine.storage.StorageManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * The onboarding steps' Android side, kept apart from the pure payload rules in
 * OnboardingState.kt so those run on the JVM: the folder picker's storage save and the
 * new-feature marker.
 */

/**
 * Saves a folder picked with the system tree picker: the persisted permission, the writable path
 * and mode, the storage prefs the engine reads, the gallery marker and one storage status event.
 * These are the same calls MaglevEngineModule's picker makes on its result; the caller then writes
 * the settings payload mirror with [onboardingJson].
 */
internal suspend fun savePickedFolder(context: Context, tree: Uri): DownloadFolder? =
    withContext(Dispatchers.IO) {
        try {
            SafStorageManager.takePersistablePermission(context, tree)
            val path = SafStorageManager.treeToPosixPath(tree)
            val direct = path != null && StorageManager.probeWritable(File(path))
            val mode = if (direct) "direct" else "staging"
            val name = SafStorageManager.displayName(context, tree)
            StorageManager.saveCustomFolder(context, tree.toString(), if (direct) path else null, mode, name)
            GalleryHide.apply(context)
            EngineHost.emitStorageStatus(probeTypes = true)
            DownloadFolder(tree.toString(), name, mode)
        } catch (_: Exception) {
            null
        }
    }

/** utils/prefs/highlights.ts KEY. */
internal const val HIGHLIGHTS_SEEN_KEY = "highlights.lastSeenVersion"

/**
 * A first install never sees the new-feature sheet: the installed version is marked seen.
 * Same key and rule as setLastSeenVersion in utils/prefs/highlights.ts.
 */
internal fun markHighlightsSeen(context: Context) {
    val version =
        try {
            context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
        } catch (_: Exception) {
            ""
        }
    if (version.isNotBlank()) KvStore.set(context, HIGHLIGHTS_SEEN_KEY, version)
}
