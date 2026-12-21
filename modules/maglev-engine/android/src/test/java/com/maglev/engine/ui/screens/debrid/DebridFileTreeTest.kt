package com.maglev.engine.ui.screens.debrid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The file tree against utils/fileTree.ts: one root skipped, folders, natural sort, ticks and filters. */
class DebridFileTreeTest {
    private val files =
        listOf(
            TreeFile(0, "Show/E01.mkv", 10),
            TreeFile(1, "Show/Season 1/E02.mkv", 20),
            TreeFile(2, "Show/Season 1/E10.mkv", 5),
            TreeFile(3, "Show/Season 1/E2.mkv", 7),
            TreeFile(4, "Show/readme.txt", 1),
        )

    @Test
    fun `the one top folder is skipped`() {
        val tree = buildTree(files)
        assertEquals("Show", tree.root)
        assertTrue(tree.hasFolders)
        assertEquals("E01.mkv", tree.rel[0])
        assertEquals("Season 1/E02.mkv", tree.rel[1])
        assertEquals(43L, tree.top.bytes)
    }

    @Test
    fun `a flat list has no folders`() {
        val tree = buildTree(listOf(TreeFile(0, "a.mkv", 1), TreeFile(1, "b.mkv", 2)))
        assertFalse(tree.hasFolders)
        assertEquals("", tree.root)
    }

    @Test
    fun `the top view lists folders first, then files`() {
        val view = buildView(buildTree(files), FileViewOptions())
        assertEquals(3, view.rows.size)
        val folder = view.rows[0] as FileRow.Folder
        assertEquals("Season 1", folder.node.name)
        assertEquals("E01.mkv", (view.rows[1] as FileRow.File).label)
        assertEquals("readme.txt", (view.rows[2] as FileRow.File).label)
        assertEquals("", view.dir)
        assertFalse(view.flat)
    }

    @Test
    fun `inside a folder an up row comes first and names sort naturally`() {
        val view = buildView(buildTree(files), FileViewOptions(dir = "Season 1"))
        assertEquals("Season 1", view.dir)
        assertTrue(view.rows[0] is FileRow.Up)
        assertEquals(listOf("E2.mkv", "E02.mkv", "E10.mkv"), view.rows.drop(1).map { (it as FileRow.File).label })
        assertEquals(3, view.visible.size)
    }

    @Test
    fun `a search is one flat list of full paths`() {
        val view = buildView(buildTree(files), FileViewOptions(query = "e0"))
        assertTrue(view.flat)
        assertTrue(view.filtering)
        assertEquals(listOf("E01.mkv", "Season 1/E02.mkv"), view.rows.map { (it as FileRow.File).label })
        assertEquals(2, view.matched.size)
        assertEquals(2, view.counts.all)
        assertEquals(2, view.counts.video)
    }

    @Test
    fun `a Show chip keeps the folders and filters their files`() {
        val tree = buildTree(files)
        val view = buildView(tree, FileViewOptions(show = ShowKind.Video))
        assertEquals(1, view.rows.count { it is FileRow.Folder })
        assertEquals(1, view.counts.other)
        assertEquals(4, view.counts.video)
        // A folder the chip emptied is gone: standing in "No such place" falls back to the top.
        val inside = buildView(tree, FileViewOptions(dir = "No such place", show = ShowKind.Video))
        assertEquals("", inside.dir)
    }

    @Test
    fun `sort by size and descending`() {
        val view = buildView(buildTree(files), FileViewOptions(dir = "Season 1", sort = FileSort(FileSortKey.Size, descending = true)))
        assertEquals(listOf("E02.mkv", "E2.mkv", "E10.mkv"), view.rows.drop(1).map { (it as FileRow.File).label })
    }

    @Test
    fun `ticks are all, some or none, and a box toggles the whole set`() {
        val all = listOf(0, 1, 2)
        assertEquals(TickState.None, tickState(all, emptySet()))
        assertEquals(TickState.Some, tickState(all, setOf(1)))
        assertEquals(TickState.All, tickState(all, setOf(0, 1, 2)))
        assertEquals(TickState.None, tickState(emptyList<Int>(), emptySet()))
        assertEquals(setOf(0, 1, 2), toggleFiles(emptySet(), all))
        assertEquals(emptySet<Int>(), toggleFiles(setOf(0, 1, 2), all))
        assertEquals(setOf(1), toggleFiles(setOf(0, 1, 2), listOf(0, 2)))
        assertEquals(1 to 10L, tickTotals(files.take(2), setOf(0)))
    }

    @Test
    fun `names compare the way people count`() {
        assertTrue(compareNames("Episode 2", "Episode 10") < 0)
        assertTrue(compareNames("a2", "a10") < 0)
        assertTrue(compareNames("A", "a") < 0)
        assertEquals(0, compareNames("same", "same"))
        assertTrue(compareNames("a02", "a2") > 0)
    }

    @Test
    fun `the kinds and glyphs follow the extension`() {
        assertEquals(ShowKind.Video, showKind("x.MKV"))
        assertEquals(ShowKind.Subtitles, showKind("x.srt"))
        assertEquals(ShowKind.Other, showKind("x.nfo"))
        assertEquals("file-video", fileGlyph("x.mkv"))
        assertEquals("file", fileGlyph("x.unknown"))
    }
}
