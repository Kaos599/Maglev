package com.maglev.engine.storage

import org.junit.Assert.*
import org.junit.Test

class DebridDestinationTest {
    @Test fun stagedSiblingsRecoverTheSameRelativeParents() {
        for (part in listOf("A", "B")) {
            val d = mapOf("debrid_subfolder" to "Show/$part", "folder" to "/stage/Show/$part", "name" to "clip.mkv")
            assertEquals("Show/$part", DebridDestination.relative(d))
            assertEquals("/stage/Show", DebridDestination.root(d.getValue("folder"), "Show/$part"))
            assertEquals("Show (1)", DebridDestination.copiedRoot("Show (1)/$part"))
        }
    }

    @Test fun detachedChildStillUsesItsAdmissionAndOriginalDirectory() {
        val folder = "/stage/.debrid/receipt/Show/Season"
        val row = mapOf("debrid_batch_id" to "dj", "folder" to folder, "debrid_subfolder" to "Show/Season")
        assertEquals("Show/Season", DebridDestination.relative(row, "/stage"))
        assertEquals("card", DebridDestination.admittedTree("/stage", folder, "phone") { if (it == "receipt") "card" else null })
        assertNull(DebridDestination.admittedTree("/stage", folder, "phone") { null })
        val legacy = mapOf("debrid_batch_id" to "dj", "folder" to "/stage/Show/Season")
        assertEquals("Show/Season", DebridDestination.relative(legacy, "/stage"))
    }

    @Test fun aFlatFileIsLookedForWhereItWasSaved() {
        assertEquals("card" to "Video", DebridDestination.flatPlace("card", "Video", "phone"))
        assertEquals("card" to "", DebridDestination.flatPlace("card", "", null))
        assertEquals("card" to "", DebridDestination.flatPlace("card", null, null))
        assertEquals("phone" to "", DebridDestination.flatPlace(null, null, "phone"))
        assertNull(DebridDestination.flatPlace(null, null, null))
    }

    @Test fun legacyRecoveryOnlyUsesTheExactStagingRoot() {
        val row = mapOf("debrid_job_id" to "dj", "folder" to "/stage/Show/A")
        assertEquals("Show/A", DebridDestination.relative(row, "/stage"))
        assertNull(DebridDestination.relative(row, "/sta"))
        assertNull(DebridDestination.relative(row + ("sorted_into" to "Video"), "/stage"))
        assertNull(DebridDestination.relative(row - "debrid_job_id", "/stage"))
    }

    @Test fun refusesAmbiguousOrStaleDirectories() {
        for (path in listOf("/Show", "../Show", "Show/..", "Show//A", "A\\B", ".")) {
            assertNull(DebridDestination.relative(mapOf("debrid_subfolder" to path, "folder" to "/stage/$path")))
        }
        assertNull(DebridDestination.relative(mapOf("folder" to "/stage/Else", "debrid_subfolder" to "Show")))
        assertNull(DebridDestination.relative(mapOf("folder" to "/stage/Video", "sorted_into" to "Video")))
        assertEquals("Show/A%2FB", DebridDestination.relative(mapOf("folder" to "/stage/Show/A%2FB", "debrid_subfolder" to "Show/A%2FB")))
    }

    @Test fun restartAndChangedDefaultKeepTheOriginalTreeAndRenamedRoot() {
        val saved = DebridDestination.Binding("A", "Show (1)", "doc1")
        for (current in listOf("B", null)) {
            assertEquals("A", DebridDestination.tree(saved, current))
            assertEquals("Show (1)/B", DebridDestination.destination(saved, "Show/B"))
            assertEquals("Show (1)", DebridDestination.destination(saved, "Show"))
        }
        assertEquals("B", DebridDestination.tree(null, "B"))
        assertEquals("A", DebridDestination.tree(null, "B", "A"))
        assertEquals("A", DebridDestination.tree(saved, "B", "C"))
    }

    @Test fun cannotAdoptAnotherDirectoryOrLoseTheBindingOnRetry() {
        val saved = DebridDestination.Binding("A", "Show (1)", "doc1")
        assertFalse(saved.matches("A", "doc2"))
        assertFalse(saved.matches("B", "doc1"))
        assertTrue(saved.matches("A", "doc1"))
        assertNull(DebridDestination.destination(saved, "../B"))
        assertNull(DebridDestination.destination(saved.copy(root = "Other/Show"), "Show/B"))
    }

    @Test fun bindBeforeCopyAndNeverRecreateAMissingDirectory() {
        var persisted: DebridDestination.Binding? = null
        var creates = 0
        var available = true
        var durable = false
        fun resolve(tree: String, relative: String) = DebridDestination.resolve(
            tree, relative, persisted, null,
            find = { if (available && it == "Show (1)") "doc1" else null },
            create = { assertEquals("Show", it); creates++; "doc1" },
            name = { "Show (1)" }, uri = { it },
            save = { if (durable) persisted = it; durable },
        )
        assertNull(resolve("A", "Show/A"))
        assertNull(persisted)
        durable = true
        assertEquals("doc1" to "Show (1)/A", resolve("A", "Show/A"))
        assertNull(resolve("B", "Show/B"))
        available = false
        assertNull(resolve("A", "Show/B"))
        available = true
        assertEquals("doc1" to "Show (1)/B", resolve("A", "Show/B"))
        assertEquals(2, creates)
    }

    @Test fun migrateAnOlderReceiptWithoutCreatingTheRequestedName() {
        val result = DebridDestination.resolve(
            "A", "Show/B", null, "Show (1)",
            find = { if (it == "Show (1)") "doc1" else null },
            create = { error("must not create another root") },
            name = { "Show (1)" }, uri = { it },
            save = { it.matches("A", "doc1") },
        )
        assertEquals("doc1" to "Show (1)/B", result)
    }

    @Test fun originalDestinationSurvivesBeforeTheFirstChild() {
        val folder = "/stage/.debrid/batch/Show/Season"
        val saved = mapOf("batch" to "A")
        assertEquals("A", DebridDestination.admittedTree("/stage", folder, "B", saved::get))
        assertEquals("A", DebridDestination.admittedTree("/stage", folder, null, saved::get))
        assertNull(DebridDestination.admittedTree("/stage", folder, "B") { null })
        assertEquals("B", DebridDestination.admittedTree("/stage", "/stage/Show", "B", saved::get))
        assertNull(DebridDestination.relative(mapOf("folder" to "/stage/.debrid/batch", "debrid_job_id" to "j"), "/stage"))
    }

    // A receipt goes only when no job and no download could still ask for it. A detached download keeps the batch.
    @Test fun receiptsNobodyCanUseAnyMoreAreFound() {
        fun batch(job: String) = listOf("batch_tree:$job", "batch_root:$job", "batch_doc:$job")
        val kept = listOf("debrid_tree:waiting", "debrid_tree:child", "debrid_tree:torrent") +
            batch("dj_waiting") + batch("dj_waiting/Season") + batch("dj_gone_job") + batch("dj_linked/Show/Season")
        val ended = listOf("debrid_tree:ended", "debrid_tree:wait") + batch("dj_ended") + batch("dj_ended/Season") + batch("dj_wait")
        val others = listOf("copied", "copied_uri:dl_1", "tree_uri")
        val jobs = listOf(
            mapOf("id" to "dj_waiting", "folder" to "/stage/.debrid/waiting"),
            mapOf("id" to "dj_plain", "folder" to "/storage/emulated/0/Download/Maglev"),
        )
        val rows = listOf(
            mapOf("debrid_batch_id" to "dj_gone_job", "folder" to "/stage/.debrid/child/Show/Season"),
            mapOf("debrid_job_id" to "dj_linked", "folder" to "/stage/Show"),
            mapOf("output_folder" to "/stage/.debrid/torrent"),
        )
        fun unused(jobs: List<Map<String, Any?>>) = DebridDestination.unusedReceipts(kept + ended + others, jobs, rows)
        assertEquals(ended.toSet(), unused(jobs))
        // A job that does not say where it saves could need any of them.
        assertEquals(emptySet<String>(), unused(jobs + mapOf("id" to "dj_new")))
        assertEquals((kept + ended).toSet(), DebridDestination.unusedReceipts(kept + ended + others, emptyList(), emptyList()))
    }

    @Test fun eachNestedIdentitySurvivesRestartAndAReplacedFolderIsRejected() {
        val receipts = mutableMapOf<String, DebridDestination.Binding>()
        var creates = 0
        var replaced = false
        fun resolve() = DebridDestination.resolvePath(
            "A", "Show/Season/Extras", "tree", null, receipts::get,
            find = { parent, actual -> if (replaced && actual == "Season (1)") "different" else "$parent/$actual" },
            create = { parent, requested -> creates++; "$parent/$requested (1)" },
            name = { it.substringAfterLast('/') }, uri = { it },
            save = { key, value -> receipts[key] = value; true },
        )
        val first = resolve()
        assertEquals("Show (1)/Season (1)/Extras (1)", first?.second)
        assertEquals(first, resolve())
        assertEquals(3, creates)
        replaced = true
        assertNull(resolve())
        assertEquals(3, creates)
    }
}
