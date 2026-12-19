package com.maglev.engine.feeds

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.kxml2.io.KXmlParser
import org.xmlpull.v1.XmlPullParser
import java.io.StringReader

class FeedParserTest {
    private fun parse(xml: String, namespaceAware: Boolean = false): List<FeedItem> {
        val p = KXmlParser()
        if (namespaceAware) p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, true)
        p.setInput(StringReader(xml))
        return FeedParser.parse(p)
    }

    @Test fun rssWithMagnetLink() {
        val items = parse(
            """<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><link>https://x.test/</link>
            <item><title>Show S01E02 1080p</title><guid isPermaLink="false">g-1</guid>
            <link>magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</link></item>
            <item><title><![CDATA[Other & more]]></title><link>https://x.test/page/2</link>
            <enclosure url="https://x.test/t/2.torrent" type="application/x-bittorrent" length="1"/></item>
            </channel></rss>""",
        )
        assertEquals(2, items.size)
        assertEquals("Show S01E02 1080p", items[0].title)
        assertEquals("g-1", items[0].guid)
        assertEquals("magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", items[0].source)
        assertEquals("Other & more", items[1].title)
        assertEquals("https://x.test/page/2", items[1].guid) // no guid: link is the key
        assertEquals("https://x.test/t/2.torrent", items[1].source)
    }

    @Test fun rssItemWithOnlyAPageLinkHasNoSource() {
        val items = parse("<rss><channel><item><title>T</title><link>https://x.test/page</link></item></channel></rss>")
        assertEquals(1, items.size)
        assertNull(items[0].source)
    }

    @Test fun atomEntryWithEnclosureLink() {
        val items = parse(
            """<feed xmlns="http://www.w3.org/2005/Atom"><title>F</title><link href="https://x.test/feed"/>
            <entry><title>Frieren - 12 (1080p)</title><id>tag:x,1</id>
            <link rel="alternate" href="https://x.test/view/1"/>
            <link rel="enclosure" type="application/x-bittorrent" href="https://x.test/dl/1.torrent"/></entry>
            <entry><title>Magnet entry</title><id>tag:x,2</id><link href="magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"/></entry>
            </feed>""",
        )
        assertEquals(2, items.size)
        assertEquals("tag:x,1", items[0].guid)
        assertEquals("https://x.test/dl/1.torrent", items[0].source)
        assertEquals("magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", items[1].source)
    }

    @Test fun torznabMagnetAttrWinsOverEnclosure() {
        val items = parse(
            """<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel><item><title>Movie 2024</title>
            <guid>https://idx.test/details/9</guid><link>https://idx.test/details/9</link>
            <enclosure url="https://idx.test/dl/9" type="application/x-bittorrent"/>
            <torznab:attr name="seeders" value="12"/>
            <torznab:attr name="magneturl" value="magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc&amp;dn=Movie"/>
            </item></channel></rss>""",
        )
        assertEquals("magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc&dn=Movie", items[0].source)
    }

    @Test fun torznabInfohashBuildsMagnet() {
        val items = parse(
            """<rss xmlns:torznab="x"><channel><item><title>A B</title><guid>g</guid>
            <torznab:attr name="infohash" value="DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD"/></item></channel></rss>""",
        )
        assertEquals("magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&dn=A+B", items[0].source)
    }

    @Test fun invalidInfohashIsIgnored() {
        val items = parse("""<rss xmlns:torznab="x"><channel><item><title>A</title><guid>g</guid><torznab:attr name="infohash" value="zz"/></item></channel></rss>""")
        assertNull(items[0].source)
    }

    @Test fun nonTorrentEnclosureIsIgnored() {
        val items = parse("""<rss><channel><item><title>Podcast</title><guid>p</guid><enclosure url="https://x.test/a.mp3" type="audio/mpeg"/></item></channel></rss>""")
        assertNull(items[0].source)
    }

    @Test fun torrentMagnetUriExtracted() {
        val xml = """<rss version="2.0" xmlns:torrent="http://xmlns.ezrss.it/0.1/"><channel>
            <item><title>Show S01E03</title><guid>g-3</guid><link>https://x.test/show/3</link>
            <torrent:magnetURI>magnet:?xt=urn:btih:1111111111111111111111111111111111111111&amp;dn=Show</torrent:magnetURI></item>
            <item><title>Show S01E04</title><guid>g-4</guid><link>https://x.test/show/4</link>
            <magnetURI>magnet:?xt=urn:btih:2222222222222222222222222222222222222222</magnetURI></item>
            </channel></rss>"""
        for (ns in listOf(false, true)) {
            val items = parse(xml, namespaceAware = ns)
            assertEquals(2, items.size)
            assertEquals("magnet:?xt=urn:btih:1111111111111111111111111111111111111111&dn=Show", items[0].source)
            assertEquals("magnet:?xt=urn:btih:2222222222222222222222222222222222222222", items[1].source)
        }
    }

    @Test fun torrentMagnetUriWithCdata() {
        val xml = """<rss version="2.0" xmlns:torrent="http://xmlns.ezrss.it/0.1/"><channel>
            <item><title>Show S01E05</title><guid>g-5</guid>
            <torrent:magnetURI>
                <![CDATA[  magnet:?xt=urn:btih:3333333333333333333333333333333333333333&dn=Show+S01E05&tr=udp://tracker.test:80  ]]>
            </torrent:magnetURI></item>
            </channel></rss>"""
        for (ns in listOf(false, true)) {
            val items = parse(xml, namespaceAware = ns)
            assertEquals(1, items.size)
            assertEquals(
                "magnet:?xt=urn:btih:3333333333333333333333333333333333333333&dn=Show+S01E05&tr=udp://tracker.test:80",
                items[0].source,
            )
        }
    }

    @Test fun torrentMagnetUriWinsOverEnclosure() {
        val xml = """<rss version="2.0" xmlns:torrent="http://xmlns.ezrss.it/0.1/"><channel>
            <item><title>Movie 2025</title><guid>g-6</guid><link>https://x.test/movie/6</link>
            <enclosure url="https://x.test/dl/6.torrent" type="application/x-bittorrent"/>
            <torrent:magnetURI>magnet:?xt=urn:btih:4444444444444444444444444444444444444444</torrent:magnetURI></item>
            </channel></rss>"""
        val items = parse(xml, namespaceAware = true)
        assertEquals("magnet:?xt=urn:btih:4444444444444444444444444444444444444444", items[0].source)
    }

    @Test fun emptyOrInvalidMagnetUriFallsBackAndPreservesValidMagnet() {
        val xml = """<rss version="2.0" xmlns:torrent="http://xmlns.ezrss.it/0.1/" xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>
            <item><title>Empty falls back to enclosure</title><guid>g-7</guid>
            <enclosure url="https://x.test/dl/7.torrent" type="application/x-bittorrent"/>
            <torrent:magnetURI>   </torrent:magnetURI></item>
            <item><title>Invalid with no fallback</title><guid>g-8</guid><link>https://x.test/page/8</link>
            <torrent:magnetURI>https://x.test/not-a-magnet</torrent:magnetURI></item>
            <item><title>Invalid does not overwrite valid magnet</title><guid>g-9</guid>
            <torznab:attr name="magneturl" value="magnet:?xt=urn:btih:5555555555555555555555555555555555555555"/>
            <torrent:magnetURI>https://x.test/not-a-magnet</torrent:magnetURI>
            <torrent:magnetURI></torrent:magnetURI></item>
            <item><title>Second valid does not overwrite first valid magnet</title><guid>g-10</guid>
            <torrent:magnetURI>magnet:?xt=urn:btih:6666666666666666666666666666666666666666</torrent:magnetURI>
            <torrent:magnetURI>magnet:?xt=urn:btih:7777777777777777777777777777777777777777</torrent:magnetURI></item>
            </channel></rss>"""
        val items = parse(xml, namespaceAware = true)
        assertEquals(4, items.size)
        assertEquals("https://x.test/dl/7.torrent", items[0].source)
        assertNull(items[1].source)
        assertEquals("magnet:?xt=urn:btih:5555555555555555555555555555555555555555", items[2].source)
        assertEquals("magnet:?xt=urn:btih:6666666666666666666666666666666666666666", items[3].source)
    }

    @Test fun disallowedSchemesAndLocalPathsAreRejected() {
        val rssItems = parse(
            """<rss><channel>
            <item><title>File</title><guid>bad-file</guid><enclosure url="file:///tmp/canary.torrent" type="application/x-bittorrent"/></item>
            <item><title>Path</title><guid>bad-path</guid><link>/tmp/canary.torrent</link></item>
            <item><title>ContentLink</title><guid>bad-content-link</guid><link>content://com.maglev.test/canary.torrent</link></item>
            <item><title>Ftp</title><guid>bad-ftp</guid><enclosure url="ftp://example.com/a.torrent" type="application/x-bittorrent"/></item>
            <item><title>FallbackValid</title><guid>good-fallback</guid>
            <enclosure url="file:///tmp/canary.torrent" type="application/x-bittorrent"/>
            <enclosure url="https://x.test/good.torrent" type="application/x-bittorrent"/></item>
            <item><title>ValidHttp</title><guid>good-http</guid><link>http://x.test/a.torrent?token=1</link></item>
            </channel></rss>""",
        )
        assertEquals(6, rssItems.size)
        assertNull(rssItems[0].source)
        assertNull(rssItems[1].source)
        assertNull(rssItems[2].source)
        assertNull(rssItems[3].source)
        assertEquals("https://x.test/good.torrent", rssItems[4].source)
        assertEquals("http://x.test/a.torrent?token=1", rssItems[5].source)

        val atomItems = parse(
            """<feed xmlns="http://www.w3.org/2005/Atom">
            <entry><title>Content</title><id>bad-content</id><link rel="enclosure" href="content://com.maglev.test/canary.torrent"/></entry>
            <entry><title>FileAtom</title><id>bad-file-atom</id><link rel="enclosure" href="file:///tmp/canary.torrent"/></entry>
            <entry><title>BareAtom</title><id>bad-bare-atom</id><link href="/tmp/canary.torrent"/></entry>
            <entry><title>GoodAtom</title><id>good-atom</id><link rel="enclosure" href="https://x.test/dl/2.torrent"/></entry>
            <entry><title>GoodMagnet</title><id>good-magnet</id><link href="magnet:?xt=urn:btih:8888888888888888888888888888888888888888"/></entry>
            </feed>""",
        )
        assertEquals(5, atomItems.size)
        assertNull(atomItems[0].source)
        assertNull(atomItems[1].source)
        assertNull(atomItems[2].source)
        assertEquals("https://x.test/dl/2.torrent", atomItems[3].source)
        assertEquals("magnet:?xt=urn:btih:8888888888888888888888888888888888888888", atomItems[4].source)
    }

    @Test fun isAllowedSourceOnlyPermitsMagnetHttpHttps() {
        assertEquals(true, FeedParser.isAllowedSource("magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"))
        assertEquals(true, FeedParser.isAllowedSource("https://example.com/a.torrent"))
        assertEquals(true, FeedParser.isAllowedSource("HTTP://example.com/a.torrent"))
        assertEquals(false, FeedParser.isAllowedSource("file:///tmp/canary.torrent"))
        assertEquals(false, FeedParser.isAllowedSource("content://com.maglev.test/canary.torrent"))
        assertEquals(false, FeedParser.isAllowedSource("/tmp/canary.torrent"))
        assertEquals(false, FeedParser.isAllowedSource("javascript:alert(1)"))
        assertEquals(false, FeedParser.isAllowedSource(""))
        assertEquals(false, FeedParser.isAllowedSource(null))
    }
}
