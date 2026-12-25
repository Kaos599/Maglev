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
 * Android 11 and older keep a password key after the screen lock was turned off, sealed with a secret that went with that
 * lock. With the next lock on, getKey fails on it for good and doesn't say so plainly: Android 8 and 9 call the key
 * corrupted, and 10 and 11 give a failure with no cause and this text, while each that may pass has a cause. Sources: specs/password-store/README.md.
 */
internal object OldKeystore {
    fun lost(e: Throwable): Boolean {
        if (e !is UnrecoverableKeyException) return false
        val cause = e.cause ?: return e.message == "User changed or deleted their auth credentials"
        return cause.message == "Key blob corrupted"
    }
}

/** What Android's answers about a password key mean. [listKey] is a key without an unlock that is always there. */
internal class KeyAnswers(
    private val api: Int,
    private val listKey: String,
    private val hasScreenLock: () -> Boolean,
    private val ask: KeyQuestions,
) {
    fun state(id: String): KeyState {
        if (!hasScreenLock()) return KeyState.LOST
        return try {
            when {
                ask.open(id) -> KeyState.ALIVE
                // Android 12 and later also say "no such key" when the Keystore fails for a moment. When it does know the
                // list key, the answer is a real one.
                listKey in ask.names() -> KeyState.LOST
                else -> KeyState.UNKNOWN
            }
        } catch (e: Exception) {
            when {
                e.has<UserNotAuthenticatedException>() -> KeyState.ALIVE
                e.has<KeyPermanentlyInvalidatedException>() -> KeyState.LOST
                api < Build.VERSION_CODES.S && OldKeystore.lost(e) -> KeyState.LOST
                else -> KeyState.UNKNOWN
            }
        }
    }
}

internal inline fun <reified T : Throwable> Throwable.has(): Boolean = generateSequence(this) { it.cause }.take(8).any { it is T }
