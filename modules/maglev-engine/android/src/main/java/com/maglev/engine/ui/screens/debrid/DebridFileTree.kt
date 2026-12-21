package com.maglev.engine.ui.screens.debrid

/**
 * The file tree the Choose files list browses, ported from utils/fileTree.ts and
 * utils/fileKind.ts: the same folders, the same rows, the same ticks, the same "Show" kinds and
 * the same natural sort. Pure, no Compose.
 *
 * One known simplification: the React Native tree caches file metadata in a WeakMap; this one
 * works it out per view, which builds only when the list or a filter changes.
 */

/** What the tree needs of a file. `index` is the engine's own file number, the key for every tick. */
internal data class TreeFile(
    val index: Int,
    val path: String,
    val length: Long,
    /** Bytes on disk, for the torrent page. Left out where nothing is downloading yet. */
    val progressBytes: Long = 0,
)

/** One folder: its direct folders and files, and every file below it (`all`) for sizes and ticks. */
internal data class DirNode<T : TreeFile>(
    val path: String,
    val name: String,
    val folders: MutableList<DirNode<T>> = mutableListOf(),
    val files: MutableList<T> = mutableListOf(),
    val all: MutableList<T> = mutableListOf(),
    var bytes: Long = 0,
)

internal data class FileTree<T : TreeFile>(
    /** The one top folder every path sits under, skipped so the list starts one level in. "" when there is none. */
    val root: String,
    val hasFolders: Boolean,
    val top: DirNode<T>,
    val dirs: Map<String, DirNode<T>>,
    val files: List<T>,
    /** A file's path from the top of the list, by file number. */
    val rel: Map<Int, String>,
)

internal enum class TickState { All, Some, None }

internal enum class ShowKind { Video, Audio, Subtitles, Image, Other }

internal val SHOW_KINDS: List<ShowKind> = ShowKind.values().toList()

internal enum class FileSortKey { Name, Size, Type }

internal data class FileSort(
    val key: FileSortKey = FileSortKey.Name,
    val descending: Boolean = false,
)

internal val DEFAULT_FILE_SORT = FileSort()

private val SUBTITLE_EXT = setOf("srt", "sub", "ass", "ssa", "vtt", "idx", "sup")

private val FILE_KINDS: Map<String, List<String>> =
    mapOf(
        "video" to listOf("mp4", "mkv", "avi", "mov", "webm", "m4v", "wmv", "flv", "ts", "mpg", "mpeg"),
        "audio" to listOf("mp3", "flac", "ogg", "opus", "wav", "m4a", "aac", "wma"),
        "image" to listOf("jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "svg"),
        "archive" to listOf("zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz"),
        "doc" to listOf("pdf", "txt", "nfo", "md", "doc", "docx", "epub", "mobi", "azw3", "cbz", "cbr", "srt", "sub"),
        "app" to listOf("apk", "xapk", "aab"),
        "disc" to listOf("iso", "img", "bin", "cue"),
    )

private val KIND_BY_EXT: Map<String, String> =
    FILE_KINDS.flatMap { (kind, exts) -> exts.map { it to kind } }.toMap()

private fun extOf(path: String): String = Regex("\\.([A-Za-z0-9]+)$").find(path)?.groupValues?.get(1)?.lowercase() ?: ""

/** Coarse kind by extension; unknown extensions are "other". */
internal fun fileKind(path: String): String = KIND_BY_EXT[extOf(path)] ?: "other"

/** Pixel glyph name for a file path (the kit's generated icon names). */
internal fun fileGlyph(path: String): String =
    when (fileKind(path)) {
        "video" -> "file-video"
        "audio" -> "file-audio"
        "image" -> "file-image"
        "archive" -> "file-archive"
        "doc" -> "file-doc"
        "app" -> "file-app"
        "disc" -> "file-disc"
        else -> "file"
    }

/** Which "Show" chip a file belongs to. */
internal fun showKind(path: String): ShowKind {
    val ext = extOf(path)
    if (ext in SUBTITLE_EXT) return ShowKind.Subtitles
    return when (fileKind(path)) {
        "video" -> ShowKind.Video
        "audio" -> ShowKind.Audio
        "image" -> ShowKind.Image
        else -> ShowKind.Other
    }
}

private fun segmentsOf(path: String): List<String> {
    val segs = path.split('/').filter { it.isNotEmpty() }
    return if (segs.isNotEmpty()) segs else listOf(path)
}

/**
 * Builds the folders of a file list. The top folder is skipped when every path sits under the
 * same one. [keepRoot]/[keepHasFolders] let a subset (one Show kind) keep the folders of the whole
 * list, so its rows line up with it.
 */
internal fun <T : TreeFile> buildTree(
    files: List<T>,
    keepRoot: String? = null,
    keepHasFolders: Boolean? = null,
): FileTree<T> {
    val split = files.map { segmentsOf(it.path) }
    var root = ""
    if (split.isNotEmpty() && split.all { it.size >= 2 && it[0] == split[0][0] }) root = split[0][0]
    if (keepRoot != null) root = keepRoot
    val rels = split.map { if (root.isNotEmpty()) it.drop(1) else it }
    val hasFolders = keepHasFolders ?: rels.any { it.size > 1 }

    val top = DirNode<T>("", "")
    val dirs = LinkedHashMap<String, DirNode<T>>()
    dirs[""] = top
    val rel = LinkedHashMap<Int, String>()
    files.forEachIndexed { i, f ->
        val segs = rels[i]
        rel[f.index] = segs.joinToString("/")
        top.all.add(f)
        top.bytes += f.length
        if (!hasFolders) {
            top.files.add(f)
            return@forEachIndexed
        }
        var node = top
        for (d in 0 until segs.size - 1) {
            val path = segs.take(d + 1).joinToString("/")
            var next = dirs[path]
            if (next == null) {
                next = DirNode(path, segs[d])
                dirs[path] = next
                node.folders.add(next)
            }
            next.all.add(f)
            next.bytes += f.length
            node = next
        }
        node.files.add(f)
    }
    return FileTree(root, hasFolders, top, dirs, files, rel)
}

internal fun parentDir(dir: String): String = dir.split('/').dropLast(1).joinToString("/")

internal fun dirName(dir: String): String = dir.split('/').lastOrNull() ?: ""

/** Ticked, partly ticked or unticked, from the files a row stands for. An empty folder reads unticked. */
internal fun tickState(
    files: List<Int>,
    selected: Set<Int>,
): TickState {
    var on = 0
    for (i in files) if (i in selected) on++
    return if (on == 0) TickState.None else if (on == files.size) TickState.All else TickState.Some
}

/** How many of these files are ticked, and their bytes. */
internal fun tickTotals(
    files: List<TreeFile>,
    selected: Set<Int>,
): Pair<Int, Long> {
    var count = 0
    var bytes = 0L
    for (f in files) {
        if (f.index !in selected) continue
        count++
        bytes += f.length
    }
    return count to bytes
}

/** The box on a folder or on the bar: unticks everything when all of it is ticked, otherwise ticks all of it. */
internal fun toggleFiles(
    selected: Set<Int>,
    files: List<Int>,
): Set<Int> {
    val next = selected.toMutableSet()
    val untick = files.isNotEmpty() && tickState(files, selected) == TickState.All
    for (i in files) if (untick) next.remove(i) else next.add(i)
    return next
}

private val CHUNK = Regex("(\\d+)|(\\D+)")

private fun chunksOf(name: String): List<String> = CHUNK.findAll(name.lowercase()).map { it.value }.toList()

/** Names the way people count: "Episode 2" before "Episode 10", capitals ignored. */
internal fun compareNames(
    a: String,
    b: String,
): Int {
    val ca = chunksOf(a)
    val cb = chunksOf(b)
    for (i in 0 until minOf(ca.size, cb.size)) {
        val x = ca[i]
        val y = cb[i]
        if (x == y) continue
        val nx = x[0] in '0'..'9'
        val ny = y[0] in '0'..'9'
        if (nx && ny) {
            // Digit runs of any length compare as text once the leading zeros are gone.
            val sx = x.trimStart('0')
            val sy = y.trimStart('0')
            if (sx.length != sy.length) return if (sx.length < sy.length) -1 else 1
            if (sx != sy) return if (sx < sy) -1 else 1
            if (x.length != y.length) return x.length - y.length
        } else {
            val d = x.compareTo(y, ignoreCase = true)
            if (d != 0) return if (d < 0) -1 else 1
            return if (x < y) -1 else 1
        }
    }
    if (ca.size != cb.size) return ca.size - cb.size
    return a.compareTo(b).let { if (it < 0) -1 else if (it > 0) 1 else 0 }
}

internal sealed class FileRow<out T : TreeFile> {
    // FileRow is covariant, so FileRow<Nothing> is a FileRow<T> for every T.
    data class Up(val parent: String) : FileRow<Nothing>()

    data class Folder<T : TreeFile>(val node: DirNode<T>) : FileRow<T>()

    data class File<T : TreeFile>(val file: T, val label: String) : FileRow<T>()
}

internal data class FileViewOptions(
    /** The folder being looked at, "" for the top. Ignored while a search or Show chip is on. */
    val dir: String = "",
    val query: String = "",
    val show: ShowKind? = null,
    val sort: FileSort = DEFAULT_FILE_SORT,
)

internal data class FileCounts(
    val all: Int = 0,
    val video: Int = 0,
    val audio: Int = 0,
    val subtitles: Int = 0,
    val image: Int = 0,
    val other: Int = 0,
) {
    operator fun get(kind: ShowKind): Int =
        when (kind) {
            ShowKind.Video -> video
            ShowKind.Audio -> audio
            ShowKind.Subtitles -> subtitles
            ShowKind.Image -> image
            ShowKind.Other -> other
        }
}

internal data class FileView<T : TreeFile>(
    val rows: List<FileRow<T>>,
    /** What the bar's box acts on: this folder and everything below it, or the matches. */
    val visible: List<T>,
    /** Every file the search and Show chip let through, wherever it sits. */
    val matched: List<T>,
    val dir: String,
    /** A search or Show chip is on. */
    val filtering: Boolean,
    /** The rows are one flat list (a search, or a torrent with no folders). */
    val flat: Boolean,
    /** Counts for the Show chips, over the files the search lets through. */
    val counts: FileCounts,
)

private fun <T : TreeFile> sortFiles(
    list: List<T>,
    sort: FileSort,
    nameOf: (T) -> String,
): List<T> {
    val sign = if (sort.descending) -1 else 1
    fun byName(
        a: T,
        b: T,
    ): Int = compareNames(nameOf(a), nameOf(b))
    fun cmp(
        a: T,
        b: T,
    ): Int =
        when (sort.key) {
            FileSortKey.Size -> a.length.compareTo(b.length).let { if (it != 0) it else byName(a, b) }
            FileSortKey.Type -> {
                val x = extOf(a.path)
                val y = extOf(b.path)
                when {
                    x == y -> byName(a, b)
                    x < y -> -1
                    else -> 1
                }
            }
            FileSortKey.Name -> byName(a, b)
        }
    return list.sortedWith { a, b -> (sign * cmp(a, b)).let { if (it != 0) it else a.index - b.index } }
}

private fun <T : TreeFile> sortFolders(
    list: List<DirNode<T>>,
    sort: FileSort,
): List<DirNode<T>> {
    val sign = if (sort.descending) -1 else 1
    fun cmp(
        a: DirNode<T>,
        b: DirNode<T>,
    ): Int =
        if (sort.key == FileSortKey.Size) {
            a.bytes.compareTo(b.bytes).let { if (it != 0) it else compareNames(a.name, b.name) }
        } else {
            compareNames(a.name, b.name)
        }
    return list.sortedWith { a, b -> sign * cmp(a, b) }
}

/**
 * The rows for one look at the list: a folder's contents, or flat results while searching. A Show
 * chip alone filters inside the folders: folders without that kind drop out, and a folder's size
 * and counts are that kind's.
 */
internal fun <T : TreeFile> buildView(
    tree: FileTree<T>,
    opts: FileViewOptions,
): FileView<T> {
    val q = opts.query.trim().lowercase()
    val queried = if (q.isNotEmpty()) tree.files.filter { it.path.lowercase().contains(q) } else tree.files.toList()
    val counts =
        FileCounts(
            all = queried.size,
            video = queried.count { showKind(it.path) == ShowKind.Video },
            audio = queried.count { showKind(it.path) == ShowKind.Audio },
            subtitles = queried.count { showKind(it.path) == ShowKind.Subtitles },
            image = queried.count { showKind(it.path) == ShowKind.Image },
            other = queried.count { showKind(it.path) == ShowKind.Other },
        )
    val matched = if (opts.show != null) queried.filter { showKind(it.path) == opts.show } else queried
    val filtering = q.isNotEmpty() || opts.show != null
    // Never the one top folder: the same words before every file would push out the part that tells them apart.
    fun labelOf(f: T): String = tree.rel[f.index] ?: f.path

    val searching = q.isNotEmpty()
    if (searching || !tree.hasFolders) {
        val list = if (filtering) matched else tree.files
        val rows = sortFiles(list, opts.sort, ::labelOf).map { FileRow.File(it, labelOf(it)) }
        return FileView(rows, list.toList(), matched, "", filtering, true, counts)
    }

    // Only a Show chip is on: browse the folders of just that kind, with the whole list's shape.
    val shown = if (opts.show != null) buildTree(matched, keepRoot = tree.root, keepHasFolders = true) else tree
    // A folder the chip emptied is gone: stand in the nearest folder above that still has files.
    var want = opts.dir
    while (want.isNotEmpty() && !shown.dirs.containsKey(want)) want = parentDir(want)
    val node = shown.dirs[want] ?: shown.top
    val rows = mutableListOf<FileRow<T>>()
    if (node.path.isNotEmpty()) rows += FileRow.Up(parentDir(node.path))
    for (d in sortFolders(node.folders, opts.sort)) rows += FileRow.Folder(d)
    fun leaf(f: T): String = shown.rel[f.index]?.split('/')?.lastOrNull() ?: f.path
    for (file in sortFiles(node.files, opts.sort) { leaf(it) }) rows += FileRow.File(file, leaf(file))
    return FileView(rows, node.all.toList(), matched, node.path, filtering, false, counts)
}
