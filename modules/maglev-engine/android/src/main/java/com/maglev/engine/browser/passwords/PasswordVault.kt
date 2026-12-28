package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.passwords.file.ExportLogin
import com.maglev.engine.browser.passwords.file.FileLogin
import com.maglev.engine.browser.passwords.file.ImportPreview
import com.maglev.engine.browser.passwords.file.PasswordFile
import com.maglev.engine.browser.passwords.file.PasswordFileReader
import com.maglev.engine.browser.passwords.file.Saved
import java.io.IOException
import java.security.GeneralSecurityException
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.abs

/** A saved sign-in as a list may show it. No password. */
internal class Entry(row: Row, val lost: Boolean, val hasPrevious: Boolean) {
    val id = row.id
    val account = row.account
    val origin = row.origin
    val realm = row.realm
    val username = row.username
    val worked = row.worked
    val by = row.by
    val changedAt = row.changedAt
    val usedAt = row.usedAt
    val rev = row.rev
    override fun toString() = "Entry"
}

/** A sign-in the person may want saved. In memory only. [epoch] tells whether something was cleared since. */
internal class Ticket(val account: Account, val password: Secret, val by: String, val epoch: Long) {
    override fun toString() = "Ticket"
}

internal enum class SaveResult(val wire: String) { SAVED("saved"), UPDATED("updated"), SAME("same") }
internal class Written(val id: String, val result: SaveResult)
internal class Opened(val entry: Entry, val password: Secret)
/** [undo]: what undoing this import would do, null when it only saved the same passwords again. */
internal class Imported(val added: Int, val replaced: Int, val kept: Int, val same: Int, val keepFileFirst: Boolean, val undo: Undone?)

/**
 * What undoing the import of [at] does. [removed]: passwords that go with nothing in their place, also when the entry stays
 * with the one the screen lock erased. [restored]: entries that get their old password back. [kept]: changed since.
 */
internal class Undone(val at: Long, val removed: Int, val restored: Int, val kept: Int) {
    /** For the question before it. */
    fun toMap(): Map<String, Any?> = mapOf("at" to at, "added" to removed, "replaced" to restored)
}

/** [undo]: what undoing the last import would do now, null when there is nothing left to undo. */
internal class VaultSummary(val saved: Int, val lost: Int, val never: Int, val undo: Undone?, val rev: Long)

/**
 * The saved passwords: one encrypted document, one lock, one write for each change (model: specs/password-store).
 * Blocking, and the Keystore can take a while, so never on the main thread; only [expect] and [endWaiting] may be called
 * from anywhere. [changed] hears the new revision under the lock and must not call back.
 */
internal class PasswordVault(
    private val file: StoreFile,
    private val crypto: PasswordCrypto,
    private val now: () -> Long = System::currentTimeMillis,
    private val changed: (Long) -> Unit = {},
) {
    private val lock = Any()
    private var doc: Doc? = null
    private var stored = false
    private var lastRev = 0L
    private class PendingDelete(val image: Doc, val durable: Boolean)
    private val pendingDeletes = HashMap<String, PendingDelete>()
    private var clearNeedsFinish = false

    private val epoch = AtomicLong()
    /** Tickets from before this are over: everything was cleared, or another app took charge. */
    private val endedAt = AtomicLong()
    private val removedAt = HashMap<List<String?>, Long>()

    // Reading the list. No unlock.

    fun summary(): VaultSummary = read { d, lost ->
        val undo = undoNow(d)?.let { undone(d, it, lost).second }?.takeIf { it.removed + it.restored > 0 }
        VaultSummary(d.rows.size, d.rows.count { lost(it.current) }, d.never.size, undo, d.rev)
    }

    /** The counts, revision and cleanup state used by a Clear reply are one locked snapshot. */
    fun summaryAndOldClearPending(): Triple<VaultSummary, Boolean?, Boolean> = synchronized(lock) {
        val state = summary()
        val pending = try { oldClearPending() } catch (_: PasswordException) { null }
        val review = try { pending == false && file.oldSignInsReviewPending() } catch (_: IOException) { fail(PwCode.BUSY) }
        Triple(state, pending, review)
    }

    fun list(): List<Entry> = read { d, lost -> d.rows.map { entry(it, lost) } }
    fun never(): List<String> = read { d, _ -> d.never }
    fun entry(id: String): Entry = read { d, lost -> entry(row(d, id), lost) }

    /** False when the password is lost, and when its key may open nothing any more. */
    fun opens(id: String): Boolean = read { d, lost -> lost.opens(row(d, id).current) }

    fun find(account: Account): Entry? = read { d, lost -> row(d, account)?.let { entry(it, lost) } }

    /** Every sign-in saved for the site of [origin], also those of its small boxes. */
    fun forSite(origin: String): List<Entry> = read { d, lost ->
        d.rows.filter { PasswordSite.same(it.origin, origin) }.map { entry(it, lost) }
    }

    fun isNever(origin: String): Boolean = read { d, _ -> d.never.any { PasswordSite.same(it, origin) } }

    /** A lost password counts as [Saved.NOTHING]: there is nothing left to overwrite. */
    fun look(account: Account, password: Secret): Saved = read { d, lost -> look(d, row(d, account), lost, password) }

    // Opening. Only a short while after the unlock: NeedsUnlock otherwise.

    fun open(id: String): Opened {
        val (d, entry, sealed) = read { d, lost -> row(d, id).let { Triple(d, entry(it, lost), it.current) } }
        if (entry.lost) fail(PwCode.KEY_LOST)
        return Opened(entry, unseal(d, id, sealed, HashMap()))
    }

    /**
     * Every password that opens, how many are erased, and how many others have a key that didn't open them while another key
     * worked: on some phones such a key never answers, and it must not hold back the rest. [keys] keeps what was unwrapped so
     * far, so that a call after another unlock goes on where this one stopped: the Keystore can take a second for each.
     * [unlocked]: the last unlock brought nothing new, so a key that still asks for one is left out too.
     */
    fun openAll(keys: MutableMap<String, ByteArray>, unlocked: Boolean = false): Triple<List<ExportLogin>, Int, Int> {
        val (d, rows) = read { d, lost -> d to d.rows.filterNot { lost(it.current) } }
        fun keyOf(wrap: String) = d.wraps[wrap]?.keyId
        val refused = LinkedHashMap<String?, Exception>()
        val logins = rows.mapNotNull {
            val wrap = it.current.wrap
            if (wrap !in keys && keyOf(wrap) in refused) return@mapNotNull null
            try {
                ExportLogin(it.origin, it.username, unseal(d, it.id, it.current, keys).text(), it.realm)
            } catch (e: NeedsUnlock) {
                refused[keyOf(wrap)] = e
                null
            } catch (e: PasswordException) {
                if (e.code == PwCode.STORE_UNREADABLE) throw e
                refused[keyOf(wrap)] = e
                null
            }
        }
        // A key that has opened something works, so its failure passes and the export is worth another try.
        val works = keys.keys.mapTo(HashSet()) { keyOf(it) }
        val stops = refused.filter { (key, e) -> logins.isEmpty() || key in works || (e is NeedsUnlock && !unlocked) }.values
        val stop = stops.firstOrNull { it is NeedsUnlock } ?: stops.firstOrNull()
        if (stop != null) throw stop
        return Triple(logins, d.rows.size - rows.size, rows.size - logins.size)
    }

    // Saving. No unlock: the public half seals.

    /** Remembers a sign-in that waits for the site or the person. A later clear or delete ends it. */
    fun expect(account: Account, password: Secret, by: String) = Ticket(account, password, by, epoch.get())

    fun drop(ticket: Ticket) = ticket.password.wipe()

    /**
     * [account]: the name can be corrected before saving. [worked]: the sign-in seems to have gone through. [sure]: the
     * site said so in plain words, so the previous passwords have done their job.
     */
    fun put(ticket: Ticket, account: Account = ticket.account, worked: Boolean = false, sure: Boolean = false): Written = synchronized(lock) {
        if (ended(ticket, ticket.account) || ended(ticket, account)) fail(PwCode.OFFER_GONE)
        check(account, ticket.password)
        val d = load()
        val lost = lost(d)
        val row = row(d, account)
        if (row != null && isSaved(d, row, lost, ticket.password)) {
            mark(d, row, worked, sure)
            return Written(row.id, SaveResult.SAME)
        }
        val sealer = Sealer(d)
        val made = change(d, sealer, lost, account, row, ticket.password, ticket.by)
            .let { if (sure) it.copy(older = emptyList()) else it }
            .let { if (worked || sure) it.copy(worked = true, usedAt = now()) else it }
        write(replaced(d, made, sealer))
        Written(made.id, if (row == null) SaveResult.SAVED else SaveResult.UPDATED)
    }

    /** [put], only while this very password is the saved one. One step, so that a change just before it is never written over. */
    fun saveAgain(ticket: Ticket, account: Account, worked: Boolean): Boolean = synchronized(lock) {
        (look(account, ticket.password) == Saved.SAME).also { if (it) put(ticket, account, worked) }
    }

    /** Typed on the "Add" page. */
    fun add(account: Account, password: Secret): String = synchronized(lock) {
        check(account, password)
        val d = load()
        row(d, account)?.let { fail(PwCode.EXISTS, mapOf("id" to it.id)) }
        val sealer = Sealer(d)
        val made = change(d, sealer, lost(d), account, null, password, BY_HAND)
        write(replaced(d, made, sealer))
        made.id
    }

    /** A legacy list without a receipt cannot distinguish a never-moved account from a deleted one. */
    fun oldClearPending(): Boolean = synchronized(lock) {
        if (clearNeedsFinish) {
            val hasNewDocument = try { file.read() != null } catch (_: IOException) { fail(PwCode.BUSY) }
            try { file.finishOldSignInsClear() } catch (_: IOException) { fail(PwCode.BUSY) }
            clearNeedsFinish = false
            if (!hasNewDocument) {
                crypto.dropKeys(emptySet())
                crypto.dropListKey()
            }
        }
        try { file.oldSignInsCleanupPending() } catch (_: IOException) { fail(PwCode.BUSY) }
    }

    fun acknowledgeOldClear(): Unit = synchronized(lock) {
        try { file.ackOldSignInsClear() } catch (_: IOException) { fail(PwCode.WRITE_FAILED) }
    }

    fun moveOld(signIns: List<Pair<Account, Secret>>): Pair<Int, Int> = synchronized(lock) {
        val cleared = try { file.oldSignInsCleared() } catch (_: IOException) { fail(PwCode.BUSY) }
        if (cleared) return 0 to 0
        val d = load()
        if (d.oldSignInsMoved) {
            // A previous write may have reached the file without its directory being synced.
            // Do not let the caller remove the only old copy until the receipt is durable.
            if (!write(d)) fail(PwCode.WRITE_FAILED)
            return 0 to signIns.count { row(d, it.first) != null }
        }
        // Returning an error makes the caller leave the old SecureStore value intact.
        fail(PwCode.BUSY)
    }

    /** [password] null keeps the saved one. */
    fun edit(id: String, username: String, password: Secret?): Unit = synchronized(lock) {
        val d = load()
        val row = row(d, id)
        val account = Account(row.origin, row.realm, username)
        check(account, password)
        row(d, account)?.let { if (it.id != id) fail(PwCode.EXISTS, mapOf("id" to it.id)) }
        val lost = lost(d)
        val renamed = if (username == row.username) row else row.copy(username = username, rev = d.rev + 1, changedAt = now())
        if (password == null || isSaved(d, row, lost, password)) {
            if (renamed != row) write(replaced(d, renamed))
        } else {
            val sealer = Sealer(d)
            write(replaced(d, change(d, sealer, lost, account, renamed, password, row.by), sealer))
        }
    }

    /** The previous one comes back and the current one goes to the end of the line, so nothing is lost by trying. */
    fun restorePrevious(id: String): Unit = synchronized(lock) {
        val d = load()
        val row = row(d, id)
        val lost = lost(d)
        val back = row.older.firstOrNull { !lost(it) } ?: fail(PwCode.GONE)
        write(replaced(d, row.copy(
            current = back, older = row.older - back + row.current, worked = false, rev = d.rev + 1, changedAt = now(),
        )))
    }

    /** [rev] is the entry's when it was opened: a password that changed meanwhile isn't the one that worked. */
    fun worked(id: String, rev: Long, sure: Boolean): Unit = synchronized(lock) {
        val d = load()
        val row = d.rows.firstOrNull { it.id == id }
        if (row != null && row.rev == rev) mark(d, row, worked = true, sure = sure)
    }

    fun used(id: String): Unit = synchronized(lock) {
        val d = load()
        val row = d.rows.firstOrNull { it.id == id }
        if (row != null) write(replaced(d, row.copy(usedAt = now())))
    }

    // Taking away

    /** Keep the reviewed document inside the vault while the phone asks for unlock. */
    fun prepareDelete(id: String): () -> Unit = synchronized(lock) {
        // A queued retry must never become permission to delete a restored row.
        val before = pendingDeletes[id]?.image ?: load()
        return@synchronized { delete(id, before) }
    }

    fun delete(id: String) = prepareDelete(id).invoke()

    /** Also remove what the undo of an import kept of it. A retry only confirms the previous write. */
    private fun delete(id: String, before: Doc): Unit = synchronized(lock) {
        pendingDeletes[id]?.let { pending ->
            checkRemoval(id, pending.image)
            if (!pending.durable) {
                try { file.confirmWrite() } catch (_: IOException) { deleteUnconfirmed() }
                // A directory sync does not identify the file that was synced.
                checkRemoval(id, pending.image)
            }
            pendingDeletes.remove(id)
            return@synchronized
        }
        if (!before.sameSnapshot(load())) deleteChanged()
        val d = reopen(before, clearing = false)
        val row = row(d, id)
        val lasts = write(d.with(rows = d.rows - row, undo = d.undo?.without(id)))
        removedAt[row.account.key] = epoch.incrementAndGet()
        if (!lasts) {
            pendingDeletes[id] = PendingDelete(checkNotNull(doc), false)
            deleteUnconfirmed()
        }
    }

    private fun checkRemoval(id: String, expected: Doc) {
        val disk = reopen(expected, clearing = false, retryId = id)
        if (disk.rows.any { it.id == id } || disk.undo?.rows?.any { it.id == id } == true) deleteChanged()
    }

    private fun deleteChanged(): Nothing = throw PasswordException(PwCode.WRITE_FAILED, null,
        "Your saved passwords changed. Check them before deleting again.")

    private fun deleteUnconfirmed(): Nothing = throw PasswordException(PwCode.WRITE_FAILED, null,
        "The password was removed, but the change isn't confirmed yet. Try again.")

    /** Reopen the actual document after unlock. The cache alone cannot prove it is still present and readable. */
    private fun reviewedDocument(expectedRevision: Long): Doc {
        val before = load()
        if (expectedRevision !in 0L..9_007_199_254_740_991L || before.rev != expectedRevision) fail(PwCode.CLEAR_CHANGED)
        return reopen(before, clearing = true)
    }

    private fun reopen(before: Doc, clearing: Boolean, retryId: String? = null): Doc {
        // Do not keep serving stale counts if the read fails. Only our own confirmed
        // unlink may turn a previously stored document into an empty vault.
        doc = null
        val wasStored = stored
        val disk = load(afterUnlock = clearing)
        if (wasStored != stored || (stored && !before.sameSnapshot(disk))) {
            endWaiting()
            // Refuse this retry, but let a new confirmation target the restored row.
            // Missing or unreadable files never reach here and keep their receipts.
            if (clearing) pendingDeletes.clear()
            else if (retryId != null && disk.rows.any { it.id == retryId }) pendingDeletes.remove(retryId)
            changed(disk.rev)
            if (clearing) fail(PwCode.CLEAR_CHANGED)
            deleteChanged()
        }
        return disk
    }

    /** Only retire the acknowledgement after the foreground verified an unchanged, empty vault. */
    fun finishClearReview(expectedRevision: Long): Unit = synchronized(lock) {
        val current = reviewedDocument(expectedRevision)
        if (current.rows.isNotEmpty() || current.never.isNotEmpty()) fail(PwCode.CLEAR_CHANGED)
        try { file.finishOldSignInsReview() } catch (_: IOException) { fail(PwCode.WRITE_FAILED) }
    }

    /**
     * Compare the reviewed revision while holding the deletion lock. Nothing that waited before a successful clear can
     * be saved after it. An unreadable document cannot authorize deletion: that is [clearUnreadable].
     */
    fun clear(expectedRevision: Long): Int = synchronized(lock) {
        val before = reviewedDocument(expectedRevision)
        erase()
        before.rows.size
    }

    /**
     * The separate way out for a store that never opens again, since nobody can review it. Only a new read under this lock
     * may say so. "Try later" deletes nothing, and a store that opens after all is for [clear].
     */
    fun clearUnreadable(): Unit = synchronized(lock) {
        // The cached document says nothing about the file.
        doc = null
        val opens = try {
            load()
        } catch (e: PasswordException) {
            if (e.code != PwCode.STORE_UNREADABLE) throw e
            null
        }
        if (opens != null) {
            changed(opens.rev)
            throw PasswordException(PwCode.CLEAR_CHANGED, null, "Maglev can read your saved passwords again. Nothing was deleted.")
        }
        erase()
    }

    /** What both ways to clear do once they are allowed to. Runs under the lock. */
    private fun erase() {
        // Proof of unlink belongs only to the previous attempt. If this fresh
        // Clear fails before unlink, status must leave its marker unconfirmed.
        clearNeedsFinish = false
        // The caller can still hold the old copy when Clear deletes the encrypted receipt.
        // Save a non-secret marker first, and refuse Clear if it cannot be made durable.
        try {
            file.markOldSignInsCleared()
            file.delete()
        } catch (_: IOException) { fail(PwCode.WRITE_FAILED) }
        // Unlink has happened. Never allow the cached document or a waiting save to recreate it,
        // even if a later marker sync fails. Keep keys until the deletion is durable.
        endWaiting()
        removedAt.clear()
        pendingDeletes.clear()
        doc = null
        stored = false
        lastRev++
        changed(lastRev)
        clearNeedsFinish = true
        try { file.finishOldSignInsClear() } catch (_: IOException) {
            throw PasswordException(PwCode.WRITE_FAILED, mapOf("clearUnconfirmed" to true),
                "Passwords were removed, but clearing isn't finished. Try again.")
        }
        clearNeedsFinish = false
        crypto.dropKeys(emptySet())
        crypto.dropListKey()
    }

    /** Everything that waits for a save is over. */
    fun endWaiting() {
        endedAt.set(epoch.incrementAndGet())
    }

    // The never list

    fun neverAdd(origin: String): Unit = synchronized(lock) {
        val d = load()
        if (d.never.none { PasswordSite.same(it, origin) }) write(d.with(never = d.never + origin))
    }

    fun neverRemove(origin: String): Unit = synchronized(lock) {
        val d = load()
        val left = d.never.filterNot { PasswordSite.same(it, origin) }
        if (left.size != d.never.size) write(d.with(never = left))
    }

    // Import

    /** What importing [found] would do now, and the revision that holds for. */
    fun preview(found: PasswordFile.Read): Pair<Long, ImportPreview> = read { d, lost ->
        val rows = d.rows.associateBy { it.account.key }
        d.rev to ImportPreview.of(found) { login ->
            val row = rows[account(login).key]
            val saved = look(d, row, lost, Secret(login.password))
            // The file can be the only copy that still opens, so one that isn't saved for sure is written again.
            if (saved == Saved.SAME && row != null && !lost.opens(row.current)) Saved.NOTHING else saved
        }
    }

    /** One write: all of it or nothing. Null when something changed since [rev]: look again first. */
    fun importApply(rev: Long, preview: ImportPreview, replace: Boolean): Imported? = synchronized(lock) {
        val d = load()
        if (d.rev != rev) return null
        val choice = preview.choose(replace)
        val kept = if (replace) 0 else preview.differs.size
        var keepFile = choice.keepFileFirst
        fun done(undo: Undone?) = Imported(choice.add.size, choice.replace.size, kept, preview.same.size, keepFile, undo)
        val logins = choice.add + choice.replace
        if (logins.isEmpty()) return done(null)
        val lost = lost(d)
        val sealer = Sealer(d)
        val rows = LinkedHashMap<List<String?>, Row>()
        d.rows.associateByTo(rows) { it.account.key }
        val undo = ArrayList<UndoRow>()
        for (login in logins) {
            val account = account(login)
            check(account, Secret(login.password))
            val before = rows[account.key]
            val made = change(d, sealer, lost, account, before, Secret(login.password), BY_IMPORT, login.earlier.map { Secret(it) })
            rows[account.key] = made
            // The same password with a new key is no change to undo, and the old one may not open any more.
            val same = look(d, before, lost, Secret(login.password)) == Saved.SAME
            if (!same) undo += UndoRow(made.id, made.rev, before)
            // The entry's own previous passwords come first, and there may be no room for all of the file's.
            val own = if (before == null) 0 else 1 + before.older.size
            if (login.earlier.isNotEmpty() && (same || own + login.earlier.size > MAX_OLDER)) keepFile = true
        }
        val next = d.with(rows = rows.values.toList(), undo = undo.ifEmpty { null }?.let { ImportUndo(now(), it) }).sealedBy(sealer)
        write(next)
        done(next.undo?.let { undone(next, it, lost).second })
    }

    /** One write. A row that changed after the import stays as it is. */
    fun importUndo(): Undone = synchronized(lock) {
        val d = load()
        val (rows, done) = undone(d, undoNow(d) ?: fail(PwCode.UNDO_GONE), lost(d))
        write(d.with(rows = rows, undo = null))
        done
    }

    // Inside. Everything below runs under the lock.

    private inline fun <T> read(block: (Doc, Lost) -> T): T = synchronized(lock) {
        val d = load()
        val asked = lost(d)
        val answer = block(d, asked)
        // The note is a write, so ask the new document: the revision in the answer has to be the one that holds now.
        if (note(d, asked.forGood())) load().let { block(it, lost(it)) } else answer
    }

    /**
     * Writes down which keys are gone for good, because Android can be less plain about it later. False: nothing was
     * written. When that failed, the rows show it all the same and the next look tries again.
     */
    private fun note(d: Doc, keyIds: Set<String>): Boolean = keyIds.isNotEmpty() && try {
        write(d.with(lostKeys = d.lostKeys + keyIds))
        true
    } catch (_: PasswordException) {
        false
    }

    /**
     * The import that can still be undone. Only for a day: later the person signs in with what it brought, the file is
     * deleted, and one tap would take passwords nobody has anywhere else.
     */
    private fun undoNow(d: Doc): ImportUndo? = d.undo?.takeIf { abs(now() - it.at) < UNDO_MS }

    /** The rows after undoing, and the counts. */
    private fun undone(d: Doc, undo: ImportUndo, lost: (Sealed) -> Boolean): Pair<List<Row>, Undone> {
        val byId = undo.rows.associateBy { it.id }
        var removed = 0
        var restored = 0
        val rows = d.rows.mapNotNull { row ->
            val was = byId[row.id]
            if (was == null || was.rev != row.rev) return@mapNotNull row
            if (was.before == null || lost(was.before.current)) removed++ else restored++
            was.before
        }
        return rows to Undone(undo.at, removed, restored, undo.rows.size - removed - restored)
    }

    private fun load(afterUnlock: Boolean = false): Doc {
        doc?.let { return it }
        val bytes = try { file.read() } catch (_: IOException) { fail(PwCode.BUSY) }
        if (bytes == null && stored) fail(if (afterUnlock) PwCode.CLEAR_CHANGED else PwCode.BUSY)
        val read = if (bytes == null) Doc.empty(lastRev) else Envelope.open(crypto, bytes)
        stored = bytes != null
        lastRev = read.rev
        doc = read
        return read
    }

    private fun write(next: Doc): Boolean {
        val before = doc?.keyIds().orEmpty()
        val made = next.with(undo = undoNow(next)).next()
        val bytes = Envelope.seal(crypto, made, stored)
        val lasts = try { file.write(bytes) } catch (_: IOException) { fail(PwCode.WRITE_FAILED) }
        // Only a write based on the pending image can carry that deletion forward.
        for (entry in pendingDeletes.entries) {
            val image = entry.value.image
            if (image === doc || doc?.sameSnapshot(image) == true) {
                entry.setValue(PendingDelete(made, lasts))
            }
        }
        // Only now: a failed write must leave what the person sees as it was.
        doc = made
        stored = true
        lastRev = made.rev
        val keep = made.keyIds()
        // Not while the old document could come back: it needs the old keys. The next change of keys tries again.
        if (lasts && keep != before) crypto.dropKeys(keep)
        changed(made.rev)
        return lasts
    }

    private fun lost(d: Doc) = Lost(d)

    /** Whether a password is lost. Asks the Keystore once for each key, and not at all about one that is written down as gone. */
    private inner class Lost(private val d: Doc) : (Sealed) -> Boolean {
        private val states = HashMap<String, KeyState>()

        override fun invoke(sealed: Sealed): Boolean {
            val id = d.wraps[sealed.wrap]?.keyId ?: return true
            return id in d.lostKeys || states.getOrPut(id) { crypto.keyState(id) }.erased
        }

        /** Not lost, and its key can be relied on: it gives a clear answer, and one that proves something. */
        fun opens(sealed: Sealed): Boolean {
            if (invoke(sealed)) return false
            val id = d.wraps.getValue(sealed.wrap).keyId
            return states[id] != KeyState.UNKNOWN && !crypto.mayBeDead(id)
        }

        /** What Android has said for good since. */
        fun forGood(): Set<String> = states.filterValues { it == KeyState.LOST }.keys
    }

    private fun entry(row: Row, lost: (Sealed) -> Boolean) = Entry(row, lost(row.current), row.older.any { !lost(it) })
    private fun row(d: Doc, id: String): Row = d.rows.firstOrNull { it.id == id } ?: fail(PwCode.GONE)
    private fun row(d: Doc, account: Account): Row? = account.key.let { key -> d.rows.firstOrNull { it.account.key == key } }
    private fun account(login: FileLogin) = Account(login.origin, login.realm, login.username)

    private fun look(d: Doc, row: Row?, lost: (Sealed) -> Boolean, password: Secret): Saved = when {
        row == null || lost(row.current) -> Saved.NOTHING
        row.current.print == Aead.print(d.printKey, row.id, password) -> Saved.SAME
        else -> Saved.OTHER_PASSWORD
    }

    /** Not when its key can't be relied on: then the same password is saved again, with a key that surely works. */
    private fun isSaved(d: Doc, row: Row, lost: Lost, password: Secret) = look(d, row, lost, password) == Saved.SAME && lost.opens(row.current)

    private fun ended(ticket: Ticket, account: Account) =
        ticket.epoch < endedAt.get() || ticket.epoch < (removedAt[account.key] ?: 0L)

    private fun check(account: Account, password: Secret?) {
        if (password != null && password.isEmpty()) fail(PwCode.EMPTY)
        if (account.username.length > PasswordFileReader.MAX_NAME || (account.realm?.length ?: 0) > PasswordFileReader.MAX_NAME ||
            (password != null && password.text().length > PasswordFileReader.MAX_PASSWORD)
        ) fail(PwCode.TOO_LONG)
    }

    private fun mark(d: Doc, row: Row, worked: Boolean, sure: Boolean) {
        if (!worked && !sure) return
        val drops = sure && row.older.isNotEmpty()
        write(replaced(d, row.copy(
            worked = true, usedAt = now(),
            older = if (sure) emptyList() else row.older,
            rev = if (drops) d.rev + 1 else row.rev,
        )))
    }

    /**
     * The key new passwords are sealed with. A lost one is replaced, since what it seals could never be read again. So is one
     * without a clear answer: on some phones that answer never gets clearer. And so is one that can be dead while it answers
     * like a working one. The old key stays for what it sealed.
     */
    private fun sealingKey(d: Doc): String {
        if (!crypto.hasScreenLock()) fail(PwCode.NO_SCREEN_LOCK)
        val id = d.keyId?.takeIf { it !in d.lostKeys } ?: return crypto.newKey()
        if (crypto.mayBeDead(id)) return provenKey(d)
        return when (crypto.keyState(id)) {
            KeyState.ALIVE -> id
            KeyState.LOST -> crypto.newKey()
            KeyState.SEEMS_LOST, KeyState.UNKNOWN -> provenKey(d)
        }
    }

    /** Where no key gives a clear answer, a new one is no better, and what it seals might never open. */
    private fun provenKey(d: Doc): String {
        val id = crypto.newKey()
        if (crypto.keyState(id) == KeyState.ALIVE) return id
        crypto.dropKeys(d.keyIds())
        fail(if (crypto.hasScreenLock()) PwCode.BUSY else PwCode.NO_SCREEN_LOCK)
    }

    /** One content key, wrapped once, for everything one write seals. */
    private inner class Sealer(d: Doc) {
        val keyId = sealingKey(d)
        val wrapId = newId("w")
        private val printKey = d.printKey
        private val key = Aead.newKey()
        val wrap = Wrap(keyId, Hex.of(crypto.wrap(keyId, key)))

        /** Bound to the row, so a password can't be moved to another address inside the document. */
        fun seal(rowId: String, password: Secret) =
            Sealed(wrapId, Hex.of(password.use { Aead.seal(key, it, rowId) }), Aead.print(printKey, rowId, password))
    }

    private fun change(
        d: Doc, sealer: Sealer, lost: (Sealed) -> Boolean, account: Account, before: Row?, password: Secret, by: String,
        earlier: List<Secret> = emptyList(),
    ): Row {
        val id = before?.id ?: newId("p")
        val current = sealer.seal(id, password)
        val had = (if (before == null) emptyList() else listOf(before.current) + before.older) + earlier.map { sealer.seal(id, it) }
        val older = had.filter { it.print != current.print }.groupBy { it.print }.values
            // The copy sealed now surely opens. The key of an older one can be dead while it doesn't count as lost.
            .map { same -> same.firstOrNull { it.wrap == sealer.wrapId } ?: same.firstOrNull { !lost(it) } ?: same.first() }
            .take(MAX_OLDER)
        return Row(
            id = id, origin = before?.origin ?: account.origin, realm = account.realm, username = account.username,
            current = current, older = older, worked = false, rev = d.rev + 1, by = before?.by ?: by,
            changedAt = now(), usedAt = before?.usedAt,
        )
    }

    private fun Doc.sealedBy(s: Sealer) = with(keyId = s.keyId, wraps = wraps + (s.wrapId to s.wrap))

    private fun replaced(d: Doc, row: Row, sealer: Sealer? = null): Doc {
        val at = d.rows.indexOfFirst { it.id == row.id }
        val rows = if (at < 0) d.rows + row else d.rows.toMutableList().also { it[at] = row }
        val next = d.with(rows = rows)
        return if (sealer == null) next else next.sealedBy(sealer)
    }

    private fun unseal(d: Doc, rowId: String, sealed: Sealed, keys: MutableMap<String, ByteArray>): Secret {
        val wrap = d.wraps[sealed.wrap] ?: fail(PwCode.KEY_LOST)
        val key = keys.getOrPut(sealed.wrap) { crypto.unwrap(wrap.keyId, Hex.bytes(wrap.data)) }
        return try {
            Secret(Aead.open(key, Hex.bytes(sealed.data), rowId))
        } catch (_: GeneralSecurityException) {
            fail(PwCode.STORE_UNREADABLE)
        }
    }

    private fun newId(kind: String) = kind + "_" + Hex.of(Aead.random(8))

    companion object {
        const val MAX_OLDER = 5
        const val UNDO_MS = 24 * 60 * 60_000L
        const val BY_PAGE = "page"
        const val BY_BOX = "box"
        const val BY_HAND = "hand"
        const val BY_IMPORT = "import"
    }
}
