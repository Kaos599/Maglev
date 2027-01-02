package com.maglev.engine

import org.junit.Assert.assertEquals
import org.junit.Test

class MoveOnOrderTest {
    private val rows = (0..10).map { mapOf("id" to it.toString()) }

    @Test fun tenRefusedPlansCannotStarveTheEleventhWhenTheFirstBackoffExpires() {
        var previous: String? = null
        val retryAt = mutableMapOf<String, Int>()
        for (minute in 0..10) {
            val next = moveOnOrder(rows, previous).first { (retryAt[it.getValue("id") as String] ?: 0) <= minute }
            val id = next.getValue("id") as String
            assertEquals(minute.toString(), id)
            retryAt[id] = minute + 10
            previous = id
        }
    }

    @Test fun wrapVisitsEachRowOnceAndHandlesRemovedOrReorderedRows() {
        assertEquals(rows.drop(4) + rows.take(4), moveOnOrder(rows, "3").toList())
        assertEquals(rows, moveOnOrder(rows, "10").toList())
        assertEquals(rows, moveOnOrder(rows, "gone").toList())
        assertEquals(rows[2], moveOnOrder(rows.reversed(), "3").first())
        assertEquals(emptyList<Any>(), moveOnOrder(emptyList(), "3").toList())
    }
}
