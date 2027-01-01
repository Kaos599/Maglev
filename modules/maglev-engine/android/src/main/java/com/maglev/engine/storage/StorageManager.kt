package com.maglev.engine.storage

import android.Manifest
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import androidx.core.content.ContextCompat
import java.io.File

/**
 * Where the engine writes new torrents. By default that is `Download/Maglev`, visible in file managers. A custom folder
 * is written directly when Maglev can write to its path, and otherwise staged and copied when the torrent completes.
 */
data class DownloadTarget(
    /** Absolute POSIX directory handed to Rust as the output folder. */
    val path: String,
    /** True when the public Download/Maglev folder was not usable. */
    val fallback: Boolean,
    /** Tree URI of the user's custom folder, or null. */
    val treeUri: String?,
    /** "default", "direct" or "staging". */
    val mode: String,
)

object StorageManager {
    private const val PREFS = "maglev_storage"
    private const val KEY_URI = "tree_uri"
    private const val DOWNLOAD_TREE_PREFIX = "download_tree:"
    private const val KEY_PATH = "tree_path"
    private const val KEY_MODE = "tree_mode"
    private const val KEY_NAME = "tree_name"
    private const val KEY_COPIED = "copied_ids"
    private const val KEY_FREED_AT_STOP = "freed_at_stop_ids"
    private const val KEY_SORT_FALLBACK = "saf_sort_fallback_ids"
    private const val PROBE_PREFIX = ".maglev_probe_"

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // The staging root in shared storage. Null until Android first gives that folder.
    @Volatile private var sharedStaging: String? = null

    private fun locateStaging(context: Context): File {
        val shared = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)?.let { File(it, "Staging") }
        // The private stand-in is never remembered: shared storage can come up a moment later. Once a writer had to use
        // it, what was remembered goes too, or the files written there would not count as staged.
        sharedStaging = shared?.absolutePath
        return shared ?: File(context.filesDir, "Staging")
    }

    /** App-private staging root. Seeding continues from here for staging-mode torrents. */
    fun stagingDir(context: Context): File = locateStaging(context).also { it.mkdirs() }

    /**
     * The path of [stagingDir], to compare with and never to write in. Android answers the lookup with a call to another
     * process and a look at the folder, and the poll asks several times for every finished row, so the answer is kept.
     */
    fun stagingRoot(context: Context): String = sharedStaging ?: locateStaging(context).absolutePath

    fun sessionDir(context: Context): File = File(context.filesDir, "session").also { it.mkdirs() }

    /** Resolving a path for Open folder must never recreate a deleted directory. */
    @Suppress("DEPRECATION")
    fun publicDownloadDir(): File = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Maglev")

    /** Public `Download/Maglev`, only when it exists or can be created, and a write probe passes. */
    fun resolveDefaultDownloadDir(context: Context): Pair<File, Boolean> {
        val canTryPublic = Build.VERSION.SDK_INT > Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
            PackageManager.PERMISSION_GRANTED
        if (canTryPublic) {
            try {
                val pub = publicDownloadDir()
                pub.mkdirs()
                if (probeWritable(pub)) return pub to false
            } catch (_: Exception) {
                // fall through to the app-specific folder
            }
        }
        val fallbackDir = File(
            context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir,
            "Maglev",
        )
        fallbackDir.mkdirs()
        return fallbackDir to true
    }

    /** A missing directory (null) may return before an unwritable one (false) needs another write probe. */
    private val probeCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Boolean?, Long>>()
    private const val PROBE_TTL_MS = 60_000L

    /**
     * True when a file can be written in [dir]. Cached per folder for a minute: each probe write in
     * shared storage makes MediaProvider log an error, and storage status is read often.
     */
    fun probeWritable(dir: File): Boolean {
        val key = dir.absolutePath
        val now = android.os.SystemClock.elapsedRealtime()
        return keptProbe(probeCache[key], now) { existsAsDirectory(dir) } ?: probeNow(dir)
    }

    /** The kept answer while it still counts. A card can be taken out at any moment, and its folder goes with it. */
    internal fun keptProbe(kept: Pair<Boolean?, Long>?, now: Long, isThere: () -> Boolean): Boolean? {
        val (ok, at) = kept ?: return null
        if (now - at >= PROBE_TTL_MS) return null
        return when (ok) {
            true -> true.takeIf { isThere() }
            false -> false
            null -> false.takeUnless { isThere() }
        }
    }

    /** Answers from before the access to files changed no longer count. */
    internal fun forgetProbes() = probeCache.clear()

    /** [probeWritable] without the cached answer. */
    fun probeNow(dir: File): Boolean =
        probeUncached(dir).also { writable ->
            val result = probeResult(writable) { existsAsDirectory(dir) }
            probeCache[dir.absolutePath] = result to android.os.SystemClock.elapsedRealtime()
        }

    private fun existsAsDirectory(dir: File): Boolean = try {
        dir.isDirectory
    } catch (_: SecurityException) {
        false
    }

    internal fun probeResult(writable: Boolean, isThere: () -> Boolean): Boolean? =
        if (writable || isThere()) writable else null

    private fun probeUncached(dir: File): Boolean = try {
        (dir.isDirectory || dir.mkdirs()) && probeExisting(dir)
    } catch (_: SecurityException) {
        false
    }

    /** Permission changes must never recreate a folder the user moved or deleted. */
    internal fun probeExisting(dir: File): Boolean {
        return try {
            if (!dir.isDirectory) return false
            // A fresh name every time. Under scoped storage an app cannot open a file another app made in a shared folder,
            // so a fixed name left behind by a side-by-side build (or an earlier run) would fail every probe and push
            // downloads to app storage for good. A file this probe created itself is always one it may write and delete.
            val probe = File.createTempFile(PROBE_PREFIX, null, dir)
            try {
                probe.writeText("ok")
                probe.exists()
            } finally {
                probe.delete()
            }
        } catch (_: Exception) {
            false
        }
    }

    /** Resolves the directory new torrents go to, honoring a persisted custom folder. */
    fun activeTarget(context: Context): DownloadTarget {
        val p = prefs(context)
        val uri = p.getString(KEY_URI, null)
        val mode = p.getString(KEY_MODE, null)
        if (uri != null && mode != null) {
            if (mode == "direct") {
                val path = p.getString(KEY_PATH, null)
                if (path != null && probeWritable(File(path))) {
                    return DownloadTarget(path, false, uri, "direct")
                }
            }
            if (mode == "staging" || mode == "direct") {
                // A direct folder that stopped working falls back to staging so downloads keep going.
                return DownloadTarget(stagingDir(context).absolutePath, false, uri, "staging")
            }
        }
        val (dir, fallback) = resolveDefaultDownloadDir(context)
        return DownloadTarget(dir.absolutePath, fallback, null, "default")
    }

    internal val destinationStatus = DestinationStatus<Map<String, Any?>>()

    fun saveCustomFolder(context: Context, uri: String, path: String?, mode: String, name: String) = destinationStatus.change {
        prefs(context).edit()
            .putString(KEY_URI, uri).putString(KEY_PATH, path).putString(KEY_MODE, mode).putString(KEY_NAME, name)
            .apply()
    }

    /** Mount notifications are only registered while the service runs. Recheck a staged card on return. */
    internal fun refreshOnAccessRead(before: String?, now: String, stagedCard: () -> Boolean): Boolean =
        now == AllFilesAccess.ON && (before != now || stagedCard())

    /** Only inspect the persisted tree identifier. Cloud providers and direct folders need no probe. */
    internal fun hasStagedCard(context: Context): Boolean {
        val p = prefs(context)
        if (p.getString(KEY_MODE, null) != "staging") return false
        val uri = p.getString(KEY_URI, null) ?: return false
        return SafStorageManager.isCardTree(android.net.Uri.parse(uri))
    }

    /**
     * With access to all files, the picked folder is written directly from now on. Only new downloads follow: one that is
     * already staged keeps its own folder and is still copied through the tree, which stays the same. True when it changed.
     */
    fun adoptAllFilesAccess(context: Context): Boolean {
        forgetProbes()
        val p = prefs(context)
        val uri = p.getString(KEY_URI, null) ?: return false
        if (p.getString(KEY_MODE, null) != "staging") return false
        val path = SafStorageManager.treeToPosixPath(android.net.Uri.parse(uri))
        if (!AllFilesAccess.writesDirectly(path, AllFilesAccess.granted()) { probeExisting(File(it)) }) return false
        var changed = false
        destinationStatus.change {
            // Another folder may have been picked while the file was tried.
            if (p.getString(KEY_URI, null) == uri && p.getString(KEY_MODE, null) == "staging") {
                p.edit().putString(KEY_PATH, path).putString(KEY_MODE, "direct").apply()
                changed = true
            }
        }
        return changed
    }

    fun clearCustomFolder(context: Context) = destinationStatus.change {
        prefs(context).edit().remove(KEY_URI).remove(KEY_PATH).remove(KEY_MODE).remove(KEY_NAME).apply()
    }

    /** Bind a private staging directory before the add. The engine persists its path across restarts. */
    fun bindPicked(context: Context, tree: android.net.Uri): String? {
        if (!SafStorageManager.hasPersistedPermission(context, tree) || !SafStorageManager.isRootWritable(context, tree)) return null
        val key = java.util.UUID.nameUUIDFromBytes(tree.toString().toByteArray()).toString()
        val path = File(stagingDir(context), ".picked/$key").absolutePath
        return if (prefs(context).edit().putString("picked:$key", tree.toString()).putBoolean("has_picks", true).commit()) path else null
    }

    fun hasPicks(context: Context) = prefs(context).getBoolean("has_picks", false)

    /** Resolve the same durable key used for publication. Only opaque binding keys reach Rust. */
    private fun targetBinding(root: String, name: String, tree: String): String? = when {
        name == KEY_URI -> ""
        name.startsWith("picked:") -> "$root/.picked/${name.removePrefix("picked:")}"
        name.startsWith(DebridDestination.TREE) -> "$root/.debrid/${name.removePrefix(DebridDestination.TREE)}"
        name.startsWith(DOWNLOAD_TREE_PREFIX) -> {
            val key = name.removePrefix(DOWNLOAD_TREE_PREFIX)
            DownloadTree.resolve(key, null) { tree }?.let { "download:$key" }
        }
        else -> null
    }

    /** Rebuild from durable bindings, including when the current default is a direct folder. */
    internal fun pickedSpaces(root: String, bindings: Map<String, *>, measure: (String) -> Long?): Map<String, Long> =
        buildMap {
            for ((name, tree) in bindings) {
                if (tree !is String) continue
                val key = targetBinding(root, name, tree)?.takeIf { it.isNotEmpty() } ?: continue
                val bytes = measure(tree) ?: continue
                put(key, bytes)
            }
        }

    /** Free bytes for the copies of ordinary staged downloads. They go to the chosen folder, also when that is written directly now. */
    internal fun stagedFree(bindings: Map<String, *>, measure: (String) -> Long?): Long? =
        (bindings[KEY_URI] as? String)?.let { measure(it) ?: -2L }

    /** [stagedFree] for a download in [folder]; null when it is not an ordinary staged one. */
    fun stagedTargetFree(context: Context, folder: String): Long? =
        if (isStagingPath(context, folder)) stagedFree(prefs(context).all) { pickedFree(context, it) } else null

    /** A tree grant identifies a folder. Only the drive identifies shared free space. */
    internal fun targetDrives(root: String, bindings: Map<String, *>, resolve: (String) -> String?): Map<String, String> =
        buildMap {
            for ((name, tree) in bindings) {
                if (tree !is String) continue
                val key = targetBinding(root, name, tree) ?: continue
                Admission.driveOf(resolve(tree))?.let { put(key, it) }
            }
        }

    /** Each verified selection releases its reservation. An expansion retains the original tree. */
    internal fun copyReceipts(bindings: Map<String, *>, resolve: (String) -> String?): Pair<Set<String>, Map<String, String>> {
        val published = mutableSetOf<String>()
        val reopened = mutableMapOf<String, String>()
        for (marker in bindings[KEY_COPIED] as? Set<*> ?: emptySet<Any>()) {
            if (marker !is String) continue
            val key = marker.substringBeforeLast('|')
            if (bindings[pendingTreeKey(key.substringBefore('|'))] == key.substringAfter('|')) {
                reopened[key] = Admission.driveOf(resolve(marker.substringAfterLast('|'))) ?: ""
            } else {
                published.add(key)
            }
        }
        return published to reopened
    }

    /** Compare tree identities here. The engine only sees binding keys and byte counts. */
    internal fun copySpace(root: String, bindings: Map<String, *>, measure: (String) -> Long?): Pair<Map<String, Long>, Set<String>> {
        val free = mutableMapOf<String, Long>()
        val rejected = mutableSetOf<String>()
        val refused = bindings.filterKeys { it.startsWith(TOO_BIG_PREFIX) }
        val byTree = mutableMapOf<String, MutableList<String>>()
        if (refused.isNotEmpty()) {
            for ((name, tree) in bindings) {
                if (tree !is String) continue
                val binding = targetBinding(root, name, tree) ?: continue
                byTree.getOrPut(tree) { mutableListOf() }.add(binding)
            }
            for ((name, tree) in refused) {
                if (tree is String) for (binding in byTree[tree].orEmpty()) {
                    rejected.add("${name.removePrefix(TOO_BIG_PREFIX)}|$binding")
                }
            }
        }
        val measured = mutableMapOf<String, Long>()
        for (marker in bindings[KEY_COPIED] as? Set<*> ?: emptySet<Any>()) {
            if (marker !is String) continue
            val key = marker.substringBeforeLast('|')
            val id = key.substringBefore('|')
            val folder = key.substringAfter('|')
            if (bindings[pendingTreeKey(id)] != folder) continue
            val tree = marker.substringAfterLast('|')
            free[key] = measured.getOrPut(tree) { measure(tree) ?: -2L }
            if (refused[TOO_BIG_PREFIX + id] == tree) rejected.add("$id|expanded:$folder")
        }
        return free to rejected
    }

    /** Load grants on the first bound tree, including a default folder with no per-download picks. */
    internal fun treeSpaceReader(
        readGrants: () -> Set<String>, measure: (String) -> Long?,
    ): (String) -> Long? {
        val granted by lazy(LazyThreadSafetyMode.NONE) {
            try { readGrants() } catch (_: Exception) { emptySet() }
        }
        val measured = mutableMapOf<String, Long>()
        return { tree -> if (tree in granted) measured.getOrPut(tree) { measure(tree) ?: -2L } else null }
    }

    fun pickedSpaces(context: Context): Map<String, Any> {
        val bindings = synchronized(copiedSetLock) { prefs(context).all }
        val root = stagingDir(context).absolutePath
        val drives = targetDrives(root, bindings) { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) }
        val measure = treeSpaceReader({
            context.contentResolver.persistedUriPermissions
                .filter { it.isReadPermission && it.isWritePermission }.mapTo(HashSet()) { it.uri.toString() }
        }) { pickedVolumeFree(android.net.Uri.parse(it)) }
        val free = pickedSpaces(root, bindings, measure)
        val (published, reopened) = copyReceipts(bindings) { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) }
        val (expandedFree, rejected) = copySpace(root, bindings, measure)
        val copies = stagedFree(bindings, measure)
        return listOfNotNull(copies?.let { "staging_free" to it }).toMap() + mapOf("free" to free, "drives" to drives, "staging" to root,
            "reopened_free" to expandedFree, "rejected" to rejected.toList(),
            "published" to published.toList(), "reopened" to reopened)
    }

    /** Check a single destination during torrent recovery. */
    fun pickedFree(context: Context, tree: String): Long? = try {
        val uri = android.net.Uri.parse(tree)
        if (SafStorageManager.hasPersistedPermission(context, uri)) pickedVolumeFree(uri) else null
    } catch (_: Exception) {
        null
    }

    /** Stat the actual volume. Walking up a missing card to /storage would measure the phone. */
    @Suppress("DEPRECATION") // Match the per-user primary root used by treeToPosixPath.
    private fun pickedVolumeFree(uri: android.net.Uri): Long? {
        return try {
            val path = SafStorageManager.treeToPosixPath(uri) ?: return -1L // No filesystem volume.
            val target = pickedVolumeRoot(path, Environment.getExternalStorageDirectory().absolutePath) ?: return null
            android.os.StatFs(target).availableBytes
        } catch (_: Exception) {
            null
        }
    }

    internal fun pickedVolumeRoot(path: String, primary: String): String? {
        val root = primary.trimEnd('/')
        if (root.isNotEmpty() && (path == root || path.startsWith("$root/"))) return root
        val volume = path.takeIf { it.startsWith("/storage/") }?.removePrefix("/storage/")?.substringBefore('/')
        return volume?.takeUnless { it.isEmpty() || it in setOf("emulated", "self", ".", "..") }?.let { "/storage/$it" }
    }

    /** Staging folders with a destination of their own: a one-off pick, or the folder a debrid job was given. */
    private fun maybeBound(folder: String) = folder.contains("/.picked/") || folder.contains("/.debrid/")

    /** Keep torrent subdirectories on the same tree. A missing binding must never follow Settings. */
    fun pickedKey(context: Context, folder: String): String? {
        if (!maybeBound(folder)) return null
        val root = stagingRoot(context)
        return pickedKey(root, folder) ?: DebridDestination.key(root, folder)
    }

    private fun pickedKey(root: String, folder: String): String? {
        val prefix = "$root/.picked/"
        return if (folder.startsWith(prefix)) folder.removePrefix(prefix).substringBefore('/') else null
    }

    fun copyTree(context: Context, folder: String): String? {
        if (!maybeBound(folder)) return customUri(context)
        return resolveTree(stagingRoot(context), folder, debridTree(context, folder, customUri(context))) {
            prefs(context).getString("picked:$it", null)
        }
    }

    /** Only ordinary staging folders follow the current default. */
    internal fun resolveTree(root: String, folder: String, default: String?, lookup: (String) -> String?): String? {
        val key = pickedKey(root, folder) ?: return default
        return lookup(key)
    }

    /**
     * Reserve the name atomically so two recoveries cannot overwrite each other. [record] saves each name before its
     * empty file exists, so a file left by process death can always be found again.
     */
    fun reservePhoneFile(dir: File, name: String, record: (File) -> Boolean = { true }): File {
        require(File(name).name == name && name.isNotBlank())
        val reserved = FreeName.pick(name) { candidate ->
            val file = File(dir, candidate)
            file.exists() || run {
                if (!record(file)) throw java.io.IOException("Couldn't save the name")
                !file.createNewFile()
            }
        }
        return File(dir, reserved)
    }

    /** The hidden file in [dir] that a move writes when Android refuses the rename. */
    internal fun moveScratch(dir: File?): File = File(dir, ".maglev-${java.util.UUID.randomUUID()}.tmp")

    /** Probe again at add time in case access changed while the sheet was open. */
    fun pickedWritable(context: Context, folder: String): Boolean {
        if (pickedKey(context, folder) == null) return true
        val tree = copyTree(context, folder)?.let { android.net.Uri.parse(it) } ?: return false
        return try {
            SafStorageManager.hasPersistedPermission(context, tree) && SafStorageManager.isRootWritable(context, tree)
        } catch (_: Exception) { false }
    }

    fun customUri(context: Context): String? = prefs(context).getString(KEY_URI, null)
    /** A one-off picker can bind a private subfolder independently of the default. */
    fun selectedDownloadTree(context: Context, folder: String): String? =
        DownloadTree.selected(stagingRoot(context), folder, customUri(context)) {
            prefs(context).getString("picked:$it", null)
        }

    /** Bind before Rust admits the row. A failed commit must never lead to an unbound add. */
    fun bindDownloadTree(context: Context, tree: String): Boolean {
        val uri = android.net.Uri.parse(tree)
        return try {
            SafStorageManager.hasPersistedPermission(context, uri) &&
                prefs(context).edit().putString(DOWNLOAD_TREE_PREFIX + DownloadTree.key(tree), tree).commit()
        } catch (_: Exception) { false }
    }

    /** Read the same tree on every attempt, including when Settings was cleared or changed. */
    fun downloadTree(context: Context, row: Map<String, Any?>): String? =
        DownloadTree.resolve(row["delivery_tree"] as? String, customUri(context)) {
            prefs(context).getString(DOWNLOAD_TREE_PREFIX + it, null)
        }

    fun customName(context: Context): String? = prefs(context).getString(KEY_NAME, null)

    fun isStagingPath(context: Context, outputFolder: String): Boolean {
        val root = stagingRoot(context)
        return outputFolder == root || outputFolder.startsWith(root + File.separator)
    }

    /** Capture both the tree and the exact names before removal clears the receipts. */
    data class CopyLocation(val tree: String?, val name: (String) -> String?)

    /**
     * The folder below the picked one that holds every file of [rels] under the torrent's own names, "" for the picked
     * folder itself. Null when a file has another name there or none is recorded: a torrent can't be pointed at that.
     */
    internal fun savedFolder(rels: List<String>, written: Map<String, String>): String? {
        val folders = HashSet<String>()
        for (rel in rels) {
            val path = written[rel] ?: return null
            folders += if (path == rel) "" else if (path.endsWith("/$rel")) path.removeSuffix("/$rel") else return null
        }
        return folders.singleOrNull()
    }

    fun copyNames(context: Context, id: String, outputFolder: String): CopyLocation {
        val tree = deliveryTree(context, id, outputFolder)
        val written = tree?.let { copiedFilesIn(context, id, it) }
        val prefix = copiedPrefix(context, id)?.takeIf { it.isNotEmpty() }
        return CopyLocation(tree) { rel ->
            if (written != null) written[rel] else if (prefix != null) "$prefix/$rel" else rel
        }
    }

    /**
     * Frees the staged files of a torrent whose copy in the user's tree is verified by size. Seeding reads from
     * staging, so call this only when the torrent is removed with its files kept in
     * the tree, or has stopped seeding for good. Returns bytes freed. Blocking, call from IO.
     */
    fun freeStagedFiles(context: Context, outputFolder: String, relPaths: List<String>, copy: CopyLocation): Long {
        val tree = copy.tree?.let { android.net.Uri.parse(it) } ?: return 0L
        if (!isStagingPath(context, outputFolder)) return 0L
        val cache = SafStorageManager.SafDocumentCache()
        return StagingCleanup.free(stagingDir(context), File(outputFolder), relPaths) { rel, f ->
            val destRel = copy.name(rel)
            destRel != null && SafStorageManager.copyMatches(context, tree, destRel, f, cache)
        }
    }

    /**
     * Frees a staged link download once its copy in the user's tree is verified by size: the file, then the
     * unfinished `.part` and `.maglev-dl.json` leftovers. Returns bytes freed.
     * Blocking, call from IO.
     */
    fun freeStagedDownload(context: Context, folder: String, name: String, targetName: String, tree: android.net.Uri): Long {
        if (!isStagingPath(context, folder)) return 0L
        val leftovers = setOf("$name.part", "$name.maglev-dl.json")
        return StagingCleanup.free(stagingDir(context), File(folder), listOf(name) + leftovers) { rel, f ->
            // The copy may have a different name than the staged file (a free name in the user's folder).
            rel in leftovers || SafStorageManager.copyMatches(context, tree, if (rel == name) targetName else rel, f)
        }
    }

    /**
     * A finished torrent whose staged copy was freed when it stopped sharing (a seed limit or Stop when done). Its
     * files are only in the user's folder now, which librqbit can't read, so it can never share again: Resume says so
     * instead of finding the files missing. Set before the free starts and taken back when nothing was freed; cleared
     * when the torrent is removed, and by Resume once the torrent has left that stop or its staged files are back.
     */
    // Each write reads the set, changes it and writes it back. Two torrents freed at once (the poll, a copy finishing
    // on the IO scope, a delete on the module thread) would otherwise lose one mark.
    private val freedAtStopLock = Any()

    fun markFreedAtStop(context: Context, id: String) {
        synchronized(freedAtStopLock) {
            val p = prefs(context)
            val next = HashSet(p.getStringSet(KEY_FREED_AT_STOP, emptySet()) ?: emptySet())
            next.add(id)
            p.edit().putStringSet(KEY_FREED_AT_STOP, next).apply()
        }
    }

    fun freedAtStop(context: Context, id: String): Boolean =
        prefs(context).getStringSet(KEY_FREED_AT_STOP, emptySet())?.contains(id) == true

    fun clearFreedAtStop(context: Context, id: String) {
        synchronized(freedAtStopLock) {
            val p = prefs(context)
            val now = p.getStringSet(KEY_FREED_AT_STOP, emptySet()) ?: return
            if (id !in now) return
            p.edit().putStringSet(KEY_FREED_AT_STOP, HashSet(now).apply { remove(id) }).apply()
        }
    }

    private fun copiedKey(id: String, folder: String, tree: String) = "$id|$folder|$tree"

    /** After reset there is no tree to compare, but a verified publication still counts. */
    internal fun publishedPaths(markers: Set<String>): Set<String> =
        markers.mapTo(HashSet()) { it.substringBeforeLast('|') }

    internal fun publishedPaths(context: Context): Set<String> = publishedPaths(copiedSet(context))

    internal fun destinationLost(id: String, folder: String?, tree: String?, published: Set<String>): Boolean =
        tree == null && folder != null && "$id|$folder" !in published

    /** A verified destination belongs to this transfer and output folder, even after Settings changes. */
    internal fun receiptIndex(markers: Set<String>): Map<String, String> =
        markers.associate { it.substringBeforeLast('|') to it.substringAfterLast('|') }

    // Rebuild once per immutable receipt snapshot, not once per row on every poll.
    private var indexed: Set<String>? = null
    private var receipts = emptyMap<String, String>()
    private fun receiptTree(context: Context, id: String, folder: String): String? = synchronized(copiedSetLock) {
        val current = copiedSet(context)
        if (indexed !== current) {
            receipts = receiptIndex(current)
            indexed = current
        }
        receipts["$id|$folder"]
    }

    // The old receipt still pins the tree and the earlier file names. An expanded
    // selection needs a new commit even when its total byte count has not changed.
    private fun pendingTreeKey(id: String) = "expanded_selection:$id"

    /** A size refusal applies to the largest included file, even when several share its size. */
    internal fun removedLargest(files: List<Map<String, Any?>>, removed: Set<Int>): Boolean =
        largestDecreases(files) { index, wasIncluded -> wasIncluded && index !in removed }

    private inline fun largestDecreases(
        files: List<Map<String, Any?>>, selected: (Int, Boolean) -> Boolean,
    ): Boolean {
        var before = 0L
        var after = 0L
        for (file in files) {
            val index = (file["index"] as? Number)?.toInt() ?: return false
            val wasIncluded = file["included"] != false
            val nowIncluded = selected(index, wasIncluded)
            if (!wasIncluded && !nowIncluded) continue
            val size = (file["length"] as? Number)?.toLong() ?: return false
            if (wasIncluded) before = maxOf(before, size)
            if (nowIncluded) after = maxOf(after, size)
        }
        return after < before
    }

    // Rust treats omitted priorities as normal, but the index API lists every included file.
    private fun skippedIndices(priorities: List<Map<String, Any?>>) =
        priorities.asSequence().filter { it["priority"] == "skip" }
            .mapNotNullTo(HashSet()) { (it["index"] as? Number)?.toInt() }

    internal fun selectionShrinks(
        files: List<Map<String, Any?>>, priorities: List<Map<String, Any?>>, included: Set<Int>?,
    ): Boolean {
        val skipped = skippedIndices(priorities)
        return largestDecreases(files) { index, _ -> included?.contains(index) ?: (index !in skipped) }
    }

    internal fun expandsSelection(
        files: List<Map<String, Any?>>, priorities: List<Map<String, Any?>>, included: Set<Int>? = null,
    ): Boolean {
        if (included != null) return files.any { it["included"] == false && (it["index"] as? Number)?.toInt() in included }
        val skipped = skippedIndices(priorities)
        return files.any { it["included"] == false && (it["index"] as? Number)?.toInt() !in skipped }
    }

    /** Write ahead of the native selection change. A crash can require rechecking the old files only. */
    fun reopenPublication(context: Context, id: String, folder: String): Boolean = synchronized(copiedSetLock) {
        if (receiptTree(context, id, folder) == null) return@synchronized true
        prefs(context).edit().putString(pendingTreeKey(id), folder).commit()
    }

    /** Undo only this attempt's write-ahead mark after a definite pre-write refusal. */
    fun restorePublication(context: Context, id: String, folder: String): Boolean = synchronized(copiedSetLock) {
        if (reopenedTree(context, id, folder) == null) return@synchronized true
        prefs(context).edit().remove(pendingTreeKey(id)).commit()
    }

    internal fun coversSelection(receipt: String?, tree: String, folder: String, expanded: String?) =
        receipt == tree && expanded != folder

    fun reopenedTree(context: Context, id: String, folder: String): String? =
        if (prefs(context).getString(pendingTreeKey(id), null) == folder) receiptTree(context, id, folder) else null

    fun publishedTree(context: Context, id: String, folder: String): String? = synchronized(copiedSetLock) {
        receiptTree(context, id, folder)?.takeIf {
            prefs(context).getString(pendingTreeKey(id), null) != folder
        }
    }

    fun deliveryTree(context: Context, id: String, folder: String): String? =
        receiptTree(context, id, folder) ?: copyTree(context, folder)

    /** A marker is valid only for the same selection, output folder and destination tree. */
    fun isCopied(context: Context, id: String, folder: String, tree: String): Boolean =
        synchronized(copiedSetLock) {
            coversSelection(receiptTree(context, id, folder), tree, folder, prefs(context).getString(pendingTreeKey(id), null))
        }

    private fun deliveryKey(id: String) = "pending_saved:$id"

    /** A pending link survives restart. A live batch already owns an observed finished edge. */
    internal fun linkCompleted(previous: String?, pending: Boolean): Boolean =
        previous != "finished" && (previous != null || pending)

    /** Persist the observed download edge before a staged transfer can enter its copy worker. */
    fun rememberDelivery(context: Context, id: String, folder: String): Boolean =
        prefs(context).edit().putString(deliveryKey(id), folder).commit()

    fun deliveryPending(context: Context, id: String, folder: String): Boolean =
        prefs(context).getString(deliveryKey(id), null) == folder

    fun deliveryPending(context: Context, id: String): Boolean = prefs(context).contains(deliveryKey(id))

    fun forgetDelivery(context: Context, id: String) {
        val p = prefs(context)
        if (p.contains(deliveryKey(id))) p.edit().remove(deliveryKey(id)).commit()
    }

    /**
     * The copied markers, read once and kept: the poll asks for every finished row on every tick. Dropped on each write
     * (see [markCopied] and the cleanup below), so a reader never keeps an old set.
     */
    @Volatile private var copiedCache: Set<String>? = null
    private fun copiedSet(context: Context): Set<String> = synchronized(copiedSetLock) {
        copiedCache ?: HashSet(prefs(context).getStringSet(KEY_COPIED, emptySet()) ?: emptySet<String>()).also { copiedCache = it }
    }

    /**
     * Guards the cached set against a reader that loaded the old prefs value just before a write and stored it after the
     * write cleared the cache, which would hide the new marker. A write installs the new set itself.
     */
    private val copiedSetLock = Any()

    /** Publish the receipt and link location together before freeing the source or announcing Saved. */
    fun markCopied(
        context: Context, id: String, folder: String, tree: String, uri: String? = null, prefix: String? = null,
    ): Boolean = synchronized(copiedSetLock) {
        val before = copiedSet(context)
        val next = before + copiedKey(id, folder, tree)
        if (!commitCopyReceipt(prefs(context), id, before, next, uri, prefix)) return@synchronized false
        copiedCache = next
        true
    }

    internal fun commitCopyReceipt(
        p: SharedPreferences, id: String, before: Set<String>, next: Set<String>, uri: String?, prefix: String?,
    ): Boolean {
        val priorUri = if (uri != null) p.getString(copiedUriKey(id), null) else null
        val priorPrefix = if (prefix != null) p.getString(copiedPrefixKey(id), null) else null
        val pending = p.getString(pendingTreeKey(id), null)
        val edit = p.edit().putStringSet(KEY_COPIED, next).remove(pendingTreeKey(id))
        if (uri != null) edit.putString(copiedUriKey(id), uri)
        if (prefix != null) edit.putString(copiedPrefixKey(id), prefix)
        if (edit.commit()) return true
        // SharedPreferences changes its in-memory values even when the disk write fails.
        val undo = p.edit().putStringSet(KEY_COPIED, before).putString(pendingTreeKey(id), pending)
        if (uri != null) undo.putString(copiedUriKey(id), priorUri)
        if (prefix != null) undo.putString(copiedPrefixKey(id), priorPrefix)
        undo.commit()
        return false
    }

    private const val TOO_BIG_PREFIX = "copy_too_big:"
    private const val MOVED_PREFIX = "moved_to:"

    /**
     * A copy into the picked folder [tree] that its card can never hold (over 4 GB on FAT32). Kept across restarts,
     * so a cold start does not write up to 4 GB to the card again only to fail, nor say so again. Gone when the item
     * is removed, retried or successfully copied. A different tree ignores this marker. Changing Settings
     * does not change the binding of one-off picks or expanded selections.
     */
    fun markCopyTooBig(context: Context, id: String, tree: String) {
        prefs(context).edit().putString(TOO_BIG_PREFIX + id, tree).apply()
    }

    fun copyTooBigTree(context: Context, id: String): String? = prefs(context).getString(TOO_BIG_PREFIX + id, null)

    fun clearCopyTooBig(context: Context, id: String) {
        val p = prefs(context)
        if (p.contains(TOO_BIG_PREFIX + id)) p.edit().remove(TOO_BIG_PREFIX + id).apply()
    }

    private const val MOVE_SIZE_PREFIX = "move_size:"

    private const val MOVE_SCRATCH_PREFIX = "move_scratch:"

    /** Journal both names before either file is created. A crash can leave these two files, never a lost source. */
    fun recordPhoneMove(context: Context, id: String, path: String, size: Long, scratch: String): Boolean {
        val saved = prefs(context).edit().putString(MOVED_PREFIX + id, path).putLong(MOVE_SIZE_PREFIX + id, size)
            .putString(MOVE_SCRATCH_PREFIX + id, scratch).commit()
        if (saved) anyMoved = true
        return saved
    }

    /** The move reached its end, so there is nothing to clear for it. */
    fun phoneMoveDone(context: Context, id: String) {
        prefs(context).edit().remove(MOVE_SCRATCH_PREFIX + id).apply()
    }

    /** The items whose move to the phone was cut off by process death. */
    fun cutOffMoves(context: Context): List<String> = prefs(context).all.keys
        .filter { it.startsWith(MOVE_SCRATCH_PREFIX) }.map { it.removePrefix(MOVE_SCRATCH_PREFIX) }

    /**
     * Deletes what a cut-off move left on the phone. False while that can't be done, and the record then stays for the
     * next start. No move of this item may be running.
     */
    fun settleCutOffMove(context: Context, id: String): Boolean {
        val p = prefs(context)
        val scratch = p.getString(MOVE_SCRATCH_PREFIX + id, null) ?: return true
        val destination = File(p.getString(MOVED_PREFIX + id, null) ?: return true)
        val size = p.getLong(MOVE_SIZE_PREFIX + id, -1L)
        if (!clearCutOffMove(destination, File(scratch), size)) return false
        val edit = p.edit().remove(MOVE_SCRATCH_PREFIX + id)
        // The name is free again, so this record must not claim another file that takes it.
        if (!publishedMove(destination, size)) edit.remove(MOVED_PREFIX + id).remove(MOVE_SIZE_PREFIX + id)
        edit.apply()
        anyMoved = null
        return true
    }

    /** The reserved name goes only while it is still empty. */
    internal fun clearCutOffMove(destination: File, scratch: File, size: Long): Boolean {
        // Shared storage may not be up yet. Then a missing file says nothing.
        if (destination.parentFile?.isDirectory != true) return false
        scratch.delete()
        val emptyReservation = !publishedMove(destination, size) && destination.isFile && destination.length() == 0L
        if (emptyReservation && !destination.delete() && destination.exists()) return false
        return !scratch.exists()
    }

    /** While the move is outstanding, only a complete publication can replace the staging path. */
    internal fun publishedMove(file: File, size: Long): Boolean =
        size > 0 && file.isFile && file.length() == size

    /**
     * The caller owns the empty reservation. Keep partial writes under a temporary name.
     * A failed source cleanup after publication must never roll back the tracked destination.
     */
    internal fun moveRecorded(
        source: File,
        destination: File,
        record: (path: String, size: Long, scratch: String) -> Boolean,
        rename: (File, File) -> Boolean = File::renameTo,
        removeSource: (File) -> Boolean = File::delete,
        cleanupFailed: () -> Unit = {},
        scratch: File = moveScratch(destination.parentFile),
    ): Boolean {
        var published = false
        try {
            val size = source.length()
            if (size <= 0 || !record(destination.absolutePath, size, scratch.absolutePath)) return false
            if (rename(source, destination)) {
                published = true
                return true
            }
            source.inputStream().use { input ->
                scratch.outputStream().use { output ->
                    input.copyTo(output, 1 shl 20)
                    output.fd.sync()
                }
            }
            if (!publishedMove(scratch, size) || !scratch.renameTo(destination)) return false
            published = true
            val removed = try { removeSource(source) } catch (_: SecurityException) { false }
            if (!removed) cleanupFailed()
            return true
        } finally {
            if (!published) {
                scratch.delete()
                destination.delete()
            }
        }
    }

    /** Whether any file was moved this way, so the list only looks up [movedTo] when one was. Read once, then kept. */
    fun hasAnyMoved(context: Context): Boolean =
        anyMoved ?: prefs(context).all.keys.any { it.startsWith(MOVED_PREFIX) }.also { anyMoved = it }

    @Volatile private var anyMoved: Boolean? = null

    fun movedTo(context: Context, id: String): String? {
        val p = prefs(context)
        val path = p.getString(MOVED_PREFIX + id, null) ?: return null
        val size = p.getLong(MOVE_SIZE_PREFIX + id, -1L)
        return path.takeIf { size < 0L || publishedMove(File(it), size) }
    }

    fun clearMovedTo(context: Context, id: String) {
        if (!settleCutOffMove(context, id)) return
        val p = prefs(context)
        if (p.contains(MOVED_PREFIX + id)) p.edit().remove(MOVED_PREFIX + id).remove(MOVE_SIZE_PREFIX + id).apply()
        anyMoved = null
    }

    /** Receipts saved by this process. Their job may not be in the engine's list yet. */
    private val newReceipts: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    /**
     * Forgets the folder receipts of debrid jobs that are gone: once per process, with the engine's whole list. A receipt
     * is noted in [newReceipts] before it is saved, so one that is on file and not noted is from an earlier run.
     */
    @Synchronized
    internal fun forgetUnusedReceipts(context: Context, jobs: List<Map<String, Any?>>, rows: List<Map<String, Any?>>): Int {
        val p = prefs(context)
        val unused = DebridDestination.unusedReceipts(p.all.keys.toList(), jobs, rows) - newReceipts
        if (unused.isEmpty()) return 0
        val ed = p.edit()
        unused.forEach { ed.remove(it) }
        ed.apply()
        return unused.size
    }

    /** Commit the grant before native admission. The job and every child persist this private path. */
    internal fun debridFolder(context: Context, requested: String? = null): String? {
        if (!requested.isNullOrBlank() && !isStagingPath(context, requested)) return requested
        // A folder picked for this add alone: the job keeps its tree, whatever Settings says.
        val picked = requested?.takeIf { pickedKey(stagingRoot(context), it) != null }
        val target = activeTarget(context)
        if (picked == null) {
            if (requested != null && requested != target.path) return null
            if (target.mode != "staging") return target.path
        }
        val tree = (if (picked != null) copyTree(context, picked) else target.treeUri) ?: return null
        if (!SafStorageManager.hasPersistedPermission(context, android.net.Uri.parse(tree))) return null
        val key = java.util.UUID.randomUUID().toString()
        newReceipts += DebridDestination.TREE + key
        if (!prefs(context).edit().putString(DebridDestination.TREE + key, tree).commit()) return null
        return File(stagingDir(context), ".debrid/$key").absolutePath
    }

    internal fun debridTree(context: Context, folder: String, fallback: String?): String? =
        DebridDestination.admittedTree(stagingRoot(context), folder, fallback) {
            prefs(context).getString(DebridDestination.TREE + it, null)
        }

    private fun batchNames(job: String) =
        listOf(DebridDestination.BATCH_TREE + job, DebridDestination.BATCH_ROOT + job, DebridDestination.BATCH_DOCUMENT + job)

    /** Bound before writing the first child. Only the job ID is shared by all its receipts. */
    internal fun batchBinding(context: Context, job: String): DebridDestination.Binding? {
        val p = prefs(context)
        val (tree, root, document) = batchNames(job).map { p.getString(it, null) }
        return DebridDestination.Binding(tree ?: return null, root.orEmpty(), document.orEmpty())
    }

    /** Called on IO. A competing worker may already have bound this job to a different tree. */
    @Synchronized
    internal fun bindBatch(context: Context, job: String, binding: DebridDestination.Binding): Boolean {
        batchBinding(context, job)?.let { return it == binding }
        val p = prefs(context)
        val (tree, root, document) = batchNames(job)
        newReceipts += listOf(tree, root, document)
        if (p.edit().putString(tree, binding.tree).putString(root, binding.root).putString(document, binding.document).commit()) return true
        // A failed commit can still update the in-memory preferences.
        p.edit().remove(tree).remove(root).remove(document).commit()
        return false
    }

    private const val COPIED_URI_PREFIX = "copied_uri:"
    private fun copiedUriKey(id: String) = COPIED_URI_PREFIX + id
    private fun copiedPrefixKey(id: String) = "copied_prefix:$id"

    /** The document Maglev created in the user's tree for a link download, so Delete file removes exactly it. */
    fun copiedUri(context: Context, id: String): String? = synchronized(copiedSetLock) {
        // Do not expose the tentative URI while markCopied can still roll it back.
        prefs(context).getString(copiedUriKey(id), null)
    }

    private const val KEY_TEMPS = "saf_temp_uris"
    private val tempLock = Any()
    private fun tempOwnerKey(uri: String) = "saf_temp_owner:$uri"
    private fun tempNameKey(uri: String) = "saf_temp_name:$uri"

    /**
     * The owner of a temp document made for a torrent or an exported file. A link's delete that is still open says
     * nothing about it. A temp with no owner at all was saved by an older build and could be that link's.
     */
    internal const val NO_LINK = "no-link"

    fun tempOwner(context: Context, uri: String): String? = prefs(context).getString(tempOwnerKey(uri), null)
    fun tempName(context: Context, uri: String): String? = prefs(context).getString(tempNameKey(uri), null)

    /**
     * Remembers a temp document Maglev created in a picked folder, before any byte is written. Startup removes exactly
     * these URIs after an interrupted copy and never anything by name, so a user's own file can't be swept. Written
     * with commit() so the entry is on disk before the copy can be killed. [name] is set after a delete failed: only a
     * document that still has it is that file.
     */
    fun recordTemp(context: Context, uri: String, owner: String? = null, name: String? = null) = synchronized(tempLock) {
        val p = prefs(context)
        val next = HashSet(p.getStringSet(KEY_TEMPS, emptySet()) ?: emptySet())
        next.add(uri)
        val edit = p.edit().putStringSet(KEY_TEMPS, next)
        if (owner != null) edit.putString(tempOwnerKey(uri), owner)
        if (name != null) edit.putString(tempNameKey(uri), name)
        edit.commit()
        Unit
    }

    /**
     * Drops a temp document from the record once it is renamed, deleted, or kept as a fallback verified copy.
     * Written with commit() so startup cleanup can't delete a kept copy after process death.
     */
    fun forgetTemp(context: Context, uri: String): Boolean = synchronized(tempLock) {
        val p = prefs(context)
        val next = HashSet(p.getStringSet(KEY_TEMPS, emptySet()) ?: emptySet())
        next.remove(uri) && p.edit().putStringSet(KEY_TEMPS, next).remove(tempOwnerKey(uri)).remove(tempNameKey(uri)).commit()
    }

    internal fun sweepableTemps(uris: Set<String>, cancelled: Set<String>, owner: (String) -> String?): Set<String> =
        uris.filterTo(HashSet()) { uri -> owner(uri)?.let { it !in cancelled } ?: cancelled.isEmpty() }

    fun recordedTemps(context: Context): Set<String> = synchronized(tempLock) {
        val p = prefs(context)
        sweepableTemps(HashSet(p.getStringSet(KEY_TEMPS, emptySet()) ?: emptySet()), cancelledCopyDeletes(context)) {
            p.getString(tempOwnerKey(it), null)
        }
    }

    private fun pendingFinalKey(id: String) = "pending_final:$id"

    private fun pendingFolderKey(id: String) = "pending_final_folder:$id"
    private fun pendingDocKey(id: String) = "pending_final_doc:$id"

    /**
     * A link copy Maglev made in the user's folder and hasn't marked copied yet: its [name], the [folder] document it
     * was made in and the [doc] itself. A retry after process death checks only that document in that folder. A mark
     * saved by an older build holds only the name (both others null) and is never acted on.
     */
    data class PendingFinal(val name: String, val folder: String?, val doc: String?)

    private const val KEY_CANCELLED_COPY_DELETES = "cancelled_copy_deletes"
    private fun cancelledCopyUriKey(id: String) = "cancelled_copy_uri:$id"
    private val cancelledCopyLock = Any()

    /** Protect the remaining copy evidence from the temp sweep. A saved URI is evidence, not permission to delete. */
    fun rememberCancelledCopyDelete(context: Context, id: String, uri: String?, fallback: String? = null): Boolean = synchronized(cancelledCopyLock) {
        rememberCancelledCopyDelete(prefs(context), id, uri, fallback)
    }

    internal fun rememberCancelledCopyDelete(p: SharedPreferences, id: String, uri: String?, fallback: String? = null): Boolean {
        val old = HashSet(p.getStringSet(KEY_CANCELLED_COPY_DELETES, emptySet()) ?: emptySet())
        val original = p.getStringSet(cancelledCopyUriKey(id), null)
        val next = old + id
        val edit = p.edit().putStringSet(KEY_CANCELLED_COPY_DELETES, next)
        val previous = original.orEmpty()
        if (uri != null) edit.putStringSet(cancelledCopyUriKey(id), previous + listOfNotNull(uri, fallback))
        if (edit.commit()) return true
        p.edit().putStringSet(KEY_CANCELLED_COPY_DELETES, old).putStringSet(cancelledCopyUriKey(id), original).commit()
        return false
    }

    fun cancelledCopyDeletes(context: Context): Set<String> = synchronized(cancelledCopyLock) {
        HashSet(prefs(context).getStringSet(KEY_CANCELLED_COPY_DELETES, emptySet()) ?: emptySet())
    }

    /** Forget only after deletion succeeded, or after native removal was refused. */
    fun forgetCancelledCopyDelete(context: Context, id: String): Boolean = synchronized(cancelledCopyLock) {
        val p = prefs(context)
        val old = HashSet(p.getStringSet(KEY_CANCELLED_COPY_DELETES, emptySet()) ?: emptySet())
        val original = p.getStringSet(cancelledCopyUriKey(id), null)
        if (p.edit().putStringSet(KEY_CANCELLED_COPY_DELETES, old - id).remove(cancelledCopyUriKey(id)).commit()) {
            return@synchronized true
        }
        p.edit().putStringSet(KEY_CANCELLED_COPY_DELETES, old).putStringSet(cancelledCopyUriKey(id), original).commit()
        false
    }

    fun markPendingFinal(context: Context, id: String, name: String, folder: String, doc: String): Boolean =
        commitPendingFinal(prefs(context), id, name, folder, doc)

    internal fun commitPendingFinal(p: SharedPreferences, id: String, name: String, folder: String, doc: String): Boolean {
        val oldName = p.getString(pendingFinalKey(id), null)
        val oldFolder = p.getString(pendingFolderKey(id), null)
        val oldDoc = p.getString(pendingDocKey(id), null)
        val saved = p.edit()
            .putString(pendingFinalKey(id), name)
            .putString(pendingFolderKey(id), folder)
            .putString(pendingDocKey(id), doc)
            .commit()
        if (!saved) p.edit().putString(pendingFinalKey(id), oldName)
            .putString(pendingFolderKey(id), oldFolder).putString(pendingDocKey(id), oldDoc).commit()
        return saved
    }

    fun pendingFinal(context: Context, id: String): PendingFinal? {
        val p = prefs(context)
        val name = p.getString(pendingFinalKey(id), null) ?: return null
        return PendingFinal(name, p.getString(pendingFolderKey(id), null), p.getString(pendingDocKey(id), null))
    }

    fun clearPendingFinal(context: Context, id: String) {
        val p = prefs(context)
        val keys = listOf(pendingFinalKey(id), pendingFolderKey(id), pendingDocKey(id))
        if (keys.none { p.contains(it) }) return
        val ed = p.edit()
        keys.forEach { ed.remove(it) }
        ed.apply()
    }

    private const val KEY_COPIED_FILES = "copied_files:"
    private const val KEY_COPIED_FILES_TREE = "copied_files_tree:"
    private val copiedFilesLock = Any()

    /**
     * What a torrent's copy into the user's tree wrote: the torrent's own relative path of each file mapped to the
     * path in the tree it was actually saved under (`Videos/Movie (1).mkv` when the user's `Movie.mkv` was in the way).
     * Null when no copy of this torrent started under this version. A path in here was free or Maglev's own when it
     * was recorded, which is how a redone copy tells its own earlier file from one the user put there. The paths belong
     * to the folder [copiedFilesTree] names, so anything that replaces or deletes through them must go through
     * [copiedFilesIn] or resolve them in that folder, never in whichever folder is picked now.
     */
    fun copiedFiles(context: Context, id: String): Map<String, String>? {
        val raw = prefs(context).getString(KEY_COPIED_FILES + id, null) ?: return null
        return try {
            val o = org.json.JSONObject(raw)
            val m = LinkedHashMap<String, String>()
            for (k in o.keys()) m[k] = o.getString(k)
            m
        } catch (_: Exception) {
            null
        }
    }

    /**
     * The picked folder (tree URI) the paths in [copiedFiles] were saved in, or null for a record written before the
     * folder was kept. Its meaning is unknown then: it may be the folder picked now or an earlier one.
     */
    fun copiedFilesTree(context: Context, id: String): String? = prefs(context).getString(KEY_COPIED_FILES_TREE + id, null)

    /**
     * The recorded copies that are safe to skip, replace or delete inside [tree], the folder a copy is about to write
     * to or a file is about to be removed from. Null when there is no record. An empty map when there is a record but it
     * is not known to belong to [tree]: a same-named file there is the user's, so nothing in it may be touched. A record
     * without a folder counts for [tree] only when a finished copy into exactly that folder is on file.
     */
    fun copiedFilesIn(context: Context, id: String, tree: String): Map<String, String>? {
        val recorded = copiedFiles(context, id) ?: return null
        val recordedTree = copiedFilesTree(context, id)
        val mine = if (recordedTree != null) recordedTree == tree else wasCopiedIn(context, id, tree)
        return if (mine) recorded else emptyMap()
    }

    /**
     * The folder and the tree paths Delete with files may remove for [id]: the record's own folder, and only while the
     * app still holds access to it. Null when nothing is known to be Maglev's, so nothing is deleted.
     */
    fun copiesToDelete(context: Context, id: String): Pair<android.net.Uri, List<String>>? {
        val recorded = copiedFiles(context, id) ?: return null
        val treeStr = copiedFilesTree(context, id)
            ?: customUri(context)?.takeIf { wasCopiedIn(context, id, it) }
            ?: return null
        val tree = android.net.Uri.parse(treeStr)
        if (!SafStorageManager.hasPersistedPermission(context, tree)) return null
        return tree to recorded.values.toList()
    }

    /**
     * Parses [raw] at most once and returns the updated JSON string to persist, or null when [rel] already maps to
     * [actualRel] for [tree]. Drops an existing record when it belongs to another folder. Pure for JVM testing.
     */
    internal fun updateCopiedFilesJson(
        raw: String?,
        recordedTree: String?,
        tree: String,
        rel: String,
        actualRel: String,
        wasCopiedInTree: () -> Boolean,
    ): String? {
        val parsed = if (raw != null) {
            try { org.json.JSONObject(raw) } catch (_: Exception) { null }
        } else {
            null
        }
        val same = parsed == null || (if (recordedTree != null) recordedTree == tree else wasCopiedInTree())
        val o = if (same && parsed != null) parsed else org.json.JSONObject()
        if (same && o.optString(rel, "") == actualRel) return null
        o.put(rel, actualRel)
        return o.toString()
    }

    /**
     * Records that [rel] is saved (or about to be, right before the rename) at [actualRel] in [tree]. Durable. A record
     * made for another folder is dropped first, so its paths are never read against this one; what it left in the old
     * folder stays there.
     */
    fun recordCopiedFile(context: Context, id: String, rel: String, actualRel: String, tree: String) = synchronized(copiedFilesLock) {
        val p = prefs(context)
        val updated = updateCopiedFilesJson(
            raw = p.getString(KEY_COPIED_FILES + id, null),
            recordedTree = p.getString(KEY_COPIED_FILES_TREE + id, null),
            tree = tree,
            rel = rel,
            actualRel = actualRel,
            wasCopiedInTree = { wasCopiedIn(context, id, tree) },
        )
        if (updated != null) {
            p.edit().putString(KEY_COPIED_FILES + id, updated).putString(KEY_COPIED_FILES_TREE + id, tree).commit()
        }
        Unit
    }

    /** One torrent's record of a saved file: the picked folder, the torrent's own path for it and the path it was saved at. */
    internal data class CopyUser(val id: String, val tree: String, val rel: String, val path: String)

    /**
     * For each of [paths] in [tree], the other torrents whose saved file is that one. Torrents that share a file share one
     * copy, so removing one must leave it for the rest. [root] names the folder a tree stands for, because the same folder
     * can be picked through two trees.
     */
    internal fun copyUsers(
        saved: Map<String, *>, id: String, tree: String, paths: Collection<String>, root: (String) -> String,
    ): Map<String, List<CopyUser>> {
        if (paths.isEmpty()) return emptyMap()
        val here = root(tree)
        val wanted = paths.associateBy { "$here/$it".lowercase() }
        val finished = (saved[KEY_COPIED] as? Set<*>).orEmpty().filterIsInstance<String>()
        val users = HashMap<String, MutableList<CopyUser>>()
        for ((key, raw) in saved) {
            if (!key.startsWith(KEY_COPIED_FILES) || raw !is String) continue
            val other = key.removePrefix(KEY_COPIED_FILES)
            if (other == id) continue
            // A record from before trees were saved belongs to a tree only when a finished copy into it is on file.
            val otherTree = saved[KEY_COPIED_FILES_TREE + other] as? String
                ?: if (finished.any { it.startsWith("$other|") && it.endsWith("|$tree") }) tree else continue
            val files = try { org.json.JSONObject(raw) } catch (_: Exception) { continue }
            val there = root(otherTree)
            for (rel in files.keys()) {
                val written = files.optString(rel)
                val path = wanted["$there/$written".lowercase()] ?: continue
                users.getOrPut(path) { ArrayList() }.add(CopyUser(other, otherTree, rel, written))
            }
        }
        return users
    }

    internal fun copyUsers(context: Context, id: String, tree: String, paths: Collection<String>): Map<String, List<CopyUser>> =
        copyUsers(prefs(context).all, id, tree, paths) {
            val folder = try { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) } catch (_: Exception) { null }
            folder?.trimEnd('/') ?: it
        }

    /**
     * The full paths of what every other download than [id] has saved in picked folders, by the engine's id. Found there or
     * made there counts the same: that download has no other copy. [root] is a tree's path and [document] a document's, null
     * where files have none (a cloud folder), which the engine never writes to or deletes from.
     */
    internal fun savedElsewhere(
        saved: Map<String, *>, id: String, linkPrefix: String, root: (String) -> String?, document: (String) -> String?,
    ): Map<String, List<String>> {
        val finished = (saved[KEY_COPIED] as? Set<*>).orEmpty().filterIsInstance<String>()
        val out = LinkedHashMap<String, MutableList<String>>()
        fun add(owner: String, path: String?) {
            val other = owner.removePrefix(linkPrefix)
            if (other != id && path != null) out.getOrPut(other) { ArrayList() }.add(path)
        }
        for ((key, raw) in saved) {
            if (raw !is String) continue
            if (key.startsWith(MOVED_PREFIX)) add(key.removePrefix(MOVED_PREFIX), raw)
            if (key.startsWith(COPIED_URI_PREFIX)) add(key.removePrefix(COPIED_URI_PREFIX), document(raw))
            if (!key.startsWith(KEY_COPIED_FILES)) continue
            val owner = key.removePrefix(KEY_COPIED_FILES)
            val files = try { org.json.JSONObject(raw) } catch (_: Exception) { continue }
            // A record from before trees were saved can be of any folder its torrent was copied to.
            val trees = (saved[KEY_COPIED_FILES_TREE + owner] as? String)?.let { listOf(it) }
                ?: finished.filter { it.startsWith("$owner|") }.map { it.substringAfterLast('|') }
            for (tree in trees) {
                val folder = root(tree)?.trimEnd('/') ?: continue
                for (rel in files.keys()) add(owner, "$folder/${files.optString(rel)}")
            }
        }
        return out
    }

    /** [savedElsewhere] as the engine takes it. */
    fun savedElsewhere(context: Context, id: String, linkPrefix: String): String {
        val primary = Environment.getExternalStorageDirectory().absolutePath
        val all = savedElsewhere(
            prefs(context).all, id, linkPrefix,
            root = { try { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) } catch (_: Exception) { null } },
            document = { SafStorageManager.documentToPosixPath(android.net.Uri.parse(it), primary) },
        )
        return org.json.JSONObject(all.mapValues { org.json.JSONArray(it.value) }).toString()
    }

    /** Drops the saved names of files the user removed from a torrent, so it no longer counts as using them. */
    fun forgetCopiedFiles(context: Context, id: String, rels: Collection<String>) {
        synchronized(copiedFilesLock) {
            val p = prefs(context)
            val raw = p.getString(KEY_COPIED_FILES + id, null) ?: return
            val files = try { org.json.JSONObject(raw) } catch (_: Exception) { return }
            var changed = false
            for (rel in rels) if (files.remove(rel) != null) changed = true
            if (changed) p.edit().putString(KEY_COPIED_FILES + id, files.toString()).commit()
        }
    }

    /** True once a copy of [id] into the user's tree finished, by any version. */
    fun wasCopied(context: Context, id: String): Boolean =
        copiedSet(context).any { it.startsWith("$id|") }

    /** True once a copy of [id] finished into exactly [tree]. A copy into another folder says nothing about this one. */
    fun wasCopiedIn(context: Context, id: String, tree: String): Boolean =
        copiedSet(context).any { it.startsWith("$id|") && it.endsWith("|$tree") }

    fun markCopiedPrefix(context: Context, id: String, prefix: String) {
        synchronized(copiedSetLock) {
            prefs(context).edit().putString(copiedPrefixKey(id), prefix).apply()
        }
    }

    fun copiedPrefix(context: Context, id: String): String? = synchronized(copiedSetLock) {
        prefs(context).getString(copiedPrefixKey(id), null)
    }

    fun markSortFallback(context: Context, id: String) {
        val p = prefs(context)
        val next = HashSet(p.getStringSet(KEY_SORT_FALLBACK, emptySet()) ?: emptySet())
        if (next.add(id)) p.edit().putStringSet(KEY_SORT_FALLBACK, next).apply()
    }

    fun hasSortFallback(context: Context, id: String): Boolean =
        prefs(context).getStringSet(KEY_SORT_FALLBACK, emptySet())?.contains(id) == true

    fun hasAnySortFallback(context: Context): Boolean =
        prefs(context).getStringSet(KEY_SORT_FALLBACK, emptySet())?.isNotEmpty() == true

    /** Forget every marker of a torrent, used when it is deleted. */
    fun clearCopied(context: Context, id: String, preservePending: Boolean = false) {
        val p = prefs(context)
        if (!preservePending) clearPendingFinal(context, id)
        val ed = p.edit()
        var touched = false
        synchronized(copiedFilesLock) {
            if (p.contains(KEY_COPIED_FILES + id)) { ed.remove(KEY_COPIED_FILES + id); touched = true }
            if (p.contains(KEY_COPIED_FILES_TREE + id)) { ed.remove(KEY_COPIED_FILES_TREE + id); touched = true }
        }
        if (p.contains(deliveryKey(id))) { ed.remove(deliveryKey(id)); touched = true }
        synchronized(copiedSetLock) {
            if (p.contains(pendingTreeKey(id))) { ed.remove(pendingTreeKey(id)); touched = true }
            if (p.contains(copiedUriKey(id))) { ed.remove(copiedUriKey(id)); touched = true }
            if (p.contains(copiedPrefixKey(id))) { ed.remove(copiedPrefixKey(id)); touched = true }
            val next = HashSet(p.getStringSet(KEY_COPIED, emptySet()) ?: emptySet())
            if (next.removeAll { it.startsWith("$id|") }) { ed.putStringSet(KEY_COPIED, next); touched = true; copiedCache = null }
            val fb = HashSet(p.getStringSet(KEY_SORT_FALLBACK, emptySet()) ?: emptySet())
            if (fb.remove(id)) { ed.putStringSet(KEY_SORT_FALLBACK, fb); touched = true }
            // Applied under the lock, like markCopied, so a racing mark cannot be overwritten by this stale set.
            if (touched) ed.apply()
            copiedCache = null
        }
    }
}
