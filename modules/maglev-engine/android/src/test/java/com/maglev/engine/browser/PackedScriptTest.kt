package com.maglev.engine.browser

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
            StreamLinkRefresh.findFresh("https://cdn.example.com/a/master.m3u8?t=old", player),
        )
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
        assertTrue(StreamLinkRefresh.findFresh("https://cdn.example.com/a/master.m3u8?t=old", "$grown<a href=\"$link\">") == link)
    }
}
