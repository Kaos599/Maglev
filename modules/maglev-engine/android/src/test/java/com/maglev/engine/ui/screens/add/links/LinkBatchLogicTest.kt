package com.maglev.engine.ui.screens.add.links

import com.maglev.engine.share.LinkFinder
import com.maglev.engine.share.LinkFinder.FoundKind
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The pure decisions of Add Links, against the same words and rules as app/add-links.tsx,
 * utils/linkBatch.ts, utils/alreadyDownloaded.ts, utils/saveChoice.ts and utils/videoPlaylist.ts.
 */
class LinkBatchLogicTest {
    private fun found(
        text: String,
        isVideo: (String) -> Boolean = { false },
        isPlaylist: (String) -> Boolean = { false },
        isOwnNetwork: (String) -> Boolean = { false },
    ): List<LinkFinder.FoundLink> = LinkFinder.find(text, isVideo, isPlaylist, isOwnNetwork)

    /** The shared vectors: the same file LinkFinderTest runs under Gradle. */
    @Test
    fun `every fixture vector keeps its keys`() {
        val file = listOf("utils/linkBatch.fixture.json", "../../..//utils/linkBatch.fixture.json", "../utils/linkBatch.fixture.json")
            .map { File(it) }
            .firstOrNull { it.exists() } ?: error("linkBatch.fixture.json not found from ${File(".").absolutePath}")
        val vectors = JSONArray(file.readText())
        assertTrue(vectors.length() > 10)
        for (i in 0 until vectors.length()) {
            val o = vectors.getJSONObject(i)
            val want = o.getJSONArray("keys").let { a -> (0 until a.length()).map { a.getString(it) } }
            assertEquals(o.getString("label"), want, LinkFinder.keys(o.getString("text")))
        }
    }

    // --- the parser's richer answer ---------------------------------------------------------------

    @Test
    fun `a found link carries its kind name count and tick`() {
        val list = found(
            "https://e.com/f.zip https://e.com/f.zip?utm_source=x https://www.youtube.com/watch?v=x " +
                "https://e.com/a.torrent https://e.com/s.m3u8 https://e.com/r https://www.youtube.com/playlist?list=PL1 " +
                "ftp://x/y magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Film",
            isVideo = { it.contains("youtube.com/watch") },
            isPlaylist = { it.contains("playlist") },
        )
        assertEquals(listOf(FoundKind.FILE, FoundKind.VIDEO, FoundKind.TORRENT_FILE, FoundKind.STREAM, FoundKind.LINK, FoundKind.PLAYLIST, FoundKind.UNSUPPORTED, FoundKind.TORRENT), list.map { it.kind })
        assertEquals(2, list[0].times)
        assertEquals("f.zip", list[0].name)
        assertEquals("Film", list[7].name)
        assertTrue(list[7].ticked)
        assertFalse(found("0123456789abcdef0123456789abcdef01234567")[0].ticked)
    }

    @Test
    fun `own-network links are listed but never ticked`() {
        val list = found("http://192.168.1.2/a.zip", isOwnNetwork = { it.contains("192.168") })
        assertEquals(FoundKind.OWN_NETWORK, list[0].kind)
        assertFalse(list[0].ticked)
    }

    // --- rows ------------------------------------------------------------------------------------

    @Test
    fun `a row names its link and says where it goes`() {
        val magnet = found("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567")[0]
        assertEquals("Magnet link", nameOf(magnet))
        assertEquals("Magnet link", lineOf(magnet, have = false, serviceOn = false))
        assertEquals("Your saved service is on. Add this on its own.", lineOf(magnet, have = false, serviceOn = true))
        assertEquals("Already in Transfers", lineOf(magnet, have = true, serviceOn = true))
        val hash = found("0123456789abcdef0123456789abcdef01234567")[0]
        assertEquals("Torrent by info hash", nameOf(hash))
        assertEquals("Info hash. Tick it to add it as a torrent.", lineOf(hash, false, false))
        val file = found("https://e.com/a.zip")[0]
        assertEquals("a.zip", nameOf(file))
        assertEquals("File · e.com", lineOf(file, false, false))
        // A plain page has no line of its own: checked when added.
        assertEquals("Link · checked when added", lineOf(found("https://e.com/r")[0], false, false))
    }

    @Test
    fun `a repeated link shows once and its row says how many`() {
        val link = found("https://a.example/x https://a.example/x?utm_source=q")[0]
        assertEquals(2, link.times)
        assertEquals("a.example/x  2×", rowTitle(link))
        assertEquals("a.example/x, Link · checked when added", rowA11yLabel(link, lineOf(link, false, false)))
    }

    @Test
    fun `the service holds magnets back and the cap is the first rows`() {
        val links = found(
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567\nhttps://e.com/a.zip\nhttps://e.com/b.zip\n" +
                "89abcdef0123456789abcdef0123456789abcdef\nhttps://e.com/own.zip",
        )
        val rows = linkRows(links, haveKeys = setOf(links[2].key), serviceOn = true)
        assertFalse(rows[0].canTick)
        assertTrue(rows[1].canTick)
        assertTrue(rows[2].canTick) // already in Transfers, but it can still be ticked by hand
        assertFalse(rows[3].canTick) // a bare hash would join the torrent network too, so the service holds it back
        assertEquals(setOf(links[1].key, links[4].key), firstTicked(rows))
        assertEquals(setOf(links[1].key, links[4].key), selectAllKeys(rows))
        assertEquals(setOf(links[1].key), selectAllKeys(rows, cap = 1))
    }

    @Test
    fun `a tick past the cap is ignored and one can always be removed`() {
        val full = (1..LinkFinder.MAX_LINKS).map { "k$it" }.toSet()
        assertEquals(full, toggleTicked(full, "one more", true))
        assertEquals(full - "k1", toggleTicked(full, "k1", false))
        assertEquals(setOf("a"), toggleTicked(emptySet(), "a", true))
    }

    @Test
    fun `the filters split the rows three ways`() {
        val rows = linkRows(found("https://a.example/1 https://a.example/2"), emptySet(), serviceOn = false)
        val ticked = setOf(rows[0].link.key)
        assertEquals(rows, shownRows(rows, LinkFilter.ALL, ticked))
        assertEquals(listOf(rows[0]), shownRows(rows, LinkFilter.TICKED, ticked))
        assertEquals(listOf(rows[1]), shownRows(rows, LinkFilter.NOT_TICKED, ticked))
    }

    @Test
    fun `the counts line drops what has nothing to say`() {
        assertEquals("2 found · 1 ticked", countsLine(2, 1, 0, 0))
        assertEquals("3 found · 0 ticked · 2 already in Transfers · 1 can't be added", countsLine(3, 0, 2, 1))
        assertEquals("Only the first 500 are added", AddLinksCopy.capNote(LinkFinder.MAX_LINKS))
    }

    // --- the queue -------------------------------------------------------------------------------

    @Test
    fun `queue entries map each addable kind and leave the rest out`() {
        val links = found(
            "0123456789abcdef0123456789abcdef01234567\nhttps://e.com/a.torrent\nmagnet:?xt=urn:btih:89abcdef0123456789abcdef0123456789abcdef\n" +
                "https://www.youtube.com/watch?v=x\nhttps://e.com/s.m3u8\nhttps://e.com/f.zip\nhttps://e.com/r\n" +
                "https://www.youtube.com/playlist?list=PL1\nftp://x/y",
            isVideo = { it.contains("youtube.com/watch") },
            isPlaylist = { it.contains("playlist") },
        )
        val entries = buildQueueEntries(links)
        assertEquals(listOf("torrent", "torrent", "torrent", "video", "stream", "file", "link"), entries.map { it.kind })
        assertEquals("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567", entries[0].url)
        assertEquals("https://e.com/a.torrent", entries[1].url)
        assertEquals("https://e.com/f.zip", entries[5].url)
        assertEquals("f.zip", entries[5].title)
    }

    @Test
    fun `a queue title is trimmed and short, and never more entries than the cap`() {
        val many = (0 until 534).map { LinkFinder.FoundLink("https://example.com/f$it.zip", "k$it", FoundKind.FILE, null, 1, true) }
        assertEquals(LinkFinder.MAX_LINKS, buildQueueEntries(many).size)
        val named = buildQueueEntries(listOf(LinkFinder.FoundLink("https://e.com/f.zip", "k", FoundKind.FILE, "  f.zip ", 1, true)))
        assertEquals("f.zip", named[0].title)
        assertNull(buildQueueEntries(listOf(LinkFinder.FoundLink("https://e.com/f.zip", "k", FoundKind.FILE, null, 1, true)), titleOf = { "" })[0].title)
        assertEquals(200, buildQueueEntries(listOf(LinkFinder.FoundLink("https://e.com/f.zip", "k", FoundKind.FILE, "x".repeat(500), 1, true)))[0].title!!.length)
    }

    @Test
    fun `the queue request is the RN body`() {
        val entries = listOf(QueueEntry("file", "https://e.com/a.zip", "a.zip"))
        val plain = queueRequest(entries, "best", null, paused = false)
        assertEquals("Links", plain["title"])
        assertEquals("best", plain["quality"])
        assertFalse(plain.containsKey("audio"))
        assertFalse(plain.containsKey("folder"))
        assertEquals(false, plain["paused"])
        val audio = queueRequest(entries, "audio", "/storage/x", paused = true, audioFormat = "mp3", audioQuality = "best", mp3Bitrate = "variable")
        assertEquals(mapOf("audioFormat" to "mp3", "audioQuality" to "best", "mp3Bitrate" to "variable"), audio["audio"])
        assertEquals("/storage/x", audio["folder"])
        assertEquals(true, audio["paused"])
    }

    @Test
    fun `a shared list id is a plain file name`() {
        assertTrue(isSafeShareId("share-1_2"))
        assertFalse(isSafeShareId("../x"))
        assertFalse(isSafeShareId(""))
        assertFalse(isSafeShareId("a".repeat(65)))
    }

    // --- already in Transfers ---------------------------------------------------------------------

    @Test
    fun `the finished check keys one page`() {
        assertEquals("example.com/a", linkKey("https://www.example.com/a/?utm_source=x"))
        assertEquals("youtube.com/watch?v=1", linkKey("https://youtu.be/1"))
        assertEquals("x.com/u/status/1", linkKey("https://twitter.com/u/status/1?s=20"))
        assertEquals("", linkKey("not a link"))
    }

    @Test
    fun `a finished download is its page or its own queryless link`() {
        val page = DownloadFact("finished", "https://www.example.com/a", "")
        assertEquals(page, findFinishedDownload("https://example.com/a/", listOf(page)))
        val bare = DownloadFact("finished", null, "https://example.com/10Mb.dat")
        assertEquals(bare, findFinishedDownload("https://example.com/10Mb.dat", listOf(bare)))
        assertNull(findFinishedDownload("https://example.com/other.dat", listOf(bare)))
        // A link with a query is never matched against a shortened saved link.
        assertNull(findFinishedDownload("https://example.com/dl?id=1", listOf(DownloadFact("finished", null, "https://example.com/dl"))))
        assertNull(findFinishedDownload("https://example.com/a", listOf(page.copy(state = "downloading"))))
    }

    @Test
    fun `Transfers marks a torrent id, a video page and a finished download`() {
        val f = found(
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567\nhttps://example.com/a.zip\nhttps://example.com/b.zip\n" +
                "https://www.youtube.com/watch?v=x",
            isVideo = { it.contains("youtube.com/watch") },
        )
        val have = matchTransfers(
            f,
            listOf("0123456789ABCDEF0123456789abcdef01234567"),
            listOf(
                DownloadFact("downloading", null, "https://example.com/a.zip"),
                DownloadFact("finished", null, "https://example.com/b.zip"),
                DownloadFact("finished", "https://www.youtube.com/watch?v=x", ""),
            ),
        )
        assertEquals(setOf(f[0].key, f[2].key, f[3].key), have)
    }

    // --- Save to ---------------------------------------------------------------------------------

    @Test
    fun `a folder name is made safe`() {
        assertEquals("Videos", subfolderName("Videos"))
        assertEquals("ab", subfolderName("a/b"))
        assertEquals("ab", subfolderName("a..b"))
        assertEquals("x", subfolderName(" .x. "))
        assertEquals(64, subfolderName("x".repeat(80)).length)
    }

    @Test
    fun `a staged folder has no root and a name joins it`() {
        assertEquals("/storage/x", saveRoot("/storage/x", "posix"))
        assertNull(saveRoot("/storage/x", "staging"))
        assertEquals("/storage/x/Videos", saveFolder("/storage/x/", "Videos"))
        assertNull(saveFolder("/storage/x", " / "))
    }

    @Test
    fun `the choice in force follows the pick then the setting`() {
        assertEquals(SaveChoice.Auto, effectiveChoice(null, sortEnabled = true))
        assertEquals(SaveChoice.Default, effectiveChoice(null, sortEnabled = false))
        assertEquals(SaveChoice.Default, effectiveChoice(SaveChoice.Auto, sortEnabled = false))
        assertEquals(SaveChoice.Type("music"), effectiveChoice(SaveChoice.Type("music"), sortEnabled = false))
    }

    @Test
    fun `a queue folder is the download folder a type or the pick`() {
        val ctx = SaveContext("/storage/x", sortEnabled = true, mapOf("videos" to "Videos", "music" to "Music"))
        assertEquals(QueueFolder(null), queueFolder(SaveChoice.Auto, ctx))
        assertEquals(QueueFolder("/storage/x"), queueFolder(SaveChoice.Default, ctx))
        assertEquals(QueueFolder("/storage/x/Music"), queueFolder(SaveChoice.Type("music"), ctx))
        assertEquals(QueueFolder("/storage/y"), queueFolder(SaveChoice.Folder("/storage/y"), ctx))
        assertEquals(QueueFolder(null), queueFolder(SaveChoice.Default, ctx.copy(sortEnabled = false)))
        // A type can't be said while the download folder is staged.
        assertNull(queueFolder(SaveChoice.Type("music"), ctx.copy(root = null)))
    }

    @Test
    fun `the card preview is the destination and its note`() {
        val folders = mapOf("videos" to "Videos")
        assertEquals(SavePreview("Download/Maglev", "Straight into your download folder"), saveCardPreview(SaveChoice.Default, "/storage/emulated/0/Download/Maglev", folders, batch = true))
        assertEquals(SavePreview("Download/Maglev/Videos", "Sorted by type"), saveCardPreview(SaveChoice.Type("videos"), "/storage/emulated/0/Download/Maglev", folders, batch = true))
        assertEquals(SavePreview("Download/Maglev", "Each file goes in its type folder"), saveCardPreview(SaveChoice.Auto, "/storage/emulated/0/Download/Maglev", folders, batch = true))
        assertEquals(SavePreview("x/y", "Only for this download"), saveCardPreview(SaveChoice.Folder("/sdcard/x/y"), "Download/Maglev", folders, batch = true))
        assertTrue(sameChoice(SaveChoice.Type("videos"), SaveChoice.Type("videos")))
        assertFalse(sameChoice(SaveChoice.Type("videos"), SaveChoice.Type("music")))
        assertTrue(sameChoice(SaveChoice.Default, SaveChoice.Default))
    }

    // --- quality and mobile data -----------------------------------------------------------------

    @Test
    fun `a video page starts on the saved quality`() {
        assertEquals("audio", defaultPlaylistQuality("1080", "audio"))
        assertEquals("720p", defaultPlaylistQuality("ask", "video"))
        assertEquals("720p", defaultPlaylistQuality("720", "video"))
        assertEquals("480p", defaultPlaylistQuality("480", "video"))
        assertEquals("480p", defaultPlaylistQuality("360", "video"))
        assertEquals("best", defaultPlaylistQuality("1080", "video"))
        assertEquals("best", defaultPlaylistQuality(null, null))
        assertEquals("Videos 720p", videosPart(hasVideo = true, quality = "720p"))
        assertNull(videosPart(hasVideo = false, quality = "720p"))
    }

    @Test
    fun `the mobile data line says nothing when there is nothing to say`() {
        assertNull(AddLinksCopy.mobileDataCountLine(onMetered = false, wifiOnly = false, n = 3))
        assertEquals("This waits for Wi-Fi.", AddLinksCopy.mobileDataCountLine(onMetered = true, wifiOnly = true, n = 3))
        assertNull(AddLinksCopy.mobileDataCountLine(onMetered = true, wifiOnly = false, n = 0))
        assertEquals(
            "You're on mobile data. 3 links. Each size is known once it's checked.",
            AddLinksCopy.mobileDataCountLine(onMetered = true, wifiOnly = false, n = 3),
        )
        assertEquals(
            "You're on mobile data. 1 link. Each size is known once it's checked.",
            AddLinksCopy.mobileDataCountLine(onMetered = true, wifiOnly = false, n = 1),
        )
    }

    @Test
    fun `the options row joins what applies`() {
        assertEquals("Options · Download/Maglev · Start now", AddLinksCopy.optionsRow("Download/Maglev", null, false))
        assertEquals("Options · Download/Maglev · Videos 720p · Add paused", AddLinksCopy.optionsRow("Download/Maglev", "Videos 720p", true))
    }
}
