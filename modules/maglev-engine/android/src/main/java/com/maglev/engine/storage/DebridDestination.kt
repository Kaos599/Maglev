package com.maglev.engine.storage

/** The service path is data, never a request to navigate out of the download directory. */
internal object DebridDestination {
    private fun valid(path: String): Boolean = path.split('/').all {
        it.isNotBlank() && it != "." && it != ".." && '\\' !in it && it.none(Char::isISOControl)
    }

    /** Only legacy jobs can fall back to Settings. A missing admission receipt must stop the copy. */
    fun admittedTree(staging: String, folder: String, fallback: String?, lookup: (String) -> String?): String? {
        val prefix = "$staging/.debrid/"
        if (!folder.startsWith(prefix)) return fallback
        val key = folder.removePrefix(prefix).substringBefore('/')
        return if (valid(key)) lookup(key) else null
    }

    /** Older staged children have only the absolute staging folder and their debrid job ID. */
    fun relative(row: Map<String, Any?>, staging: String? = null): String? {
        val folder = row["folder"] as? String ?: return null
        val path = row["debrid_subfolder"] as? String ?: run {
            if ((row["debrid_job_id"] ?: row["debrid_batch_id"]) == null || row["sorted_into"] != null || staging == null || !folder.startsWith("$staging/")) return null
            if (folder.startsWith("$staging/.debrid/")) return null
            folder.removePrefix("$staging/")
        }
        return path.takeIf { valid(it) && folder.endsWith("/$it") }
    }

    /** The preference names a debrid destination is saved under: the picked folder, and the folders made in it. */
    const val TREE = "debrid_tree:"
    const val BATCH_TREE = "batch_tree:"
    const val BATCH_ROOT = "batch_root:"
    const val BATCH_DOCUMENT = "batch_doc:"

    /**
     * The receipts among [saved] that nothing in the engine's list can ask for any more. A job may still start a file
     * while it is in the list, ended or not. [rows] are the downloads and torrents: a download outlives its job and keeps
     * the job's ID, and its copy can still be tried again. Nothing is unused while a job does not say where it saves.
     */
    fun unusedReceipts(saved: Collection<String>, jobs: List<Map<String, Any?>>, rows: List<Map<String, Any?>>): Set<String> {
        if (jobs.any { it["folder"] !is String }) return emptySet()
        val trees = (jobs + rows).flatMap { listOf(it["folder"], it["output_folder"]) }.filterIsInstance<String>()
            .filter { "/.debrid/" in it }.map { it.substringAfter("/.debrid/").substringBefore('/') }.toSet()
        val batches = (jobs.map { it["id"] } + rows.flatMap { listOf(it["debrid_job_id"], it["debrid_batch_id"]) }).toSet()
        return saved.filterTo(HashSet()) { name ->
            when {
                name.startsWith(TREE) -> name.removePrefix(TREE) !in trees
                // A folder below the torrent's own is saved as the job's ID and the path to it.
                listOf(BATCH_TREE, BATCH_ROOT, BATCH_DOCUMENT).any(name::startsWith) ->
                    name.substringAfter(':').substringBefore('/') !in batches
                else -> false
            }
        }
    }

    /** Resolve from the full listing's root, even when the user picked a single nested file. */
    fun root(folder: String, relative: String): String =
        folder.removeSuffix(relative) + relative.substringBefore('/')

    /**
     * The tree and the folder in it that hold a file with no folder of its own. [copied] is the tree its copy was written
     * to and [prefix] the type folder there. [admitted] is the tree picked for a debrid file that is not copied yet. Null
     * when neither is known. Today's default is never an answer: it can have changed since.
     */
    fun flatPlace(copied: String?, prefix: String?, admitted: String?): Pair<String, String>? = when {
        copied != null -> copied to prefix.orEmpty()
        admitted != null -> admitted to ""
        else -> null
    }

    /** SAF can rename a directory on creation. Use the recorded name instead of guessing. */
    fun copiedRoot(prefix: String?): String? = prefix?.takeIf(::valid)?.substringBefore('/')

    /** The tree and the directory identity must both survive a settings change or restart. */
    data class Binding(val tree: String, val root: String, val document: String) {
        fun matches(treeUri: String, directoryUri: String): Boolean =
            tree == treeUri && document == directoryUri && document.isNotBlank()
    }

    /** A legacy child receipt also takes precedence over a later settings change. */
    fun tree(saved: Binding?, current: String?, previous: String? = null): String? =
        saved?.tree ?: previous ?: current

    /** Replace only the torrent root. The remaining levels still belong to this child. */
    fun destination(saved: Binding, relative: String): String? {
        if (!valid(relative) || !valid(saved.root) || '/' in saved.root) return null
        return saved.root + relative.removePrefix(relative.substringBefore('/'))
    }

    /** Under the tree lock, use the recorded node or persist the first actual provider name before any write. */
    fun <D : Any> resolve(
        tree: String, relative: String, saved: Binding?, previousRoot: String?,
        find: (String) -> D?, create: (String) -> D?, name: (D) -> String?, uri: (D) -> String,
        save: (Binding) -> Boolean,
    ): Pair<D, String>? {
        val requested = copiedRoot(relative) ?: return null
        if (saved != null && saved.tree != tree) return null
        val existing = saved?.root ?: previousRoot
        val node = if (existing != null) {
            if (copiedRoot(existing) != existing) return null
            find(existing) ?: return null
        } else create(requested) ?: return null
        val current = Binding(tree, name(node) ?: return null, uri(node))
        if (saved != null && !saved.matches(tree, current.document)) return null
        val path = destination(current, relative) ?: return null
        if (!save(current)) return null
        return node to path
    }

    /** Resolve each level beneath the previously verified parent. The empty key is the original root receipt. */
    fun <D : Any> resolvePath(
        tree: String, relative: String, parent: D, previousRoot: String?,
        load: (String) -> Binding?, find: (D, String) -> D?, create: (D, String) -> D?,
        name: (D) -> String?, uri: (D) -> String, save: (String, Binding) -> Boolean,
    ): Pair<D, String>? {
        if (!valid(relative)) return null
        var directory = parent
        var key = ""
        val actual = mutableListOf<String>()
        for ((index, part) in relative.split('/').withIndex()) {
            if (index > 0) key += "/$part"
            val level = resolve(
                tree, part, load(key), if (index == 0) previousRoot else null,
                find = { find(directory, it) }, create = { create(directory, it) },
                name = name, uri = uri, save = { save(key, it) },
            ) ?: return null
            directory = level.first
            actual.add(level.second)
        }
        return directory to actual.joinToString("/")
    }
}
