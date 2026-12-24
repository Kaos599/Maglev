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

    @Test fun filterAfterHistorySchedulesOneRecheckForTheSameOwnerOnly() {
        arm()
        assertNull(back())
        assertFalse(handoff.allowed(Any(), url, null, null))
        assertFalse(handoff.allowed(owner, url + "wrong", null, null))
        assertTrue(allow())
        assertFalse(allow())
        val token = offer()
        assertNull(back())
        assertNotNull(take(token))
        arm()
        assertNull(back())
        handoff.listener(owner, url)
        assertFalse(allow())
        assertNull(back())
    }

    @Test fun earlyHistorySurvivesDelayedFilterDispatchButNotExpiryOrDeparture() {
        arm()
        assertNull(handoff.back(owner, source, 2, 300))
        assertTrue(allow())
        assertNotNull(handoff.back(owner, source, 2, 1250))
        arm()
        assertNull(back())
        allow()
        assertNull(handoff.back(owner, source, 2, 1601))
        arm()
        assertNull(back())
        handoff.historyChanged(owner, source, 3)
        assertFalse(allow())
        arm()
        allow()
        assertNull(handoff.back(owner, source, 2, 1101))
    }

    @Test fun stalledPublicationCannotIssueAStaleTicket() {
        arm()
        allow()
        val wait = handoff.abortDeadline(owner, url)!!
        val pending = back()!!
        assertNull(handoff.offer(pending, 1601))
        assertNull(handoff.offer(pending, 1602))
        assertTrue(handoff.expireAbort(wait, owner, 1602))
        assertFalse(handoff.expireAbort(wait, owner, 1603))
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

    @Test fun unresolvedAbortCanOnlyPromptAnotherTapOnceAfterTheDeadline() {
        arm()
        val wait = handoff.abortDeadline(owner, url)!!
        assertEquals(1601L, wait.at)
        assertFalse(handoff.expireAbort(wait, owner, 1600))
        assertFalse(handoff.expireAbort(wait, Any(), 1601))
        assertTrue(handoff.expireAbort(wait, owner, 1601))
        assertFalse(handoff.expireAbort(wait, owner, 1602))
        assertFalse(allow())
        assertNull(back())
    }

    @Test fun abortTimeoutCannotReplaceAListenerRefusalNewTapOrTicket() {
        arm()
        val first = handoff.abortDeadline(owner, url)!!
        handoff.listener(owner, url)
        assertFalse(handoff.expireAbort(first, owner, 1601))
        arm()
        val refused = handoff.abortDeadline(owner, url)!!
        handoff.reject(owner, url)
        assertFalse(handoff.expireAbort(refused, owner, 1601))
        arm()
        val stale = handoff.abortDeadline(owner, url)!!
        arm()
        assertFalse(handoff.expireAbort(stale, owner, 1601))
        val current = handoff.abortDeadline(owner, url)!!
        allow()
        val token = offer()
        assertFalse(handoff.expireAbort(current, owner, 1601))
        assertEquals(url, take(token, 1602)?.url)
    }

    @Test fun abortBeforeFilteringDoesNotReplaceApprovalOrLoseTheRequest() {
        fun abort() {
            if (!handoff.preserveAbort(owner, url, 200)) handoff.reject(owner, url)
        }
        arm()
        abort()
        assertTrue(allow())
        assertEquals(url, take(offer())?.url)

        arm()
        abort()
        assertNull(handoff.back(owner, source, 2, 225))
        assertTrue(allow())
        assertEquals(url, take(offer())?.url)

        arm()
        assertNull(handoff.back(owner, source, 2, 175))
        abort()
        assertTrue(allow())
        assertEquals(url, take(offer())?.url)
    }

    @Test fun anEarlyAbortCannotOverrideARefusalOrListener() {
        arm()
        assertTrue(handoff.preserveAbort(owner, url, 200))
        handoff.reject(owner, url)
        assertFalse(allow())
        assertNull(back())
        arm()
        assertTrue(handoff.preserveAbort(owner, url, 200))
        handoff.listener(owner, url)
        assertFalse(allow())
        assertNull(back())
    }

    @Test fun onlyExactAbortedRequestCanSurviveAnError() {
        arm()
        allow()
        assertTrue(handoff.preserveAbort(owner, url, 200))
        assertFalse(handoff.preserveAbort(Any(), url, 200))
        val token = offer()
        handoff.reject(owner, url)
        assertNull(take(token))

        arm()
        assertFalse(handoff.preserveAbort(owner, url, 1601))
        arm()
        assertFalse(handoff.preserveAbort(owner, url + "other", 200))
        assertFalse(handoff.preserveAbort(Any(), url, 200))
        assertTrue(handoff.preserveAbort(owner, url, 200))
        assertNull(back())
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

    @Test fun onlyPlainHttpPathsNamingAFileQualify() {
        for (name in listOf(
            "archive.zip", "bundle.tar.gz", "data.bin", "ARCHIVE.RAR",
            "film.mp4", "Show%20-%2001.MKV", "song.flac", "installer.apk", "disc.iso", "paper.pdf", "split.7z.001", "film.mkv.012",
            // The last extension decides, so this is a program and not an archive. It is still a file.
            "file.zip.exe",
        )) {
            assertNotNull(name, ArchiveHandoff.fileName("https://example.com/$name?x=y"))
        }
        for (address in listOf(
            "blob:https://example.com/file.bin", "https://user:pass@example.com/file.zip",
            "https://example.com/file.zip.html", "https://example.com/film.mp4.php",
            "https://example.com/watch.aspx?file=film.mp4", "https://example.com/film.mp4/",
            "https://example.com/item", "https://example.com/item.", "https://example.com/release-1.2",
            "https://example.com/title.123", "https://example.com/site/example.com", "https://example.com/whois/example.co.uk",
            "https://example.com/list.json", "https://example.com/feed.xml", "https://example.com/get.ashx",
            "https://example.com/a%2fb.bin", "https://example.com/%00file.bin",
            "https://example.com/page?name=file.zip", "https:///file.bin",
        )) {
            assertNull(address, ArchiveHandoff.fileName(address))
        }
    }

    /** WebView leaves these characters in a link as the page wrote them. */
    @Test fun aNameWithBracketsOrAPercentSignQualifiesAndKeepsItsExactAddress() {
        assertEquals("[Group] show 01.mkv", ArchiveHandoff.fileName("https://example.com/[Group]%20show%2001.mkv"))
        assertEquals("100% real|cut.mp4", ArchiveHandoff.fileName("https://example.com/100%%20real|cut.mp4?tag=[a]"))
        val address = "https://cdn.example.com/[Group]%20show.mkv?token=a|b"
        handoff.arm(owner, address, source, 3, 100)
        assertTrue(handoff.allowed(owner, address, source, "request agent"))
        val link = take(offer())!!
        assertEquals(address, link.url)
        assertEquals(source, link.referer)
        assertEquals("request agent", link.userAgent)
    }

    @Test fun aPageLinkIsNeverOfferedEvenWhenItGoesBack() {
        val page = "https://cdn.example.com/article.html"
        handoff.arm(owner, page, source, 3, 100)
        assertFalse(handoff.allowed(owner, page, source, null))
        assertNull(back())
    }
}
