package com.maglev.engine.storage

import android.content.Context
import android.net.Uri
import com.maglev.engine.EngineHost
import java.io.File

/**
 * What both folder pickers do with a chosen tree: the React Native module's onActivityResult and
 * the Compose screen's document-tree launcher. One implementation, so a folder picked from
 * either UI gets the same permission, mode and saved state.
 */
internal object FolderPick {
    /**
     * Persists access to [tree], and when [saveAsDefault] saves it as the download folder: the
     * native copy, the `.nomedia` re-check and a fresh storage status. Returns the picker's
     * answer: `ok`, `uri`, `displayName`, `mode`, `path` and `permissionPersisted`.
     */
    suspend fun apply(context: Context, tree: Uri, saveAsDefault: Boolean): Map<String, Any?> {
        val persisted = SafStorageManager.takePersistablePermission(context, tree)
        val path = SafStorageManager.treeToPosixPath(tree)
        val direct = path != null && StorageManager.probeWritable(File(path))
        val mode = if (direct) "direct" else "staging"
        val name = SafStorageManager.displayName(context, tree)
        if (saveAsDefault) {
            StorageManager.saveCustomFolder(context, tree.toString(), if (direct) path else null, mode, name)
            // The folder changed: re-check the .nomedia the gallery setting owns.
            GalleryHide.apply(context)
        }
        val answer: Map<String, Any?> =
            linkedMapOf(
                "ok" to true,
                "uri" to tree.toString(),
                "displayName" to name,
                "mode" to mode,
                "path" to (if (direct) path else null),
                "permissionPersisted" to persisted,
            )
        if (saveAsDefault) EngineHost.emitStorageStatus(probeTypes = true)
        return answer
    }
}
