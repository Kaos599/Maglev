package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StreamLinkRefreshTest {
    @Test fun nestedPlayerUsesItsParentAndSharesTheFrameBudget() {
        val page = "https://example.org/watch"
        val selected = "https://cdn.example.org/master.m3u8?sig=abc"
        val outer = "<iframe src='/embed/index'>"
        val frames = mutableListOf<Pair<String, String>>()
        val result = StreamLinkRefresh.findInFrames(selected, page, outer, listOf("example.org")) { url, parent ->
            frames.add(url to parent)
            if (url.endsWith("index")) "<iframe src='/watch#again'><iframe src='https://other.test/a'><iframe src='player'>"
            else "<a href='$selected'>"
        }
        assertEquals(selected, result)
        val embed = "https://example.org/embed/index"
        assertEquals(listOf(embed to page, "https://example.org/embed/player" to embed), frames)
        var calls = 0
        assertNull(StreamLinkRefresh.findInFrames(selected, page, outer, listOf("example.org")) { _, _ ->
            calls++
            "<iframe src='/next$calls'>"
        })
        assertEquals(3, calls)
    }

    @Test fun exactSignedRequestIsReturnedWithoutReorderingOrDroppingParameters() {
        val url = "https://cdn.test/manifest?quality=720&range=0-9&sig=a%2Fb+z&&"
        assertEquals(url, StreamLinkRefresh.findFresh(url, "<a href=\"$url\">play</a>"))
        assertNull(StreamLinkRefresh.findFresh(url, "<a href=\"${url.replace("quality=720", "quality=1080")}\">play</a>"))
        assertNull(StreamLinkRefresh.findFresh(url, "<a href=\"${url.replace("range=0-9&", "")}\">play</a>"))
    }

    @Test fun punctuationInTheQueryIsPartOfIdentity() {
        val selected = "https://cdn.test/manifest?channel=one&signature=abc"
        for (suffix in listOf(".", ",", ";")) {
            assertNull("a different token cannot refresh the selected stream", StreamLinkRefresh.findFresh(selected, "<a href=\"$selected$suffix\">play</a>"))
            val exact = selected + suffix
            assertEquals(exact, StreamLinkRefresh.findFresh(exact, "<a href=\"$exact\">play</a>"))
        }
    }

    @Test fun rotatedAndReorderedQueriesCannotRefreshWithoutIdentityEvidence() {
        val selected = "https://cdn.test/manifest?channel=one&signature=old&quality=720"
        for (other in listOf(selected.replace("old", "new"), selected.replace("channel=one", "channel=two"),
            "https://cdn.test/manifest?quality=720&channel=one&signature=old")) {
            assertNull(StreamLinkRefresh.findFresh(selected, "<a href=\"$other\">play</a>"))
        }
    }

    @Test fun encodedLiteralsMatchOnlyTheSelectedAddress() {
        val selected = "https://cdn.test/manifest?token=a%2Fb+c"
        val encoded = "https%3A%2F%2Fcdn.test%2Fmanifest%3Ftoken%3Da%252Fb+c"
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, """decodeURIComponent("$encoded")"""))
        assertEquals(
            selected,
            StreamLinkRefresh.findFresh(selected, "atob('aHR0cHM6Ly9jZG4udGVzdC9tYW5pZmVzdD90b2tlbj1hJTJGYitj')"),
        )
        assertNull(StreamLinkRefresh.findFresh(selected, """decodeURIComponent("prefix$encoded")"""))
        assertNull(StreamLinkRefresh.findFresh(selected, """decodeURIComponent("${encoded}d")"""))
        assertNull(StreamLinkRefresh.findFresh(selected, """decodeURIComponent("$encoded%GG")"""))
        assertNull(StreamLinkRefresh.findFresh(selected, """decodeURIComponent("$encoded" + tail)"""))
        assertNull(StreamLinkRefresh.findFresh(selected, """decoder.decodeURIComponent("$encoded")"""))
        assertNull(StreamLinkRefresh.findFresh(selected, """atob("aHR0cHM6Ly9jZG4udGVzdC9tYW5pZmVzdD90b2tlbj1hJTJGYitj!")"""))
    }

    @Test fun oversizedEncodedLiteralIsSkippedAndLaterCandidateCanMatch() {
        val encoded = "https%3A%2F%2Fcdn.test%2Fmanifest%3Ftoken%3D"
        val large = "a".repeat(20_000)
        val page = """decodeURIComponent("$encoded$large");decodeURIComponent("${encoded}ok")"""
        assertNull(StreamLinkRefresh.findFresh("https://cdn.test/manifest?token=$large", page))
        val selected = "https://cdn.test/manifest?token=ok"
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, page))
    }

    @Test fun matchingFragmentDoesNotChangeTheSelectedAddress() {
        val selected = "https://cdn.test/manifest?sig=a%2Fb#selected"
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, "<a href=\"https://cdn.test/manifest?sig=a%2Fb#other\">play</a>"))
    }
}
