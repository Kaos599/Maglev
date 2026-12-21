package com.maglev.engine.ui.screens.add.torrent

import kotlin.math.sign

/**
 * The folders, ticking and one view of a torrent's file list. Port of `utils/fileTree.ts`
 * (buildTree, buildView, tickState, tickTotals, toggleFiles, showKind, compareNames).
 *
 * Pure JVM: no Compose, no android.* imports. The engine's own file number (`index`) is the key
 * for every tick: padding files leave gaps in it, so a row's position is never used.
 */

/** What the tree needs of a file: the engine's file entry. */
internal interface TreeFile {
    val index: Int
    val path: String
    val length: Long
}

/** One folder: its direct folders and files, and every file below it (`all`) for sizes, counts and ticking. */
internal data class DirNode(
    /** Path from the top of the list, no root folder, "/" between names. The top itself is "". */
    val path: String,
    val name: String,
    val folders: List<DirNode>,
    val files: List<TreeFile>,
    val all: List<TreeFile>,
    val bytes: Long,
)

/** A file list as folders. */
internal data class FileTree(
    /** The one top folder every path sits under, skipped so the list starts one level in. "" when there is none. */
    val root: String,
    /** Some path still holds a "/" after the root is skipped. Without it the list stays flat. */
    val hasFolders: Boolean,
    val top: DirNode,
    val dirs: Map<String, DirNode>,
    val files: List<TreeFile>,
    /** A file's path from the top of the list ("Season 1/Episode 1.mkv"), by file number. */
    val rel: Map<Int, String>,
)

/** Ticked, partly ticked or unticked. An empty folder reads unticked. */
internal enum class TickState { All, Some, None }

internal enum class ShowKind { Video, Audio, Subtitles, Image, Other }

internal val SHOW_KINDS: List<ShowKind> = ShowKind.entries

internal enum class FileSortKey { Name, Size, Type }

internal data class FileSort(val key: FileSortKey = FileSortKey.Name, val ascending: Boolean = true)

internal val DEFAULT_FILE_SORT: FileSort = FileSort()

private val SUBTITLE_EXT = setOf("srt", "sub", "ass", "ssa", "vtt", "idx", "sup")

private fun segmentsOf(path: String): List<String> {
    val segs = path.split('/').filter { it.isNotEmpty() }
    return if (segs.isEmpty()) listOf(path) else segs
}

/** Builds the folders of a file list. The top folder is skipped when every path sits under the same one. */
internal fun buildTree(files: List<TreeFile>, keep: Pair<String, Boolean>? = null): FileTree {
    val split = files.map { segmentsOf(it.path) }
    var root = ""
    if (split.isNotEmpty() && split.all { it.size >= 2 && it[0] == split[0][0] }) root = split[0][0]
    // A subset of a list (one Show kind) keeps the root and folders of the whole list, so its rows line up with it.
    if (keep != null) root = keep.first
    val rels = split.map { if (root.isEmpty()) it else it.drop(1) }
    val hasFolders = keep?.second ?: rels.any { it.size > 1 }

    // TS grows the nodes in place; the same growth needs mutable drafts here, frozen once at the end.
    class Draft(val path: String, val name: String) {
        val folders = mutableListOf<Draft>()
        val files = mutableListOf<TreeFile>()
        val all = mutableListOf<TreeFile>()
        var bytes = 0L
    }
    val rel = linkedMapOf<Int, String>()
    val drafts = linkedMapOf<String, Draft>("" to Draft("", ""))
    files.forEachIndexed { i, f ->
        val segs = rels[i]
        rel[f.index] = segs.joinToString("/")
        drafts.getValue("").all += f
        drafts.getValue("").bytes += f.length
        if (!hasFolders) {
            drafts.getValue("").files += f
            return@forEachIndexed
        }
        var node = drafts.getValue("")
        for (d in 0 until segs.size - 1) {
            val path = segs.subList(0, d + 1).joinToString("/")
            val known = drafts[path]
            val next = known ?: Draft(path, segs[d]).also {
                drafts[path] = it
                node.folders += it
            }
            next.all += f
            next.bytes += f.length
            node = next
        }
        node.files += f
    }
    fun freeze(d: Draft): DirNode = DirNode(d.path, d.name, d.folders.map(::freeze), d.files.toList(), d.all.toList(), d.bytes)
    val frozen = drafts.mapValues { (_, d) -> freeze(d) }
    return FileTree(root, hasFolders, frozen.getValue(""), frozen, files, rel)
}

internal fun parentDir(dir: String): String = dir.split('/').dropLast(1).joinToString("/")

internal fun dirName(dir: String): String = dir.split('/').lastOrNull() ?: ""

private val EXT = Regex("\\.([A-Za-z0-9]+)$")

/** Coarse kind by extension, as `fileKind` in utils/fileKind.ts. */
internal fun fileKind(path: String): String {
    val ext = EXT.find(path)?.groupValues?.get(1)?.lowercase() ?: return "other"
    return when (ext) {
        in setOf("mp4", "mkv", "avi", "mov", "webm", "m4v", "wmv", "flv", "ts", "mpg", "mpeg") -> "video"
        in setOf("mp3", "flac", "ogg", "opus", "wav", "m4a", "aac", "wma") -> "audio"
        in setOf("jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "svg") -> "image"
        in setOf("zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz") -> "archive"
        in setOf("pdf", "txt", "nfo", "md", "doc", "docx", "epub", "mobi", "azw3", "cbz", "cbr", "srt", "sub") -> "doc"
        in setOf("apk", "xapk", "aab") -> "app"
        in setOf("iso", "img", "bin", "cue") -> "disc"
        else -> "other"
    }
}

/** Which "Show" chip a file belongs to. */
internal fun showKind(path: String): ShowKind {
    val ext = EXT.find(path)?.groupValues?.get(1)?.lowercase()
    if (ext != null && ext in SUBTITLE_EXT) return ShowKind.Subtitles
    return when (fileKind(path)) {
        "video" -> ShowKind.Video
        "audio" -> ShowKind.Audio
        "image" -> ShowKind.Image
        else -> ShowKind.Other
    }
}

/** How many of these files are ticked, and their bytes. */
internal data class TickTotals(val count: Int, val bytes: Long)

internal fun tickTotals(files: List<TreeFile>, selected: Set<Int>): TickTotals {
    var count = 0
    var bytes = 0L
    for (f in files) {
        if (f.index !in selected) continue
        count++
        bytes += f.length
    }
    return TickTotals(count, bytes)
}

internal fun tickState(files: List<TreeFile>, selected: Set<Int>): TickState {
    var on = 0
    for (f in files) if (f.index in selected) on++
    return when {
        on == 0 -> TickState.None
        on == files.size -> TickState.All
        else -> TickState.Some
    }
}

/** The box on a folder or on the bar: unticks everything when all of it is ticked, otherwise ticks all of it. */
internal fun toggleFiles(selected: Set<Int>, files: List<TreeFile>): Set<Int> {
    val next = selected.toMutableSet()
    val untick = files.isNotEmpty() && tickState(files, selected) == TickState.All
    for (f in files) {
        if (untick) next.remove(f.index) else next.add(f.index)
    }
    return next
}

private val CHUNK = Regex("(\\d+)|(\\D+)")

/**
 * Names the way people count: "Episode 2" before "Episode 10", capitals ignored. TS uses
 * localeCompare for text runs; this compares them case-insensitively, which is locale-free.
 */
internal fun compareNames(a: String, b: String): Int {
    val ca = CHUNK.findAll(a.lowercase()).map { it.value }.toList()
    val cb = CHUNK.findAll(b.lowercase()).map { it.value }.toList()
    for (i in 0 until minOf(ca.size, cb.size)) {
        val x = ca[i]
        val y = cb[i]
        if (x == y) continue
        val nx = x.first().isDigit()
        val ny = y.first().isDigit()
        if (nx && ny) {
            val sx = x.trimStart('0')
            val sy = y.trimStart('0')
            if (sx.length != sy.length) return if (sx.length < sy.length) -1 else 1
            if (sx != sy) return if (sx < sy) -1 else 1
            if (x.length != y.length) return x.length - y.length
        } else {
            val d = x.compareTo(y, ignoreCase = true)
            if (d != 0) return d.sign
            return if (x < y) -1 else 1
        }
    }
    if (ca.size != cb.size) return ca.size - cb.size
    // Same chunks ignoring case: the RN falls back to the exact strings.
    return a.compareTo(b).sign
}

/** One row of the list. */
internal sealed interface FileListRow {
    data class Up(val parent: String) : FileListRow
    data class Folder(val node: DirNode) : FileListRow
    data class FileItem(val file: TreeFile, val label: String) : FileListRow
}

internal data class FileViewOptions(
    /** The folder being looked at, "" for the top. Ignored while a search or Show chip is on. */
    val dir: String = "",
    val query: String = "",
    val show: ShowKind? = null,
    val sort: FileSort = DEFAULT_FILE_SORT,
)

internal data class FileView(
    val rows: List<FileListRow>,
    /** What the bar's box acts on: this folder and everything below it, or the matches. */
    val visible: List<TreeFile>,
    /** Every file the search and Show chip let through, wherever it sits. */
    val matched: List<TreeFile>,
    /** The folder shown ("" when searching, filtering or flat). */
    val dir: String,
    /** A search or Show chip is on. */
    val filtering: Boolean,
    /** The rows are one flat list (a search, or a torrent with no folders). */
    val flat: Boolean,
    /** Counts for the Show chips, over the files the search lets through. */
    val counts: Map<ShowKind, Int>,
)

private fun extOf(name: String): String = EXT.find(name)?.groupValues?.get(1)?.lowercase() ?: ""

private fun sortFiles(list: List<TreeFile>, sort: FileSort, nameOf: (TreeFile) -> String): List<TreeFile> {
    val sign = if (sort.ascending) 1 else -1
    fun byName(a: TreeFile, b: TreeFile) = compareNames(nameOf(a), nameOf(b))
    fun cmp(a: TreeFile, b: TreeFile): Int = when (sort.key) {
        FileSortKey.Size -> (a.length - b.length).sign.takeIf { it != 0 } ?: byName(a, b)
        FileSortKey.Type -> {
            val x = extOf(a.path)
            val y = extOf(b.path)
            if (x == y) byName(a, b) else x.compareTo(y).sign
        }
        FileSortKey.Name -> byName(a, b)
    }
    return list.sortedWith { a, b ->
        val c = sign * cmp(a, b)
        if (c != 0) c else a.index - b.index
    }
}

private fun sortFolders(list: List<DirNode>, sort: FileSort): List<DirNode> {
    val sign = if (sort.ascending) 1 else -1
    fun cmp(a: DirNode, b: DirNode): Int =
        if (sort.key == FileSortKey.Size) {
            (a.bytes - b.bytes).sign.takeIf { it != 0 } ?: compareNames(a.name, b.name)
        } else {
            compareNames(a.name, b.name)
        }
    return list.sortedWith { a, b ->
        val c = sign * cmp(a, b)
        if (c != 0) c else 0
    }
}

/**
 * The rows for one look at the list: a folder's contents, or flat results while searching. A Show
 * chip alone filters inside the folders.
 */
internal fun buildView(tree: FileTree, opts: FileViewOptions): FileView {
    val q = opts.query.trim().lowercase()
    val queried = if (q.isEmpty()) tree.files else tree.files.filter { it.path.lowercase().contains(q) }
    val counts = ShowKind.entries.associateWith { kind -> queried.count { showKind(it.path) == kind } }
    val matched = if (opts.show != null) queried.filter { showKind(it.path) == opts.show } else queried
    val filtering = q.isNotEmpty() || opts.show != null
    // Never the one top folder: the same words before every file would push out the part that tells them apart.
    fun labelOf(f: TreeFile): String = tree.rel[f.index] ?: f.path

    if (q.isNotEmpty() || !tree.hasFolders) {
        val list = if (filtering) matched else tree.files
        val rows = sortFiles(list, opts.sort, ::labelOf).map { FileListRow.FileItem(it, labelOf(it)) }
        return FileView(rows, list, matched, "", filtering, true, counts)
    }

    // Only a Show chip is on: browse the folders of just that kind.
    val shown = if (opts.show != null) buildTree(matched, tree.root to true) else tree
    // A folder the chip emptied is gone: stand in the nearest folder above that still has files.
    var want = opts.dir
    while (want.isNotEmpty() && !shown.dirs.containsKey(want)) want = parentDir(want)
    val node = shown.dirs[want] ?: shown.top
    val rows = mutableListOf<FileListRow>()
    if (node.path.isNotEmpty()) rows += FileListRow.Up(parentDir(node.path))
    for (d in sortFolders(node.folders, opts.sort)) rows += FileListRow.Folder(d)
    fun leaf(f: TreeFile): String = shown.rel[f.index]?.split('/')?.lastOrNull() ?: f.path
    for (file in sortFiles(node.files, opts.sort, ::leaf)) rows += FileListRow.FileItem(file, leaf(file))
    return FileView(rows, node.all, matched, node.path, filtering, false, counts)
}
