package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The engine's storage answer, as Settings › Storage shows it: the Kotlin side of the
 * `StorageStatus` type (MaglevEngine.types.ts) the `onStorageStatus` event carries.
 */
internal data class UiTypeFolder(val id: String, val name: String, val usable: Boolean)

internal data class UiStorageStatus(
    /** The folder Maglev writes to now. Empty when the engine has not answered yet. */
    val path: String = "",
    /** Maglev fell back to app storage because the chosen folder can't be used. */
    val fallback: Boolean = false,
    /** The chosen folder's permission is gone or the folder was deleted. */
    val safLost: Boolean = false,
    /** Why the latest move of a finished file into the chosen folder failed, while it is failing. */
    val copyError: String? = null,
    /** Each type folder and whether Maglev can write into it. */
    val typeFolders: List<UiTypeFolder> = emptyList(),
)

/** Maps one `onStorageStatus` body; null when the engine answered with a failure. */
internal fun storageStatusOf(body: Map<String, Any?>): UiStorageStatus? {
    if (body["ok"] == false) return null
    val folders =
        (body["typeFolders"] as? List<*>).orEmpty().mapNotNull { item ->
            val row = item as? Map<*, *> ?: return@mapNotNull null
            val id = row["id"] as? String ?: return@mapNotNull null
            UiTypeFolder(
                id = id,
                name = row["name"] as? String ?: id,
                // A row with no usability answer is assumed usable, as the engine does.
                usable = row["usable"] != false,
            )
        }
    return UiStorageStatus(
        path = body["path"] as? String ?: "",
        fallback = body["fallback"] == true,
        safLost = body["safLost"] == true,
        copyError = body["copyError"] as? String,
        typeFolders = folders,
    )
}

/**
 * The latest storage answer: the one the engine pushed, or the one a refresh read. It keeps no
 * copy of the settings; the folder the screen shows comes from [UiStorage].
 */
internal class StorageStatusStore {
    private val _status = MutableStateFlow<UiStorageStatus?>(null)
    val status: StateFlow<UiStorageStatus?> = _status.asStateFlow()

    /** One event; a failure answer leaves the last good status in place. */
    fun onStatus(body: Map<String, Any?>) {
        storageStatusOf(body)?.let { _status.value = it }
    }

    fun set(value: UiStorageStatus?) {
        _status.value = value
    }
}

/**
 * What Settings › Storage asks the host to do. The screen never reaches the engine itself:
 * the host owns the picker, the folder and the running session.
 */
internal interface StorageActions {
    /** Reads the engine's storage status; null when the engine isn't up. */
    suspend fun readStatus(): UiStorageStatus?

    /** Persists a picked folder tree as the download folder, or returns null when it was refused. */
    suspend fun applyPickedFolder(treeUri: String): UiDownloadFolder?

    /** Forgets the picked folder so the default one is used again. */
    suspend fun useDefaultFolder()

    /** Whether a `.nomedia` hides Maglev's files (Kotlin reads this setting itself). */
    fun setHideFromGallery(hidden: Boolean)

    /** Sort by type reaches the running engine's config. */
    fun setSortByType(enabled: Boolean, folders: Map<String, String>)
}

/** The saved folder list: absolute paths, no repeats, at most [SAVED_FOLDERS_MAX] (savedFolders.ts). */
internal const val SAVED_FOLDERS_MAX = 20
private const val MAX_PATH_LENGTH = 1024

/** An absolute path with one slash between segments and none at the end, or null (normalizeFolderPath). */
internal fun normalizeFolderPath(input: Any?): String? {
    val text = input as? String ?: return null
    val trimmed = text.trim()
    if (!trimmed.startsWith("/") || trimmed.length > MAX_PATH_LENGTH) return null
    if (trimmed.any { it.code < 0x20 || it.code == 0x7f }) return null
    val segments = trimmed.split('/').filter { it.isNotEmpty() }
    if (segments.isEmpty()) return null
    if (segments.any { it == "." || it == ".." }) return null
    return "/" + segments.joinToString("/")
}

/** Drops unusable paths, repeats and anything past the cap (sanitizeSavedFolders). */
internal fun sanitizeSavedFolders(raw: Any?): List<String> {
    val list = raw as? List<*> ?: return emptyList()
    val out = mutableListOf<String>()
    val seen = HashSet<String>()
    for (item in list) {
        val path = normalizeFolderPath(item) ?: continue
        if (!seen.add(path)) continue
        out.add(path)
        if (out.size >= SAVED_FOLDERS_MAX) break
    }
    return out
}

/**
 * The folder a person picked as the download target (MaglevSettings.types.ts
 * `DownloadFolder`), sanitized as the RN store reads it.
 */
internal data class UiDownloadFolder(
    val uri: String,
    val displayName: String,
    /** `direct` when Maglev writes there, `staging` when finished files are copied in. */
    val mode: String,
)

/**
 * The storage choices Settings › Storage shows, read from the one saved payload with the
 * React Native store's fallbacks (MaglevSettings.types.ts `StorageSettings` and
 * sortFolders.ts `sanitizeSortByType`).
 */
internal data class UiStorage(
    val downloadFolder: UiDownloadFolder? = null,
    /** Off unless the saved value says true, as sanitizeSortByType reads it. */
    val sortByTypeEnabled: Boolean = false,
    val sortFolders: Map<String, String> = DEFAULT_SORT_FOLDERS,
    val savedFolders: List<String> = emptyList(),
    val hideFromGallery: Boolean = false,
    /** The default download folder, shown when no custom one is picked. */
    val defaultPath: String = DEFAULT_STORAGE_PATH,
)

/** The engine's default download folder (DEFAULT_SETTINGS.storage.defaultPath). */
internal const val DEFAULT_STORAGE_PATH = "/storage/emulated/0/Download/Maglev"
/**
 * The storage choices of a saved body, with the same fallbacks as the React Native store:
 * an unreadable folder is none, folder names are cleaned and made distinct, saved folders are
 * filtered, and the two switches take the schema's defaults.
 */
internal fun storageOf(settings: Map<String, Any?>): UiStorage {
    val storage = settings["storage"] as? Map<*, *>
    val sort = sanitizeSortByType(storage?.get("sortByType") as? Map<*, *>)
    return UiStorage(
        downloadFolder = downloadFolderOf(settings["downloadFolder"]),
        sortByTypeEnabled = sort.enabled,
        sortFolders = sort.folders,
        savedFolders = sanitizeSavedFolders(storage?.get("savedFolders")),
        hideFromGallery = storage?.get("hideFromGallery") as? Boolean ?: false,
        defaultPath = storage?.get("defaultPath") as? String ?: DEFAULT_STORAGE_PATH,
    )
}

/** One saved folder, as sanitizeFolder in MaglevSettingsStore.ts reads it. */
private fun downloadFolderOf(raw: Any?): UiDownloadFolder? {
    val folder = raw as? Map<*, *> ?: return null
    val uri = folder["uri"] as? String
    if (uri.isNullOrEmpty()) return null
    return UiDownloadFolder(
        uri = uri,
        displayName = folder["displayName"] as? String ?: uri,
        mode = if (folder["mode"] == "staging") "staging" else "direct",
    )
}
