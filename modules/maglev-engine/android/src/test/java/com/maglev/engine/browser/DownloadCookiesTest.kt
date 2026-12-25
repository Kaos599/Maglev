package com.maglev.engine.browser

import com.maglev.engine.browser.DownloadCookies.Entry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DownloadCookiesTest {
    private val page = "https://www.site.test/watch?v=1"
    private val media = "https://media.site.test/a/master.m3u8"

    @Test fun eachCookieKeepsTheScopeItWasSetFor() {
        val site = "sid=1; domain=.site.test; path=/; secure; httponly"
        val got = DownloadCookies.entries(
            listOf(
                media to listOf(site, "edge=2; domain=media.site.test; path=/a"),
                page to listOf(site, "theme=dark; domain=www.site.test; path=/", "lang=en; domain=www.site.test; path=/"),
            ),
            100,
        )
        assertEquals(
            listOf(
                Entry("site.test", "sid=1", hostOnly = false, path = "/", secure = true),
                Entry("media.site.test", "edge=2", hostOnly = true, path = "/a", secure = false),
                Entry("www.site.test", "theme=dark; lang=en", hostOnly = true, path = "/", secure = false),
            ),
            got,
        )
    }

    @Test fun aCookieWithoutADomainBelongsToTheHostThatWasAsked() {
        assertEquals(
            listOf(Entry("media.site.test", "a=b=c", hostOnly = true, path = "/", secure = false)),
            DownloadCookies.entries(listOf(media to listOf("a=b=c")), 0),
        )
    }

    @Test fun expiredForeignAndUnsendableCookiesAreLeftOut() {
        val lines = listOf(
            "old=1; domain=.site.test; path=/; expires=Wed, 21 Oct 2015 07:28:00 GMT",
            "other=1; domain=.other.test; path=/",
            "sibling=1; domain=www.site.test; path=/",
            "odd=" + 233.toChar() + "; domain=.site.test; path=/",
            "noequals",
        )
        assertTrue(DownloadCookies.entries(listOf(media to lines), 1_700_000_000).isEmpty())
    }

    @Test fun theSameNameAtTwoPathsStaysTwoCookies() {
        val got = DownloadCookies.entries(listOf(media to listOf("k=deep; path=/a", "k=top; path=/")), 0)
        assertEquals(listOf("/a" to "k=deep", "/" to "k=top"), got.map { it.path to it.cookie })
    }

    @Test fun aHostAPageOnlyNamedCountsOnItsOwnSiteOrWhenOtherSitesMayKeepCookies() {
        val own = MediaHosts.Seen("https://cdn.site.test/1.ts", false)
        val bank = MediaHosts.Seen("https://bank.test/x.ts", false)
        assertEquals(mapOf(own.url to false), DownloadCookies.mediaOf(page, listOf(own, bank)))
        assertEquals(mapOf(own.url to false, bank.url to true), DownloadCookies.mediaOf(page, listOf(own, bank.copy(others = true))))
        assertTrue(DownloadCookies.mediaOf("https://alice.github.io/", listOf(MediaHosts.Seen("https://bob.github.io/1.ts", false))).isEmpty())
        assertTrue(DownloadCookies.mediaOf(null, listOf(own)).isEmpty())
    }

    @Test fun aSiteIsClearedOnlyInAPrivateSessionThatIsOpenAndCanBeReached() {
        var ran = 0
        val clear = { _: android.webkit.CookieManager -> ++ran }
        assertEquals(mapOf("removed" to 0, "closed" to true), DownloadCookies.clearPrivate("private-1-gone-1", clear))
        assertEquals(mapOf("removed" to 0, "closed" to true), DownloadCookies.clearPrivate("marker-1", clear))
        // Open, but its profile was never reached: no other jar stands in for it.
        val name = PrivateProfiles.viewOpened()
        try {
            assertEquals(mapOf("removed" to 0, "unreadable" to true), DownloadCookies.clearPrivate(name, clear))
        } finally {
            PrivateProfiles.viewClosed()
        }
        assertEquals(mapOf("removed" to 0, "closed" to true), DownloadCookies.clearPrivate(name, clear))
        assertEquals(0, ran)
    }

    @Test fun anotherSitesHostGetsOnlyTheCookiesThatSiteOpenedToOthers() {
        val bank = "https://bank.test/x.ts"
        val lines = listOf(
            "strict=1; domain=bank.test; path=/; secure; samesite=strict", "lax=1; domain=bank.test; path=/; secure; samesite=lax",
            "unsaid=1; domain=bank.test; path=/; secure", "plain=1; domain=bank.test; path=/; samesite=none",
            "open=1; domain=bank.test; path=/; secure; SameSite=None",
        )
        assertEquals(listOf("open=1"), DownloadCookies.entries(listOf(bank to lines), 0, setOf(bank)).map { it.cookie })
        assertEquals(5, DownloadCookies.entries(listOf(bank to lines), 0).sumOf { it.cookie.split("; ").size })
    }
}
