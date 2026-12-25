package com.maglev.engine.share

import org.junit.Assert.assertEquals
import org.junit.Test

/** A link that waited is handed to the app, and the access goes away before its page can open. The app then hands it back. */
class ReturnedLinkTest {
    private val pair = AccessHold.Item("maglev://share?u=a&u=b")
    private val next = AccessHold.Item("https://x.test/b.zip")

    /** What still waits at the next look, after [link] came in while [handedOut] was the last one handed out. */
    private fun waits(items: List<AccessHold.Item>, handedOut: String?, link: String) =
        AccessHold.afterShown(items, handedOut.takeUnless { ShareHandoff.isReturned(it, link) })

    @Test fun `a link that comes back was not shown and opens again`() {
        for (items in listOf(listOf(next), listOf(pair, next))) {
            val out = AccessHold.pop(items).first!!.link
            assertEquals(items, waits(items, out, out))
        }
    }

    @Test fun `another link that comes in changes nothing for the one that was shown`() {
        assertEquals(emptyList<AccessHold.Item>(), waits(listOf(next), next.link, "magnet:?xt=urn:btih:abc"))
    }
}
