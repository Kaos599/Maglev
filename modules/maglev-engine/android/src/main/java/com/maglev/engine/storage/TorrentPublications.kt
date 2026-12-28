package com.maglev.engine.storage

import com.maglev.engine.storage.SafStorageManager.TorrentDocumentProof
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationKey
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationReceipt
import org.json.JSONArray

/**
 * A publication that has begun and not reported back. It is saved before the provider call that gives a finished file
 * its final name, and dropped once that call is judged, so one found at the start of a copy means the process died in
 * between. [uri] and [identity] describe the document that was about to get the name. Both are null when no document
 * existed yet, and [identity] alone is null when the provider gives files no identity.
 */
internal data class PublicationAttempt(val uri: String? = null, val identity: TorrentDocumentProof? = null)

/** One file of the folder a cut-off publication was heading for. The reads can be slow, so they run only when asked. */
internal class FolderFile(
    val name: String,
    val uri: String,
    val identity: () -> TorrentDocumentProof?,
    /** True when it holds exactly the finished file's bytes, false when it doesn't, null when it can't be read. */
    val whole: () -> Boolean?,
)

internal sealed interface PublicationRecovery {
    /** The call finished: [name] is the document Maglev made and it holds every byte. */
    data class Finish(val name: String, val proof: TorrentDocumentProof) : PublicationRecovery
    /** Nothing whole of Maglev's has a final name. A new copy can start, and what is in the folder stays as it is. */
    data object StartAgain : PublicationRecovery
    /** The folder can't be read right now, so nothing is known. */
    data object Later : PublicationRecovery
}

/** What a copy does with the file an earlier run recorded for this torrent. */
internal enum class EarlierFile {
    /** The file Maglev made, whole and unchanged. The torrent keeps the right to delete it. */
    OWN,
    /** It holds every byte, but it can't be shown to be the one Maglev made. The torrent uses it and never deletes it. */
    BORROWED,
    /** It holds something else, so it stays and this torrent's file gets a free name. */
    ANOTHER_NAME,
    /** Nothing is known right now. */
    WAIT,
}

internal object TorrentPublications {
    /**
     * An identity can change with the file untouched: a memory card gives out new inode numbers each time it is mounted,
     * and a phone restart can renumber the drive. So a proof that no longer matches takes away only the right to delete.
     * The bytes decide whether the file can be used. [proof] is null when none was ever saved. A file that can't be
     * read then waits, because giving each try another name would add a copy every time. For the same reason a file that
     * already has another name than the torrent's ([aside]) waits: one unreadable file costs one more copy, never two.
     */
    fun earlierFile(
        proof: TorrentDocumentProof?, now: TorrentDocumentProof?, whole: () -> Boolean?, folderReads: () -> Boolean,
        aside: Boolean = false,
    ): EarlierFile = when (whole()) {
        true -> if (proof != null && proof.canDelete(now)) EarlierFile.OWN else EarlierFile.BORROWED
        false -> EarlierFile.ANOTHER_NAME
        null -> if (proof == null || aside || !folderReads()) EarlierFile.WAIT else EarlierFile.ANOTHER_NAME
    }

    /**
     * Decides what became of [attempt] from the [files] now in its folder. It never deletes or writes. [target] is the
     * name that was asked for, but a provider may have used another, so an identity is looked for under every name.
     * [size] is the length of the finished file on the phone, which is still there: it is freed only after the copy is
     * recorded.
     */
    fun recover(attempt: PublicationAttempt, target: String, size: Long, files: List<FolderFile>): PublicationRecovery {
        val made = attempt.identity
        if (made != null) {
            val likelyFirst = files.sortedBy {
                if (it.name.equals(target, ignoreCase = true)) 0 else if (it.uri == attempt.uri) 1 else 2
            }
            for (file in likelyFirst) {
                val now = file.identity() ?: continue
                if (!sameDocument(made, now, size)) continue
                // Still under its temporary name: the rename never happened, and the sweep removes the temporary file.
                if (SafCopyTemp.isTempName(file.name)) return PublicationRecovery.StartAgain
                return when (file.whole()) {
                    // Read again after the bytes, so the saved proof is of the file that was compared.
                    true -> if (file.identity() == now) {
                        PublicationRecovery.Finish(file.name, now.copy(contentSha256 = made.contentSha256))
                    } else PublicationRecovery.Later
                    false -> PublicationRecovery.StartAgain
                    null -> PublicationRecovery.Later
                }
            }
        }
        val candidates = files.filter {
            it.name.equals(target, ignoreCase = true) || (it.uri == attempt.uri && !SafCopyTemp.isTempName(it.name))
        }
        for (file in candidates) {
            // It can't be shown to be Maglev's. The copy compares its bytes and can use it without a right to delete it.
            // One that can't be read decides nothing yet: starting over could add a second copy next to it.
            if (file.whole() == null) return PublicationRecovery.Later
        }
        return PublicationRecovery.StartAgain
    }

    /**
     * A rename keeps a file's inode, size and time of last change. The device number is left out because a phone restart
     * can hand the same folder a new one. A document that was still empty when it was saved has no such size and time yet,
     * so it has to be on the same device.
     */
    private fun sameDocument(made: TorrentDocumentProof, now: TorrentDocumentProof, size: Long): Boolean =
        made.inode == now.inode &&
            if (made.size == size) now.size == size && now.modified == made.modified else made.device == now.device

    /**
     * Whether a proof is still needed after a delete was tried. The provider's own answer is not trusted either way: it
     * can report failure for a file it removed, and success for one that is still there. [now] is the document's identity
     * read afterwards, null when it can't be read, and then only a folder that answers and has no such file counts as
     * [gone]. An older receipt without a content witness remains ambiguous until the document is gone.
     */
    fun proofStillNeeded(proof: TorrentDocumentProof, now: TorrentDocumentProof?, gone: () -> Boolean): Boolean =
        if (now == null) !gone()
        else proof.contentSha256 == null ||
            (proof.sameMetadata(now) && (now.contentSha256 == null || proof.canDelete(now)))

    fun encode(entries: Collection<Pair<TorrentPublicationKey, TorrentPublicationReceipt>>): String =
        JSONArray(entries.map { (slot, receipt) ->
            val row = JSONArray().put(slot.tree).put(slot.relativePath).put(receipt.path)
                .put(receipt.proof?.let(::encodeProof) ?: org.json.JSONObject.NULL)
            receipt.attempt?.let { attempt ->
                row.put(attempt.uri ?: org.json.JSONObject.NULL)
                row.put(attempt.identity?.let(::encodeProof) ?: org.json.JSONObject.NULL)
            }
            row
        }).toString()

    /** Empty for text this version can't read. A row from before attempts were saved has four fields and no attempt. */
    fun decode(raw: String?): List<Pair<TorrentPublicationKey, TorrentPublicationReceipt>> {
        // Earlier unscoped receipts cannot authorize a delete. The mutable name record cannot
        // establish which tree those receipts came from.
        if (raw == null || !raw.startsWith("[")) return emptyList()
        return runCatching {
            val rows = JSONArray(raw)
            (0 until rows.length()).map { i ->
                val row = rows.getJSONArray(i)
                val attempt = if (row.length() < 6) null
                    else PublicationAttempt(if (row.isNull(4)) null else row.getString(4), row.optJSONArray(5)?.let(::decodeProof))
                TorrentPublicationKey(row.getString(0), row.getString(1)) to
                    TorrentPublicationReceipt(row.getString(2), row.optJSONArray(3)?.let(::decodeProof), attempt)
            }
        }.getOrDefault(emptyList())
    }

    private fun encodeProof(v: TorrentDocumentProof) =
        JSONArray(listOf(v.uri, v.device, v.inode, v.size, v.modified, v.changed, v.changedNanos)).apply {
            v.contentSha256?.let { put(it) }
        }

    private fun decodeProof(it: JSONArray) = TorrentDocumentProof(it.getString(0), it.getLong(1), it.getLong(2),
        it.getLong(3), it.getLong(4), it.getLong(5), it.optLong(6, -1L),
        it.optString(7).takeIf { hash -> hash.length == 64 && hash.all { c -> c in '0'..'9' || c in 'a'..'f' } })
}
