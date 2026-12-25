package com.maglev.engine.browser.passwords

/**
 * Maglev's own fingerprint or screen-lock prompt. Returns after a yes and throws [PasswordException] otherwise.
 *
 * Android would also let a key work for a phone that was unlocked a moment ago, so "the key works" is never taken as proof
 * that the person is there: whoever picked up the phone could read everything.
 */
internal fun interface Unlock {
    suspend fun ask()
}

/**
 * One unlock is good for filling for five minutes or until Maglev closes (model: specs/password-store, PasswordKeys). Showing,
 * copying, changing, deleting and exporting never look at it. [clock] has to go on while the phone sleeps.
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
