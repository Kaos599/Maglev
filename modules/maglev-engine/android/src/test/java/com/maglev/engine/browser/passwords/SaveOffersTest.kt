package com.maglev.engine.browser.passwords

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The rules of specs/password-capture, on the real class. */
class SaveOffersTest {
    private var clock = 0L
    private val said = mutableListOf<String?>()
    private val offers = SaveOffers({ clock }) { said += it?.id }
    private val shop = "https://shop.example"

    private fun form(isNew: Boolean = false, tab: Int = 1, name: String = "anna", site: String = shop, filled: Boolean = false) =
        Sent(tab, isNew, Ticket(Account(site, null, name), Secret("one"), PasswordVault.BY_PAGE, 0), filled)

    private fun asked(tab: Int = 1): Offer {
        offers.sent(form(tab = tab))
        offers.ask(offers.accepted(tab)!!, OfferKind.SAVE)
        return offers.current()!!
    }

    @Test fun aSignInIsAskedAboutOnlyAfterItSeemsToHaveWorked() {
        assertFalse(offers.sent(form()))
        assertNull(offers.current())
        offers.ask(offers.accepted(1)!!, OfferKind.SAVE)
        assertNotNull(offers.current())
        assertEquals(listOf<String?>("o_1"), said)
    }

    @Test fun aRefusedPasswordIsNeverAskedAboutAndIsForgotten() {
        val sent = form()
        offers.sent(sent)
        offers.refused(1)
        assertNull(offers.accepted(1))
        assertTrue(sent.ticket.password.use { bytes -> bytes.all { it.toInt() == 0 } })
    }

    @Test fun aNewPasswordIsAskedAboutAtOnce() {
        val sent = form(isNew = true)
        assertTrue(offers.sent(sent))
        offers.ask(sent, OfferKind.NEW)
        offers.refused(1)
        assertNotNull("the form that stays says nothing about failure", offers.current())
    }

    @Test fun theNameFromThePageBeforeCountsForItsOwnSiteOnly() {
        offers.named(1, shop, "anna")
        assertEquals("anna", offers.nameFor(1, "https://www.shop.example"))
        assertNull(offers.nameFor(1, "https://other.example"))
        assertNull(offers.nameFor(2, shop))
        offers.sent(form())
        assertNull(offers.nameFor(1, shop))
    }

    @Test fun timeInAnotherAppDoesNotCount() {
        val offer = asked()
        clock += 60_000
        offers.front(false)
        clock += 3_600_000
        assertEquals(offer, offers.current())
        offers.front(true)
        clock += 59_000
        assertEquals(offer, offers.current())
        clock += 1_000
        assertNull(offers.current())
        assertEquals(listOf("o_1", null), said)
    }

    @Test fun aSignInThatNeverAnswersIsForgottenAfterTwoMinutes() {
        offers.sent(form())
        clock += SaveOffers.LENGTH_MS
        assertNull(offers.accepted(1))
    }

    @Test fun aTapGivesTheQuestionItsTimeBack() {
        val offer = asked()
        clock += 110_000
        assertNotNull(offers.take(offer.id))
        clock += 110_000
        assertNotNull(offers.current())
    }

    @Test fun whatWasTypedCountsAsJustTypedOnlyInFrontAndForTwoRealMinutes() {
        val first = asked()
        assertTrue(offers.justTyped(first))
        clock += 110_000
        offers.take(first.id)
        clock += 10_000
        assertNotNull("the tap gave the question its time back", offers.current())
        assertFalse(offers.justTyped(first))
        offers.close(first.id)

        val second = asked()
        offers.front(false)
        offers.front(true)
        assertFalse("somebody else may have the phone", offers.justTyped(second))
        offers.close(second.id)

        val late = form()
        offers.front(false)
        offers.sent(late)
        offers.front(true)
        offers.ask(offers.accepted(1)!!, OfferKind.SAVE)
        assertFalse("sent as Maglev was being left", offers.justTyped(offers.current()!!))
    }

    private fun justTyped(sent: Sent): Boolean {
        offers.sent(sent)
        offers.ask(offers.accepted(sent.tab)!!, OfferKind.SAVE)
        val offer = offers.current()!!
        return offers.justTyped(offer).also { offers.close(offer.id) }
    }

    @Test fun nothingCountsAsTypedWhereMaglevFilledInAPassword() {
        assertTrue(justTyped(form()))
        offers.filled(1, shop)
        assertFalse(justTyped(form()))
        assertFalse("the page can carry it to another address", justTyped(form(site = "https://login.example")))
        assertFalse("or to another tab of the site", justTyped(form(tab = 2, site = "https://www.shop.example")))
        assertTrue(justTyped(form(tab = 2, site = "https://news.example")))
        offers.pageChanged(1)
        offers.tabClosed(1)
        offers.clear()
        assertFalse("no page change, closed tab or clear takes it out of the page", justTyped(form()))
        assertFalse(justTyped(form(tab = 3)))
    }

    @Test fun whatThePageScriptSaysWasFilledIsNotTyped() {
        assertFalse(justTyped(form(filled = true)))
        assertTrue("it says so for each form", justTyped(form()))
    }

    @Test fun theSecondPageAfterItWasSeenEndsTheQuestion() {
        val offer = asked()
        repeat(5) { offers.pageChanged(1) }
        offers.seen(offer.id)
        offers.pageChanged(2)
        offers.pageChanged(1)
        assertNotNull(offers.current())
        offers.pageChanged(1)
        assertNull(offers.current())
    }

    @Test fun oneQuestionAtATimeAndTheNextOneGetsItsOwnTwoMinutes() {
        val first = asked(1)
        asked(2)
        assertEquals(first, offers.current())
        clock += 100_000
        offers.close(first.id)
        clock += 100_000
        assertEquals("o_2", offers.current()?.id)
        assertEquals(20_000L, offers.msLeft())
    }

    @Test fun closingTheTabLeavesTheQuestion() {
        val offer = asked()
        offers.tabClosed(1)
        assertEquals(offer, offers.current())
    }

    @Test fun aClearEndsWhatIsOpenWhatWaitsAndWhatIsBeingLookedUp() {
        val offer = asked(1)
        offers.sent(form(tab = 2))
        val late = form(isNew = true, tab = 3).also { offers.sent(it) }
        offers.clear()
        offers.ask(late, OfferKind.NEW)
        assertNull(offers.current())
        assertNull(offers.accepted(2))
        assertNull(offers.take(offer.id))
    }
}
