package com.maglev.engine.browser.filters

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FilterVerdictTest {
    private val types = listOf("media", "xmlhttprequest")

    @Test fun typedExceptionsWinAndPlainBlocksSkipResourceLookups() {
        for (first in -2..3) for (second in -2..3) {
            val answers = listOf(first, second)
            val result = FilterVerdict.candidates(types) { answers[types.indexOf(it)] }
            val expected = when {
                2 in answers -> 0
                3 in answers -> 3
                1 in answers -> 1
                else -> 0
            }
            assertEquals(answers.toString(), expected != 0, result.blocked)
            var calls = 0
            val resource = result.replacement {
                calls++
                if (it == "xmlhttprequest") "stub" else null
            }
            if (expected == 3) {
                assertEquals(if (second == 3) "stub" else null, resource)
                assertEquals(answers.count { it == 3 }, calls)
            } else {
                assertNull(resource)
                assertEquals(0, calls)
            }
        }
    }

    @Test fun pairedVerdictsKeepBothRedirectsAndRespectExceptions() {
        for (first in 0..3) for (second in 0..3) {
            val split = FilterVerdict.candidates(types) { if (it == types.first()) first else second }
            val pair = FilterVerdict.paired(types, first or (second shl 2))
            assertEquals(split.blocked, pair.blocked)
            assertEquals(split.redirects, pair.redirects)
        }
        assertEquals(false, FilterVerdict.paired(types, -1).blocked)
    }

    @Test fun firstResourceWins() {
        val result = FilterVerdict.candidates(types) { 3 }
        val calls = mutableListOf<String>()
        assertEquals("media", result.replacement { calls.add(it); it })
        assertEquals(listOf("media"), calls)
    }
}
