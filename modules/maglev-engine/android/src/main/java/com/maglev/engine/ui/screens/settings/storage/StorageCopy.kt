package com.maglev.engine.ui.screens.settings.storage

/**
 * Every string Settings › Storage shows, ported 1:1 from app/settings/storage.tsx and the shared
 * copies it reads (constants/copy.ts: sortByTypeCopy, savedFoldersCopy, banners.storage,
 * notices.storage and notices.inline; components/settings/RenameTypeFolderSheet.tsx).
 * scripts/test-compose-storage.js checks each one against the TypeScript source.
 */
internal object StorageCopy {
    const val title = "Storage"

    // The storage status banners (banners.storage).
    const val accessLostTitle = "Folder access lost"
    const val accessLostBody = "Maglev can no longer write to your chosen folder."
    const val pickAgain = "Pick again"
    const val fallbackTitle = "Files are saved in app storage"
    const val fallbackBody = "Choose a folder to save them where your file manager can see them."
    const val chooseFolder = "Choose folder"
    const val retry = "Retry"

    // The download folder card and its buttons.
    const val downloadFolder = "Download folder"
    const val changeFolder = "Change folder"
    const val useDefaultFolder = "Use default folder"
    const val defaultFolderCaption = "Files are saved to the default folder."
    const val stagingCaption = "Files are copied there when they finish."
    const val directCaption = "Files are saved straight to this folder."
    /** The last piece of the folder path when nothing better is known. */
    const val fallbackLeaf = "Maglev"

    // Sort by type (sortByTypeCopy).
    const val sortByType = "Sort by type"
    const val sortByTypeSubtitle = "New downloads go into a folder for their type, like Videos or Music."
    const val typeFolders = "Type folders"
    const val typeFoldersCaption = "Only new downloads. Files you have stay where they are."
    const val typeFoldersCaptionOff = "Turn on Sort by type to rename these."
    const val unwritableAction = "Rename"

    // Saved folders (savedFoldersCopy).
    const val savedFolders = "Saved folders"
    const val savedFoldersSubtitle = "Folders you picked for one download"

    // Hide from gallery.
    const val hideFromGallery = "Hide from gallery"
    const val hideFromGallerySubtitle = "Gallery apps won't list Maglev's downloads."
    const val hideFromGalleryCaption = "Turn it off and new files show in gallery apps at once. Older ones can take a while to appear."

    // The rename sheet (sortByTypeCopy.renameSheet).
    const val renameLabel = "Folder name"
    const val renameHelp = "Files already in the old folder stay there."
    const val rename = "Rename"
    const val cancel = "Cancel"
    const val renameEmptyError = "Enter a folder name."

    // Notices (notices.storage) and the inline errors the screen sets.
    const val folderUpdated = "Download folder updated."
    const val defaultFolderRestored = "Using the default download folder."
    const val folderPickerFailed = "Couldn't open the folder picker. Try again."
    const val defaultFolderFailed = "Couldn't reset the download folder. Try again."

    /** The per-type subtitles (sortByTypeCopy.subtitles). */
    val subtitles: Map<String, String> =
        mapOf(
            "videos" to "Films, episodes, clips and subtitles",
            "music" to "Songs, albums, audio-only downloads",
            "documents" to "PDFs, books, text and office files",
            "archives" to "Zip, RAR, 7z and disc images",
            "apps" to "APK files",
            "images" to "Photos and pictures",
            "other" to "Anything else",
        )

    /** The rename sheet's line under the title (sortByTypeCopy.examples). */
    val examples: Map<String, String> =
        mapOf(
            "videos" to "Goes here: mp4, mkv, avi, mov and more.",
            "music" to "Goes here: mp3, flac, m4a, opus and more.",
            "documents" to "Goes here: pdf, epub, docx, txt and more.",
            "archives" to "Goes here: zip, rar, 7z, iso and more.",
            "apps" to "Goes here: apk, xapk, apks, aab and more.",
            "images" to "Goes here: jpg, png, webp, heic and more.",
            "other" to "Goes here: bin, cue and anything else.",
        )

    fun renameTitle(folderName: String): String = "Rename the $folderName folder"

    fun renameTakenError(otherName: String): String = "$otherName already uses this name."

    fun useDefault(defaultName: String): String = "Use \"$defaultName\""

    fun unwritableTitle(folderName: String): String = "$folderName folder can't be used"

    fun unwritableBody(rootName: String): String =
        "New downloads for this type go straight into $rootName instead. Rename the folder or check it in Files."

    fun subtitle(id: String): String = subtitles[id] ?: ""

    fun example(id: String): String = examples[id] ?: ""
}
