package com.maglev.engine.links

import java.security.InvalidKeyException
import java.security.KeyStoreException
import java.security.ProviderException
import java.security.UnrecoverableKeyException
import org.junit.Assert.*
import org.junit.Test

class KeptLinkStoreTest {
    @Test fun aLinkIsSealedWithTheFirstKeyThatCanBeRead() {
        val asked = mutableListOf<Int>()
        val found = KeptLinkStore.firstUsable { n ->
            asked += n
            when (n) {
                1 -> throw KeyStoreException("missing, with a link still sealed under it")
                2 -> throw UnrecoverableKeyException("there, but unreadable")
                else -> "key $n"
            }
        }
        assertEquals(3 to "key 3", found)
        assertEquals(listOf(1, 2, 3), asked)
        assertEquals(1 to "key 1", KeptLinkStore.firstUsable { "key $it" })
    }

    /** A key the Keystore hands out but refuses to use would otherwise be picked for every save. */
    @Test fun aKeyThatCannotSealIsPassedOver() {
        val found = KeptLinkStore.firstUsable { n -> if (n == 1) throw InvalidKeyException("invalidated") else "key $n" }
        assertEquals(2 to "key 2", found)
    }

    @Test fun aKeystoreThatFailsForEveryKeyEndsTheSearch() {
        assertThrows(KeyStoreException::class.java) { KeptLinkStore.firstUsable<String> { throw KeyStoreException("none") } }
        var asked = 0
        // A new key that can't be made: the Keystore itself is failing, so no other key is tried.
        assertThrows(ProviderException::class.java) { KeptLinkStore.firstUsable<String> { asked++; throw ProviderException("busy") } }
        assertEquals(1, asked)
    }

    @Test fun aStoredLinkSaysWhichKeySealedIt() {
        assertEquals("abc=", KeptLinkStore.marked(1, "abc="))
        assertEquals("2:abc=", KeptLinkStore.marked(2, "abc="))
        for (n in listOf(1, 2, 3, 16)) assertEquals(n, KeptLinkStore.keyOf(KeptLinkStore.marked(n, "abc=")))
        assertEquals(1, KeptLinkStore.keyOf(""))
    }
}
