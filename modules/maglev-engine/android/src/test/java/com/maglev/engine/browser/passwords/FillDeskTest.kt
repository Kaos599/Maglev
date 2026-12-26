package com.maglev.engine.browser.passwords

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FillDeskTest {
    private val desk = FillDesk()
    private fun spot(document: String = "d1", box: String = "b1", tab: Int = 1) = Spot(tab, document, box, "https://shop.example") { _, _ -> true }

    @Test fun nothingChangedSoTheTappedBoxGetsIt() {
        val id = desk.show(spot())
        assertNotNull(desk.spot(id))
        // Maglev's own prompt took the focus from the page, and it comes back.
        assertEquals(id, desk.show(spot()))
        desk.gone(2)
        assertNotNull(desk.spot(id))
    }

    @Test fun anotherDocumentBoxOrTabGetsNothing() {
        val changes = listOf<() -> Unit>(
            { desk.gone(1) }, { desk.show(spot("d2")) }, { desk.show(spot(box = "b2")) }, { desk.show(spot(tab = 2)) }, { desk.clear() },
        )
        for (change in changes) {
            val id = desk.show(spot())
            change()
            assertNull(desk.spot(id))
        }
    }

    @Test fun theSameAddressLoadedAgainIsAnotherDocument() {
        val id = desk.show(spot())
        desk.gone(1)
        assertNotEquals(id, desk.show(spot("d2")))
        assertNull(desk.spot(id))
    }

    @Test fun fiveMinutesAndNotAMomentLonger() {
        var clock = 0L
        val session = UnlockSession { clock }
        assertFalse(session.open())
        session.start()
        clock += UnlockSession.LENGTH_MS - 1
        assertTrue(session.open())
        clock += 1
        assertFalse(session.open())
        session.start()
        session.end()
        assertFalse(session.open())
    }
}
