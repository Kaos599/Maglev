package com.maglev.engine.ui.screens.choosevideos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure decisions of Choose Videos against the RN functions they mirror: the playlist parse
 * and its lines, the picker's quality and range, the queue's counts, summary and retry rules,
 * and the sign-in block's words and buttons.
 */
class ChooseVideosLogicTest {
    private val video = playlistCopy(music = false)
    private val songs = playlistCopy(music = true)

    // --- the picker ---------------------------------------------------------------------------------

    @Test
    fun `a music list says songs and a video list says videos`() {
        assertEquals("Choose videos", video.title)
        assertEquals("Choose songs", songs.title)
        assertEquals("Reading the list…", songs.reading)
        assertEquals("Download 1 video", video.download(1))
        assertEquals("Download 3 videos", video.download(3))
        assertEquals("Download 1 song", songs.download(1))
        assertEquals("Download 2 songs", songs.download(2))
        assertEquals("Pick at least one song", songs.pickAtLeastOne)
        assertEquals("Pick at least one video", video.pickAtLeastOne)
        assertTrue(songs.capNote(500, 501).contains("songs are added"))
        assertTrue(video.capNote(500, 501).contains("videos are added"))
    }

    @Test
    fun `the cap note groups thousands by hand, like toLocaleString en-US`() {
        assertEquals("500", thousands(500))
        assertEquals("1,000", thousands(1000))
        assertEquals("1,234,567", thousands(1234567))
        assertEquals("-1,200", thousands(-1200))
        assertEquals("Only the first 500 of 1,200 videos are added at once. Pick the rest again afterwards.", video.capNote(500, 1200))
    }

    @Test
    fun `the starting quality follows the setting, the type and the music list`() {
        assertEquals(PlaylistQuality.Audio, defaultPlaylistQuality("1080", "audio", false))
        assertEquals(PlaylistQuality.Audio, defaultPlaylistQuality("1080", "video", true))
        assertEquals(PlaylistQuality.P720, defaultPlaylistQuality("ask", "video", false))
        assertEquals(PlaylistQuality.P720, defaultPlaylistQuality("720", "video", false))
        assertEquals(PlaylistQuality.P480, defaultPlaylistQuality("480", "video", false))
        assertEquals(PlaylistQuality.P480, defaultPlaylistQuality("360", "video", false))
        assertEquals(PlaylistQuality.Best, defaultPlaylistQuality("1080", "video", false))
        assertEquals(PlaylistQuality.Best, defaultPlaylistQuality("2160", "video", false))
        assertEquals(PlaylistQuality.Best, defaultPlaylistQuality(null, null, false))
    }

    @Test
    fun `the quality chips keep the RN order and labels`() {
        val options = qualityOptions(video)
        assertEquals(listOf(PlaylistQuality.Best, PlaylistQuality.P720, PlaylistQuality.P480, PlaylistQuality.Audio), options.map { it.first })
        assertEquals(listOf("Best", "720p", "480p", "Audio only"), options.map { it.second })
    }

    @Test
    fun `a duration reads m ss or h mm ss and an unknown one is empty`() {
        assertEquals("", formatPlaylistDuration(null))
        assertEquals("", formatPlaylistDuration(0))
        assertEquals("", formatPlaylistDuration(-5))
        assertEquals("0:45", formatPlaylistDuration(45))
        assertEquals("3:05", formatPlaylistDuration(185))
        assertEquals("1:02:03", formatPlaylistDuration(3723))
    }

    @Test
    fun `a playlist number is two digits at least, as wide as the list`() {
        assertEquals("01", playlistNumber(1, 9))
        assertEquals("001", playlistNumber(1, 100))
        assertEquals("100", playlistNumber(100, 100))
        assertEquals("0007", playlistNumber(7, 1200))
    }

    @Test
    fun `a range is every index between from and to, or null`() {
        assertEquals(listOf(0, 1, 2), rangeIndexes("1", "3", 5))
        assertEquals(listOf(4), rangeIndexes(" 5 ", "5", 5))
        assertNull(rangeIndexes("", "3", 5))
        assertNull(rangeIndexes("0", "3", 5))
        assertNull(rangeIndexes("3", "1", 5))
        assertNull(rangeIndexes("1", "6", 5))
        assertNull(rangeIndexes("1.5", "3", 5))
        assertNull(rangeIndexes("a", "3", 5))
    }

    @Test
    fun `the range error shows only once a field has something in it`() {
        assertNull(rangeError("", "", 10, video))
        assertNull(rangeError("1", "3", 10, video))
        assertEquals("Use numbers from 1 to 10, with From first.", rangeError("3", "1", 10, video))
        assertEquals("Use numbers from 1 to 10, with From first.", rangeError("1", "", 10, video))
    }

    @Test
    fun `showing first needs more pages and a known total`() {
        assertEquals("Showing the first 2 of 250", showingFirst(2, more = true, total = 250, video))
        assertNull(showingFirst(2, more = false, total = 250, video))
        assertNull(showingFirst(2, more = true, total = null, video))
    }

    // --- reading the playlist -----------------------------------------------------------------------

    @Test
    fun `a playlist page parses its title, count, next and entries`() {
        val info = buildPlaylistInfo(
            """
            {"id":"PL1","title":"  My list  ","webpage_url":"https://y.com/playlist?list=PL1",
             "playlist_count":42,"truncated":true,"next":101,
             "entries":[
               {"id":"a","title":"One","url":"https://y.com/watch?v=a","duration":185,"thumbnail":"https://i.ytimg.com/a.jpg"},
               {"id":"b","title":"Two","url":"https://y.com/watch?v=b","duration":0,"thumbnail":"http://plain/b.jpg"},
               {"id":"c","title":"[Private video]","url":"https://y.com/watch?v=c"},
               {"id":"d","title":"Gone","url":"https://y.com/watch?v=d","availability":"private"},
               {"id":"e","title":"Same","url":"https://y.com/watch?v=a"}
             ]}
            """.trimIndent(),
        )!!
        assertEquals("PL1", info.id)
        assertEquals("My list", info.title)
        assertEquals("https://y.com/playlist?list=PL1", info.url)
        assertEquals(42, info.total)
        assertTrue(info.truncated)
        assertEquals(101, info.next)
        assertEquals(listOf("One", "Two"), info.entries.map { it.title })
        assertEquals(185, info.entries[0].durationSec)
        assertEquals("https://i.ytimg.com/a.jpg", info.entries[0].thumbnail)
        assertNull(info.entries[1].durationSec)
        assertNull(info.entries[1].thumbnail)
    }

    @Test
    fun `a title that cleans to nothing falls back to Playlist and the id`() {
        assertEquals("Playlist 9", buildPlaylistInfo("""{"id":9,"title":"https://x/y"}""")!!.title)
        assertEquals("Playlist", buildPlaylistInfo("{\"title\":\"\\u0001\"}")!!.title)
    }

    @Test
    fun `an entry with no title gets a readable one, never an id`() {
        // A SoundCloud-style slug is spelled out; a YouTube watch link is a page kind, so it counts.
        assertEquals("Anabasis I", fallbackEntryTitle("https://soundcloud.com/artist/anabasis-i", 3, music = true))
        assertEquals("Song 3", fallbackEntryTitle("https://youtube.com/watch?v=abcdef", 3, music = true))
        assertEquals("Video 3", fallbackEntryTitle("https://youtube.com/watch?v=abcdef", 3, music = false))
        assertEquals("Song 2", fallbackEntryTitle("https://youtube.com/watch", 2, music = true))
    }

    @Test
    fun `a broken JSON reads as null`() {
        assertNull(buildPlaylistInfo(null))
        assertNull(buildPlaylistInfo("not json"))
        assertNull(buildPlaylistInfo("[1,2]"))
        assertEquals(0, buildPlaylistInfo("{}")!!.entries.size)
    }

    @Test
    fun `cleanTitle keeps the TS rule`() {
        assertEquals("My video", cleanPlaylistTitle("  My video  "))
        assertEquals("see here", cleanPlaylistTitle("see https://x/y here"))
        assertEquals("a_b", cleanPlaylistTitle("a/b"))
        assertEquals("ab", cleanPlaylistTitle("a\u200Bb"))
        assertEquals("one two", cleanPlaylistTitle("one   two"))
        assertEquals("a_b", cleanPlaylistTitle("a__b"))
    }

    // --- the queue ----------------------------------------------------------------------------------

    private fun queueMap(
        state: String = "running",
        entries: List<Map<String, Any?>> = emptyList(),
        extra: Map<String, Any?> = emptyMap(),
    ): Map<String, Any?> =
        mapOf(
            "id" to "q1",
            "title" to "List",
            "pageUrl" to "https://y.com/list",
            "state" to state,
            "total" to entries.size,
            "done" to entries.count { it["result"] != "waiting" },
            "entries" to entries,
        ) + extra

    private fun row(result: String, code: String? = null, kind: String? = null) =
        mapOf("id" to "e$result$code", "title" to "T", "url" to "https://y.com/$result", "result" to result, "code" to code, "kind" to kind)

    @Test
    fun `a queue map reads its fields and defaults the missing ones`() {
        val q = queueOf(
            queueMap(
                entries = listOf(row("added")),
                extra =
                    mapOf(
                        "batch" to true,
                        "counts" to mapOf("added" to 2, "failed" to 1, "timeout" to 3, "waiting" to 4),
                        "stoppedSites" to mapOf("a.com" to "SITE_RATE_LIMITED"),
                        "listStoppedBy" to "SITE_RATE_LIMITED",
                        "listStoppedSite" to "youtube.com",
                        "stoppedWhy" to "other",
                        "usesAccount" to true,
                        "quality" to "audio",
                        "audio" to mapOf("audioFormat" to "mp3", "audioQuality" to "128", "mp3Bitrate" to "192"),
                    ),
            ),
        )
        assertEquals("q1", q.id)
        assertEquals("running", q.state)
        assertTrue(q.batch)
        assertTrue(q.running)
        assertFalse(q.settled)
        assertEquals(QueueCounts(added = 2, failed = 1, timeout = 3, waiting = 4), q.counts)
        assertEquals(mapOf("a.com" to "SITE_RATE_LIMITED"), q.stoppedSites)
        assertEquals("SITE_RATE_LIMITED", q.listStoppedBy)
        assertEquals("youtube.com", q.listStoppedSite)
        assertEquals("other", q.stoppedWhy)
        assertTrue(q.usesAccount)
        assertEquals(AudioSnapshot("mp3", "128", "192"), q.audio)
        assertEquals(1, q.entries.size)
        assertEquals("added", q.entries[0].result)
    }

    @Test
    fun `a batch is live while it waits for Wi-Fi and while it undoes`() {
        for (state in listOf("running", "waitingNetwork", "undoing")) assertTrue(queueOf(queueMap(state = state)).running)
        for (state in listOf("done", "stopped", "full", "undone", "paused")) assertFalse(queueOf(queueMap(state = state)).running)
    }

    @Test
    fun `the counts separate added, already and not added`() {
        val entries = listOf(qe("added"), qe("added"), qe("duplicate"), qe("failed"), qe("timeout"), qe("listStopped"), qe("waiting"))
        assertEquals(2, addedCount(entries))
        assertEquals(1, alreadyCount(entries))
        assertEquals(3, notAddedCount(entries))
    }

    @Test
    fun `a done list retries the failures and a stopped list everything not added`() {
        val entries = listOf(qe("added"), qe("duplicate"), qe("failed"), qe("timeout"), qe("listStopped"), qe("waiting"), qe("failed", "SITE_BLOCKS_READER"))
        assertEquals(listOf("failed", "timeout", "listStopped"), retryableEntries(entries, "done").map { it.result })
        assertEquals(listOf("failed", "timeout", "listStopped", "waiting"), retryableEntries(entries, "stopped").map { it.result })
    }

    private fun qe(result: String, code: String? = null) = QueueEntry("e$result$code", "T", "https://y.com/$result", null, result, code)

    @Test
    fun `an entry's label is its result word or the read's own error`() {
        assertEquals("Added", entryResultLabel(QueueEntry("1", "T", "u", null, "added", null), playlistResultLabels(video)))
        assertEquals("Couldn't read this video. Try again.", entryResultLabel(QueueEntry("1", "T", "u", null, "failed", null), playlistResultLabels(video)))
        assertEquals("Connect to the internet, then try again.", entryResultLabel(QueueEntry("1", "T", "u", null, "failed", "NETWORK"), playlistResultLabels(video)))
        // A batch's file failure has no video words of its own: the kind's line is used.
        assertEquals("Couldn't download this file. Try again.", entryResultLabel(QueueEntry("1", "T", "u", "file", "failed", "HTTP_STATUS"), playlistResultLabels(video), linkBatchCopy.failedByKind))
        assertEquals("Couldn't read this video. Try again.", entryResultLabel(QueueEntry("1", "T", "u", "file", "failed", "HTTP_STATUS"), playlistResultLabels(video)))
        assertEquals("", entryResultLabel(QueueEntry("1", "T", "u", null, "else", null), playlistResultLabels(video)))
    }

    @Test
    fun `a batch failure prefers its own reason and falls back`() {
        assertEquals(linkBatchCopy.notAFile, batchFailureLabel("NOT_A_FILE"))
        assertEquals(linkBatchCopy.notAFile, batchFailureLabel("NOT_A_FILE_NO_VIDEO"))
        assertEquals("This page doesn't exist (404).", batchFailureLabel("HTTP_404"))
        assertNull(batchFailureLabel("WEIRD"))
        assertNull(batchFailureLabel(null))
    }

    @Test
    fun `a playlist's headline counts while running and summarizes after`() {
        val running = queueOf(queueMap(state = "running", entries = listOf(row("added"), row("waiting"))).plus("done" to 1).plus("total" to 4))
        assertEquals("Adding 2 of 4…", queueHeadline(running, video))
        val done = queueOf(queueMap(state = "done", entries = listOf(row("added"), row("failed"))))
        assertEquals("Added 1 of 2. 1 couldn't be downloaded.", queueHeadline(done, video))
        val full = queueOf(queueMap(state = "full", entries = listOf(row("added"), row("no_space"))))
        assertEquals("Storage full. Added 1 of 2.", queueHeadline(full, video))
        val stopped = queueOf(queueMap(state = "stopped", entries = listOf(row("added"), row("stopped"))))
        assertEquals("Stopped. Added 1 of 2.", queueHeadline(stopped, video))
        val dup = queueOf(queueMap(state = "done", entries = listOf(row("added"), row("duplicate"))))
        assertEquals("Added 1 of 2. 1 already in Maglev.", queueHeadline(dup, video))
    }

    @Test
    fun `a batch's headline follows its counts and state`() {
        val running = queueOf(queueMap(state = "running", entries = listOf(row("added")), extra = mapOf("batch" to true, "total" to 5, "counts" to mapOf("waiting" to 3))))
        assertEquals("Adding links: 2 of 5", queueHeadline(running, video))
        val undone = queueOf(queueMap(state = "undone", extra = mapOf("batch" to true)))
        assertEquals("Removed the links you added.", queueHeadline(undone, video))
        val undoing = queueOf(queueMap(state = "undoing", extra = mapOf("batch" to true)))
        assertEquals("Removing the links you added", queueHeadline(undoing, video))
        val done = queueOf(queueMap(state = "done", extra = mapOf("batch" to true, "counts" to mapOf("added" to 2, "failed" to 1, "timeout" to 1))))
        assertEquals("Added 2 of 0. 2 couldn't be added.", queueHeadline(done, video))
    }

    @Test
    fun `a stopped list names its reason, and a batch names each site`() {
        val rate = queueOf(queueMap(state = "stopped", extra = mapOf("listStoppedBy" to "SITE_RATE_LIMITED", "listStoppedSite" to "youtube.com")))
        assertEquals("The list stopped. YouTube is limiting your account for up to an hour.", listStoppedLine(rate))
        val other = rate.copy(listStoppedSite = "vimeo.com")
        assertEquals("The list stopped. vimeo.com is limiting your account or connection for now.", listStoppedLine(other))
        val unknown = rate.copy(listStoppedBy = "SOMETHING")
        assertEquals("The list stopped", listStoppedLine(unknown))
        assertNull(listStoppedLine(rate.copy(listStoppedBy = null)))
        val batch = queueOf(queueMap(extra = mapOf("batch" to true, "stoppedSites" to mapOf("a.com" to "X", "b.com" to "Y"))))
        assertEquals("a.com stopped these. The rest carried on. b.com stopped these. The rest carried on.", queueStoppedLine(batch))
        assertNull(queueStoppedLine(batch.copy(stoppedSites = emptyMap())))
    }

    @Test
    fun `try with my account only when a missing account is the only stop`() {
        val needy = listOf(row("failed", "SITE_NEEDS_LOGIN"), row("failed", "SIGN_IN_MISSING"))
        assertTrue(canTryWithAccount(queueOf(queueMap(state = "stopped", entries = needy))))
        assertTrue(canTryWithAccount(queueOf(queueMap(state = "stopped", entries = needy, extra = mapOf("listStoppedBy" to "SIGN_IN_MISSING", "stoppedWhy" to "account")))))
        assertFalse(canTryWithAccount(queueOf(queueMap(state = "stopped", entries = needy, extra = mapOf("listStoppedBy" to "SITE_RATE_LIMITED", "stoppedWhy" to "other")))))
        assertFalse(canTryWithAccount(queueOf(queueMap(state = "running", entries = needy))))
        assertFalse(canTryWithAccount(queueOf(queueMap(state = "done", entries = listOf(row("failed", "NETWORK"))))))
    }

    @Test
    fun `a done queue offers try again for its failures with the count`() {
        val done = queueOf(queueMap(state = "done", entries = listOf(row("failed"), row("timeout"), row("added"))))
        assertEquals("Try again for 2 failed", queueRetryLabel(done, video))
        assertEquals(2, retryableCount(done))
        val stopped = queueOf(queueMap(state = "stopped", entries = listOf(row("failed"))))
        assertEquals("Try again", queueRetryLabel(stopped, video))
        assertNull(queueRetryLabel(queueOf(queueMap(state = "done", entries = listOf(row("added")))), video))
        // A batch's Try again would start a playlist queue, so it offers none.
        assertNull(queueRetryLabel(queueOf(queueMap(state = "done", extra = mapOf("batch" to true), entries = listOf(row("failed")))), video))
    }

    @Test
    fun `one failed video retries in place only on a settled done list`() {
        val done = queueOf(queueMap(state = "done"))
        assertTrue(canRetryOne(done, QueueEntry("1", "T", "u", null, "failed", null)))
        assertTrue(canRetryOne(done, QueueEntry("1", "T", "u", null, "timeout", null)))
        assertFalse(canRetryOne(done, QueueEntry("1", "T", "u", null, "added", null)))
        assertFalse(canRetryOne(done, QueueEntry("1", "T", "u", null, "failed", "SITE_BLOCKS_READER")))
        assertFalse(canRetryOne(done.copy(state = "running"), QueueEntry("1", "T", "u", null, "failed", null)))
        assertFalse(canRetryOne(done.copy(batch = true), QueueEntry("1", "T", "u", null, "failed", null)))
    }

    // --- the start request ---------------------------------------------------------------------------

    private fun entry(i: Int, unavailable: Boolean = false) =
        PlaylistEntry("id$i", "Video $i", "https://y.com/$i", 60, null, unavailable)

    @Test
    fun `the request carries the picked entries with their place in the whole list`() {
        val entries = listOf(entry(1), entry(2), entry(3))
        val prefs = VideoPrefs(playlistFolders = true, playlistNumbering = true)
        val req = queueRequest("Album", "https://y.com/list", PlaylistQuality.Best, entries, setOf("https://y.com/1", "https://y.com/3"), total = 3, more = false, prefs = prefs, accountSite = null, useAccount = true, copy = video)
        assertEquals("Album", req["title"])
        assertEquals("https://y.com/list", req["pageUrl"])
        assertEquals("best", req["quality"])
        assertEquals("Album", req["subfolder"])
        assertFalse(req.containsKey("usedSite"))
        assertFalse(req.containsKey("useAccount"))
        assertFalse(req.containsKey("audio"))
        val list = req["entries"] as List<*>
        assertEquals(2, list.size)
        @Suppress("UNCHECKED_CAST")
        val first = list[0] as Map<String, Any?>
        assertEquals("id1", first["id"])
        assertEquals("01", first["number"])
        assertEquals(1, first["trackNumber"])
        assertEquals(3, first["totalTracks"])
        @Suppress("UNCHECKED_CAST")
        val second = list[1] as Map<String, Any?>
        assertEquals("03", second["number"])
    }

    @Test
    fun `the request keeps the settings' choices and the account site`() {
        val entries = listOf(entry(1))
        val prefs = VideoPrefs(audioFormat = "mp3", audioQuality = "128", mp3Bitrate = "192", playlistFolders = false, playlistNumbering = false)
        val req = queueRequest("T", "https://y.com", PlaylistQuality.Audio, entries, setOf("https://y.com/1"), total = null, more = false, prefs = prefs, accountSite = "youtube.com", useAccount = false, copy = video)
        assertFalse(req.containsKey("subfolder"))
        assertEquals(mapOf("audioFormat" to "mp3", "audioQuality" to "128", "mp3Bitrate" to "192"), req["audio"])
        assertEquals("youtube.com", req["usedSite"])
        assertEquals(false, req["useAccount"])
        @Suppress("UNCHECKED_CAST")
        val row = (req["entries"] as List<*>)[0] as Map<String, Any?>
        assertFalse(row.containsKey("number"))
        assertEquals(1, row["totalTracks"])
    }

    @Test
    fun `an unknown total and more pages means no size`() {
        val req = queueRequest("T", "u", PlaylistQuality.Best, listOf(entry(1), entry(2)), setOf("https://y.com/1"), total = null, more = true, prefs = VideoPrefs(), accountSite = null, useAccount = true, copy = video)
        @Suppress("UNCHECKED_CAST")
        val row = (req["entries"] as List<*>)[0] as Map<String, Any?>
        assertFalse(row.containsKey("totalTracks"))
        // Without more pages the loaded entries are the size.
        val all = queueRequest("T", "u", PlaylistQuality.Best, listOf(entry(1), entry(2)), setOf("https://y.com/1"), total = null, more = false, prefs = VideoPrefs(), accountSite = null, useAccount = true, copy = video)
        @Suppress("UNCHECKED_CAST")
        val allRow = (all["entries"] as List<*>)[0] as Map<String, Any?>
        assertEquals(2, allRow["totalTracks"])
    }

    @Test
    fun `one add takes at most the limit`() {
        val entries = (1..505).map { entry(it) }
        val req = queueRequest("T", "u", PlaylistQuality.Best, entries, entries.map { it.url }.toSet(), total = 505, more = false, prefs = VideoPrefs(), accountSite = null, useAccount = true, copy = video)
        assertEquals(500, (req["entries"] as List<*>).size)
    }

    @Test
    fun `the retry request repeats the queue's start with the retryable entries`() {
        val q = queueOf(
            queueMap(
                state = "done",
                entries = listOf(row("added"), row("failed"), row("timeout")),
                extra = mapOf("quality" to "480p", "signIn" to "off", "usedSite" to "youtube.com", "folder" to "/f", "subfolder" to "S", "audio" to mapOf("audioFormat" to "m4a", "audioQuality" to "best", "mp3Bitrate" to "variable")),
            ),
        )
        val req = retryRequest(q, VideoPrefs(), music = false)!!
        assertEquals("480p", req["quality"])
        assertEquals("off", req["signIn"])
        assertEquals("youtube.com", req["usedSite"])
        assertEquals("/f", req["folder"])
        assertEquals("S", req["subfolder"])
        assertEquals(2, (req["entries"] as List<*>).size)
        // A queue with nothing retryable builds no request.
        assertNull(retryRequest(q.copy(entries = listOf(QueueEntry("1", "T", "u", null, "added", null))), VideoPrefs(), music = false))
        // A queue that predates the quality field takes the setting's default.
        val older = q.copy(quality = null)
        assertEquals("best", retryRequest(older, VideoPrefs(streamQuality = "1080"), music = false)!!["quality"])
    }

    // --- errors --------------------------------------------------------------------------------------

    @Test
    fun `an error's body names the site where the code needs one`() {
        assertEquals("vimeo.com only shows this video to people who are signed in.", videoSiteErrorMessage("SITE_NEEDS_LOGIN", VideoSiteErrorDetails("vimeo.com")))
        assertEquals("This site only shows this video to people who are signed in.", videoSiteErrorMessage("SITE_NEEDS_LOGIN"))
        assertEquals("The cookies file you imported has nothing for vimeo.com.", videoSiteErrorMessage("SIGN_IN_MISSING", VideoSiteErrorDetails("vimeo.com", "file")))
        assertEquals("Your account can't watch this video. It may be for members only or private.", videoSiteErrorMessage("SITE_SIGN_IN_REFUSED"))
        assertEquals("Your vimeo.com account can't see this post. It may be for members only or private.", videoSiteErrorMessage("SITE_SIGN_IN_REFUSED", VideoSiteErrorDetails("vimeo.com"), post = true))
        assertEquals("vimeo.com is limiting your account or connection for now. Try again later.", videoSiteErrorMessage("SITE_RATE_LIMITED", VideoSiteErrorDetails("vimeo.com")))
        assertEquals("YouTube is limiting your account or connection for up to an hour. Try again later.", videoSiteErrorMessage("SITE_RATE_LIMITED", VideoSiteErrorDetails("youtube.com")))
        assertEquals("Couldn't read this post. Try again.", videoSiteErrorMessage("SITE_FAILED", post = true))
        assertEquals("Couldn't read this video. Try again.", videoSiteErrorMessage("WEIRD"))
    }

    @Test
    fun `the error title is the code's own, else the general one`() {
        assertEquals("You're offline", videoReadErrorTitle("NETWORK"))
        assertEquals("The site took too long", videoReadErrorTitle("READ_TIMEOUT"))
        assertEquals("This video needs your account", videoReadErrorTitle("SITE_NEEDS_LOGIN"))
        assertEquals("Too many videos for now", videoReadErrorTitle("SITE_RATE_LIMITED"))
        assertEquals("Try Snapchat again later", videoReadErrorTitle("SITE_SNAPCHAT_DOWN"))
        assertEquals("Video support needs an update", videoReadErrorTitle("VIDEO_SITES_OUTDATED"))
        assertEquals("Couldn't use this link", videoReadErrorTitle("LAN_ADDRESS"))
        assertEquals("Couldn't read this video", videoReadErrorTitle(null))
        assertEquals("Couldn't read this post", videoReadErrorTitle(null, post = true))
    }

    @Test
    fun `the error's buttons are the code's own steps`() {
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Retry, VideoSiteErrorStep.Browser), videoSiteErrorAction("SITE_FAILED"))
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Browser, VideoSiteErrorStep.Close), videoSiteErrorAction("PLAYLIST_EMPTY"))
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Close, null), videoSiteErrorAction("SITE_PROTECTED"))
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Close, VideoSiteErrorStep.Browser), videoSiteErrorAction("SITE_BLOCKS_READER"))
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Open, VideoSiteErrorStep.Close), videoSiteErrorAction("SITE_NEEDS_LOGIN"))
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Retry, VideoSiteErrorStep.Close), videoSiteErrorAction("NETWORK"))
        assertEquals(VideoSiteErrorActions(VideoSiteErrorStep.Update, VideoSiteErrorStep.Close), videoSiteErrorAction("VIDEO_SITES_OUTDATED"))
    }

    @Test
    fun `the sign-in codes are the ones with account rules`() {
        assertTrue(isSignInCode("SITE_NEEDS_LOGIN"))
        assertTrue(isSignInCode("SIGN_IN_MISSING"))
        assertFalse(isSignInCode("SITE_FAILED"))
        assertFalse(isSignInCode(null))
    }

    // --- the sign-in block --------------------------------------------------------------------------

    @Test
    fun `a needed account offers sign in then try with my account`() {
        val m = signInBlock(SignInBlockInput("SITE_NEEDS_LOGIN", VideoSiteErrorDetails("vimeo.com"), status = SignInBlockStatus(known = false, browserAvailable = true, fileCovers = false)))
        assertEquals(SignInIcon.Lock, m.icon)
        assertEquals("This video needs your account", m.title)
        assertEquals(listOf(SignInButtonId.SignIn, SignInButtonId.TryWithAccount), m.buttons.map { it.id })
        assertTrue(m.buttons[0].primary)
        assertEquals("Sign in to vimeo.com", m.buttons[0].label)
        assertEquals("Opens Maglev's browser. Come back here when you're done.", m.buttons[0].caption)
        assertNull(m.signedInLine)
        assertEquals("This video needs your account. vimeo.com only shows this video to people who are signed in.", m.a11yLabel)
    }

    @Test
    fun `a known sign-in says so and offers try with my account and another account`() {
        val m = signInBlock(SignInBlockInput("SITE_NEEDS_LOGIN", VideoSiteErrorDetails("youtube.com"), status = SignInBlockStatus(known = true, browserAvailable = true, fileCovers = false)))
        assertEquals("Signed in to youtube.com", m.signedInLine)
        assertEquals(listOf(SignInButtonId.TryWithAccount, SignInButtonId.AnotherAccount), m.buttons.map { it.id })
        assertTrue(m.buttons[0].primary)
    }

    @Test
    fun `a phone that can't share its sign-in offers the cookies file`() {
        val m = signInBlock(SignInBlockInput("SITE_NEEDS_LOGIN", VideoSiteErrorDetails("vimeo.com"), status = SignInBlockStatus(known = false, browserAvailable = false, fileCovers = true)))
        assertEquals(listOf(SignInButtonId.OtherWays, SignInButtonId.TryWithAccount), m.buttons.map { it.id })
        assertTrue(m.buttons[0].primary)
        assertFalse(m.buttons[1].primary)
    }

    @Test
    fun `private browsing asks first when a sign-in button opens the browser`() {
        val m = signInBlock(SignInBlockInput("SITE_NEEDS_LOGIN", VideoSiteErrorDetails("vimeo.com"), privateOnFallback = true))
        assertTrue(m.askPrivateFirst)
        val refused = signInBlock(SignInBlockInput("SITE_SIGN_IN_REFUSED", VideoSiteErrorDetails("vimeo.com"), privateOnFallback = true))
        assertTrue(refused.askPrivateFirst)
        val rate = signInBlock(SignInBlockInput("SITE_RATE_LIMITED", VideoSiteErrorDetails("vimeo.com"), privateOnFallback = true))
        assertFalse(rate.askPrivateFirst)
    }

    @Test
    fun `each sign-in code has its own buttons`() {
        fun ids(code: String) = signInBlock(SignInBlockInput(code, VideoSiteErrorDetails("vimeo.com"))).buttons.map { it.id }
        assertEquals(listOf(SignInButtonId.Close, SignInButtonId.Retry), ids("SITE_BLOCKED_WITH_SIGN_IN"))
        assertEquals(listOf(SignInButtonId.Close), ids("SITE_RATE_LIMITED"))
        assertEquals(listOf(SignInButtonId.OpenSettings, SignInButtonId.Close), ids("SIGN_IN_PRIVATE"))
        assertEquals(listOf(SignInButtonId.OtherWays, SignInButtonId.Close), ids("SIGN_IN_BROWSER_UNSUPPORTED"))
        assertEquals(listOf(SignInButtonId.OpenCookiesFile, SignInButtonId.Close), ids("SIGN_IN_FILE_UNREADABLE"))
        assertEquals(listOf(SignInButtonId.Retry, SignInButtonId.Close), ids("SIGN_IN_UNAVAILABLE"))
        assertEquals(listOf(SignInButtonId.SignIn, SignInButtonId.TryWithAccount), ids("SIGN_IN_MISSING"))
    }

    @Test
    fun `a missing sign-in from the cookies file names the file`() {
        val m = signInBlock(SignInBlockInput("SIGN_IN_MISSING", VideoSiteErrorDetails("vimeo.com", "file")))
        assertEquals("Not in your cookies file", m.title)
        assertEquals(listOf(SignInButtonId.OpenCookiesFile, SignInButtonId.Close), m.buttons.map { it.id })
    }

    @Test
    fun `the sign-in tab opens YouTube's page, the video's own page, or the site's home`() {
        assertEquals(YOUTUBE_SIGN_IN_PAGE, signInPageFor("youtube.com", "https://vimeo.com/x"))
        assertEquals("https://www.vimeo.com/123", signInPageFor("vimeo.com", "https://www.vimeo.com/123"))
        assertEquals("https://vimeo.com/123", signInPageFor("vimeo.com", "https://vimeo.com/123"))
        assertEquals("https://vimeo.com/", signInPageFor("vimeo.com", "https://example.com/123"))
        assertEquals("https://vimeo.com/", signInPageFor("vimeo.com", null))
        assertEquals("https://vimeo.com/", signInPageFor("vimeo.com", "not a url"))
    }

    @Test
    fun `a read id is the time and six random characters in base 36`() {
        assertEquals("playlist-21i3v9-abc123", newReadId(123456789L, "abc123xyz"))
        assertTrue(newReadId(1L, "zzzz").startsWith("playlist-1-"))
    }

    @Test
    fun `a post's sign-in block says post`() {
        val m = signInBlock(SignInBlockInput("SITE_NEEDS_LOGIN", VideoSiteErrorDetails("instagram.com"), post = true))
        assertEquals("This post needs your account", m.title)
        assertEquals("instagram.com only shows this post to people who are signed in.", m.body)
    }
}
