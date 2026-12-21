package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Test

/** The two saved name-line counts against utils/prefs/transfers.ts. */
class NameLinesStateTest {
    @Test
    fun `an unknown stored value is the default`() {
        assertEquals(2, normalizeNameLines(null))
        assertEquals(2, normalizeNameLines(""))
        assertEquals(2, normalizeNameLines("seven"))
        assertEquals(2, normalizeNameLines("7"))
        assertEquals(2, normalizeNameLines("-1"))
    }

    @Test
    fun `every real choice is kept`() {
        assertEquals(0, normalizeNameLines("0"))
        assertEquals(1, normalizeNameLines("1"))
        assertEquals(2, normalizeNameLines("2"))
        assertEquals(3, normalizeNameLines("3"))
        assertEquals(3, normalizeNameLines(" 3 "))
        // Read as a number, like the RN Number(): a hand-edited "2.0" is 2.
        assertEquals(2, normalizeNameLines("2.0"))
        assertEquals(2, normalizeNameLines("2e0"))
    }

    @Test
    fun `the store reads each key and writes only a change`() {
        val kv = mutableMapOf(TRANSFER_NAME_LINES_KEY to "1", FILE_NAME_LINES_KEY to "0")
        var writes = 0
        val store = NameLinesStore({ kv[it] }, { key, value ->
            writes++
            kv[key] = value
        })
        assertEquals(1, store.transfer.value)
        assertEquals(0, store.file.value)

        store.setTransfer(3)
        assertEquals(3, store.transfer.value)
        assertEquals("3", kv[TRANSFER_NAME_LINES_KEY])
        assertEquals(1, writes)

        // The same value writes nothing.
        store.setTransfer(3)
        assertEquals(1, writes)
        // The other key is untouched.
        assertEquals("0", kv[FILE_NAME_LINES_KEY])
    }
}
