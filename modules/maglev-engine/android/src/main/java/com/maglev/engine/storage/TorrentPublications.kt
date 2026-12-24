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
    /** A whole file is there, but this provider can't tell Maglev's from someone else's. */
    data object Unproven : PublicationRecovery
    /** The folder can't be read right now, so nothing is known. */
    data object Later : PublicationRecovery
}

internal object TorrentPublications {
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
                    true -> if (file.identity() == now) PublicationRecovery.Finish(file.name, now) else PublicationRecovery.Later
                    false -> PublicationRecovery.StartAgain
                    null -> PublicationRecovery.Later
                }
            }
        }
        val candidates = files.filter {
            it.name.equals(target, ignoreCase = true) || (it.uri == attempt.uri && !SafCopyTemp.isTempName(it.name))
        }
        for (file in candidates) {
            // With an identity to compare, a file that has a different one is someone else's.
            if (made != null && file.identity() != null) continue
            when (file.whole()) {
                true -> return if (made == null) PublicationRecovery.Unproven else PublicationRecovery.Later
                null -> return PublicationRecovery.Later
                false -> Unit
            }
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
     * [gone]. A document that changed can never match this proof again, so there is nothing left to keep.
     */
    fun proofStillNeeded(proof: TorrentDocumentProof, now: TorrentDocumentProof?, gone: () -> Boolean): Boolean =
        if (now != null) proof.canDelete(now) else !gone()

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
        JSONArray(listOf(v.uri, v.device, v.inode, v.size, v.modified, v.changed, v.changedNanos))

    private fun decodeProof(it: JSONArray) = TorrentDocumentProof(it.getString(0), it.getLong(1), it.getLong(2),
        it.getLong(3), it.getLong(4), it.getLong(5), it.optLong(6, -1L))
}
