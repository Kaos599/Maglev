package com.maglev.engine.browser.passwords

import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.UserNotAuthenticatedException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.InvalidKeyException
import java.security.KeyStoreException
import java.security.UnrecoverableKeyException

private const val LIST = "list"
private const val KEY = "key"
private const val AUTH_CHANGED = "User changed or deleted their auth credentials"

/** What Android's Keystore answers when a password key is read, and what Maglev makes of it (specs/password-store/README.md). */
class OldKeystoreTest {
    /** A phone with the list key and one password key, which answers as the sources of that Android have it. */
    private class Phone(val api: Int) : KeyQuestions {
        var lock = true
        private var gone = false
        /** What the next questions get instead of an answer. */
        val failures = ArrayDeque<Exception>()
        var names: Set<String>? = null

        fun removeLock() {
            lock = false
            gone = true
        }

        fun state() = KeyAnswers(api, LIST, { lock }, this).state(KEY)

        override fun open(alias: String): Boolean {
            failures.removeFirstOrNull()?.let { throw it }
            if (alias == LIST) return true
            if (!gone) throw UserNotAuthenticatedException()
            throw when (api) {
                24, 25 -> KeyPermanentlyInvalidatedException()
                26 -> first(if (lock) "Key blob corrupted" else "User authentication required")
                27 -> if (lock) first("System error") else second("Keystore not initialized")
                28 -> if (lock) first("Key blob corrupted") else second("Keystore not initialized")
                29, 30 -> if (lock) UnrecoverableKeyException(AUTH_CHANGED) else first("Keystore not initialized")
                else -> return false
            }
        }

        override fun names(): Set<String> = names ?: if (gone && api >= 31) setOf(LIST) else setOf(LIST, KEY)

        /** Android reads the key in two steps, and up to 8.1 the first one names the private key. */
        fun first(why: String) = failed(if (api < 28) "Failed to obtain information about private key" else "Failed to obtain information about key", why)
        fun second(why: String) = failed("Failed to obtain X.509 form of public key", why)
        private fun failed(what: String, why: String) = UnrecoverableKeyException(what).apply { initCause(KeyStoreException(why)) }
    }

    private val everyAndroid = 24..36
    private val passing = listOf("System error", "User authentication required", "Keystore not initialized", "Permission denied", "-1000")

    @Test fun aKeyIsErasedWithTheLockAndANewLockNeverBringsItBack() {
        for (api in everyAndroid) {
            val phone = Phone(api)
            assertEquals("API $api", KeyState.ALIVE, phone.state())
            phone.removeLock()
            // The words of 8.0 are also those for a Keystore that is only locked.
            val plain = if (api == 26) KeyState.SEEMS_LOST else KeyState.LOST
            assertEquals("API $api without a lock", plain, phone.state())
            phone.lock = true
            assertTrue("API $api with a new lock: ${phone.state()}", phone.state().erased)
        }
    }

    /**
     * What is called LOST is written down for good, so an answer that a failure gives too must not be. On Android 10 and 11
     * that is also a key file that was read only in part.
     */
    @Test fun onlyAPlainAnswerIsForGood() {
        for (api in everyAndroid) {
            val phone = Phone(api)
            phone.removeLock()
            phone.lock = true
            assertEquals("API $api", if (api in 26..30) KeyState.SEEMS_LOST else KeyState.LOST, phone.state())
        }
    }

    @Test fun aWorkingKeyThatWasReadOnlyInPartIsNotGoneForGood() {
        for (api in 29..30) {
            val phone = Phone(api)
            phone.failures += UnrecoverableKeyException(AUTH_CHANGED)
            assertEquals("API $api", KeyState.SEEMS_LOST, phone.state())
            assertEquals("API $api, the next look", KeyState.ALIVE, phone.state())
        }
    }

    @Test fun aKeystoreThatFailsForAMomentLosesNothing() {
        for (api in everyAndroid) for (why in passing) {
            // Everything fails, the list key too.
            val down = Phone(api)
            repeat(9) { down.failures += down.first(why) }
            assertEquals("API $api, $why", KeyState.UNKNOWN, down.state())
            // One question fails and the next one works.
            val once = Phone(api)
            once.failures += once.first(why)
            assertEquals("API $api, $why once", KeyState.UNKNOWN, once.state())
            assertEquals(KeyState.ALIVE, once.state())
            // The first step worked, so the key can be read, and a dead one can't.
            val later = Phone(api)
            repeat(9) { later.failures += later.second(why) }
            assertEquals("API $api, $why in the second step", KeyState.UNKNOWN, later.state())
        }
    }

    @Test fun aFailureAboutSomethingElseSaysNothing() {
        for (api in everyAndroid) for (e in listOf(
            UnrecoverableKeyException("Key algorithm unknown"), UnrecoverableKeyException(), KeyStoreException("no key"),
            InvalidKeyException("Failed to obtained key characteristics", KeyStoreException("Key blob corrupted")),
        )) {
            val phone = Phone(api)
            phone.failures += e
            assertEquals("API $api, $e", KeyState.UNKNOWN, phone.state())
        }
    }

    /** Nothing opens without a lock. But Android tells apps "no lock" too when its own service gives no answer. */
    @Test fun withNoLockAndNoPlainAnswerNothingIsForGood() {
        for (api in everyAndroid) {
            val phone = Phone(api)
            phone.lock = false
            assertEquals("API $api, a key that still works", KeyState.SEEMS_LOST, phone.state())
            phone.failures += phone.first("System error")
            assertEquals("API $api, a failure", KeyState.SEEMS_LOST, phone.state())
        }
    }

    @Test fun aKeyFromBeforeAndroid12ProvesNothingAfterTheUpdate() {
        val alias = "maglev_passwords_key_0123456789abcdef"
        for (api in everyAndroid) {
            val answers = KeyAnswers(api, LIST, { true }, Phone(api))
            for (madeOn in everyAndroid.filter { it <= api }) {
                assertEquals("made on $madeOn, now $api", api >= 31 && madeOn < 31, answers.mayBeDead(KeyAnswers.name(alias, madeOn)))
            }
            assertEquals("a name that doesn't say, now $api", api >= 31, answers.mayBeDead(alias))
        }
    }

    @Test fun aMissingKeyIsGoneOnlyWhenTheListOfAllKeysSaysSo() {
        val phone = Phone(34)
        phone.removeLock()
        phone.lock = true
        phone.names = emptySet()
        assertEquals("a failure gives an empty list", KeyState.UNKNOWN, phone.state())
        phone.names = setOf(LIST, KEY)
        assertEquals("the list still has it", KeyState.UNKNOWN, phone.state())
        phone.names = setOf(LIST)
        assertEquals(KeyState.LOST, phone.state())
    }

    /** What is called gone here lets the person delete every saved password, so a failure that passes must never look like it. */
    @Test fun theListKeyIsGoneOnlyWhenAWholeListOfAllKeysLacksIt() {
        val phone = Phone(34)
        val check = LIST + KeyAnswers.CHECK
        val made = ArrayList<String>()
        fun gone(vararg names: String): Boolean {
            phone.names = names.toSet()
            return KeyAnswers(34, LIST, { true }, phone).listKeyGone { made += it }
        }
        assertTrue(gone(KEY, check))
        assertFalse("a failure gives an empty list", gone())
        assertFalse("or one that ends early", gone(KEY))
        assertFalse("the list still has it", gone(KEY, LIST, check))
        assertEquals(setOf(check), made.toSet())
        phone.names = setOf(check)
        val down = KeyAnswers(34, LIST, { true }, phone).listKeyGone { throw KeyStoreException("down") }
        assertFalse("no key can be made now", down)
    }
}
