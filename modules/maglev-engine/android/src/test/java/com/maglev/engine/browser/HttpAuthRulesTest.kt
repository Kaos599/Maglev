package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HttpAuthRulesTest {
    private val books = "https://files.example/books"

    @Test fun originDropsTheDefaultPortAndKeepsAnyOther() {
        assertEquals("https://files.example", HttpAuthRules.originOf("HTTPS://Files.Example:443/books?a=1#top"))
        assertEquals("https://files.example:8443", HttpAuthRules.originOf("https://files.example:8443"))
        assertEquals("http://files.example", HttpAuthRules.originOf("http://files.example:80/"))
        assertEquals("http://files.example:443", HttpAuthRules.originOf("http://files.example:443/"))
        assertEquals("https://[::1]:8443", HttpAuthRules.originOf("https://[::1]:8443/"))
        assertEquals("https://[::1]", HttpAuthRules.originOf("https://[::1]/"))
    }

    @Test fun onlyPlainWebAddressesHaveAnOrigin() {
        for (url in listOf(null, "", "about:blank", "data:text/html,x", "blob:https://files.example/1", "file:///a",
            "https://", "https://:8443/", "https://reader@files.example/", "https://files.example:x@evil.example/")) {
            assertNull(url, HttpAuthRules.originOf(url))
        }
    }

    @Test fun aTabWithNothingInItOrTheSameSiteIsAnswered() {
        assertTrue(HttpAuthRules.canAnswer(null, books))
        assertTrue(HttpAuthRules.canAnswer("https://files.example:443/", books))
        assertTrue(HttpAuthRules.canAnswer("http://nas.example:8080/a", "http://nas.example:8080/b"))
    }

    @Test fun anotherOriginStillRunningIsNot() {
        for (page in listOf("http://files.example/", "https://files.example:8443/", "https://sub.files.example/",
            "https://other.example/", "about:blank", "")) {
            assertFalse(page, HttpAuthRules.canAnswer(page, books))
        }
        assertFalse(HttpAuthRules.canAnswer(null, "https://reader@files.example/"))
        assertFalse(HttpAuthRules.canAnswer(null, null))
    }

    @Test fun addressesCompareWithoutTheirFragment() {
        assertTrue(HttpAuthRules.sameAddress(books, "$books#part"))
        assertFalse(HttpAuthRules.sameAddress(books, "$books/"))
        assertFalse(HttpAuthRules.sameAddress(null, null))
    }
}
