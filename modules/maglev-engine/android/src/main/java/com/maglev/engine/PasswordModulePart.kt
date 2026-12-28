package com.maglev.engine

import android.content.Context
import com.maglev.engine.browser.passwords.DownloadSignIn
import com.maglev.engine.browser.passwords.InCharge
import com.maglev.engine.browser.passwords.PasswordCharge
import com.maglev.engine.browser.passwords.PasswordDesk
import com.maglev.engine.browser.passwords.PasswordException
import com.maglev.engine.browser.passwords.Passwords
import com.maglev.engine.browser.passwords.PwCode
import com.maglev.engine.browser.passwords.Secret
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import kotlinx.coroutines.launch

/**
 * Saved passwords for JavaScript (handbook/engine-boundary.md, "Saved passwords"). Every call resolves and never rejects.
 * Not the module's own helper: that one passes on an exception's message, and here such a message could hold an address, a
 * name or worse. What isn't a [PasswordException] becomes "try again".
 */
private fun reply(context: Context?, promise: Promise, block: suspend PasswordDesk.(Context) -> Map<String, Any?>?) {
    EngineHost.ioScope.launch { promise.resolve(passwordReply(context, block)) }
}

/** The same for a call of the browser view, which has its own promise. */
internal suspend fun passwordReply(context: Context?, block: suspend PasswordDesk.(Context) -> Map<String, Any?>?): Map<String, Any?> = try {
    if (context == null) throw PasswordException(PwCode.BUSY)
    val all = linkedMapOf<String, Any?>("ok" to true)
    Passwords.desk(context).block(context)?.let { all.putAll(it) }
    all
} catch (e: PasswordException) {
    e.toMap()
} catch (_: Throwable) {
    PasswordException(PwCode.BUSY).toMap()
}

private suspend fun PasswordDesk.wholeStatus(context: Context): Map<String, Any?> =
    PasswordCharge.now(context, Passwords.activity()).fields(context) + status(Passwords.pagesWork())

/** Both destructive clear and foreground verification require an exact JavaScript revision. */
private fun checkedRevision(revision: Double): Long {
    if (!revision.isFinite() || revision < 0 || revision > 9_007_199_254_740_991.0 || revision % 1.0 != 0.0) throw PasswordException(PwCode.BUSY)
    return revision.toLong()
}

/** Who is in charge, and the list. */
internal fun ModuleDefinitionBuilder.passwordListFunctions(context: () -> Context?) {
    AsyncFunction("passwordsStatus") { promise: Promise -> reply(context(), promise) { wholeStatus(it) } }
    AsyncFunction("passwordsSetCharge") { who: String, promise: Promise ->
        reply(context(), promise) { c ->
            // Anything else is a mistake in the app, and the choice stays as it is.
            InCharge.of(who)?.let { choice -> setCharge { PasswordCharge.choose(c, choice) } }
            wholeStatus(c).also { Passwords.emitter?.invoke("onPasswordsChanged", mapOf("revision" to it["revision"])) }
        }
    }
    AsyncFunction("passwordsSetAsking") { on: Boolean, promise: Promise -> reply(context(), promise) { setAsking(on); null } }
    AsyncFunction("passwordsLineShown") { promise: Promise -> reply(context(), promise) { lineShown(); null } }
    AsyncFunction("passwordsList") { promise: Promise -> reply(context(), promise) { list() } }
    AsyncFunction("passwordAdd") { address: String, username: String, password: String, promise: Promise ->
        reply(context(), promise) { add(address, username, Secret(password)) }
    }
    AsyncFunction("passwordShow") { id: String, promise: Promise -> reply(context(), promise) { show(id) } }
    AsyncFunction("passwordCopy") { id: String, promise: Promise ->
        reply(context(), promise) { c -> copy(id) { Passwords.copy(c, it) }; null }
    }
    AsyncFunction("passwordEditBegin") { id: String, promise: Promise -> reply(context(), promise) { editBegin(id) } }
    AsyncFunction("passwordEditSave") { ticket: String, username: String, password: String?, promise: Promise ->
        reply(context(), promise) { editSave(ticket, username, password?.let { Secret(it) }); null }
    }
    AsyncFunction("passwordEditDrop") { ticket: String, promise: Promise -> reply(context(), promise) { editDrop(ticket); null } }
    AsyncFunction("passwordRestorePrevious") { id: String, promise: Promise -> reply(context(), promise) { restorePrevious(id); null } }
    AsyncFunction("passwordDelete") { id: String, promise: Promise -> reply(context(), promise) { delete(id); null } }
    AsyncFunction("passwordsNeverRemove") { origin: String, promise: Promise -> reply(context(), promise) { neverRemove(origin); null } }
    AsyncFunction("passwordsClear") { revision: Double, promise: Promise -> reply(context(), promise) {
        clear(checkedRevision(revision))
    } }
    AsyncFunction("passwordsClearUnreadable") { promise: Promise -> reply(context(), promise) { clearUnreadable(); null } }
    AsyncFunction("passwordsFinishClearReview") { revision: Double, promise: Promise -> reply(context(), promise) {
        finishClearReview(checkedRevision(revision))
        null
    } }
}

private val PasswordDesk.downloads get() = DownloadSignIn(this, EngineHost.downloadSite)

/** Asking to save, filling in, sign-in boxes, downloads and files. */
internal fun ModuleDefinitionBuilder.passwordUseFunctions(context: () -> Context?) {
    AsyncFunction("passwordOffer") { promise: Promise -> reply(context(), promise) { mapOf("offer" to offer()) } }
    AsyncFunction("passwordOfferSeen") { offerId: String, promise: Promise -> reply(context(), promise) { offerSeen(offerId); null } }
    AsyncFunction("passwordOfferShow") { offerId: String, promise: Promise -> reply(context(), promise) { offerShow(offerId) } }
    AsyncFunction("passwordOfferAnswer") { offerId: String, answer: String, username: String?, entryId: String?, promise: Promise ->
        reply(context(), promise) { offerAnswer(offerId, answer, username, entryId) }
    }
    AsyncFunction("passwordFill") { fillId: String, entryId: String, otherAddress: Boolean, promise: Promise ->
        reply(context(), promise) { fill(fillId, entryId, otherAddress); null }
    }
    AsyncFunction("passwordsForSite") { origin: String, promise: Promise ->
        reply(context(), promise) { c ->
            val now = wholeStatus(c)
            // While the phone's app is in charge, what Maglev saved stays unread.
            val ours = now["inCharge"] == InCharge.MAGLEV.id
            // A box needs no script in the page, so an old WebView is no reason here.
            val works = now["whyNot"].let { it == null || it == PwCode.OLD_WEBVIEW.wire }
            mapOf(
                "names" to if (ours) namesFor(origin) else emptyList(),
                "canSave" to (ours && works && origin.startsWith("https://", ignoreCase = true)),
                "inCharge" to now["inCharge"],
            )
        }
    }
    AsyncFunction("passwordsForDownload") { id: String, promise: Promise -> reply(context(), promise) { downloads.names(id) } }
    AsyncFunction("passwordsForLink") { url: String, options: Map<String, Any?>, promise: Promise ->
        reply(context(), promise) { downloads.namesForLink(url, options) }
    }
    AsyncFunction("passwordSignInDownload") { id: String, entryId: String, promise: Promise ->
        reply(context(), promise) { downloads.signIn(id, entryId) }
    }
    AsyncFunction("passwordsImportOpen") { uri: String, promise: Promise -> reply(context(), promise) { importOpen(uri) } }
    AsyncFunction("passwordsImportApply") { importId: String, differs: String, promise: Promise ->
        reply(context(), promise) { importApply(importId, differs == "replace") }
    }
    AsyncFunction("passwordsImportDeleteFile") { importId: String, promise: Promise -> reply(context(), promise) { importDeleteFile(importId) } }
    AsyncFunction("passwordsImportDrop") { importId: String, promise: Promise -> reply(context(), promise) { importDrop(importId); null } }
    AsyncFunction("passwordsImportUndo") { promise: Promise -> reply(context(), promise) { importUndo() } }
    AsyncFunction("passwordsExport") { folderUri: String, promise: Promise -> reply(context(), promise) { export(folderUri) } }
    AsyncFunction("passwordsMoveOld") { raw: String, promise: Promise -> reply(context(), promise) { moveOld(raw) } }
}
