package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ConsoleTextTest {
    private fun cut(message: String) = ConsoleText.withoutQueries(message)

    @Test fun anAddressLosesItsQueryAndFragment() {
        assertEquals("Failed: https://a.example/x status 403", cut("Failed: https://a.example/x?token=1 status 403"))
        assertEquals("at https://a.example/x", cut("at https://a.example/x#token=1"))
        assertEquals("open wss://a.example/feed failed", cut("open wss://a.example/feed?key=1 failed"))
        assertEquals("HTTPS://A.example/x", cut("HTTPS://A.example/x?token=1"))
    }

    // Brackets and quotes may stand in an address. Reading it only up to one left the token in the message.
    @Test fun aBracketOrAQuoteInTheAddressDoesNotSaveTheQuery() {
        for (path in listOf("a(b)", "a'b", "a\"b", "a<b>", "(a", "a)")) {
            val line = cut("Failed: https://a.example/$path?token=secret")
            assertEquals("Failed: https://a.example/$path", line)
        }
    }

    @Test fun severalAddressesAreAllCut() {
        val line = cut("Refused to load 'https://a.example/x?token=secret' because of https://b.example/y?token=secret")
        assertFalse(line, line.contains("secret"))
        assertTrue(line, line.contains("https://a.example/x") && line.contains("https://b.example/y"))
        assertFalse(cut("https://a.example/x,https://b.example/y?token=secret").contains("secret"))
    }

    @Test fun aNameAndPasswordInTheAddressGoToo() {
        assertEquals("at https://a.example/x", cut("at https://me:secret@a.example/x"))
        // An @ in the path is no sign-in.
        assertEquals("at https://a.example/@me", cut("at https://a.example/@me"))
    }

    @Test fun aMessageWithNoAddressStays() {
        assertEquals("x is not a function (a ? b : c)", cut("x is not a function (a ? b : c)"))
    }

    @Test fun aPolicyMessageIsKnownByItsName() {
        assertTrue(ConsoleText.isPolicy("Refused to run: violates the following Content Security Policy directive"))
        assertFalse(ConsoleText.isPolicy("x is not a function"))
    }
}
