package com.maglev.engine.storage

import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import androidx.core.content.FileProvider
import androidx.documentfile.provider.DocumentFile
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException

/** Open, share and reveal files through FileProvider (POSIX paths) or document URIs (SAF). */
object FileActions {
    fun authority(context: Context) = context.packageName + ".maglev.fileprovider"

    /** Resolves a content URI for a torrent file (or candidate SAF relative paths), or null. */
    private fun resolveUri(context: Context, outputFolder: String, relPath: String, altSafPath: String? = null, treeExact: Boolean = false, treeUri: String? = null): Uri? {
        val f = File(outputFolder, relPath)
        if (f.exists()) {
            // A path no provider root covers falls through to the picked folder instead of failing the open.
            try {
                return FileProvider.getUriForFile(context, authority(context), f)
            } catch (_: IllegalArgumentException) {
            }
        }
        // [treeUri] is the folder a copy was saved in, which may not be the one picked now.
        val tree = treeUri ?: StorageManager.copyTree(context, outputFolder) ?: return null
        val parsed = Uri.parse(tree)
        if (!altSafPath.isNullOrEmpty()) {
            SafStorageManager.findInTree(context, parsed, altSafPath)?.uri?.let { return it }
        }
        // [treeExact]: Maglev recorded where it saved this file, so a file of the same name elsewhere is not it.
        if (treeExact) return null
        return SafStorageManager.findInTree(context, parsed, relPath)?.uri
    }

    /** What [open] did. */
    sealed class OpenResult {
        object Opened : OpenResult()
        /** The file is fine but no installed app handles its type. */
        object NoApp : OpenResult()
        /** The file is missing; [message] is plain English. */
        data class Failed(val message: String) : OpenResult()
        /** The file may well be there, but Maglev can't read the folder it is in: the grant was revoked or the folder moved. */
        data class NoAccess(val message: String) : OpenResult()
        /** The system refused the hand-off to the other app. Says nothing about Maglev's folder access. */
        object Refused : OpenResult()
    }

    fun open(context: Context, outputFolder: String, relPath: String, altSafPath: String? = null, treeExact: Boolean = false, treeUri: String? = null): OpenResult {
        val uri = resolveUri(context, outputFolder, relPath, altSafPath, treeExact, treeUri)
            ?: return if (folderGrantLost(context, outputFolder, relPath, treeUri)) OpenResult.NoAccess("Maglev can't read that folder") else OpenResult.Failed("File not found")
        return view(context, uri, relPath)
    }

    /** Opens a document by its URI (the copy Maglev made in the user's folder). */
    fun openUri(context: Context, uri: Uri, name: String): OpenResult = view(context, uri, name)

    /** The file isn't on a POSIX path and the folder it would be in is a picked folder Maglev no longer holds a grant for. */
    private fun folderGrantLost(context: Context, outputFolder: String, relPath: String, treeUri: String?): Boolean {
        if (File(outputFolder, relPath).exists()) return false
        val tree = treeUri ?: StorageManager.copyTree(context, outputFolder) ?: return false
        return !SafStorageManager.hasPersistedPermission(context, Uri.parse(tree))
    }

    /**
     * ACTION_VIEW with the file's own type and a read grant, so the system picks the app. An APK with this type
     * opens the system installer, which shows its own confirm screen: nothing installs silently. From Android 8,
     * when Maglev may not install apps yet, the installer itself says so and offers a Settings button, then carries
     * on with the install once the user switches it on, so there is no check here.
     * https://developer.android.com/reference/android/content/Intent#ACTION_VIEW
     * https://developer.android.com/reference/android/Manifest.permission#REQUEST_INSTALL_PACKAGES
     */
    private fun view(context: Context, uri: Uri, name: String): OpenResult {
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, SafStorageManager.intentMimeFor(name))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            OpenResult.Opened
        } catch (_: ActivityNotFoundException) {
            OpenResult.NoApp
        } catch (_: SecurityException) {
            OpenResult.Refused
        }
    }

    fun shareFile(context: Context, outputFolder: String, relPath: String, altSafPath: String? = null, treeExact: Boolean = false, treeUri: String? = null): String? {
        val uri = resolveUri(context, outputFolder, relPath, altSafPath, treeExact, treeUri) ?: return "File not found"
        val send = Intent(Intent.ACTION_SEND)
            .setType(SafStorageManager.intentMimeFor(relPath))
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return start(context, chooser, "Sharing is not available")
    }

    /** Shares a document by its URI (the copy Maglev made in the user's folder). Null on success, else a plain message. */
    fun shareUri(context: Context, uri: Uri, name: String): String? {
        val send = Intent(Intent.ACTION_SEND)
            .setType(SafStorageManager.intentMimeFor(name))
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return start(context, chooser, "Sharing is not available")
    }

    internal data class ShareSource(
        val folder: String,
        val path: String,
        val length: Long?,
        val tree: String? = null,
        val treePath: String? = null,
        val savedUri: Uri? = null,
        val torrentProof: SafStorageManager.TorrentDocumentProof? = null,
    )

    internal enum class ShareResult { Launched, Missing, NoAccess, Refused }

    /** Read every selected file before handing the exact URI set to Android. */
    internal fun shareSelection(context: Context, files: List<ShareSource>): ShareResult {
        val cache = SafStorageManager.SafDocumentCache()
        val uris = ArrayList<Uri>(files.size)
        val seen = HashSet<Uri>()
        val types = ArrayList<String>(files.size)
        try {
            for (file in files) {
                val (uri, name) = shareSourceUri(context, file, cache)
                if (!seen.add(uri)) return ShareResult.Missing
                val descriptor = context.contentResolver.openAssetFileDescriptor(uri, "r")
                    ?: return ShareResult.NoAccess
                descriptor.use {
                    if (it.length >= 0 && file.length != null && it.length != file.length) {
                        return ShareResult.Missing
                    }
                }
                uris.add(uri)
                types.add(SafStorageManager.intentMimeFor(name))
            }
        } catch (_: FileNotFoundException) {
            return ShareResult.Missing
        } catch (_: SecurityException) {
            return ShareResult.NoAccess
        } catch (_: IOException) {
            return ShareResult.NoAccess
        } catch (_: RuntimeException) {
            return ShareResult.NoAccess
        }
        if (uris.isEmpty()) return ShareResult.Missing

        val send = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE)
            .setType(ShareSelection.commonMime(types))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (uris.size == 1) {
            send.putExtra(Intent.EXTRA_STREAM, uris.first())
        } else {
            send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        }
        val clip = ClipData.newRawUri(null, uris.first())
        for (uri in uris.drop(1)) clip.addItem(ClipData.Item(uri))
        send.clipData = clip
        return try {
            context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            ShareResult.Launched
        } catch (_: RuntimeException) {
            ShareResult.Refused
        }
    }

    private fun shareSourceUri(
        context: Context,
        source: ShareSource,
        cache: SafStorageManager.SafDocumentCache,
    ): Pair<Uri, String> {
        if (!ShareSelection.isRelativePath(source.path)) throw FileNotFoundException()
        source.savedUri?.let { uri ->
            if (uri.scheme != "content" || !DocumentsContract.isDocumentUri(context, uri)) {
                throw FileNotFoundException()
            }
            val tree = DocumentsContract.buildTreeDocumentUri(
                requireNotNull(uri.authority), DocumentsContract.getTreeDocumentId(uri),
            )
            requireShareGrant(context, tree)
            val type = context.contentResolver.getType(uri)
            if (type == DocumentsContract.Document.MIME_TYPE_DIR) throw FileNotFoundException()
            return uri to source.path
        }

        if (source.treePath != null) return shareTorrentDocument(context, source, cache)

        val root = File(source.folder)
        if (!root.isAbsolute) throw FileNotFoundException()
        val local = File(root.canonicalFile, source.path)
        // FileProvider canonicalizes its input. A replaced symlink must not grant a different file.
        if (local != local.canonicalFile || !local.isFile ||
            (source.length != null && local.length() != source.length)
        ) throw FileNotFoundException()
        if (!local.canRead()) throw SecurityException()
        return try {
            FileProvider.getUriForFile(context, authority(context), local) to source.path
        } catch (_: IllegalArgumentException) {
            throw SecurityException()
        }
    }

    private fun shareTorrentDocument(
        context: Context,
        source: ShareSource,
        cache: SafStorageManager.SafDocumentCache,
    ): Pair<Uri, String> {
        val tree = source.tree?.let(Uri::parse) ?: throw FileNotFoundException()
        val path = source.treePath?.takeIf(ShareSelection::isRelativePath) ?: throw FileNotFoundException()
        requireShareGrant(context, tree)
        source.torrentProof?.let { proof ->
            val uri = Uri.parse(proof.uri)
            if (uri.scheme != "content" || uri.authority != tree.authority ||
                DocumentsContract.getTreeDocumentId(uri) != DocumentsContract.getTreeDocumentId(tree) ||
                !SafStorageManager.proofHolds(context, proof)
            ) throw FileNotFoundException()
            return uri to path
        }
        val documentRoot = cache.root(context, tree) ?: throw FileNotFoundException()
        if (!documentRoot.canRead()) throw SecurityException()
        val doc = exactDirectory(documentRoot, path) { parent, segment ->
            cache.findChildExact(context, parent, parent.uri.toString(), segment)?.node
        } ?: throw FileNotFoundException()
        if (!doc.isFile || (source.length != null && doc.length() != source.length)) throw FileNotFoundException()
        return doc.uri to path
    }

    private fun requireShareGrant(context: Context, tree: Uri) {
        if (context.contentResolver.persistedUriPermissions.none { it.uri == tree && it.isReadPermission }) {
            throw SecurityException()
        }
    }

    /** Shares a file at a POSIX path the FileProvider covers. Returns null on success or a plain-English error. */
    fun shareLocalFile(context: Context, file: File, mime: String): String? {
        val uri = try {
            FileProvider.getUriForFile(context, authority(context), file)
        } catch (_: IllegalArgumentException) {
            return "Sharing is not available for this folder"
        }
        val send = Intent(Intent.ACTION_SEND)
            .setType(mime)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return start(context, chooser, "Sharing is not available")
    }

    /** Destination captured before leaving the engine thread. Access and existence are checked at handoff. */
    sealed interface FolderLocation {
        data class Local(val path: String) : FolderLocation

        /**
         * [document] is the directory the files were saved in. Another one with its name is not opened instead.
         * [own]: the folder was made for this download, so once it is deleted that is said and Downloads isn't opened.
         */
        data class Tree(val uri: String, val parent: String, val document: String? = null, val own: Boolean = false) : FolderLocation
    }

    /** A picker launched here only reveals a location. Its result never changes the saved grant or default. */
    fun openFolder(context: Context, location: FolderLocation?): String? {
        fun launch(intent: Intent) = start(context, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), "") == null
        fun granted(tree: String) =
            context.contentResolver.persistedUriPermissions.any { it.isReadPermission && it.uri.toString() == tree }
        fun directory(tree: String, parent: String): Uri? {
            val saved = (location as? FolderLocation.Tree)?.document
            return folderDocumentUri(context, tree, parent)?.takeIf { saved == null || it.toString() == saved }
        }
        if (folderGone(location, ::granted, ::directory)) return "Folder not found"
        val opened = revealFolder(
            Build.VERSION.SDK_INT,
            location,
            localUri = { SafStorageManager.documentUriForPath(it) },
            granted = ::granted,
            directory = ::directory,
            view = { uri ->
                launch(Intent(Intent.ACTION_VIEW).setDataAndType(uri, DocumentsContract.Document.MIME_TYPE_DIR)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            },
            picker = { uri -> launch(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).putExtra(DocumentsContract.EXTRA_INITIAL_URI, uri)) },
            downloads = { launch(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS)) },
        )
        return if (opened) null else "No file manager could open this folder"
    }

    /** A download's own folder was deleted: Maglev still has access to the place it was in, and it isn't there. */
    internal fun folderGone(location: FolderLocation?, granted: (String) -> Boolean, directory: (String, String) -> Any?): Boolean {
        if (location !is FolderLocation.Tree || !location.own) return false
        return try {
            granted(location.uri) && directory(location.uri, location.parent) == null
        } catch (_: Exception) {
            false
        }
    }

    internal fun <T : Any> revealFolder(
        api: Int,
        location: FolderLocation?,
        localUri: (String) -> T?,
        granted: (String) -> Boolean,
        directory: (String, String) -> T?,
        view: (T) -> Boolean,
        picker: (T) -> Boolean,
        downloads: () -> Boolean,
    ): Boolean = reveal(api, resolve = {
        try {
            when (location) {
                is FolderLocation.Local -> location.path.takeIf { File(it).isDirectory }?.let(localUri)
                is FolderLocation.Tree -> if (granted(location.uri)) directory(location.uri, location.parent) else null
                null -> null
            }
        } catch (_: Exception) {
            null
        }
    }, view, picker, downloads)

    /** Before Android 10 Files can accept a directory VIEW and crash after startActivity returns. */
    internal fun <T : Any> reveal(
        api: Int,
        resolve: () -> T?,
        view: (T) -> Boolean,
        picker: (T) -> Boolean,
        downloads: () -> Boolean,
    ): Boolean {
        val target = if (api >= Build.VERSION_CODES.Q) resolve() else null
        return (target != null && (view(target) || picker(target))) || downloads()
    }

    /** A missing one-off binding must never redirect to another tree. */
    internal fun stagedFolder(
        root: String,
        folder: String,
        recorded: String?,
        binding: (String) -> String?,
        defaultTree: () -> String?,
        parent: (String) -> String?,
    ): FolderLocation.Tree? {
        val prefix = "$root/.picked/"
        val tree = when {
            recorded != null -> recorded
            folder == "$root/.picked" -> null
            folder.startsWith(prefix) -> folder.removePrefix(prefix).substringBefore('/').takeIf { it.isNotBlank() }?.let(binding)
            else -> defaultTree()
        } ?: return null
        val relative = parent(tree) ?: return null
        return FolderLocation.Tree(tree, relative)
    }

    /** A multi-file torrent can span several subfolders. Reveal their deepest shared directory. */
    internal fun commonParent(paths: Collection<String>): String? {
        var common: List<String>? = null
        for (path in paths) {
            val parts = path.split('/')
            if (parts.any { it.isEmpty() || it == "." || it == ".." }) return null
            val parent = parts.dropLast(1)
            common = common?.takeWhileIndexedPrefix(parent) ?: parent
        }
        return common?.joinToString("/")
    }

    /** Compare whole directory names so Movies and Movies (1) remain distinct. */
    private fun List<String>.takeWhileIndexedPrefix(other: List<String>): List<String> {
        var n = 0
        while (n < size && n < other.size && this[n] == other[n]) n++
        return take(n)
    }

    /** A missing recorded folder must never redirect to a sibling that differs only in case. */
    internal fun <D : Any> exactDirectory(root: D, path: String, child: (D, String) -> D?): D? {
        if (path.isEmpty()) return root
        var current = root
        for (segment in path.split('/')) {
            if (segment.isEmpty() || segment == "." || segment == "..") return null
            current = child(current, segment) ?: return null
        }
        return current
    }

    /** Read the receipt, binding and actual names before making any calls to the document provider. */
    fun captureFolder(context: Context, outputFolder: String, key: String, old: Boolean = false): FolderLocation? {
        if (!StorageManager.isStagingPath(context, outputFolder)) return FolderLocation.Local(outputFolder)
        // A published or reopened receipt belongs to this exact staging folder.
        val receipt = StorageManager.publishedTree(context, key, outputFolder)
            ?: StorageManager.reopenedTree(context, key, outputFolder)
        val binding: (String) -> String? = { context.getSharedPreferences("maglev_storage", Context.MODE_PRIVATE).getString("picked:$it", null) }
        if (old) {
            // The same torrent ID may now refer to files in a different tree.
            return stagedFolder(
                StorageManager.stagingDir(context).absolutePath, outputFolder, receipt,
                binding = binding, defaultTree = { null }, parent = { "" },
            )
        }
        val copied = if (receipt == null) StorageManager.copiedUri(context, key)?.let(Uri::parse) else null
        val recorded = receipt ?: if (copied != null) {
            try {
                DocumentsContract.buildTreeDocumentUri(copied.authority, DocumentsContract.getTreeDocumentId(copied)).toString()
            } catch (_: IllegalArgumentException) {
                return null
            }
        } else StorageManager.copiedFilesTree(context, key)
        return stagedFolder(
            StorageManager.stagingDir(context).absolutePath, outputFolder, recorded,
            binding = binding,
            defaultTree = {
                StorageManager.copyTree(context, outputFolder)?.takeIf { candidate ->
                    !StorageManager.wasCopied(context, key) || StorageManager.wasCopiedIn(context, key, candidate)
                }
            },
            parent = { tree ->
                val files = StorageManager.copiedFilesIn(context, key, tree)
                when {
                    !files.isNullOrEmpty() -> commonParent(files.values)
                    recorded == null && !StorageManager.wasCopiedIn(context, key, tree) -> ""
                    else -> StorageManager.copiedPrefix(context, key).orEmpty()
                }
            },
        )
    }

    /** Resolve the provider's actual directory without creating a missing folder or parsing opaque document ids. */
    private fun folderDocumentUri(context: Context, tree: String, parent: String): Uri? {
        val root = DocumentFile.fromTreeUri(context, Uri.parse(tree)) ?: return null
        val directory = exactDirectory(root, parent) { dir, name ->
            dir.findFile(name)?.takeIf { it.name == name && it.isDirectory }
        } ?: return null
        return directory.uri.takeIf { directory.isDirectory }
    }

    private fun start(context: Context, intent: Intent, notFound: String): String? {
        return try {
            context.startActivity(intent)
            null
        } catch (_: ActivityNotFoundException) {
            notFound
        } catch (e: SecurityException) {
            e.message ?: "Access denied"
        }
    }
}