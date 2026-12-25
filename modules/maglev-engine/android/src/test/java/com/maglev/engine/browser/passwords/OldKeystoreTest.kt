package com.maglev.engine.browser.passwords

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.InvalidKeyException
import java.security.KeyStoreException
import java.security.UnrecoverableKeyException

/** What getKey throws on Android 8 to 11, as their sources have it. */
class OldKeystoreTest {
    private fun failed(why: String) = UnrecoverableKeyException("Failed to obtain information about key").apply { initCause(KeyStoreException(why)) }

    @Test fun aKeyOfAnOldScreenLockIsLost() {
        assertTrue("Android 8 and 9", OldKeystore.lost(failed("Key blob corrupted")))
        assertTrue("Android 10 and 11", OldKeystore.lost(UnrecoverableKeyException("User changed or deleted their auth credentials")))
    }

    /** What a lost key sealed is called erased, and the next save makes a new key, so anything that may pass must not count. */
    @Test fun aKeystoreThatFailsForAMomentLosesNothing() {
        for (why in listOf("System error", "User authentication required", "Keystore not initialized", "Permission denied", "-1000")) {
            assertFalse(why, OldKeystore.lost(failed(why)))
        }
        assertFalse("a failure with no cause that is about something else", OldKeystore.lost(UnrecoverableKeyException("Key algorithm unknown")))
        assertFalse(OldKeystore.lost(UnrecoverableKeyException()))
        assertFalse(OldKeystore.lost(KeyStoreException("no key")))
        assertFalse(OldKeystore.lost(InvalidKeyException("Failed to obtained key characteristics", KeyStoreException("Key blob corrupted"))))
    }
}
