package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.passwords.file.FileExport
import com.maglev.engine.browser.passwords.file.Saved
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException

/** The two switches this package keeps itself. */
internal interface PasswordSettings {
    /** "Ask to save passwords", for every site. */
    var asking: Boolean

    /** The line that names who is in charge was on screen once. */
    var lineShown: Boolean
}

/**
 * A form the page script saw being sent. The view fills in [page], [privateTab] and [certError] itself, because a page could
 * lie about them. [typed]: the person typed the password or Maglev filled it in, not a script of the page. [filled]: the page
 * has had text in a password box that the person didn't type, so this may be a saved password. Only for a page that loaded
 * with Maglev in charge ([PagePasswords]), else both apps could ask.
 */
internal class SentForm(
    val tab: Int,
    val page: String?,
    val privateTab: Boolean,
    val certError: Boolean,
    val typed: Boolean,
    val filled: Boolean,
    val isNew: Boolean,
    val username: String,
    val password: Secret,
) {
    override fun toString() = "SentForm"
}

/** A saved sign-in opened for one answer to one address. Send it there once and keep nothing of it. */
internal class SignIn(val username: String, val password: Secret, val entry: Entry, val sameArea: Boolean) {
    override fun toString() = "SignIn"
}

/**
 * The one door to saved passwords for the module, the browser view and downloads. Every failure is a [PasswordException],
 * whose text is fixed. What the unlock guards is decided here: filling in at the saved address and answering a site share
 * five minutes, everything else asks each time. Each prompt says what it is for ([UnlockFor]).
 */
internal class PasswordDesk(
    private val vault: PasswordVault,
    private val files: PasswordFiles,
    private val unlock: Unlock,
    private val settings: PasswordSettings,
    private val inCharge: () -> InCharge,
    private val hasScreenLock: () -> Boolean,
    private val clock: () -> Long,
    private val scope: CoroutineScope,
    private val io: CoroutineDispatcher,
    private val offerChanged: (Map<String, Any?>?) -> Unit = {},
) {
    private class Editing(val ticket: String, val entryId: String, val until: Long)

    private val session = UnlockSession(clock)
    private val prompt = Mutex()
    private val offers = SaveOffers(clock) { offer ->
        offerChanged(offer?.let { map(it) })
        if (offer != null) watch(offer)
    }
    private val imports = PasswordImports(vault, files)
    @Volatile private var editing: Editing? = null
    private var tickets = 0

    /** The browser view tells this what the page does. */
    val fills = FillDesk()

    // The list

    /** Without the fields of [PasswordCharge.Now]. [pagesWork]: this WebView can run Maglev's script apart from the page. */
    suspend fun status(pagesWork: Boolean): Map<String, Any?> = withContext(io) {
        var wrong: PwCode? = null
        val (summary, pending, review) = try {
            vault.summaryAndOldClearPending()
        } catch (e: PasswordException) {
            wrong = e.code
            Triple(null, try { vault.oldClearPending() } catch (_: PasswordException) { null }, false)
        }
        val why = when {
            // First, because setting a screen lock doesn't help then: the page has to offer the way out without one too.
            wrong == PwCode.STORE_UNREADABLE -> wrong
            !hasScreenLock() -> PwCode.NO_SCREEN_LOCK
            wrong != null -> wrong
            !pagesWork -> PwCode.OLD_WEBVIEW
            else -> null
        }
        linkedMapOf(
            "canSave" to (why == null), "whyNot" to why?.wire,
            "asking" to settings.asking, "firstLine" to !settings.lineShown,
            "saved" to (summary?.saved ?: 0), "lost" to (summary?.lost ?: 0), "never" to (summary?.never ?: 0),
            "undo" to summary?.undo?.toMap(),
            "revision" to (summary?.rev ?: 0L),
            "oldClearPending" to pending,
            "oldClearReviewPending" to review,
            "oldClearSavedKnown" to (summary != null),
        )
    }

    suspend fun list(): Map<String, Any?> = withContext(io) {
        val rows = vault.list().sortedWith(compareBy<Entry>({ PasswordSite.host(it.origin).removePrefix("www.") }, { it.username.lowercase() }))
        mapOf("entries" to rows.map { row(it) }, "never" to vault.never())
    }

    suspend fun add(address: String, username: String, password: Secret): Map<String, Any?> = withContext(io) {
        mapOf("id" to vault.add(Account(PasswordSite.typed(address), null, username), password))
    }

    suspend fun show(id: String): Map<String, Any?> = mapOf("password" to openEach(id, UnlockFor.SHOW).password.text())

    suspend fun copy(id: String, clip: suspend (Secret) -> Unit) = clip(openEach(id, UnlockFor.COPY).password)

    /** No password when it is lost, and none when it doesn't open and its key may never open it: the person can type it again. */
    suspend fun editBegin(id: String): Map<String, Any?> {
        val entry = withContext(io) { vault.entry(id) }
        unlockEach(UnlockFor.EDIT)
        val password = if (entry.lost) null else try {
            opening { vault.open(id) }.password.text()
        } catch (e: PasswordException) {
            if (withContext(io) { vault.opens(id) }) throw e
            null
        }
        val e = synchronized(this) { Editing("e_${++tickets}", id, clock() + UnlockSession.LENGTH_MS) }.also { editing = it }
        return mapOf("ticket" to e.ticket, "username" to entry.username, "password" to password)
    }

    /** The ticket stands for the unlock. After five minutes the person is asked once more. */
    suspend fun editSave(ticket: String, username: String, password: Secret?) {
        val e = editing?.takeIf { it.ticket == ticket } ?: fail(PwCode.UNLOCK_FAILED)
        if (clock() >= e.until) unlockEach(UnlockFor.EDIT)
        withContext(io) { vault.edit(e.entryId, username, password) }
        editDrop(ticket)
    }

    fun editDrop(ticket: String) {
        if (editing?.ticket == ticket) editing = null
    }

    suspend fun restorePrevious(id: String) {
        unlockEach(UnlockFor.RESTORE)
        withContext(io) { vault.restorePrevious(id) }
    }

    /** With no screen lock there is nobody to ask and nothing left to protect. */
    suspend fun delete(id: String) {
        val remove = withContext(io) { vault.prepareDelete(id) }
        if (hasScreenLock()) unlockEach(UnlockFor.DELETE)
        withContext(io) { remove() }
    }

    suspend fun neverRemove(origin: String) = withContext(io) { vault.neverRemove(origin) }

    suspend fun clear(expectedRevision: Long): Map<String, Any?> = mapOf("removed" to erasing { vault.clear(expectedRevision) })

    /** Only for a store that never opens again. The vault finds that out itself, after the unlock. */
    suspend fun clearUnreadable() = erasing { vault.clearUnreadable() }

    /** With no screen lock there is nobody to ask, as in [delete]. */
    private suspend fun <T> erasing(block: () -> T): T {
        if (hasScreenLock()) unlockEach(UnlockFor.DELETE_ALL)
        val done = try {
            withContext(io) { block() }
        } catch (e: PasswordException) {
            // Unlink already invalidated the document even if its marker needs another sync.
            if (e.details?.get("clearUnconfirmed") == true) endClearedSession()
            throw e
        }
        endClearedSession()
        return done
    }

    suspend fun finishClearReview(expectedRevision: Long) = withContext(io) {
        vault.finishClearReview(expectedRevision)
    }

    private fun endClearedSession() {
        endOpen()
        editing = null
        imports.clear()
        session.end()
    }

    // Who is in charge

    /**
     * [choose] stores the choice and tells the tabs. Once the phone's app is in charge, all that Maglev has open ends. With
     * Maglev in charge it stays: a tap that only confirms Maglev must not close a question about a new password.
     */
    fun setCharge(choose: () -> Unit) {
        choose()
        if (inCharge() == InCharge.MAGLEV) return
        vault.endWaiting()
        endOpen()
    }

    fun setAsking(on: Boolean) {
        settings.asking = on
        if (!on) offers.clear()
    }

    fun lineShown() {
        settings.lineShown = true
    }

    /** The activity is finishing. The next fill asks again. */
    fun closed() = session.end()

    /** Maglev came on screen or left it. */
    fun front(on: Boolean) = offers.front(on)

    // Asking to save. Any thread; nothing here waits for the store.

    fun formNamed(tab: Int, page: String?, privateTab: Boolean, username: String) {
        val origin = PasswordSite.of(page) ?: return
        if (!privateTab && mayAsk()) offers.named(tab, origin, username)
    }

    fun formSent(form: SentForm) {
        val origin = PasswordSite.of(form.page)
        if (origin == null || form.privateTab || form.certError || !form.typed || form.password.isEmpty() || !mayAsk()) return form.password.wipe()
        val name = form.username.ifBlank { offers.nameFor(form.tab, origin) ?: "" }
        val sent = Sent(form.tab, form.isNew, vault.expect(Account(origin, null, name), form.password, PasswordVault.BY_PAGE), form.filled)
        if (offers.sent(sent)) judge(sent)
    }

    /** The form went away and didn't come back. That is all a page ever tells. */
    fun formAccepted(tab: Int) {
        offers.accepted(tab)?.let { judge(it) }
    }

    /** The form came back, or the page failed to load. */
    fun formRefused(tab: Int) = offers.refused(tab)

    /** Another document is on screen in [tab]. */
    fun pageChanged(tab: Int) {
        fills.gone(tab)
        offers.pageChanged(tab)
    }

    fun tabClosed(tab: Int) {
        fills.gone(tab)
        offers.tabClosed(tab)
    }

    fun offer(): Map<String, Any?>? = offers.current()?.let { map(it) }
    fun offerSeen(offerId: String) = offers.seen(offerId)

    /**
     * Without an unlock only what the person has just typed. The question can stay open for hours behind another app, and by
     * then somebody else may have the phone. Where Maglev filled in a password this may be that one, and a fill within the
     * five minutes asked nobody.
     */
    suspend fun offerShow(offerId: String): Map<String, Any?> {
        val offer = offers.take(offerId) ?: fail(PwCode.OFFER_GONE)
        if (!offers.justTyped(offer)) {
            unlockEach(if (offer.sent.filled) UnlockFor.SHOW else UnlockFor.SHOW_TYPED)
            // It can have ended during the unlock.
            offers.take(offerId) ?: fail(PwCode.OFFER_GONE)
        }
        return mapOf("password" to offer.sent.ticket.password.text())
    }

    suspend fun offerAnswer(offerId: String, answer: String, username: String?, entryId: String?): Map<String, Any?> {
        val offer = offers.take(offerId) ?: fail(PwCode.OFFER_GONE)
        val origin = offer.sent.account.origin
        if (answer == "never") withContext(io) { vault.neverAdd(origin) }
        if (answer != "save") {
            offers.close(offerId)
            return emptyMap()
        }
        val ticket = offer.sent.ticket
        val name = username ?: ticket.account.username
        val account = when {
            entryId != null -> withContext(io) { vault.entry(entryId) }.account
                .also { if (!PasswordSite.same(it.origin, origin)) fail(PwCode.OTHER_ADDRESS) }
            username == null && name.isEmpty() && offer.accounts.isNotEmpty() -> fail(PwCode.PICK_ACCOUNT)
            else -> Account(origin, null, name)
        }
        if (withContext(io) { vault.look(account, ticket.password) } == Saved.OTHER_PASSWORD) unlockEach(UnlockFor.CHANGE)
        // It can have ended during the unlock.
        offers.take(offerId) ?: fail(PwCode.OFFER_GONE)
        val written = withContext(io) { vault.put(ticket, account, worked = !offer.sent.isNew) }
        offers.close(offerId)
        return mapOf("id" to written.id, "result" to written.result.wire)
    }

    // Filling in

    /** The names for a box, without any password: a page's own sign-ins first, then the last used. */
    suspend fun namesFor(origin: String?): List<Map<String, Any?>> = withContext(io) {
        PasswordSite.of(origin)?.let { site ->
            vault.forSite(site).sortedWith(compareBy<Entry> { it.realm != null }.thenByDescending { it.usedAt ?: 0L }.thenBy { it.username })
                .map { mapOf("id" to it.id, "username" to it.username, "origin" to it.origin, "realm" to it.realm, "lost" to it.lost) }
        }.orEmpty()
    }

    /** Nothing names who is in charge yet, so the first box a person taps may (`onPasswordCharge`). */
    fun lineWaits(): Boolean = !settings.lineShown

    /** The box of [spot] has the focus. What to tell the screen, null when this site has nothing saved. */
    suspend fun boxShown(spot: Spot): Map<String, Any?>? {
        val id = fills.show(spot)
        val names = try { namesFor(spot.origin) } catch (_: PasswordException) { emptyList() }
        return if (names.isEmpty()) null else mapOf("fillId" to id, "origin" to spot.origin, "names" to names)
    }

    suspend fun fill(fillId: String, entryId: String, otherAddress: Boolean) {
        val spot = fills.spot(fillId) ?: fail(PwCode.PAGE_CHANGED)
        val entry = withContext(io) { vault.entry(entryId) }
        if (entry.lost) fail(PwCode.KEY_LOST)
        val elsewhere = !PasswordSite.same(entry.origin, spot.origin)
        if (elsewhere && !otherAddress) fail(PwCode.OTHER_ADDRESS, mapOf("savedFor" to entry.origin, "fillOn" to spot.origin))
        // The page there may belong to whoever holds the phone, and a page can read what is filled in: as good as Show.
        val opened = if (elsewhere) openEach(entryId, UnlockFor.FILL_ELSEWHERE) else unlockToFill(UnlockFor.FILL) { vault.open(entryId) }
        try {
            val now = fills.spot(fillId) ?: fail(PwCode.PAGE_CHANGED)
            // Before the page has it: it can send its form at once, and a fill that "failed" may have got there in part.
            offers.filled(now.tab, now.origin)
            if (!now.fill(opened.entry.username, opened.password)) fail(PwCode.PAGE_CHANGED)
        } finally {
            opened.password.wipe()
        }
        // The page has it. A date that couldn't be written is no reason to say it failed. One from a private tab would tell
        // that its site was visited.
        if (!spot.privateTab) quietly { vault.used(entryId) }
    }

    // Sites that ask in a small box, and downloads that need a sign-in

    /**
     * Opens a saved sign-in for [asking], the address that answered 401. Only for the address it is saved for. [realm]: the
     * area that asked. Call [signInWorked] once the site took it.
     */
    suspend fun openForSignIn(entryId: String, asking: String?, realm: String?, why: UnlockFor = UnlockFor.SIGN_IN): SignIn {
        if (inCharge() != InCharge.MAGLEV) fail(PwCode.NOT_IN_CHARGE)
        val site = PasswordSite.of(asking) ?: fail(PwCode.NOT_SECURE)
        val entry = withContext(io) { vault.entry(entryId) }
        if (!PasswordSite.same(entry.origin, site)) fail(PwCode.OTHER_ADDRESS, mapOf("savedFor" to entry.origin, "fillOn" to site))
        val opened = unlockToFill(why) { vault.open(entryId) }
        return SignIn(opened.entry.username, opened.password, opened.entry, Account(site, realm, "").realm == entry.realm)
    }

    /** Whether a download's site is worth asking who wants the sign-in. */
    suspend fun hasForDownloads(): Boolean = inCharge() == InCharge.MAGLEV && withContext(io) { vault.list().any { !it.lost } }

    /** The saved names a download can use: the very address and area that asked, without the `www.` a page may leave out. */
    suspend fun namesForDownload(asking: String?, realm: String?): List<Map<String, Any?>> {
        val site = PasswordSite.of(asking)
        if (site == null || inCharge() != InCharge.MAGLEV) return emptyList()
        return withContext(io) {
            vault.forSite(site).filter { it.savedExactlyFor(site, realm) && !it.lost }.sortedBy { it.username }
                .map { mapOf("id" to it.id, "username" to it.username) }
        }
    }

    /** [openForSignIn] for a download, which nobody watches being sent: no other area and no `www.` twin. */
    suspend fun openForDownload(entryId: String, asking: String, realm: String?): SignIn {
        val site = PasswordSite.of(asking) ?: fail(PwCode.NOT_SECURE)
        val entry = withContext(io) { vault.entry(entryId) }
        if (!entry.savedExactlyFor(site, realm)) fail(PwCode.OTHER_ADDRESS, mapOf("savedFor" to entry.origin, "fillOn" to site))
        return openForSignIn(entryId, asking, realm, UnlockFor.SIGN_IN_DOWNLOAD)
    }

    private fun Entry.savedExactlyFor(site: String, asked: String?) = origin == site && realm == Account(site, asked, "").realm

    /** The site asked for this password and took it. This erases, so a guess is not enough. Only a yes for the entry's own area ends the wait of its previous passwords. */
    suspend fun signInWorked(signIn: SignIn) {
        quietly { vault.worked(signIn.entry.id, signIn.entry.rev, sure = signIn.sameArea) }
    }

    /**
     * Before a typed answer with "Save sign-in" on is sent. Changing a saved password asks for the unlock first, so that
     * nothing was sent when the person says no there.
     */
    suspend fun expectSignIn(asking: String?, realm: String?, username: String, password: Secret): Ticket {
        if (inCharge() != InCharge.MAGLEV) fail(PwCode.NOT_IN_CHARGE)
        val site = PasswordSite.of(asking) ?: fail(PwCode.NOT_SECURE)
        val ticket = vault.expect(Account(site, realm, username), password, PasswordVault.BY_BOX)
        val saved = try {
            withContext(io) { vault.look(ticket.account, password) }
        } catch (_: PasswordException) {
            // Signing in must work with a broken store too. The save says later what is wrong.
            Saved.NOTHING
        }
        if (saved == Saved.OTHER_PASSWORD) unlockEach(UnlockFor.CHANGE)
        return ticket
    }

    /** What the site said. A refused answer changes nothing. The reply of `answerHttpAuth`. */
    suspend fun signInAnswered(ticket: Ticket?, accepted: Boolean): Map<String, Any?> {
        val reply = linkedMapOf<String, Any?>("accepted" to accepted, "saved" to null)
        if (ticket == null) return reply
        try {
            if (accepted) reply["saved"] = withContext(io) { vault.put(ticket, sure = true) }.result.wire
        } catch (e: PasswordException) {
            reply["saveCode"] = e.code.wire
        } catch (_: Exception) {
            // The site has let the person in, so this must not read as a failed sign-in.
            reply["saveCode"] = PwCode.BUSY.wire
        } finally {
            vault.drop(ticket)
        }
        return reply
    }

    // Files

    suspend fun importOpen(uri: String): Map<String, Any?> = withContext(io) { imports.open(uri) }

    suspend fun importApply(importId: String, replace: Boolean): Map<String, Any?> {
        if (replace && imports.changesSaved(importId)) unlockEach(UnlockFor.REPLACE)
        return withContext(io) { imports.apply(importId, replace) }
    }

    suspend fun importDeleteFile(importId: String): Map<String, Any?> = withContext(io) { imports.deleteFile(importId) }
    fun importDrop(importId: String) = imports.drop(importId)

    /** Asks nothing but the unlock: the screen has asked with the counts of [status] before. */
    suspend fun importUndo(): Map<String, Any?> {
        unlockEach(UnlockFor.UNDO_IMPORT)
        val undone = withContext(io) { vault.importUndo() }
        return mapOf("removed" to undone.removed, "restored" to undone.restored, "kept" to undone.kept)
    }

    suspend fun export(folderUri: String): Map<String, Any?> {
        val keys = HashMap<String, ByteArray>()
        var unlocked = false
        unlockEach(UnlockFor.EXPORT)
        while (true) {
            val before = keys.size
            val (logins, lost, unopened) = try {
                withContext(io) { vault.openAll(keys, unlocked) }
            } catch (_: NeedsUnlock) {
                // Many keys can take longer than one unlock lasts. No progress at all means the unlock wasn't good enough, or
                // that only a key is left which no unlock opens. The others have opened then, so once more without it.
                when {
                    // Closed, it ends the export: Home and a screen that goes off look the same, and then nobody would see
                    // that the file isn't whole.
                    keys.size > before -> unlockEach(UnlockFor.EXPORT)
                    keys.isEmpty() || unlocked -> fail(PwCode.USE_PIN)
                    else -> unlocked = true
                }
                continue
            }
            return when (val made = withContext(io) { files.export(folderUri, logins) }) {
                is FileExport.Done -> mapOf("name" to made.name, "count" to logins.size, "lost" to lost, "unopened" to unopened)
                is FileExport.Failed -> failExport(made.leftBehind)
            }
        }
    }

    /**
     * An old list without a durable receipt may include accounts already deleted from the new store. Leave the list
     * untouched instead of guessing. A completed Clear or a previous migration receipt permits cleanup.
     */
    suspend fun moveOld(raw: String): Map<String, Any?> = withContext(io) {
        if (raw == "__maglev_clear_complete__") {
            vault.acknowledgeOldClear()
            return@withContext mapOf("moved" to 0, "kept" to 0)
        }
        val list = try { JSONArray(raw) } catch (_: JSONException) { fail(PwCode.STORE_UNREADABLE) }
        val old = (0 until list.length()).map { i ->
            val o = list.optJSONObject(i) ?: fail(PwCode.STORE_UNREADABLE)
            if (o.opt("origin") !is String || o.opt("password") !is String) fail(PwCode.STORE_UNREADABLE)
            o
        }
        val signIns = old.mapNotNull { o ->
            val origin = PasswordSite.of(o.getString("origin")) ?: return@mapNotNull null
            val password = Secret(o.getString("password"))
            val account = Account(origin, o.opt("realm") as? String, o.opt("username") as? String ?: "")
            if (password.isEmpty()) null else account to password
        }
        try {
            val (moved, kept) = vault.moveOld(signIns)
            mapOf("moved" to moved, "kept" to kept)
        } finally {
            signIns.forEach { (_, password) -> password.wipe() }
        }
    }

    // Inside

    private fun mayAsk() = settings.asking && inCharge() == InCharge.MAGLEV

    private fun endOpen() {
        offers.clear()
        fills.clear()
    }

    /** What there is to ask about a sent form. A store that can't be read asks nothing. */
    private fun judge(sent: Sent) {
        scope.launch(io) {
            val question = try { question(sent) } catch (_: PasswordException) { null }
            offers.ask(sent, question?.first, question?.second.orEmpty())
        }
    }

    private fun question(sent: Sent): Pair<OfferKind, List<Entry>>? {
        val account = sent.account
        val password = sent.ticket.password
        if (!hasScreenLock() || vault.isNever(account.origin)) return null
        val accounts = if (account.username.isNotEmpty()) emptyList() else vault.forSite(account.origin).filter { it.realm == null }
        // It is the saved one, so there is nothing to ask, also when it is written again because its key may open nothing.
        if ((accounts.map { it.account } + account).any { vault.saveAgain(sent.ticket, it, worked = !sent.isNew) }) return null
        val changes = accounts.isNotEmpty() || vault.look(account, password) == Saved.OTHER_PASSWORD
        return when {
            sent.isNew -> OfferKind.NEW
            changes -> OfferKind.UPDATE
            else -> OfferKind.SAVE
        } to accounts
    }

    /** Ends the open question in time, also when nobody touches the phone. */
    private fun watch(offer: Offer) {
        scope.launch(io) {
            while (offers.current() === offer) delay((offers.msLeft() ?: return@launch).coerceAtLeast(1_000L))
        }
    }

    /** One prompt at a time. A second one would sit on top of the first and nobody could tell what it is for. */
    private suspend fun askPerson(why: UnlockFor) {
        if (!prompt.tryLock()) fail(PwCode.UNLOCK_CANCELLED)
        try {
            unlock.ask(why)
        } finally {
            prompt.unlock()
        }
    }

    private suspend fun unlockEach(why: UnlockFor) {
        if (!hasScreenLock()) fail(PwCode.NO_SCREEN_LOCK)
        askPerson(why)
    }

    private suspend fun openEach(id: String, why: UnlockFor): Opened {
        if (withContext(io) { vault.entry(id) }.lost) fail(PwCode.KEY_LOST)
        unlockEach(why)
        return opening { vault.open(id) }
    }

    /** The key says no right after a yes: the phone took a face or a finger that its key store doesn't. */
    private suspend fun <T> opening(block: () -> T): T = try {
        withContext(io) { block() }
    } catch (_: NeedsUnlock) {
        fail(PwCode.USE_PIN)
    }

    private suspend fun <T> unlockToFill(why: UnlockFor, block: () -> T): T {
        if (session.open()) {
            try {
                return withContext(io) { block() }
            } catch (_: NeedsUnlock) {
                session.end()
            }
        }
        unlockEach(why)
        val opened = opening(block)
        session.start()
        return opened
    }

    private suspend fun quietly(block: () -> Unit) {
        try { withContext(io) { block() } } catch (_: PasswordException) { }
    }

    private fun row(e: Entry): Map<String, Any?> = linkedMapOf(
        "id" to e.id, "origin" to e.origin, "host" to PasswordSite.host(e.origin), "username" to e.username, "realm" to e.realm,
        "lost" to e.lost, "hasPrevious" to e.hasPrevious, "worked" to e.worked, "addedBy" to e.by,
        "changedAt" to e.changedAt, "usedAt" to e.usedAt,
    )

    private fun map(o: Offer): Map<String, Any?> = linkedMapOf(
        "offerId" to o.id, "kind" to o.kind.wire, "origin" to o.sent.account.origin, "username" to o.sent.account.username,
        "accounts" to o.accounts.map { mapOf("id" to it.id, "username" to it.username) },
    )
}
