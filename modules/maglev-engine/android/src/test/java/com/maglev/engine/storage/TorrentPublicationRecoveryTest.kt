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

    private data class Doc(var name: String, var uri: String, var bytes: String, var inode: Long, var device: Long, var modified: Long)

    /** [identity]: false for a provider that gives files no inode. [renamesTo]: the name it really uses, null for as asked. */
    private inner class Folder(val identity: Boolean = true, val renamesTo: String? = null) {
        val docs = mutableListOf<Doc>()
        var saved: String? = null
        var readable = true
        private var next = 10L

        fun create(name: String, bytes: String = "") =
            Doc(name, "uri:$name", bytes, next++, 1L, next).also { docs.add(it) }

        fun proof(doc: Doc): TorrentDocumentProof? = if (!identity || !readable || doc !in docs) null else
            TorrentDocumentProof(doc.uri, doc.device, doc.inode, doc.bytes.length.toLong(), doc.modified, doc.modified,
                contentSha256 = digest(doc.bytes))

        fun attempt(doc: Doc) = PublicationAttempt(doc.uri, proof(doc)?.copy(contentSha256 = digest(whole)))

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

        /** What the next copy does with [doc], the file saved under [proof]. */
        fun earlier(proof: TorrentDocumentProof?, doc: Doc) = TorrentPublications.earlierFile(
            proof, proof(doc), { if (readable) doc.bytes == whole else null }, { readable },
        )

        fun names() = docs.map { it.name }.toSet()
    }

    private fun digest(bytes: String): String = java.security.MessageDigest.getInstance("SHA-256")
        .digest(bytes.toByteArray()).joinToString("") { "%02x".format(it) }

    private val temp = SafCopyTemp.tempName("movie.mkv", "abcd1234")

    @Test fun anUploadWithChangingInodesCanFinishWithoutPermissionToDelete() {
        val folder = Folder()
        val doc = folder.create("movie.mkv", whole)
        val before = checkNotNull(folder.proof(doc))
        doc.inode++
        val after = checkNotNull(folder.proof(doc))
        assertFalse(before.sameFile(after))
        val source = java.io.File.createTempFile("maglev", ".bin")
        try {
            source.writeText(whole)
            val outcome = SafStorageManager.CopyOutcome(null, null, doc.name)
            fun matches() = SafStorageManager.sameBytes(source.length(), source) {
                if (folder.readable) doc.bytes.byteInputStream() else null
            }
            assertTrue(matches())
            fun publish() = SafStorageManager.torrentPublicationResult(outcome, doc.name) { matches() }
            val result = publish()
            assertNull(result.error)
            assertNull(result.proof)
            assertFalse(result.unproven)
            assertEquals(doc.name, result.writtenRel)

            doc.bytes = "X" + whole.drop(1)
            assertTrue(publish().unproven)
            doc.bytes = whole
            folder.readable = false
            assertTrue(publish().unproven)

            fun skipRead(copy: SafStorageManager.CopyOutcome) =
                SafStorageManager.torrentPublicationResult(copy, doc.name) { error("unexpected provider read") }
            assertEquals(after, skipRead(outcome.copy(torrentProof = after)).proof)
            assertTrue(skipRead(outcome.copy(cancelled = true)).cancelled)
            assertEquals("short", skipRead(outcome.copy(error = "short", notWhole = true)).error)
        } finally {
            source.delete()
        }
    }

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

    @Test fun aProviderWithoutIdentityStartsTheCopyAgainUnlessTheFileCannotBeRead() {
        val folder = Folder(identity = false)
        val made = folder.create(temp, whole)
        folder.save("movie.mkv", folder.attempt(made))
        assertEquals("the rename never happened", PublicationRecovery.StartAgain, folder.recover())
        folder.rename(made, "movie.mkv")
        // The copy then finds the whole file by its bytes and uses it without a right to delete it.
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
        assertEquals(EarlierFile.BORROWED, folder.earlier(null, made))
        folder.readable = false
        assertEquals(PublicationRecovery.Later, folder.recover())
        folder.readable = true
        made.bytes = "a different file"
        assertEquals(PublicationRecovery.StartAgain, folder.recover())
        assertEquals(EarlierFile.ANOTHER_NAME, folder.earlier(null, made))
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
        val recovered = folder.recover() as PublicationRecovery.Finish
        assertTrue(recovered.proof.canDelete(folder.proof(made)))
    }

    @Test fun recoveringAnOlderAttemptDoesNotUpgradeItsDeletionProof() {
        val folder = Folder()
        val made = folder.create(temp, whole)
        val attempt = folder.attempt(made)
        folder.save("movie.mkv", attempt.copy(identity = attempt.identity?.copy(contentSha256 = null)))
        folder.rename(made, "movie.mkv")
        val recovered = folder.recover() as PublicationRecovery.Finish
        assertNull(recovered.proof.contentSha256)
        assertFalse(recovered.proof.canDelete(folder.proof(made)))
    }

    @Test fun aSavedFileWhoseIdentityChangedIsUsedWithoutTheRightToDeleteIt() {
        val changes = mapOf<String, (Doc) -> Unit>(
            "a memory card mounted again gives out new inode numbers" to { it.inode += 100 },
            "a phone restart renumbers the drive" to { it.device = 99L },
            "another app rewrote the same bytes" to { it.modified += 100 },
        )
        for ((why, change) in changes) {
            val folder = Folder()
            val made = folder.create("movie.mkv", whole)
            val saved = folder.proof(made)
            assertEquals(EarlierFile.OWN, folder.earlier(saved, made))
            change(made)
            assertEquals(why, EarlierFile.BORROWED, folder.earlier(saved, made))
        }
    }

    @Test fun aSavedFileTheUserChangedKeepsItsNameAndTheCopyTakesAnother() {
        val folder = Folder()
        val made = folder.create("movie.mkv", whole)
        val saved = folder.proof(made)
        made.bytes = "the user's own cut of it"
        made.modified++
        assertEquals(EarlierFile.ANOTHER_NAME, folder.earlier(saved, made))
    }

    @Test fun aSavedFileThatCannotBeReadWaitsForItsFolder() {
        val folder = Folder()
        val made = folder.create("movie.mkv", whole)
        val saved = folder.proof(made)
        folder.readable = false
        assertEquals(EarlierFile.WAIT, folder.earlier(saved, made))
        // The folder answers and only this file doesn't. It stays where it is and the copy takes a free name.
        assertEquals(EarlierFile.ANOTHER_NAME, TorrentPublications.earlierFile(saved, null, { null }, { true }))
        // That copy can't be read either: it waits, so a folder full of unreadable files never fills up with copies.
        assertEquals(EarlierFile.WAIT, TorrentPublications.earlierFile(saved, null, { null }, { true }, aside = true))
        // Without a proof the next try would find the same file again, so another name each time would never end.
        assertEquals(EarlierFile.WAIT, TorrentPublications.earlierFile(null, null, { null }, { true }))
    }

    @Test fun anEmptyFileIsTheSameAsAnEmptyFileOnlyWhenItCanBeRead() {
        val empty = java.io.File.createTempFile("empty", ".nfo")
        val full = java.io.File.createTempFile("full", ".nfo").apply { writeText(whole) }
        try {
            assertTrue(SafStorageManager.sameBytes(0L, empty) { "".byteInputStream() })
            assertFalse("nothing opened", SafStorageManager.sameBytes(0L, empty) { null })
            assertFalse("unreadable", SafStorageManager.sameBytes(0L, empty) { throw java.io.IOException() })
            assertFalse("a size the provider doesn't know", SafStorageManager.sameBytes(0L, empty) { whole.byteInputStream() })
            assertFalse(SafStorageManager.sameBytes(0L, full) { "".byteInputStream() })
            assertTrue(SafStorageManager.sameBytes(full.length(), full) { whole.byteInputStream() })
        } finally {
            empty.delete()
            full.delete()
        }
    }

    @Test fun receiptsSurviveARestartWithTheirAttempt() {
        val proof = TorrentDocumentProof("uri", 1, 2, 3, 4, 5, 6, digest("proof"))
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
        val proof = TorrentDocumentProof("uri", 1, 2, 3, 4, 5, contentSha256 = digest("old"))
        // The provider said no, or said yes and left the file.
        assertTrue(TorrentPublications.proofStillNeeded(proof, proof) { error("the file was read") })
        // Lost access or a provider error: nothing can be read, and nothing says the file is gone.
        assertTrue(TorrentPublications.proofStillNeeded(proof, null) { false })
        // Gone, even if the delete call reported a failure.
        assertFalse(TorrentPublications.proofStillNeeded(proof, null) { true })
        // Changed since: the proof can never match again, and the file is not Maglev's to delete.
        assertFalse(TorrentPublications.proofStillNeeded(proof, proof.copy(changed = 9)) { error("the file was read") })
    }

    @Test fun sameSecondSameInodeEditCannotBeDeletedAtAnyTimestampPrecision() {
        for (nanos in listOf(-1L, 0L, 100L)) {
            val original = TorrentDocumentProof("uri", 1, 2, 6, 4, 5, nanos, digest("before"))
            val edited = original.copy(contentSha256 = digest("edited"))
            assertTrue(original.canDelete(original.copy()))
            assertFalse(original.canDelete(edited))
            assertFalse(original.canDelete(original.copy(contentSha256 = null)))
            assertFalse(TorrentPublications.proofStillNeeded(original, edited) { error("edited file was read") })
            assertTrue(TorrentPublications.proofStillNeeded(original, original.copy(contentSha256 = null)) { error("metadata only") })
        }
    }

    @Test fun metadataOnlyReceiptSurvivesDecodeButNeverAuthorizesRemoval() {
        val raw = """[["tree","movie.mkv","movie.mkv",["uri",1,2,6,4,5,0]]]"""
        val legacy = checkNotNull(TorrentPublications.decode(raw).single().second.proof)
        val current = legacy.copy(contentSha256 = digest("edited"))
        assertFalse(legacy.canDelete(legacy.copy()))
        assertFalse(legacy.canDelete(current))
        assertTrue(TorrentPublications.proofStillNeeded(legacy, current) { error("document is present") })
        assertFalse(TorrentPublications.proofStillNeeded(legacy, null) { true })
        assertEquals(EarlierFile.BORROWED, TorrentPublications.earlierFile(legacy, current, { true }, { true }))
    }

}
