package com.maglev.engine.storage

import android.content.Context
import android.net.Uri
import java.io.File

/** What the system folder picker answered with, and what was saved from it. */
internal data class PickedDownloadFolder(
    /** The tree the person chose. */
    val uri: String,
    /** Its display name, for Settings. */
    val displayName: String,
    /** "direct" when Maglev can write the folder's path itself, else "staging". */
    val mode: String,
    /** The POSIX path when it is direct, else null. */
    val path: String?,
    /** Whether the grant survived a restart. */
    val permissionPersisted: Boolean,
)

/**
 * Saves a tree the person picked in the system folder picker: takes the persistable grant,
 * probes the folder, records it as the download folder when [saveAsDefault], and re-checks the
 * gallery hiding. Blocking (it probes the disk), so call it off the main thread.
 *
 * One implementation for the React bridge (`pickDownloadFolder`) and the Compose engine-error
 * screen, so the two pickers can never disagree about what a chosen folder means. The caller
 * emits the storage status event (EngineHost owns it).
 */
internal fun savePickedDownloadFolder(context: Context, tree: Uri, saveAsDefault: Boolean): PickedDownloadFolder {
    val persisted = SafStorageManager.takePersistablePermission(context, tree)
    val path = SafStorageManager.treeToPosixPath(tree)
    val direct = path != null && StorageManager.probeWritable(File(path))
    val mode = if (direct) "direct" else "staging"
    val name = SafStorageManager.displayName(context, tree)
    if (saveAsDefault) {
        StorageManager.saveCustomFolder(context, tree.toString(), if (direct) path else null, mode, name)
        // The folder changed: re-check the .nomedia.
        GalleryHide.apply(context)
    }
    return PickedDownloadFolder(tree.toString(), name, mode, if (direct) path else null, persisted)
}
