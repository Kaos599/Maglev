package com.maglev.engine.service

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FolderCallsTest {
    private val told = ArrayList<String>()
    private val rounds = ArrayList<() -> Unit>()
    private var during: (String) -> Unit = {}
    private val calls = FolderCalls({ rounds.add(it) }) { id, open ->
        told.add(if (open) "+$id" else "-$id")
        during(id)
    }

    private fun run() {
        while (rounds.isNotEmpty()) rounds.removeAt(0)()
    }

    @Test fun nothingIsToldOnTheThreadThatBringsTheNews() {
        calls.opened(listOf("a", "b"))
        assertTrue(told.isEmpty())
        run()
        assertEquals(listOf("+a", "+b"), told)
    }

    @Test fun oneRoundAtATimeAndSlowOnesDoNotPileUp() {
        calls.opened(listOf("a", "b"))
        calls.opened(listOf("a", "b"))
        assertEquals(1, rounds.size)
        run()
        assertEquals(listOf("+a", "+b"), told)
        calls.opened(listOf("a"))
        run()
        assertEquals(listOf("+a", "+b", "+a"), told)
    }

    @Test fun aCardThatGoesIsToldBeforeTheRestThatOpened() {
        during = { if (it == "a" && told.size == 1) calls.closed(listOf("a", "b")) }
        calls.opened(listOf("a", "b", "c"))
        run()
        assertEquals(listOf("+a", "-a", "-b", "+c"), told)
    }

    @Test fun nothingToTellStartsNothing() {
        calls.opened(emptyList())
        calls.closed(emptyList())
        assertTrue(rounds.isEmpty())
    }

    @Test fun aFailureEndsOneRoundAndNotTheNext() {
        during = { if (it == "a") throw IllegalStateException("x") }
        calls.opened(listOf("a", "b"))
        try { run() } catch (_: IllegalStateException) { }
        calls.opened(listOf("c"))
        run()
        assertEquals(listOf("+a", "+b", "+c"), told)
    }
}
