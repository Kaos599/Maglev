package com.maglev.engine.browser

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.URL

class StreamLinkRefreshCookieTest {
    private fun goes(owner: String?, to: String) = StreamLinkRefresh.cookieGoesTo(owner?.let { URL(it) }, URL(to))

    @Test fun theCookieStaysOnThePagesOwnHostAndOffPlainHttp() {
        assertTrue(goes("https://a.cloudfront.net/player", "https://A.cloudfront.net/inner"))
        assertFalse(goes("https://a.cloudfront.net/player", "https://b.cloudfront.net/inner"))
        assertFalse(goes("https://player.site.test/e", "https://www.site.test/"))
        assertFalse(goes("https://player.site.test/e", "http://player.site.test/e"))
        assertTrue(goes("http://player.site.test/e", "http://player.site.test/e"))
        assertFalse(goes(null, "https://player.site.test/e"))
    }
}
