package com.maglev.engine.videosites.signin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which cookies "Clear this site's data" removes, and in which form. */
class SignInCookiesTest {
    private fun names(lines: List<String>, host: String, vararg hosts: String) =
        SignInCookies.cookiesOf(lines, host, hosts.toSet()).map { it.name }

    @Test fun aCookieIsExpiredInTheFormItWasSet() {
        fun expiry(line: String) = SignInCookies.expiry(SignInCookies.parseCookieInfo(line, "192.168.1.1")!!)
        val gone = "=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path="
        assertEquals("sid${gone}/admin; HttpOnly", expiry("sid=1; domain=192.168.1.1; path=/admin; httponly"))
        assertEquals("sid${gone}/; Domain=.site.test; Secure", expiry("sid=1; domain=.site.test; path=/; secure"))
        assertEquals("cf${gone}/; Domain=.site.test; Secure; Partitioned", expiry("cf=1; domain=.site.test; path=/; secure; partitioned; samesite=none"))
    }

    @Test fun aNameThatStandsForHttpOnlyIsExpiredWithIt() {
        fun expiry(line: String) = SignInCookies.expiry(SignInCookies.parseCookieInfo(line, "site.test")!!)
        val gone = "=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path="
        assertEquals("__Http-sid${gone}/app; Domain=.site.test; Secure; HttpOnly", expiry("__Http-sid=1; domain=.site.test; path=/app; secure; httponly"))
        assertEquals("__Host-Http-sid${gone}/; Secure; HttpOnly", expiry("__Host-Http-sid=1; domain=site.test; path=/; secure; httponly"))
    }

    @Test fun onlyCookiesOfTheHostsAskedForGo() {
        val lines = listOf(
            "own=1; domain=app.site.test; path=/admin",
            "wide=1; domain=.app.site.test; path=/",
            "parent=1; domain=.site.test; path=/",
            "noequals",
            "=nameless; domain=app.site.test; path=/",
        )
        assertEquals(listOf("own", "wide"), names(lines, "app.site.test", "app.site.test"))
        assertEquals(listOf("own", "wide", "parent"), names(lines, "app.site.test", "app.site.test", "site.test"))
        assertTrue(names(lines, "app.site.test", "te.test").isEmpty())
    }

    @Test fun anAddressWithoutANameHasCookiesToo() {
        assertEquals(listOf("sid"), names(listOf("sid=1; domain=[fd00::12]; path=/admin"), "[fd00::12]", "[fd00::12]"))
        assertEquals(listOf("sid"), names(listOf("sid=1; path=/admin"), "192.168.1.1", "192.168.1.1"))
    }

    @Test fun everyPathAPageCanSeeIsTried() {
        assertEquals(setOf("/"), SignInCookies.cookiePaths(""))
        assertEquals(setOf("/"), SignInCookies.cookiePaths("/"))
        assertEquals(setOf("/", "/admin", "/admin/", "/admin/login", "/admin/login/"), SignInCookies.cookiePaths("/admin/login"))
        assertEquals(setOf("/", "/a%20b", "/a%20b/"), SignInCookies.cookiePaths("/a%20b/"))
    }

    @Test fun anEndlessPathIsTriedOnlySoFarDown() {
        fun path(levels: Int) = (1..levels).joinToString("") { "/s$it" }
        val most = SignInCookies.MAX_PATH_LEVELS
        val whole = SignInCookies.cookiePaths(path(most))
        assertEquals(1 + 2 * most, whole.size)
        assertTrue("${path(most)}/" in whole)
        assertEquals(whole, SignInCookies.cookiePaths(path(1000)))
    }
}
