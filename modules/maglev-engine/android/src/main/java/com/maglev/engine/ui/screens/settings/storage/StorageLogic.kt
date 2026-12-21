package com.maglev.engine.ui.screens.settings.storage

import com.maglev.engine.ui.data.SORT_CATEGORY_IDS
import com.maglev.engine.ui.data.SortFolderValidation
import com.maglev.engine.ui.data.UiDownloadFolder
import com.maglev.engine.ui.data.UiStorageStatus
import com.maglev.engine.ui.data.UiTypeFolder
import com.maglev.engine.ui.data.defaultSortFolder

/**
 * The pure decisions of Settings › Storage, kept out of the composable so JUnit can check them:
 * which banner wins, what the folder line says, and the rename sheet's error text. Each one is a
 * rule in app/settings/storage.tsx.
 */

/** A path as the screen shows it: the storage root dropped (friendlyPath in SettingsParts.tsx). */
internal fun friendlyPath(path: String): String {
    val withoutRoot =
        when {
            path.startsWith("/storage/emulated/0/") -> path.removePrefix("/storage/emulated/0/")
            path.startsWith("/storage/emulated/0") -> path.removePrefix("/storage/emulated/0")
            path.startsWith("/sdcard/") -> path.removePrefix("/sdcard/")
            path.startsWith("/sdcard") -> path.removePrefix("/sdcard")
            else -> path
        }
    return withoutRoot.ifEmpty { path }
}

/**
 * The folder row's second line: the picked folder's own name, or the engine's path, made
 * friendly, when the default one is in use.
 */
internal fun rootDisplay(folder: UiDownloadFolder?, statusPath: String?, defaultPath: String): String =
    folder?.displayName ?: friendlyPath(statusPath?.takeIf { it.isNotEmpty() } ?: defaultPath)

/** The name the unwritable-folder banner says the files fall back into. */
internal fun rootLeaf(folder: UiDownloadFolder?, rootDisplay: String): String =
    (folder?.displayName ?: rootDisplay).split('/', '\\').filter { it.isNotEmpty() }.lastOrNull() ?: StorageCopy.fallbackLeaf

/** The caption under the folder card: where the files really land. */
internal fun folderCaption(folder: UiDownloadFolder?): String =
    when {
        folder == null -> StorageCopy.defaultFolderCaption
        folder.mode == "staging" -> StorageCopy.stagingCaption
        else -> StorageCopy.directCaption
    }

/** The first type folder the engine can't write into, only while Sort by type is on and the root works. */
internal fun unwritableFolder(status: UiStorageStatus?, sortEnabled: Boolean): UiTypeFolder? =
    if (sortEnabled && status?.safLost != true && status?.fallback != true) status?.typeFolders?.firstOrNull { !it.usable } else null

/** Which of the three storage banners the screen shows; the first that applies wins. */
internal enum class StorageBannerKind { AccessLost, Fallback, Unwritable }

internal data class StorageBanner(val kind: StorageBannerKind, val folder: UiTypeFolder? = null)

internal fun storageBanner(status: UiStorageStatus?, sortEnabled: Boolean): StorageBanner? =
    when {
        status?.safLost == true -> StorageBanner(StorageBannerKind.AccessLost)
        status?.fallback == true -> StorageBanner(StorageBannerKind.Fallback)
        else -> unwritableFolder(status, sortEnabled)?.let { StorageBanner(StorageBannerKind.Unwritable, it) }
    }

/** The error banner's kind: which action Retry runs. */
internal enum class StorageErrorKind { Pick, Reset }

internal data class StorageError(val kind: StorageErrorKind, val message: String)

/**
 * The rename field's error, only once the field was touched. Null when the name is fine or the
 * person hasn't typed yet, as the RN sheet.
 */
internal fun renameError(validation: SortFolderValidation, touched: Boolean): String? {
    if (!touched || validation is SortFolderValidation.Ok) return null
    return when (validation) {
        SortFolderValidation.Empty -> StorageCopy.renameEmptyError
        is SortFolderValidation.Taken -> StorageCopy.renameTakenError(validation.takenName)
        is SortFolderValidation.Ok -> null
    }
}

/** The "Use default" button shows only while the folder isn't already the default, ignoring case. */
internal fun showUseDefault(currentName: String, defaultName: String): Boolean =
    currentName.trim().lowercase() != defaultName.lowercase()

/** The name a type folder has now, or its default for a category the payload misses. */
internal fun typeFolderName(folders: Map<String, String>, id: String): String = folders[id] ?: defaultSortFolder(id)

/** Every type folder in the RN order, with its current name. */
internal fun typeFolderRows(folders: Map<String, String>): List<Pair<String, String>> =
    SORT_CATEGORY_IDS.map { it to typeFolderName(folders, it) }
