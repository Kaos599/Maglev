package com.maglev.engine.browser

import org.junit.Assert.assertNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Packed player scripts: a normal one is unpacked, one that grows without end is not. */
class PackedScriptTest {
    private fun page(payload: String, count: Int, words: String) =
        "<script>eval(function(p,a,c,k,e,d){return p}('$payload',36,$count,'$words'.split('|'),0,{}))</script>"

    private val player = page("0 1=\\'2://3.4.5/6/7.8?9=a\\';", 11, "var|src|https|cdn|example|com|a|master|m3u8|t|new")

    @Test fun aPlayerScriptIsUnpacked() {
        assertEquals(listOf("var src='https://cdn.example.com/a/master.m3u8?t=new';"), PackedScript.unpackAll(player))
        assertEquals(
            "https://cdn.example.com/a/master.m3u8?t=new",
            StreamLinkRefresh.findFresh("https://cdn.example.com/a/master.m3u8?t=new", player),
        )
    }

    @Test fun eachLiteralCanUseEitherQuote() {
        for (payload in listOf('\'', '"')) {
            for (dictionary in listOf('\'', '"')) {
                for (delimiter in listOf('\'', '"')) {
                    val text = "}(${payload}0 ${payload},36,1,${dictionary}word${dictionary}.split(${delimiter}|${delimiter})"
                    assertEquals(text, listOf("word "), PackedScript.unpackAll(text))
                }
            }
        }
    }

    @Test fun escapedQuotesAndPipeSeparatorsAreRecognized() {
        for (pipe in listOf("\\|", "\\x7C", "\\u007c")) {
            val text = """}("0 \"1\"",36,2,'a\'b|value'.split("$pipe")"""
            assertEquals(listOf("""a'b "value""""), PackedScript.unpackAll(text))
        }
        assertEquals(emptyList<String>(), PackedScript.unpackAll("""}("0",36,1,'word'.split("|')"""))
        assertEquals(emptyList<String>(), PackedScript.unpackAll("""}("0",36,1,'word'.split("||")"""))
    }

    @Test fun anotherQueryDoesNotProveTheSelectedStream() {
        val selected = "https://cdn.test/manifest?channel=one"
        assertNull(StreamLinkRefresh.findFresh(selected, "https://cdn.test/manifest?channel=two"))
    }

    /** Counts the characters read from a page, so its cost is checked without a clock. */
    private class Counted(private val text: String) : CharSequence {
        var reads = 0L
        override val length: Int get() = text.length
        override fun get(index: Int): Char {
            reads++
            return text[index]
        }
        override fun subSequence(startIndex: Int, endIndex: Int): CharSequence {
            reads += endIndex - startIndex
            return text.substring(startIndex, endIndex)
        }
        override fun toString(): String = text
    }

    @Test fun aPageFullOfUnfinishedScriptsIsReadAFixedNumberOfTimes() {
        for (start in listOf("}('", "}('a',", "}('a' ", "}('a',36,", "}('a',36,1,'", "}('a',36,1,'b'")) {
            val text = Counted(start.repeat(10_000))
            assertEquals(start, emptyList<String>(), PackedScript.unpackAll(text))
            assertTrue("$start read ${text.reads} characters of ${text.length}", text.reads <= 10L * text.length)
        }
    }

    @Test fun mixedMalformedCandidatesAreReadAFixedNumberOfTimes() {
        val malformed = "}(\"a\",36,1,'x\\'y" + "}('a',36,1,\"x\\\"y"
        val text = Counted(malformed.repeat(10_000))
        assertEquals(emptyList<String>(), PackedScript.unpackAll(text))
        assertTrue("read ${text.reads} characters of ${text.length}", text.reads <= 12L * text.length)
    }

    @Test fun spacesBetweenTheArgumentsAreAllowed() {
        val spaced = "}('0 = 1;' , 36 ,\n2 , 'a|b'.split('|')"
        assertEquals(listOf("a = b;"), PackedScript.unpackAll(spaced))
    }

    @Test fun aLargePlayerScriptIsUnpacked() {
        val text = PackedScript.unpackAll(page("0 ".repeat(50_000), 1, "x".repeat(20))).single()
        assertEquals(50_000 * 21, text.length)
    }

    @Test fun aScriptThatGrowsPastTheLimitIsDropped() {
        assertEquals(emptyList<String>(), PackedScript.unpackAll(page("0 ".repeat(20_000), 1, "x".repeat(1_000))))
    }

    @Test fun theLimitIsForAllScriptsOfAPage() {
        // 3 million characters each: the first fits, the second would pass the limit.
        val one = page("0 ".repeat(3_000), 1, "x".repeat(999))
        assertEquals(1, PackedScript.unpackAll(one + one + one).size)
    }

    @Test fun aLinkInThePageItselfIsStillFound() {
        val link = "https://cdn.example.com/a/master.m3u8?t=new"
        val grown = page("0 ".repeat(20_000), 1, "x".repeat(1_000))
        assertTrue(StreamLinkRefresh.findFresh("https://cdn.example.com/a/master.m3u8?t=new", "$grown<a href=\"$link\">") == link)
    }
}
