package com.maglev.engine.browser.passwords

/**
 * Maglev's own fingerprint or screen-lock prompt. Returns after a yes and throws [PasswordException] otherwise,
 * [UnlockClosed] when the person closed it.
 *
 * Android would also let a key work for a phone that was unlocked a moment ago, so "the key works" is never taken as proof
 * that the person is there: whoever picked up the phone could read everything.
 */
internal fun interface Unlock {
    suspend fun ask(why: UnlockFor)
}

/** What the prompt says, so that nobody unlocks for one thing and gets another. The list is in handbook/engine-boundary.md. */
internal enum class UnlockFor(does: String) {
    SHOW("show this password"),
    SHOW_TYPED("show the password you typed"),
    COPY("copy this password"),
    EDIT("edit this password"),
    RESTORE("bring back the previous password"),
    DELETE("delete this password"),
    DELETE_ALL("delete all your passwords"),
    CHANGE("change a saved password"),
    FILL("fill in a saved password"),
    FILL_ELSEWHERE("fill in this password on another address"),
    SIGN_IN("sign in with a saved password"),
    SIGN_IN_DOWNLOAD("sign in to go on with this download"),
    REPLACE("replace saved passwords with the file's"),
    UNDO_IMPORT("undo the last import"),
    EXPORT("export your passwords"),
    ;

    val text = "Maglev needs this to $does."
}

/**
 * One unlock is good for filling for five minutes or until Maglev closes (model: specs/password-store, PasswordKeys). Showing,
 * copying, changing, deleting, exporting and filling in on another address never look at it. [clock] has to go on while the phone sleeps.
 */
internal class UnlockSession(private val clock: () -> Long) {
    private var until: Long? = null

    @Synchronized fun open(): Boolean = until?.let { clock() < it } == true

    @Synchronized fun start() {
        until = clock() + LENGTH_MS
    }

    @Synchronized fun end() {
        until = null
    }

    companion object {
        const val LENGTH_MS = 5 * 60_000L
    }
}
