package com.maglev.engine.browser

import org.junit.Assert.*
import org.junit.Test

class ArchiveHandoffTest {
    private val handoff = ArchiveHandoff()
    private val owner = Any()
    private val source = "https://example.com/item"
    private val url = "https://cdn.example.com/file.bin?bytes=proof&signature=keep"

    private fun arm() = handoff.arm(owner, url, source, 3, 100)
    private fun allow() = handoff.allowed(owner, url, "https://example.com/", "request agent")
    private fun back() = handoff.back(owner, source, 2, 250)

    private fun offer() = handoff.offer(back()!!, 251)!!
    private fun take(token: String, now: Long = 252) = handoff.take(token, owner, source, 2, now)

    @Test fun exactMetadataStaysNativeAndTicketIsConsumedOnce() {
        arm()
        allow()
        val token = offer()
        assertFalse(token.contains("signature"))
        assertNull(take("invalid"))
        assertNull(handoff.take(token, Any(), source, 2, 252))
        assertNull(handoff.take(token, owner, source, 3, 252))
        val link = take(token)!!
        assertEquals(url, link.url)
        assertEquals("https://example.com/", link.referer)
        assertEquals("request agent", link.userAgent)
        assertNull(take(token))
    }

    @Test fun backRequiresApprovalAndExactHistoryStep() {
        arm()
        handoff.allowed(Any(), url, null, null)
        assertNull(back())
        allow()
        assertNull(handoff.back(owner, source, 3, 250))
        assertNull(handoff.back(owner, "https://example.com/elsewhere", 2, 250))
        assertNull(handoff.back(owner, source, 2, 2000))
    }

    @Test fun listenerInvalidatesBothQueuedAndIssuedTickets() {
        arm()
        allow()
        val queued = back()!!
        handoff.listener(owner, url)
        assertNull(handoff.offer(queued, 251))

        arm()
        allow()
        val token = offer()
        handoff.listener(owner, url)
        assertNull(take(token))
    }

    @Test fun unrelatedLateListenerDoesNotRevokeTheCurrentTicket() {
        arm()
        allow()
        val ticket = offer()
        handoff.listener(Any(), url)
        handoff.listener(owner, "https://cdn.example.com/previous.zip")
        assertNotNull(take(ticket))
    }

    @Test fun ticketsExpireAndClearingPreventsLaterUse() {
        arm()
        allow()
        assertNull(take(offer(), 31_000))
        arm()
        allow()
        val token = offer()
        handoff.clear()
        assertNull(take(token))
    }

    @Test fun onlyExactAbortedRequestCanSurviveAnError() {
        arm()
        allow()
        assertTrue(handoff.preserveAbort(owner, url))
        assertFalse(handoff.preserveAbort(Any(), url))
        val token = offer()
        handoff.reject(owner, url)
        assertNull(take(token))

        arm()
        assertFalse(handoff.preserveAbort(owner, url))
        handoff.allowed(owner, url, "https://user:pass@example.com/", "bad\r\nagent")
        val link = take(offer())!!
        assertNull(link.referer)
        assertNull(link.userAgent)
    }

    @Test fun movingAwayAndBackCannotReviveAnOfferedTicket() {
        arm()
        allow()
        val token = offer()
        handoff.historyChanged(owner, source, 3)
        handoff.historyChanged(owner, source, 2)
        assertNull(take(token))
    }

    @Test fun onlyPlainHttpArchiveOrBinPathsQualify() {
        for (name in listOf("archive.zip", "bundle.tar.gz", "data.bin", "ARCHIVE.RAR")) {
            assertNotNull(name, ArchiveHandoff.fileName("https://example.com/$name?x=y"))
        }
        for (address in listOf(
            "blob:https://example.com/file.bin", "https://user:pass@example.com/file.zip",
            "https://example.com/installer.apk", "https://example.com/file.zip.exe",
            "https://example.com/a%2fb.bin", "https://example.com/%00file.bin",
            "https://example.com/page?name=file.zip", "https:///file.bin",
        )) {
            assertNull(address, ArchiveHandoff.fileName(address))
        }
    }
}
