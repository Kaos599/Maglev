package com.maglev.engine.videosites

import org.junit.Assert.*
import org.junit.Test

class VideoRouteTest {
    @Test fun credentialsAndHostChangesSeparateLateAnswersAndFreshJoins() {
        var proxy: String? = null
        val routes = VideoRoutes { proxy }
        val direct = routes.current()
        proxy = "socks5h://example:one@a.test:1080"
        val a = routes.current()
        assertSame(a, routes.current())
        val running = mutableMapOf(a.key("page") to "A")
        proxy = "socks5h://example:two@a.test:1080"
        assertNull(running[routes.current().key("page")])
        proxy = "socks5h://example:one@b.test:1080"
        val b = routes.current()
        running[b.key("page")] = "B"
        running[a.key("page")] = "late A"
        assertEquals("B", running[routes.current().key("page")])
        assertFalse(routes.matches(a.id))
        assertFalse(routes.matches(null))
        assertFalse(a.key("page").contains("example"))
        assertFalse(a.toString().contains("one"))
        assertNotEquals(direct.key("page"), b.key("page"))
        assertNotEquals(a.id, VideoRoutes { a.address }.current().id)
    }

    @Test fun lateCookiesCannotReplaceTheCurrentRoutesCookies() {
        val link = "https://media.test/file"
        ReadCookies.clear()
        ReadCookies.noteRead(mapOf(link to "session=new; Path=/"), 1000L, "B")
        ReadCookies.noteRead(mapOf(link to "session=old; Path=/"), 1001L, "A")
        assertEquals("session=new", ReadCookies.forLink(link, 1002L, "B").single().cookie)
        assertTrue(ReadCookies.forLink(link, 1002L, "direct").isEmpty())
        ReadCookies.clear()
    }

    @Test fun unavailableSettingsCannotAuthorizeAnOldRead() {
        var available = true
        val routes = VideoRoutes { if (available) null else throw java.io.IOException() }
        val direct = routes.current()
        available = false
        assertFalse(routes.matches(direct.id))
    }
}
