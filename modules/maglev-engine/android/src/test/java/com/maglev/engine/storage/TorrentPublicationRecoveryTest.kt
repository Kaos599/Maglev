package com.maglev.engine.storage

import com.maglev.engine.storage.SafStorageManager.TorrentDocumentProof
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationKey
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationReceipt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A folder provider, and a phone that can die at any step of publishing one finished file. What survives a death is the
 * folder, the staged file on the phone and the receipts as they were last saved.
 */
class TorrentPublicationRecoveryTest {
    private val whole = "every byte of the movie"
    private val slot = TorrentPublicationKey("tree", "movie.mkv")

    private data class Doc(var name: String, var uri: String, var bytes: String, val inode: Long, var device: Long, var modified: Long)

    /** [identity]: false for a provider that gives files no inode. [renamesTo]: the name it really uses, null for as asked. */
    private inner class Folder(val identity: Boolean = true, val renamesTo: String? = null) {
        val docs = mutableListOf<Doc>()
        var saved: String? = null
        var readable = true
        private var next = 10L

        fun create(name: String, bytes: String = "") =
            Doc(name, "uri:$name", bytes, next++, 1L, next).also { docs.add(it) }

        fun proof(doc: Doc): TorrentDocumentProof? = if (!identity || !readable || doc !in docs) null else
            TorrentDocumentProof(doc.uri, doc.device, doc.inode, doc.bytes.length.toLong(), doc.modified, doc.modified)

        fun attempt(doc: Doc) = PublicationAttempt(doc.uri, proof(doc))

        fun save(path: String, attempt: PublicationAttempt?, proof: TorrentDocumentProof? = null) {
            saved = TorrentPublications.encode(listOf(slot to TorrentPublicationReceipt(path, proof, attempt)))
        }

        fun rename(doc: Doc, to: String) { doc.name = renamesTo ?: to; doc.uri = "uri:${doc.name}" }

        fun receipt() = TorrentPublications.decode(saved).toMap().getValue(slot)

        fun recover(): PublicationRecovery {
            val receipt = receipt()
            return TorrentPublications.recover(checkNotNull(receipt.attempt), receipt.path, whole.length.toLong(), docs.map { doc ->
                FolderFile(doc.name, doc.uri, { proof(doc) }, { if (readable) doc.bytes == whole else null })
            })
        }

        fun names() = docs.map { it.name }.toSet()
    }

    private val temp = SafCopyTemp.tempName("movie.mkv", "abcd1234")

    @Test fun deathBeforeTheRenameStartsTheCopyAgain() {
        val folder = Folder()
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
        // The same when the start-up sweep removed the temporary file first.
        folder.docs.clear()
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
    }

    @Test fun deathAfterTheRenameFinishesWithTheSameFileAndCanDeleteIt() {
        val folder = Folder()
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        folder.rename(made, "movie.mkv")
        val found = folder.recover() as PublicationRecovery.Finish
        assertEquals("movie.mkv", found.name)
        assertTrue(found.proof.canDelete(folder.proof(made)))
        assertEquals(setOf("movie.mkv"), folder.names())
    }

    @Test fun aNameTheProviderChoseIsStillFound() {
        val folder = Folder(renamesTo = "movie (provider).mkv")
        val made = folder.create(temp, whole)
        folder.create("another.mkv", whole)
        folder.save("movie.mkv", folder.attempt(made))
        folder.rename(made, "movie.mkv")
        assertEquals("movie (provider).mkv", (folder.recover() as PublicationRecovery.Finish).name)
    }

    @Test fun aPhoneRestartThatRenumbersTheDriveStillFinishes() {
        val folder = Folder()
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        folder.rename(made, "movie.mkv")
        made.device = 99L
        assertTrue(folder.recover() is PublicationRecovery.Finish)
    }

    @Test fun someoneElsesIdenticalFileIsNeverClaimed() {
        val folder = Folder()
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        folder.docs.remove(made)
        folder.create("movie.mkv", whole)
        // A new copy starts, and the normal copy may use the matching file without a right to delete it.
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
        // The same number given to a newer file with the same bytes is not the same file either.
        folder.docs.clear()
        folder.docs.add(made.copy(name = "movie.mkv", uri = "uri:movie.mkv", modified = made.modified + 100))
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
    }

    @Test fun aProviderWithoutIdentityOnlyStopsWhenAWholeFileIsThere() {
        val folder = Folder(identity = false)
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        assertEquals("the rename never happened", PublicationRecovery.StartAgain, folder.recover())
        folder.rename(made, "movie.mkv")
        assertEquals(PublicationRecovery.Unproven, folder.recover())
        made.bytes = "a different file"
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
    }

    @Test fun aFolderThatCannotBeReadDecidesNothing() {
        val folder = Folder()
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        folder.rename(made, "movie.mkv")
        folder.readable = false
        assertEquals(PublicationRecovery.Later, folder.recover())
        folder.readable = true
        assertTrue(folder.recover() is PublicationRecovery.Finish)
    }

    @Test fun aDirectWriteCutOffAtAnyByteEitherFinishesOrStartsAgain() {
        val folder = Folder()
        // The name is saved before the document exists.
        folder.save("movie.mkv", PublicationAttempt())
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
        val made = folder.create("movie.mkv")
        folder.save("movie.mkv", folder.attempt(made))
        for (end in 0 until whole.length) {
            made.bytes = whole.take(end)
            made.modified++
            assertEquals("cut off at $end", PublicationRecovery.StartAgain, folder.recover())
        }
        made.bytes = whole
        made.modified++
        assertTrue(folder.recover() is PublicationRecovery.Finish)
    }

    @Test fun receiptsSurviveARestartWithTheirAttempt() {
        val proof = TorrentDocumentProof("uri", 1, 2, 3, 4, 5, 6)
        val rows = listOf(
            slot to TorrentPublicationReceipt("a", proof),
            slot.copy(relativePath = "b") to TorrentPublicationReceipt("b"),
            slot.copy(relativePath = "c") to TorrentPublicationReceipt("c", attempt = PublicationAttempt()),
            slot.copy(relativePath = "d") to TorrentPublicationReceipt("d", attempt = PublicationAttempt("uri")),
            slot.copy(relativePath = "e") to TorrentPublicationReceipt("e", attempt = PublicationAttempt("uri", proof)),
        )
        assertEquals(rows, TorrentPublications.decode(TorrentPublications.encode(rows)))
        // Saved by a build that kept no attempt: it can't be told from a judged one, so nothing is recovered from it.
        val old = TorrentPublications.decode("""[["tree","movie.mkv","movie.mkv",null]]""").single().second
        assertTrue(old.unresolved)
        assertNull(old.attempt)
        assertTrue(TorrentPublications.decode("{}").isEmpty())
        assertTrue(TorrentPublications.decode("[broken").isEmpty())
    }

    @Test fun aFailedDeleteKeepsItsProofUntilTheFileIsKnownToBeGone() {
        val proof = TorrentDocumentProof("uri", 1, 2, 3, 4, 5)
        // The provider said no, or said yes and left the file.
        assertTrue(TorrentPublications.proofStillNeeded(proof, proof) { error("the file was read") })
        // Lost access or a provider error: nothing can be read, and nothing says the file is gone.
        assertTrue(TorrentPublications.proofStillNeeded(proof, null) { false })
        // Gone, even if the delete call reported a failure.
        assertFalse(TorrentPublications.proofStillNeeded(proof, null) { true })
        // Changed since: the proof can never match again, and the file is not Maglev's to delete.
        assertFalse(TorrentPublications.proofStillNeeded(proof, proof.copy(changed = 9)) { error("the file was read") })
    }
}
