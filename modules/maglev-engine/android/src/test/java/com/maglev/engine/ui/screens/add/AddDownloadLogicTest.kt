package com.maglev.engine.ui.screens.add

import com.maglev.engine.util.Bytes
import com.maglev.engine.videosites.VideoHosts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure rules of Add a link: link parsing and classification, the name checks, the button
 * states, the lines, and the engine-answer mappings. Every expected value is the one the React
 * Native source gives (the TS functions named in AddDownloadLogic.kt and downloadLink.ts), and
 * scripts/test-compose-add.js keeps the copy beside it.
 */
class AddDownloadLogicTest {
    private val hosts =
        VideoHosts.parse(
            """
            {"hosts":[
              {"host":"youtube.com","name":"YouTube","path":"^/(watch|shorts|live)","list":"^/playlist"},
              {"host":"music.youtube.com","name":"YouTube Music","path":"^/(watch|playlist)","music":true,"list":"^/playlist"},
              {"host":"soundcloud.com","name":"SoundCloud","path":"^/[^/]+/[^/]+","music":true,"list":"^/[^/]+/sets/"},
              {"host":"instagram.com","name":"Instagram","path":"^/(p|reel)/"},
              {"host":"example.com","name":"Example","path":"^/v/"}
            ]}
            """.trimIndent(),
        )

    private val hash = "a".repeat(40)

    // --- bytes ---------------------------------------------------------------------------------

    @Test
    fun `bytes read like formatBytes`() {
        assertEquals("0 B", Bytes.format(0))
        assertEquals("1 B", Bytes.format(1))
        assertEquals("1023 B", Bytes.format(1023))
        assertEquals("1.0 KB", Bytes.format(1024))
        assertEquals("1.5 KB", Bytes.format(1536))
        assertEquals("1.0 MB", Bytes.format(1048576))
        assertEquals("100 MB", Bytes.format(104857600))
        // 1023.5 KB would read as 1024 KB: it is 1.0 MB instead.
        assertEquals("1.0 MB", Bytes.format(1048064))
        assertEquals("~1.5 KB", Bytes.sizeLabel(1536, false))
        assertEquals("1.5 KB", Bytes.sizeLabel(1536, true))
    }

    // --- links ---------------------------------------------------------------------------------

    @Test
    fun `only one http or https link with a host is a download link`() {
        for (good in listOf("https://x.test/a.zip", "http://x.test:8080/a/b.bin?token=1", "HTTPS://X.TEST/Path")) {
            assertEquals(good, parseDownloadUrl(good))
        }
        for (bad in listOf("ftp://x.test/a", "magnet:?xt=urn:btih:abc", "file:///etc/passwd", "x.test/a.zip", "", "https://", "https:///a", "https://x.test/a b")) {
            assertNull(bad, parseDownloadUrl(bad))
        }
        assertTrue(isDownloadLink("https://x.test/movie.mkv"))
        assertTrue(!isDownloadLink("https://x.test/a.torrent"))
        assertTrue(!isDownloadLink("https://x.test/a.torrent?x=1"))
    }

    @Test
    fun `a torrent source is a magnet or a torrent link`() {
        assertTrue(isTorrentSource("magnet:?xt=urn:btih:$hash"))
        assertTrue(isTorrentSource("https://x.test/a.torrent?x=1"))
        assertTrue(!isTorrentSource("https://x.test/a.zip"))
        assertTrue(!isTorrentSource("not a link"))
    }

    @Test
    fun `normalize keeps a magnet, finds the first web link, else trims`() {
        assertEquals("magnet:?xt=urn:btih:$hash", normalizeIncoming("  magnet:?xt=urn:btih:$hash "))
        assertEquals("https://x.test/a.zip", normalizeIncoming("Look at this: https://x.test/a.zip, nice"))
        assertEquals("plain words", normalizeIncoming("  plain words  "))
        assertNull(extractHttpUrl("no links here"))
        assertEquals("https://x.test/a.zip", extractHttpUrl("Look at this: https://x.test/a.zip, nice"))
    }

    @Test
    fun `a bare hash becomes a magnet, in hex`() {
        assertEquals("magnet:?xt=urn:btih:$hash", infoHashMagnet(hash))
        // 32 base32 letters decode to 40 hex characters, lower case.
        val base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val magnet = infoHashMagnet(base32)
        assertTrue(magnet != null && Regex("^magnet:\\?xt=urn:btih:[0-9a-f]{40}$").matches(magnet!!))
        assertNull(infoHashMagnet("a hash in a longer text $hash"))
        assertNull(infoHashMagnet("zzzz"))
    }

    @Test
    fun `classify follows submit's order`() {
        assertEquals(Incoming.TORRENT, classifyIncoming("magnet:?xt=urn:btih:$hash", hosts))
        assertEquals(Incoming.TORRENT, classifyIncoming("https://x.test/a.torrent", hosts))
        assertEquals(Incoming.TORRENT_HASH, classifyIncoming(hash, hosts))
        assertEquals(Incoming.NOT_A_LINK, classifyIncoming("not a link", hosts))
        assertEquals(Incoming.CLOUD_SHARE, classifyIncoming("https://drive.google.com/file/d/1234567890abc/view", hosts))
        assertEquals(Incoming.PLAYLIST, classifyIncoming("https://youtube.com/playlist?list=PL123", hosts))
        assertEquals(Incoming.MUSIC, classifyIncoming("https://music.youtube.com/watch?v=abc", hosts))
        assertEquals(Incoming.VIDEO, classifyIncoming("https://youtube.com/watch?v=abc", hosts))
        assertEquals(Incoming.FILE, classifyIncoming("https://x.test/a.zip", hosts))
        // A cloud share is never sent to the video read, whatever its host list says.
        assertEquals(Incoming.CLOUD_SHARE, classifyIncoming("https://drive.google.com/file/d/1234567890abc/view", hosts))
    }

    @Test
    fun `the field is empty, typing, valid or invalid`() {
        assertEquals(LinkField.EMPTY, linkField("   ", null))
        assertEquals(LinkField.INVALID, linkField("x", AddDownloadCopy.invalidLink))
        assertEquals(LinkField.VALID, linkField("https://x.test/a.zip", null))
        assertEquals(LinkField.VALID, linkField("magnet:?xt=urn:btih:$hash", null))
        assertEquals(LinkField.TYPING, linkField("half a li", null))
        assertTrue(canSubmit(" x "))
        assertTrue(!canSubmit("   "))
    }

    // --- names ---------------------------------------------------------------------------------

    @Test
    fun `splitName keeps a real extension only`() {
        assertEquals(NameParts("movie.final", ".mp4"), splitName("movie.final.mp4"))
        assertEquals(NameParts("archive.tar", ".gz"), splitName("archive.tar.gz"))
        assertEquals(NameParts("noext", ""), splitName("noext"))
        assertEquals(NameParts(".hidden", ""), splitName(".hidden"))
        assertEquals(NameParts("a.verylongextension", ""), splitName("a.verylongextension"))
        assertEquals(NameParts("a.b c", ""), splitName("a.b c"))
    }

    @Test
    fun `a name needs text and no slash`() {
        assertEquals(NameProblem.EMPTY, baseNameProblem("   "))
        assertEquals(NameProblem.SLASH, baseNameProblem("a/b"))
        assertEquals(NameProblem.SLASH, baseNameProblem("a\\b"))
        assertNull(baseNameProblem("ok.mkv"))
        assertEquals(AddDownloadCopy.enterFileName, nameError(NameProblem.EMPTY))
        assertEquals(AddDownloadCopy.slashFileName, nameError(NameProblem.SLASH))
        assertNull(nameError(null))
    }

    // --- buttons -------------------------------------------------------------------------------

    @Test
    fun `start is disabled by space, the name and a queued add`() {
        assertEquals(ActionState(enabled = true), startButton(adding = false, queuedAdd = false, doesntFit = false, nameInvalid = false, saveBlocked = false))
        assertEquals(ActionState(enabled = false), startButton(false, false, doesntFit = true, false, false))
        assertEquals(ActionState(enabled = false), startButton(false, false, false, nameInvalid = true, false))
        assertEquals(ActionState(enabled = false), startButton(false, false, false, false, saveBlocked = true))
        // A normal add morphs the button; a queued one disables Start instead.
        assertEquals(ActionState(enabled = true, morphed = true), startButton(true, false, false, false, false))
        assertEquals(ActionState(enabled = false, morphed = false), startButton(true, queuedAdd = true, false, false, false))
    }

    @Test
    fun `queue spins for a queued add and stops for a normal one`() {
        assertEquals(ActionState(enabled = true), queueButton(adding = false, queuedAdd = false, nameInvalid = false, saveBlocked = false))
        assertEquals(ActionState(enabled = true, loading = true), queueButton(true, queuedAdd = true, false, false))
        assertEquals(ActionState(enabled = false), queueButton(true, queuedAdd = false, false, false))
        assertEquals(ActionState(enabled = false), queueButton(false, false, nameInvalid = true, false))
        assertEquals(ActionState(enabled = false), queueButton(false, false, false, saveBlocked = true))
    }

    // --- lines ---------------------------------------------------------------------------------

    @Test
    fun `the mobile-data line says what it costs or that it waits`() {
        assertNull(mobileDataLine(onMetered = false, wifiOnly = false, sizeBytes = 1000))
        assertEquals(AddDownloadCopy.waitsForWifi, mobileDataLine(true, wifiOnly = true, sizeBytes = null))
        assertNull(mobileDataLine(true, false, sizeBytes = null))
        assertNull(mobileDataLine(true, false, sizeBytes = 0))
        assertEquals("You're on mobile data. This is 1.0 KB.", mobileDataLine(true, false, sizeBytes = 1024))
        assertEquals("You're on mobile data. This is ~1.5 KB.", mobileDataLine(true, false, sizeBytes = 1536, exact = false))
    }

    @Test
    fun `the recognised line names the site and what the page is`() {
        assertNull(recognisedLine("", hosts))
        assertNull(recognisedLine("magnet:?xt=urn:btih:$hash", hosts))
        assertNull(recognisedLine("two words", hosts))
        assertEquals("Recognized: YouTube video", recognisedLine("youtube.com/watch?v=abc", hosts))
        assertEquals("Recognized: YouTube Music song", recognisedLine("https://music.youtube.com/watch?v=abc", hosts))
        assertEquals("Recognized: SoundCloud album or playlist", recognisedLine("https://soundcloud.com/a/sets/b", hosts))
        assertEquals("Recognized: Instagram post", recognisedLine("https://instagram.com/p/x", hosts))
        assertEquals("Recognized: Google Drive file", recognisedLine("https://drive.google.com/file/d/1234567890abc/view", hosts))
        assertEquals("Recognized: Link to example.org", recognisedLine("https://example.org/a", hosts))
    }

    // --- answers and errors --------------------------------------------------------------------

    @Test
    fun `a probe answer keeps the fields the screen reads`() {
        val ok = probeAnswerOf(mapOf("ok" to true, "name" to "a.zip", "size" to 10L, "resumable" to true, "urlDisplay" to "https://x.test/a.zip"))
        assertEquals(ProbeAnswer(true, name = "a.zip", size = 10L, resumable = true, urlDisplay = "https://x.test/a.zip"), ok)
        val bad = probeAnswerOf(mapOf("ok" to false, "code" to "NETWORK", "message" to "No network", "httpStatus" to 404))
        assertEquals(ProbeAnswer(false, code = "NETWORK", message = "No network", httpStatus = 404), bad)
    }

    @Test
    fun `add and read answers keep the failure envelope`() {
        assertEquals(AddAnswer(true, id = "dl_1"), addAnswerOf(mapOf("ok" to true, "id" to "dl_1")))
        assertEquals(AddAnswer(false, code = "DUPLICATE", message = "Already there"), addAnswerOf(mapOf("ok" to false, "code" to "DUPLICATE", "message" to "Already there")))
        val read = siteReadAnswerOf(
            mapOf(
                "ok" to false,
                "code" to "SITE_NEEDS_LOGIN",
                "message" to "Sign in",
                "details" to mapOf("site" to "youtube.com", "source" to "browser"),
            ),
        )
        assertEquals(SiteReadAnswer(false, code = "SITE_NEEDS_LOGIN", message = "Sign in", site = "youtube.com", source = "browser"), read)
        val good = siteReadAnswerOf(mapOf("ok" to true, "json" to "{}", "signIn" to mapOf("used" to true)))
        assertEquals(SiteReadAnswer(true, json = "{}", signInUsed = true), good)
    }

    @Test
    fun `a probe error offers what can change it`() {
        assertEquals(ErrorView(AddDownloadCopy.noConnectionBody, ErrorPrimary.RETRY, AddDownloadCopy.noConnection), probeErrorView("NETWORK", null, null))
        assertEquals(ErrorPrimary.BLOCKED, probeErrorView("BLOCKED", null, null).primary)
        assertEquals(ErrorPrimary.ALLOW_DEVICE, probeErrorView("LAN_ADDRESS", null, null).primary)
        assertEquals(ErrorPrimary.PASTE_ANOTHER, probeErrorView("NOT_A_FILE", null, null).primary)
        assertEquals(ErrorPrimary.PASTE_ANOTHER, probeErrorView("HTTP_STATUS", "Not found", 404).primary)
        assertEquals(ErrorPrimary.RETRY, probeErrorView("HTTP_STATUS", "Server error", 503).primary)
        assertEquals(ErrorPrimary.PASTE_ANOTHER, probeErrorView("SHARE_FOLDER", "A folder", null).primary)
        assertEquals(ErrorView("The engine said this", ErrorPrimary.RETRY), probeErrorView("STALLED", "The engine said this", null))
        assertEquals(ErrorView(AddDownloadCopy.somethingWentWrong, ErrorPrimary.RETRY), probeErrorView(null, null, null))
        assertEquals(AddDownloadCopy.siteNoVideo, siteMessage("SITE_NO_VIDEO"))
        assertEquals(AddDownloadCopy.siteFailed, siteMessage("SOMETHING_NEW"))
    }

    @Test
    fun `a stopped engine says why in plain words`() {
        assertTrue(isEngineStopped(AddAnswer(false, code = "NOT_INITIALIZED")))
        assertTrue(!isEngineStopped(AddAnswer(false, code = "DUPLICATE")))
        assertEquals(AddDownloadCopy.stoppedNoReason, engineStoppedBody(AddAnswer(false, code = "NOT_INITIALIZED", message = "The download engine isn't running yet")))
        assertEquals("Disk full", engineStoppedBody(AddAnswer(false, code = "NOT_INITIALIZED", message = "Disk full")))
        assertEquals(AddDownloadCopy.startDownloadFailed, startFailureText(AddAnswer(false, code = "INTERNAL")))
    }
}
