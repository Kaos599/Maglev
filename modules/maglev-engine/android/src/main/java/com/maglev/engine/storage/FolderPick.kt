package com.maglev.engine.storage

import android.content.Context
import android.net.Uri
import com.maglev.engine.EngineHost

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
        val picked = savePickedDownloadFolder(context, tree, saveAsDefault)
        if (saveAsDefault) EngineHost.emitStorageStatus(probeTypes = true)
        return linkedMapOf(
            "ok" to true,
            "uri" to picked.uri,
            "displayName" to picked.displayName,
            "mode" to picked.mode,
            "path" to picked.path,
            "permissionPersisted" to picked.permissionPersisted,
        )
    }
}
