package com.maglev.engine.browser.passwords

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PasswordSiteTest {
    @Test fun onlyHttpsHasAPasswordAddress() {
        assertEquals("https://shop.example", PasswordSite.of("https://Shop.Example:443/login?a=1#x"))
        assertEquals("https://shop.example:8443", PasswordSite.of("https://shop.example:8443/"))
        for (url in listOf(null, "", "http://shop.example", "about:blank", "data:text/html,x", "https://a@shop.example/", "file:///x")) {
            assertNull(url, PasswordSite.of(url))
        }
    }

    @Test fun sameSiteIsTheSameHostAndPortWithOrWithoutWww() {
        assertTrue(PasswordSite.same("https://www.shop.example/a", "https://shop.example"))
        assertFalse(PasswordSite.same("https://shop.example", "http://shop.example"))
        assertFalse(PasswordSite.same("https://shop.example", "https://shop.example:8443"))
        assertFalse(PasswordSite.same("https://a.shared.example", "https://b.shared.example"))
        assertFalse(PasswordSite.same("https://www.com", "https://com"))
        assertFalse(PasswordSite.same(null, null))
    }

    @Test fun aTypedAddressIsHttpsOrRefusedWithTheReason() {
        assertEquals("https://shop.example", PasswordSite.typed(" shop.example/login "))
        assertEquals(PwCode.NOT_SECURE, codeOf { PasswordSite.typed("http://shop.example") })
        for (text in listOf("", "shop", "ftp://shop.example", "two words")) assertEquals(text, PwCode.BAD_ADDRESS, codeOf { PasswordSite.typed(text) })
    }

    @Test fun theOneLeftBehindIsSaidInTheText() {
        try {
            failExport(leftBehind = true)
        } catch (e: PasswordException) {
            val map = e.toMap()
            assertEquals("PW_EXPORT_FAILED", map["code"])
            assertTrue((map["message"] as String).contains("still in that folder"))
            assertEquals(mapOf("leftBehind" to true), map["details"])
        }
    }
}
