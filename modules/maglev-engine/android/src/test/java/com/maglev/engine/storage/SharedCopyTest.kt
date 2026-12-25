package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Two torrents with the same file at the same path share one saved copy, and removing one must leave it for the other. */
class SharedCopyTest {
    private val card = "content://provider/tree/card"
    private val inner = "content://provider/tree/card-movies"
    private val roots = mapOf(card to "/storage/card", inner to "/storage/card/Movies")

    private fun users(saved: Map<String, Any?>, tree: String, vararg paths: String) =
        StorageManager.copyUsers(saved, "first", tree, paths.toList()) { roots[it] ?: it }

    private fun record(id: String, tree: String?, files: String) =
        mapOf("copied_files:$id" to files) + (if (tree == null) emptyMap() else mapOf("copied_files_tree:$id" to tree))

    @Test fun aSavedFolderHoldsEveryFileUnderItsOwnName() {
        val rels = listOf("a.mkv", "subs/a.srt")
        assertEquals("Films", StorageManager.savedFolder(rels, mapOf("a.mkv" to "Films/a.mkv", "subs/a.srt" to "Films/subs/a.srt")))
        assertEquals("", StorageManager.savedFolder(rels, mapOf("a.mkv" to "a.mkv", "subs/a.srt" to "subs/a.srt")))
        assertEquals("one took a free name", null, StorageManager.savedFolder(rels, mapOf("a.mkv" to "Films/a (1).mkv", "subs/a.srt" to "Films/subs/a.srt")))
        assertEquals("in two folders", null, StorageManager.savedFolder(rels, mapOf("a.mkv" to "Films/a.mkv", "subs/a.srt" to "Other/subs/a.srt")))
        assertEquals("one was never recorded", null, StorageManager.savedFolder(rels, mapOf("a.mkv" to "Films/a.mkv")))
        assertEquals("a longer name is another file", null, StorageManager.savedFolder(listOf("a.mkv"), mapOf("a.mkv" to "Films/ba.mkv")))
    }

    @Test fun findsTheOtherTorrentThatUsesTheFile() {
        val saved = record("first", card, """{"a.mkv":"a.mkv","b.mkv":"b.mkv"}""") + record("second", card, """{"pack/a.mkv":"a.mkv"}""")
        val users = users(saved, card, "a.mkv", "b.mkv")
        assertEquals(setOf("a.mkv"), users.keys)
        assertEquals(StorageManager.CopyUser("second", card, "pack/a.mkv", "a.mkv"), users.getValue("a.mkv").single())
    }

    @Test fun theSameFolderPickedThroughAnotherTreeCounts() {
        val users = users(record("second", inner, """{"a.mkv":"A.mkv"}"""), card, "Movies/a.mkv")
        assertEquals("second", users.getValue("Movies/a.mkv").single().id)
    }

    @Test fun anotherFolderOrFileDoesNotCount() {
        val saved = record("second", inner, """{"a.mkv":"a.mkv"}""") + record("third", card, """{"a.mkv":"a (1).mkv"}""")
        assertTrue(users(saved, card, "a.mkv").isEmpty())
    }

    @Test fun aRecordWithoutATreeNeedsAFinishedCopyIntoThisOne() {
        val old = record("second", null, """{"a.mkv":"a.mkv"}""")
        assertTrue(users(old, card, "a.mkv").isEmpty())
        val finished = old + ("copied_ids" to setOf("second|/staging|$card"))
        assertEquals("second", users(finished, card, "a.mkv").getValue("a.mkv").single().id)
    }

    @Test fun aBrokenRecordIsSkipped() {
        val saved = record("second", card, "{broken") + record("third", card, """{"a.mkv":"a.mkv"}""")
        assertEquals("third", users(saved, card, "a.mkv").getValue("a.mkv").single().id)
    }
}
