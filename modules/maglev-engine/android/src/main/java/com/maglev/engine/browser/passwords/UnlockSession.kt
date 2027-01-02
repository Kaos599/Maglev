package com.maglev.engine.browser.passwords

import androidx.annotation.StringRes
import com.maglev.engine.R
import com.maglev.engine.text

/**
 * Maglev's own fingerprint or screen-lock prompt. Returns after a yes and throws [PasswordException] otherwise.
 *
 * Android would also let a key work for a phone that was unlocked a moment ago, so "the key works" is never taken as proof
 * that the person is there: whoever picked up the phone could read everything.
 */
internal fun interface Unlock {
    suspend fun ask(why: UnlockFor)
}

/** What the prompt says, so that nobody unlocks for one thing and gets another. The list is in handbook/engine-boundary.md. */
internal enum class UnlockFor(@param:StringRes private val reason: Int) {
    SHOW(R.string.maglev_password_unlock_show),
    SHOW_TYPED(R.string.maglev_password_unlock_show_typed),
    COPY(R.string.maglev_password_unlock_copy),
    EDIT(R.string.maglev_password_unlock_edit),
    RESTORE(R.string.maglev_password_unlock_restore),
    DELETE(R.string.maglev_password_unlock_delete),
    DELETE_ALL(R.string.maglev_password_unlock_delete_all),
    CHANGE(R.string.maglev_password_unlock_change),
    FILL(R.string.maglev_password_unlock_fill),
    FILL_ELSEWHERE(R.string.maglev_password_unlock_fill_elsewhere),
    SIGN_IN(R.string.maglev_password_unlock_sign_in),
    SIGN_IN_DOWNLOAD(R.string.maglev_password_unlock_sign_in_download),
    REPLACE(R.string.maglev_password_unlock_replace),
    UNDO_IMPORT(R.string.maglev_password_unlock_undo_import),
    EXPORT(R.string.maglev_password_unlock_export),
    ;

    val text: String get() = text(reason)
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
