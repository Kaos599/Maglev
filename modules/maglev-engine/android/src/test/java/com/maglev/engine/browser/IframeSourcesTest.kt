package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The iframes of a player page: a normal page gives its players, a hostile one is not read over and over. */
class IframeSourcesTest {
    private val base = "https://player.example/watch"

    @Test fun theSourcesOfAPageAreFound() {
        val page = """<iframe width="640" height="360" src="/embed/1"></iframe>
            <IFRAME
              SRC = 'https://cdn.player.example/e?a=1&amp;b=2' allowfullscreen></IFRAME>
            <iframe data-src="//player.example/lazy"></iframe>
            <iframe title="none"></iframe><img src="/not-a-frame">
            <iframe src=""></iframe><iframe src="https://ads.test/frame"></iframe>"""
        assertEquals(
            listOf("https://player.example/embed/1", "https://cdn.player.example/e?a=1&b=2", "https://player.example/lazy"),
            StreamLinkRefresh.iframeSources(page, base),
        )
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

    @Test fun aPageFullOfUnfinishedIframesIsReadAFixedNumberOfTimes() {
        for (start in listOf("<iframe", "<iframe ", "<iframe src", "<iframe src=", "<iframe src='' ", "<iframe src=a ")) {
            for (end in listOf("", " src=\"")) {
                val text = Counted(start.repeat(10_000) + end)
                assertEquals(start, emptyList<String>(), StreamLinkRefresh.iframeSources(text, base))
                assertTrue("$start read ${text.reads} characters of ${text.length}", text.reads <= 10L * text.length)
            }
        }
    }
}
