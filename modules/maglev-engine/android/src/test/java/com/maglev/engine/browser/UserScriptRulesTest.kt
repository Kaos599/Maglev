package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UserScriptRulesTest {
    @Test fun normalizesHostsAndRejectsWildcardsOrNonWeb() {
        assertEquals("example.com", UserScriptRules.normalizeSite("https://www.Example.com/path?x=1"))
        assertEquals("old.reddit.com", UserScriptRules.normalizeSite("https://old.reddit.com/r/android"))
        assertEquals("example.com", UserScriptRules.normalizeSite("*.example.com"))
        assertEquals("localhost", UserScriptRules.normalizeSite("http://localhost:3000/app"))
        assertEquals("::1", UserScriptRules.normalizeSite("http://[::1]:8080/"))
        assertEquals("", UserScriptRules.normalizeSite("*"))
        assertEquals("", UserScriptRules.normalizeSite("*.*"))
        assertEquals("", UserScriptRules.normalizeSite("com"))
        assertEquals("", UserScriptRules.normalizeSite("javascript:alert(1)"))
        assertEquals("", UserScriptRules.normalizeSite("file:///sdcard/a.html"))
    }

    @Test fun matchesOnlyHttpAndHttpsOnLabelBoundaries() {
        val sites = listOf("example.com", "old.reddit.com")
        assertTrue(UserScriptRules.matches("https://example.com/", sites))
        assertTrue(UserScriptRules.matches("https://www.example.com/a", sites))
        assertTrue(UserScriptRules.matches("https://docs.example.com/a", sites))
        assertTrue(UserScriptRules.matches("http://old.reddit.com/r/all", sites))

        assertFalse(UserScriptRules.matches("https://notexample.com/", sites))
        assertFalse(UserScriptRules.matches("https://example.com.evil.test/", sites))
        assertFalse(UserScriptRules.matches("https://www.reddit.com/", sites))
        assertFalse(UserScriptRules.matches("about:blank", sites))
        assertFalse(UserScriptRules.matches("file:///sdcard/index.html", sites))
        assertFalse(UserScriptRules.matches("data:text/html,hi", sites))
    }

    @Test fun parsePropDropsInvalidEntriesAndWrapIsolatesTrailingComment() {
        val parsed = UserScriptRules.parseProp(
            listOf(
                mapOf("id" to "s1", "sites" to listOf("Example.com", "*"), "code" to "window.x = 1; // end"),
                mapOf("id" to "s2", "sites" to listOf("*"), "code" to "alert(1)"),
                mapOf("id" to "s3", "sites" to listOf("a.test"), "code" to "   "),
            ),
        )
        assertEquals(1, parsed.size)
        assertEquals("s1", parsed[0].id)
        assertEquals(listOf("example.com"), parsed[0].sites)
        assertEquals("(function(){\nwindow.x = 1; // end\n})();", UserScriptRules.wrap(parsed[0].code))
    }
}
