package com.maglev.engine.videosites

import org.junit.Assert.*
import org.junit.Test

class CompletedPrivateOptionsTest {
    private val url = "https://example.test/private"
    private val answer = VideoSites.Answer("{}", VideoSites.SignInUse(true, "example.test", "file", false))
    private var generation = 1L
    private val pending = VideoSites.CompletedPrivateAnswers(currentGeneration = { generation }, currentPostGeneration = { "post" })
    private fun issue() = requireNotNull(pending.issue(url, answer, 100, 200))

    @Test fun samePrivatePageReceivesTheOriginalAnswerExactlyOnce() {
        val holder = issue()
        val received = requireNotNull(pending.take(holder, url, true, 300))
        assertSame(answer, received.answer)
        assertEquals(100L, received.readAt)
        assertNull(pending.take(holder, url, true, 301))
        assertNull(pending.take("options-private-completed-forged", url, true, 301))
    }

    @Test fun revocationBeforeIssuingOrTakingInvalidatesTheAnswer() {
        val holder = issue()
        pending.stageCard("card", url, answer, 100)
        generation = 2
        assertNull(pending.issue(url, answer, 100, 200, generation = 1))
        assertNull(pending.issueStartup(url, 300, generation = 1))
        assertNull(pending.promoteCard("card", url, 300))
        assertNull(pending.take(holder, url, true, 300))
        assertNull(pending.take(holder, url, true, 301))
        val replacement = requireNotNull(pending.issue(url, answer, 100, 302))
        assertNotNull(pending.take(replacement, url, true, 303))
    }

    @Test fun aPrivateListReadsItsPostOnceUntilSomethingEndsIt() {
        var open = true
        val lists = VideoSites.ListAnswers({ generation }, { "post" }, { open })
        fun ticket(list: String = "q", link: String = url) = requireNotNull(lists.ticket(list, link))
        lists.keep(ticket(), answer, 100)
        assertSame(answer, lists.find(ticket(), 200)?.answer)
        assertNull(lists.find(ticket(link = "https://example.test/other"), 200))
        assertNull(lists.find(ticket(list = "other"), 200))
        assertNull(lists.find(ticket(), 100L + VideoSites.FRESH_MS))
        // Another list ending leaves it alone.
        lists.drop("other")
        assertNotNull(lists.find(ticket(), 200))
        // Its own end, the account taken back and private browsing closing each drop it, also for a read still running.
        for (end in listOf({ lists.drop("q") }, { lists.clear() }, { generation++; Unit })) {
            lists.keep(ticket(), answer, 100)
            val running = ticket()
            end()
            assertNull(lists.find(ticket(), 200))
            lists.keep(running, answer, 150)
            assertNull(lists.find(ticket(), 200))
        }
        open = false
        assertNull(lists.ticket("q", url))
        open = true
        // Links that need cookies kept elsewhere are read again.
        lists.keep(ticket(), VideoSites.Answer("{}", answer.signIn, keepsCookies = true), 100)
        assertNull(lists.find(ticket(), 200))
    }

    @Test fun publicOtherPageExpiredAndCancelledClaimsCannotReuseTheAnswer() {
        assertNull(pending.take(issue(), url, false, 300))
        assertNull(pending.take(issue(), "https://example.test/other", true, 300))
        assertNull(pending.take(issue(), url, true, 100L + VideoSites.FRESH_MS))
        val cancelled = issue()
        assertTrue(pending.discard(cancelled))
        assertNull(pending.take(cancelled, url, true, 300))
        val unsigned = VideoSites.Answer("{}", answer.signIn.copy(used = false))
        assertNull(pending.issue(url, unsigned, 100, 200))
    }
}
