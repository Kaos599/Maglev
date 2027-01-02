package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StreamLinkRefreshTest {
    private fun findInFrames(found: String, page: String, html: String, sites: List<String>, load: (String, String) -> String): String? =
        StreamLinkRefresh.findInFrames(found, StreamLinkRefresh.Page(page, html), sites) { src, parent ->
            StreamLinkRefresh.Page(src, load(src, parent))
        }?.url

    @Test fun uniqueRenewalKeepsItsEffectivePlayerAddress() {
        val found = "https://cdn.test/film42/master.m3u8?sig=aaaaaaaaaaaaaaaa&expires=1700000000&q=720"
        val fresh = found.replace("aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb").replace("1700", "1800")
        val html = "'$found'<iframe src='https://cdn.test/embed'><iframe src='/empty'>"
        val player = "https://cdn.test/player/redirect"
        val result = StreamLinkRefresh.findInFrames(found, StreamLinkRefresh.Page("https://outer.test/a", html),
            listOf("outer.test")) { src, _ ->
            if (src.endsWith("embed")) StreamLinkRefresh.Page(player, "'$fresh'")
            else StreamLinkRefresh.Page(src, "")
        }
        assertEquals(fresh, result?.url)
        assertEquals(player, result?.referer("https://frame.test/"))
    }

    @Test fun refreshedContextNeverIntroducesAnUnknownOriginOrLeaksTheFramePath() {
        val found = "https://cdn.test/index.m3u8"
        val frame = "https://player.test/"
        fun from(url: String) = StreamLinkRefresh.Match(found, url).referer(frame)
        assertEquals(frame, from("https://player.test/embed?personal=1"))
        assertNull(from("https://player.test:8443/embed"))
        assertNull(from("https://unknown.test/embed"))
        assertNull(from("https://name@cdn.test/embed"))
        assertNull(from("http://cdn.test/embed"))
        assertEquals("https://cdn.test/embed", from("https://cdn.test/embed#fragment"))
    }

    @Test fun nestedPlayerUsesItsParentAndSharesTheFrameBudget() {
        val page = "https://example.org/watch"
        val selected = "https://cdn.example.org/master.m3u8?sig=abc"
        val outer = "<iframe src='/embed/index'>"
        val frames = mutableListOf<Pair<String, String>>()
        val result = findInFrames(selected, page, outer, listOf("example.org")) { url, parent ->
            frames.add(url to parent)
            if (url.endsWith("index")) "<iframe src='/watch#again'><iframe src='https://other.test/a'><iframe src='player'>"
            else "<a href='$selected'>"
        }
        assertEquals(selected, result)
        val embed = "https://example.org/embed/index"
        assertEquals(listOf(embed to page, "https://example.org/embed/player" to embed), frames)
        var calls = 0
        assertNull(findInFrames(selected, page, outer, listOf("example.org")) { _, _ ->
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

    @Test fun onlyUniqueLaterSignaturesRetainTheSelection() {
        val old = "https://cdn.test/film42/master.m3u8?sig=aaaaaaaaaaaaaaaa&expires=1700000000&q=720"
        val fresh = old.replace("aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb").replace("1700", "1800")
        assertEquals(fresh, StreamLinkRefresh.findFresh(old, "'$fresh'"))
        assertEquals(fresh, StreamLinkRefresh.findFresh(old, "'$old' '$fresh'"))
        for (bad in listOf(fresh.replace("720", "1080"), fresh.replace("film42", "film43"),
            fresh.replace("cdn.test", "other.test"), fresh.replace("1800", "1600"), fresh.replace("1800", "1700"))) {
            assertNull(StreamLinkRefresh.findFresh(old, "'$bad'"))
        }
        val second = fresh.replace("1800", "1900")
        assertNull(StreamLinkRefresh.findFresh(old, "'$fresh' '$second'"))
        assertNull(findInFrames(old, "https://host.test/watch", "'$fresh'<iframe src='https://cdn.test/embed'>",
            listOf("host.test")) { _, _ -> "'$second'" })
        val path = "https://cdn.test/token/aaaaaaaaaaaaaaaa/film42/main.mpd?exp=1700000000"
        val renewed = path.replace("aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb").replace("1700", "1800")
        assertEquals(renewed, StreamLinkRefresh.findFresh(path, "'$renewed'"))
    }

    @Test fun completeDecoderCallsCanRenewTheSelectedSignature() {
        val old = "https://cdn.test/film42/master.m3u8?sig=aaaaaaaaaaaaaaaa&expires=1700000000&q=720"
        val fresh = old.replace("aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb").replace("1700", "1800")
        val encoded = java.net.URLEncoder.encode(fresh, "UTF-8")
        val base64 = java.util.Base64.getEncoder().encodeToString(fresh.toByteArray())
        assertEquals(fresh, StreamLinkRefresh.findFresh(old, """decodeURIComponent("$encoded")"""))
        assertEquals(fresh, StreamLinkRefresh.findFresh(old, "atob('$base64')"))
        assertNull(StreamLinkRefresh.findFresh(old, """decodeURIComponent("$encoded" + tail)"""))
        assertNull(StreamLinkRefresh.findFresh(old, """decoder.decodeURIComponent("$encoded")"""))
    }

    @Test fun encodedAndPlainRenewalsMustAgree() {
        val old = "https://cdn.test/film42/master.m3u8?sig=aaaaaaaaaaaaaaaa&expires=1700000000&q=720"
        val fresh = old.replace("aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb").replace("1700", "1800")
        val other = java.net.URLEncoder.encode(fresh.replace("1800", "1900"), "UTF-8")
        assertNull(StreamLinkRefresh.findFresh(old, """'$fresh' decodeURIComponent("$other")"""))
    }

    @Test fun encodedAndDoubleQuotedLinksHaveToIdentifyTheSameMedia() {
        val selected = "https://cdn.test/movie/index.m3u8"
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, "'https%3A%2F%2Fcdn.test%2Fmovie%2Findex.m3u8'"))
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, "'aHR0cHM6Ly9jZG4udGVzdC9tb3ZpZS9pbmRleC5tM3U4'"))
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, """}("0://1.2/3/4.5",36,6,"https|cdn|test|movie|index|m3u8".split("|")"""))
    }

    @Test fun crossSiteFramesMustMatchTheSelectedOriginAndGetOnlyTheParentOrigin() {
        val parent = "https://page.test/watch?personal=1"
        val player = "https://cdn.test/player"
        val found = "https://cdn.test/movie/index.m3u8"
        val visited = mutableListOf<String>()
        val page = "<iframe src='https://other.test/a'><iframe src='https://cdn.test:8080/wrong'><iframe src='$player'>"
        assertEquals(found, findInFrames(found, parent, page, listOf("page.test")) { src, _ ->
            visited.add(src)
            found
        })
        assertEquals(listOf(player), visited)
        assertEquals("https://page.test/", StreamLinkRefresh.referrerFor(parent, java.net.URL(player)))
        assertNull(StreamLinkRefresh.referrerFor(parent, java.net.URL("http://cdn.test/player")))
    }
}
