package com.maglev.engine.browser.passwords.file

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CsvReaderTest {
    private fun rows(text: String, separator: Char = ','): List<CsvRow> {
        val reader = CsvReader(text, separator)
        return generateSequence { reader.next() }.toList()
    }

    private fun fields(text: String, separator: Char = ',') = rows(text, separator).map { it.fields }

    @Test fun rowsEndOnEveryKindOfLineBreak() {
        val want = listOf(listOf("a", "b"), listOf("c", "d"))
        assertEquals(want, fields("a,b\nc,d"))
        assertEquals(want, fields("a,b\r\nc,d\r\n"))
        assertEquals(want, fields("a,b\rc,d\r"))
    }

    @Test fun emptyFieldsAreKeptAlsoAtTheEnd() {
        assertEquals(listOf(listOf("a", "", "c", "")), fields("a,,c,"))
        assertEquals(listOf(listOf("", ""), listOf("x")), fields(",\nx"))
        assertEquals(listOf(listOf("", "b")), fields("\"\",b"))
    }

    @Test fun quotesHoldSeparatorsLineBreaksAndQuotes() {
        assertEquals(listOf(listOf("a,b", "say \"hi\"", "one\r\ntwo\nthree")),
            fields("\"a,b\",\"say \"\"hi\"\"\",\"one\r\ntwo\nthree\""))
        assertEquals(listOf(listOf("\"")), fields("\"\"\"\""))
    }

    @Test fun nothingIsTrimmedOrChanged() {
        assertEquals(listOf(listOf(" a ", "  b  ", "\tc")), fields(" a ,\"  b  \",\tc"))
        for (value in listOf("=1+1", "+x", "-x", "@x", "'=1", "pa\"ss", "\\\"")) {
            val row = rows("n,$value").single()
            assertEquals(listOf("n", value), row.fields)
            assertFalse(row.broken)
        }
    }

    @Test fun otherSeparators() {
        assertEquals(listOf(listOf("a,b", "c")), fields("a,b;c", ';'))
        assertEquals(listOf(listOf("a", "b;c")), fields("a\tb;c", '\t'))
    }

    @Test fun rowsRememberTheirLine() {
        assertEquals(listOf(1, 2, 5, 6), rows("h\n\"a\nb\r\nc\"\nd\ne").map { it.line })
        assertEquals(listOf(1, 3), rows("\"a\rb\"\rc").map { it.line })
    }

    @Test fun textAfterAClosingQuoteMakesTheRowUnusable() {
        assertEquals(listOf(true, false), rows("\"pa\"ss,x\n\"ok\" ,x").map { it.broken })
        assertTrue(rows("n, \"pass\"").single().broken)
    }

    @Test fun aQuoteThatNeverClosesIsACutFile() {
        val reader = CsvReader("a,b\nc,\"half", ',')
        assertFalse(reader.next()!!.broken)
        assertFalse(reader.cut)
        assertTrue(reader.next()!!.broken)
        assertTrue(reader.cut)
        assertNull(reader.next())
    }

    @Test fun tenMegabytesAreReadInOnePass() {
        val row = "Shop,https://shop.example/,anna,\"a \"\"b\"\", c\",\n"
        val text = row.repeat(10 * 1024 * 1024 / row.length)
        val started = System.nanoTime()
        val reader = CsvReader(text, ',')
        var count = 0
        while (reader.next() != null) count++
        assertEquals(text.length / row.length, count)
        // Far above what one pass takes, and far below what looking at the whole text again for each row would.
        assertTrue((System.nanoTime() - started) / 1_000_000 < 20_000)
    }

    @Test fun badQuotesAreReadInOnePassToo() {
        val started = System.nanoTime()
        assertEquals(1, rows("\"".repeat(1024 * 1024 + 1)).size)
        assertEquals(200_000, rows("\"a\"b\n".repeat(200_000)).size)
        assertTrue((System.nanoTime() - started) / 1_000_000 < 20_000)
    }
}
