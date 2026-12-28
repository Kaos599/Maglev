package com.maglev.engine.browser.passwords

import android.os.Build
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.UserNotAuthenticatedException
import java.security.UnrecoverableKeyException

/** The two questions that tell what became of a key. Apart from Android, so that a test can answer them as each version does. */
internal interface KeyQuestions {
    /** Reads the key and gets it ready for use. False: there is no such key. Throws what Android throws. */
    fun open(alias: String): Boolean

    /** The names of all keys, in one answer. */
    fun names(): Set<String>
}

/**
 * What Android's answers about a password key mean. [listKey] is a key without an unlock that is always there.
 *
 * With the screen lock off Android 12 and later delete the key. Android 8 to 11 keep it, sealed with a secret that went
 * with the lock, and once a new lock is on it can't be read any more. What they say then differs, and on some it is what a
 * failure that passes gives too. The table with the sources: specs/password-store/README.md.
 */
internal class KeyAnswers(
    private val api: Int,
    private val listKey: String,
    private val hasScreenLock: () -> Boolean,
    private val ask: KeyQuestions,
) {
    fun state(id: String): KeyState {
        val lock = hasScreenLock()
        val state = answer(id, lock)
        // Nothing opens without a lock. For good is only what the Keystore says itself: an app hears "no lock" also when
        // the service that knows doesn't answer.
        return if (lock || state == KeyState.LOST) state else KeyState.SEEMS_LOST
    }

    /**
     * A key from before Android 12, on a phone that was updated to it or later. Android asks for the unlock there before it
     * tries to unseal the key. So a dead one says "not unlocked" like a working one, and says it after every unlock.
     */
    fun mayBeDead(id: String): Boolean = api >= Build.VERSION_CODES.S && madeOn(id) < Build.VERSION_CODES.S

    /**
     * Whether the list key itself is gone for good. "No such key" doesn't prove it: every Android says that for a failure that
     * passes too. A failed list of names is empty, or ends early in the order of the names. So [make] adds a key whose name
     * comes right after the list key's: a list with that one and without the list key is whole.
     */
    fun listKeyGone(make: (String) -> Unit): Boolean = try {
        val check = listKey + CHECK
        make(check)
        val names = ask.names()
        check in names && listKey !in names
    } catch (_: Exception) {
        false
    }

    private fun answer(id: String, lock: Boolean): KeyState = try {
        if (ask.open(id)) KeyState.ALIVE else missing(id)
    } catch (e: Exception) {
        failed(id, e, lock)
    }

    /** The list key is always there, so a list without it is a failure and says nothing. */
    private fun missing(id: String): KeyState {
        val names = ask.names()
        return when {
            listKey !in names -> KeyState.UNKNOWN
            id !in names -> KeyState.LOST
            // Up to Android 11 the certificate has the same name and stays when the key is deleted.
            api < Build.VERSION_CODES.S -> KeyState.SEEMS_LOST
            else -> KeyState.UNKNOWN
        }
    }

    private fun failed(id: String, e: Exception, lock: Boolean): KeyState {
        if (e.has<UserNotAuthenticatedException>()) return KeyState.ALIVE
        if (e.has<KeyPermanentlyInvalidatedException>()) return KeyState.LOST
        if (api >= Build.VERSION_CODES.S || e !is UnrecoverableKeyException) return KeyState.UNKNOWN
        // Android 10 and 11 say this, with no cause, of every key file that they can't unseal. One that they couldn't read to
        // its end is among them, and that key still works.
        val cause = e.cause ?: return if (e.message == "User changed or deleted their auth credentials") KeyState.SEEMS_LOST else KeyState.UNKNOWN
        return when {
            // The secret of the lock isn't there. Android 8.0 says "User authentication required", as of a Keystore that is only
            // locked, so there nothing is for good. A new lock gives the next answer each time.
            !lock && api > Build.VERSION_CODES.O && cause.message == "Keystore not initialized" -> KeyState.LOST
            // Android 8.0 and 9. A file that couldn't be read to its end gives it too.
            cause.message == "Key blob corrupted" -> KeyState.SEEMS_LOST
            api == Build.VERSION_CODES.O_MR1 && cantUnseal(e) && opens(listKey) && stillCantUnseal(id) -> KeyState.SEEMS_LOST
            else -> KeyState.UNKNOWN
        }
    }

    /**
     * Android 8.1 alone calls a key that can't be unsealed a "System error", the same as a Keystore that is down. The step
     * tells them apart in part: a dead key fails in the first one. So does everything while the Keystore is down, and then
     * the list key doesn't open either.
     */
    private fun cantUnseal(e: Exception) =
        e is UnrecoverableKeyException && e.message == "Failed to obtain information about private key" && e.cause?.message == "System error"

    private fun opens(alias: String) = try { ask.open(alias) } catch (_: Exception) { false }

    private fun stillCantUnseal(id: String) = try {
        ask.open(id)
        false
    } catch (e: Exception) {
        cantUnseal(e)
    }

    companion object {
        private const val MADE_ON = "_on"
        const val CHECK = "_check"

        /** The name says which Android made the key: nothing else does later. */
        fun name(alias: String, api: Int) = alias + MADE_ON + api

        /** 0 for a key that doesn't say, so it counts as an old one. */
        private fun madeOn(id: String): Int = id.substringAfterLast(MADE_ON, "").toIntOrNull() ?: 0
    }
}

internal inline fun <reified T : Throwable> Throwable.has(): Boolean = generateSequence(this) { it.cause }.take(8).any { it is T }
