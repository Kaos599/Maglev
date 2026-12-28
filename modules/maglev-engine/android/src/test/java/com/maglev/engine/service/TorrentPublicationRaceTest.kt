package com.maglev.engine.service

import com.maglev.engine.storage.SafStorageManager
import com.maglev.engine.storage.SafStorageManager.TorrentDocumentProof
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationKey
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationReceipt
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class TorrentPublicationRaceTest {
    @Test fun providerWithoutIdentityCannotCommitItsNewFile() {
        // A provider may return a verified file while opening a pipe or changing the inode on rename.
        val placed = SafStorageManager.torrentPublicationResult(
            SafStorageManager.CopyOutcome(null, null, "provider-name.mkv"), "provider-name.mkv",
        )
        assertEquals(SafStorageManager.UNPROVEN_TORRENT_COPY, placed.error)
        assertEquals("provider-name.mkv", placed.writtenRel)
        assertTrue(placed.unproven)
        val receipt = TorrentPublicationReceipt(checkNotNull(placed.writtenRel), placed.proof)
        assertTrue(receipt.unresolved)
        assertFalse(SafStorageManager.FileCopy(null, "borrowed.mkv").unproven)
    }

    @Test fun changingPathRecordDoesNotMoveProofsOrPendingAttemptsBetweenTrees() {
        val old = TorrentPublicationKey("old tree", "movie")
        val other = TorrentPublicationKey("new tree", "movie")
        val pending = TorrentPublicationKey("new tree", "extra")
        val proof = TorrentDocumentProof("document", 1, 1, 1, 1, 1)
        val receipts = mapOf(old to TorrentPublicationReceipt("movie", proof),
            pending to TorrentPublicationReceipt("extra"))
        assertTrue(SafStorageManager.torrentProofsInTree(receipts, "new tree", "new tree").isEmpty())
        assertTrue(SafStorageManager.torrentProofsInTree(receipts, "new tree", "old tree").isEmpty())
        assertEquals(mapOf(old to proof), SafStorageManager.torrentProofsInTree(receipts, "old tree", "old tree"))
        assertNull(receipts[other])
        assertTrue(receipts.getValue(pending).unresolved)
    }

    @get:Rule val files = TemporaryFolder()

    @Test fun deleteFilesWhilePausedBeforeRenameDoesNotPublishTheRetiredCopy() {
        val fixture = Publication(files.newFolder("before-rename"))
        fixture.hint(fixture.intendedName)

        // Delete Files sees the predicted name while the provider still has only the temp.
        fixture.deleteFiles()
        assertFalse(fixture.publish(fixture.intendedName))
        fixture.finish()

        assertEquals(listOf(fixture.intendedName), fixture.deleteSnapshot)
        assertTrue(fixture.recorded.isEmpty())
        assertEquals("user bytes", fixture.borrowed.readText())
        assertFalse("retired work published after Delete Files finished", File(fixture.tree, fixture.intendedName).exists())
    }

    @Test fun deleteFilesWhilePausedBeforeRecordingActualNameLeavesItUnrecorded() {
        val fixture = Publication(files.newFolder("before-record"))
        fixture.hint(fixture.intendedName)
        // A provider can return an actual name other than the predicted name.
        assertTrue(fixture.publish("movie (provider).mkv"))
        fixture.deleteFiles()

        assertEquals(CopyOwners.Publication.DELETE_CREATED, fixture.record(fixture.finalDocument.name, fixture.createdProof))
        fixture.finish()

        assertEquals(listOf(fixture.intendedName), fixture.deleteSnapshot)
        assertTrue(fixture.recorded.isEmpty())
        assertEquals("user bytes", fixture.borrowed.readText())
        assertTrue("late SAF output needs explicit removal", fixture.finalDocument.exists())
    }

    @Test fun deleteFilesDoesNotDeleteBorrowedContentWhenTheLateRecordIsRejected() {
        val fixture = Publication(files.newFolder("borrowed"))
        fixture.deleteFiles()
        // An equal-content hit returns the existing path without creating a provider document.
        assertEquals(CopyOwners.Publication.DELETE_CREATED, fixture.record(fixture.borrowed.name, null))
        fixture.finish()

        assertTrue(fixture.deleteSnapshot.isEmpty())
        assertEquals("user bytes", fixture.borrowed.readText())
    }

    @Test fun retirementDuringProviderRenameLeavesTheReturnedDocumentUnrecorded() {
        val fixture = Publication(files.newFolder("in-flight-rename"))
        assertTrue(fixture.hint(fixture.intendedName))
        assertTrue(fixture.publish("movie (returned).mkv") { fixture.deleteFiles() })

        assertEquals(CopyOwners.Publication.DELETE_CREATED, fixture.record(fixture.finalDocument.name, fixture.createdProof))
        fixture.finish()
        assertTrue(fixture.finalDocument.exists())
        assertEquals("user bytes", fixture.borrowed.readText())
    }

    @Test fun keepFilesLeavesAnInFlightPublicationUnrecorded() {
        val fixture = Publication(files.newFolder("keep"))
        assertTrue(fixture.publish(fixture.intendedName))
        fixture.deleteFiles(delete = false)
        assertEquals(CopyOwners.Publication.KEEP, fixture.record(fixture.finalDocument.name, fixture.createdProof))
        fixture.finish()
        assertTrue(fixture.finalDocument.exists())
        assertTrue(fixture.recorded.isEmpty())
    }

    @Test fun aReusedProviderUriDoesNotAuthorizeCompensation() {
        val fixture = Publication(files.newFolder("reused-uri"))
        assertTrue(fixture.publish(fixture.intendedName))
        val old = fixture.createdProof
        fixture.deleteFiles()
        // The identity check could succeed before another writer replaces the URI.
        assertTrue(old.canDelete(fixture.currentProof))
        fixture.finalDocument.writeText("replacement bytes")
        fixture.currentProof = old.copy(inode = old.inode + 1)
        assertEquals(CopyOwners.Publication.DELETE_CREATED, fixture.record(fixture.finalDocument.name, old))
        fixture.finish()
        assertEquals("replacement bytes", fixture.finalDocument.readText())
    }

    /**
     * CopyOwners is real. Files stand in for provider documents so the two pauses do not need threads or
     * Android. The file assertions cover the retained publication and the independent identity check.
     */
    private class Publication(val tree: File) {
        private val owners = CopyOwners()
        private val targets = setOf(CopyOwners.fileTarget(tree), "row:torrent")
        private val work = checkNotNull(owners.start(owners.snapshot(), "torrent", null, targets))
        private val temp = File(tree, "copy.tmp").apply { writeText("verified copy") }
        val borrowed = File(tree, "movie.mkv").apply { writeText("user bytes") }
        val intendedName = "movie (1).mkv"
        val recorded = linkedSetOf<String>()
        var deleteSnapshot: List<String> = emptyList()
            private set
        lateinit var finalDocument: File
            private set

        lateinit var createdProof: TorrentDocumentProof
            private set
        var currentProof: TorrentDocumentProof? = null

        fun hint(name: String): Boolean = owners.allowPublication(work) { recorded.add(name) }

        fun publish(actualName: String, duringProviderCall: () -> Unit = {}): Boolean {
            if (!owners.allowPublication(work) { true }) return false
            duringProviderCall()
            finalDocument = File(tree, actualName)
            check(!finalDocument.exists() && temp.renameTo(finalDocument))
            val digest = java.security.MessageDigest.getInstance("SHA-256").digest(finalDocument.readBytes())
                .joinToString("") { "%02x".format(it) }
            createdProof = TorrentDocumentProof(finalDocument.path, 1, 1, finalDocument.length(), 1, 1, contentSha256 = digest)
            currentProof = createdProof
            return true
        }

        fun record(name: String, proof: TorrentDocumentProof?): CopyOwners.Publication {
            return owners.finishPublication(work) {
                check(proof == null || proof.canDelete(currentProof))
                recorded.add(name)
            }
        }

        fun deleteFiles(delete: Boolean = true) {
            val cleanup = owners.changeRows {
                val reservation = checkNotNull(owners.reserveCleanup(null, targets, awaitWork = work.key))
                deleteSnapshot = recorded.toList()
                owners.retire(work.key, delete) { recorded.clear() }
                reservation
            }
            try {
                // Predicted names are hints. Production removal only deletes durable, exact proofs.
            } finally {
                owners.finishCleanup(cleanup)
            }
        }

        fun finish() {
            temp.delete()
            owners.finish(work)
        }
    }
}
