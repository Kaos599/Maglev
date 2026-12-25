package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.passwords.file.FileProblem

/**
 * Everything that can go wrong with saved passwords, with the only text that may leave this package.
 * handbook/engine-boundary.md lists the same codes with what the screens do.
 */
internal enum class PwCode(val text: String) {
    NO_SCREEN_LOCK("Your phone has no screen lock, so Maglev can't keep passwords safe. Set one first."),
    KEY_LOST("This password was erased when the screen lock was turned off. Type it again."),
    UNLOCK_CANCELLED("The unlock was cancelled."),
    UNLOCK_FAILED("Couldn't check that it's you."),
    UNLOCK_LOCKED("Too many tries. Lock your phone, unlock it, and try again."),
    USE_PIN("Use your PIN, pattern or password this time."),
    BUSY("Your phone didn't open the passwords. Try again."),
    STORE_UNREADABLE("Maglev can't read your saved passwords."),
    WRITE_FAILED("Couldn't save. Your phone may be full. Nothing was changed."),
    GONE("This password isn't saved any more."),
    EXISTS("That name is already saved for this site."),
    BAD_ADDRESS("Type a website address, like example.com."),
    NOT_SECURE("This address isn't secure, so Maglev won't save or fill a password for it."),
    EMPTY("Type a password."),
    TOO_LONG("That's too long to save."),
    PICK_ACCOUNT("Choose which account this is for."),
    OTHER_ADDRESS("This password is saved for another address."),
    PAGE_CHANGED("The page changed, so nothing was filled in. Tap the box again."),
    OFFER_GONE("There is nothing left to save."),
    NOT_IN_CHARGE("Your phone's password app is in charge."),
    OLD_WEBVIEW("Update Android System WebView to save and fill in passwords here."),
    IMPORT_CHANGED("Your saved passwords changed. Check this again."),
    IMPORT_GONE("Pick the file again."),
    FILE_UNREADABLE("Maglev couldn't read that file."),
    FILE_EMPTY("There are no passwords in that file."),
    FILE_TOO_BIG("That file is too big."),
    FILE_LOCKED("That file is locked with a password. Export it again without one."),
    FILE_NOT_PASSWORDS("That file has no address, name and password columns."),
    UNDO_GONE("This import can't be undone any more."),
    EXPORT_FAILED("Couldn't write the file. Pick another folder."),
    ;

    val wire get() = "PW_$name"
}

/** Never carries a cause: another library's message could quote what it was working on. */
internal open class PasswordException(val code: PwCode, val details: Map<String, Any?>? = null, private val text: String = code.text) :
    Exception(code.wire) {
    fun toMap(): Map<String, Any?> = linkedMapOf<String, Any?>("ok" to false, "code" to code.wire, "message" to text)
        .also { if (details != null) it["details"] = details }
}

/** The person closed the unlock. When Android took it away, that is a plain [PwCode.UNLOCK_CANCELLED]. */
internal class UnlockClosed : PasswordException(PwCode.UNLOCK_CANCELLED)

internal fun fail(code: PwCode, details: Map<String, Any?>? = null): Nothing = throw PasswordException(code, details)

/** One code can say what exactly is wrong with a file, in one of [FileProblem]'s fixed lines. */
internal fun fail(problem: FileProblem): Nothing =
    throw PasswordException(PwCode.entries.first { it.wire == problem.code }, text = problem.message)

internal fun failExport(leftBehind: Boolean): Nothing = if (!leftBehind) fail(PwCode.EXPORT_FAILED) else throw PasswordException(
    PwCode.EXPORT_FAILED,
    mapOf("leftBehind" to true),
    "Couldn't finish the file, and part of it is still in that folder. Delete it: it can have passwords in it.",
)

/** The key needs the person's unlock first. Never leaves this package. */
internal class NeedsUnlock : Exception("unlock")
