package com.maglev.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TelemetryGateTest {
    /** The engine, the poll and a JavaScript thread that takes a list only when told to. */
    private class Screen {
        val gate = TelemetryGate()
        val waiting = ArrayDeque<Pair<Long, Int>>()
        var engine = 0
        var sent = 0
        val shown = ArrayList<Int>()

        fun poll() = gate.offer { number ->
            sent++
            waiting.addLast(number to engine)
            true
        }

        fun change() {
            engine++
            poll()
        }

        fun take() {
            val (number, state) = waiting.removeFirst()
            shown.add(state)
            if (gate.taken(number)) poll()
        }
    }

    @Test fun aSlowScreenNeverHasMoreThanOneListWaitingAndGetsTheLastChange() {
        val s = Screen()
        var most = 0
        repeat(500) { i ->
            s.change()
            most = maxOf(most, s.waiting.size)
            if (i % 10 == 9) s.take()
        }
        while (s.waiting.isNotEmpty()) s.take()
        assertEquals(1, most)
        assertEquals(500, s.shown.last())
        assertEquals("never back to an older list", s.shown.sorted(), s.shown)
    }

    @Test fun aScreenThatKeepsUpGetsEveryList() {
        val s = Screen()
        repeat(100) {
            s.change()
            s.take()
        }
        assertEquals((1..100).toList(), s.shown)
        assertEquals("nothing is read twice", 100, s.sent)
    }

    @Test fun whatWasHeldBackIsReadAgainNotSentAsItWas() {
        val s = Screen()
        s.change()
        s.change()
        s.engine = 3 // changed after the poll that was held back
        s.take()
        s.take()
        assertEquals(listOf(1, 3), s.shown)
        assertTrue(s.waiting.isEmpty())
    }

    @Test fun aNewListenerGetsAListAndAnOldOneDoesNotFreeItsPlace() {
        val s = Screen()
        s.change()
        assertTrue("a list went unheard", s.gate.listening())
        s.change()
        val (old, _) = s.waiting.removeFirst()
        assertFalse(s.gate.taken(old))
        s.change()
        assertEquals("the new list is still the only one", 1, s.waiting.size)
        s.take()
        s.take()
        assertEquals(3, s.shown.last())
        assertFalse("everything was heard", s.gate.listening())
    }

    @Test fun aListThatDidNotLeaveHoldsNothingBack() {
        val s = Screen()
        s.gate.offer { false }
        try {
            s.gate.offer { throw IllegalStateException("could not build the list") }
        } catch (_: IllegalStateException) {
        }
        s.change()
        s.take()
        assertEquals(listOf(1), s.shown)
    }
}
