package com.maglev.engine.ui.screens.download.options

import com.maglev.engine.videosites.AudioLadder
import com.maglev.engine.videosites.VideoSiteInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The pure decisions of Download options, one test per rule in utils/downloadOptions.ts and its helpers. */
class DownloadOptionsLogicTest {
    private fun part(url: String = "https://cdn.example/v") = VideoSiteInfo.Part(url, emptyMap(), null)

    private fun option(
        height: Int?,
        audioOnly: Boolean = false,
        est: Long? = 100_000_000,
        exact: Boolean = true,
        extract: Boolean = false,
        wontPlay: Boolean = false,
        hdr: Boolean = false,
    ): DownloadOption {
        val row = VideoSiteInfo.Option("f-$height", height, audioOnly, extract, "mp4", est, part(), null, exact, null, wontPlay)
        return DownloadOption(row, VideoSiteInfo.line(row), hdr = hdr)
    }

    private fun info(
        options: List<DownloadOption>,
        photos: Int = 0,
        videoItems: Int = 0,
        audioSources: List<AudioLadder.Source> = emptyList(),
        tracks: List<DownloadTrack> = emptyList(),
        subtitles: List<DownloadSubtitle> = emptyList(),
    ): DownloadInfo {
        val base =
            VideoSiteInfo.Info(
                title = "A video",
                id = "abc123",
                site = "YouTube",
                thumbnail = null,
                durationSec = 212.0,
                options = options.map { it.row },
                audioSources = audioSources,
                photos = (1..photos).map { VideoSiteInfo.Photo("https://x/p$it.jpg", 1080, 1920, "jpg", it, "https://x/p$it-s.jpg") },
                videoItems = (1..videoItems).map { VideoSiteInfo.PostVideo(it, null, 12.0) },
            )
        return DownloadInfo(base, options, tracks, trackKey = tracks.firstOrNull()?.key, subtitles = subtitles)
    }

    private fun source(kbps: Int?, codec: String = "opus", est: Long? = 4_000_000) =
        AudioLadder.Source("s$kbps", codec, kbps, "opus", est, true, part(), null)

    @Test
    fun readLimit() {
        assertEquals(3 * 60 * 1000L, DownloadOptionsLogic.msLeftOfReadLimit(null, 1_000))
        // A read handed over from the card keeps its clock.
        assertEquals(2 * 60 * 1000L, DownloadOptionsLogic.msLeftOfReadLimit(1_000, 61_000))
        // A start in the future, or one older than the limit, gets the whole limit.
        assertEquals(3 * 60 * 1000L, DownloadOptionsLogic.msLeftOfReadLimit(5_000, 1_000))
        assertEquals(3 * 60 * 1000L, DownloadOptionsLogic.msLeftOfReadLimit(1_000, 181_001))
    }

    @Test
    fun freshness() {
        val readAt = 1_000_000L
        assertTrue(DownloadOptionsLogic.answerIsFresh(readAt, readAt))
        assertTrue(DownloadOptionsLogic.answerIsFresh(readAt, readAt + 599_999))
        assertFalse(DownloadOptionsLogic.answerIsFresh(readAt, readAt + 600_000))
        // A clock that went back never makes an answer fresh.
        assertFalse(DownloadOptionsLogic.answerIsFresh(readAt, readAt - 1))
        assertEquals(600_000L, DownloadOptionsLogic.msUntilStale(readAt, readAt))
        assertEquals(0L, DownloadOptionsLogic.msUntilStale(readAt, readAt + 700_000))
    }

    @Test
    fun kindChoices() {
        val rows = listOf(option(1080), option(null, audioOnly = true))
        val c = DownloadOptionsLogic.modeChoices(rows, photoCount = 2, videoItemCount = 1)
        assertTrue(c.hasVideo)
        assertTrue(c.hasAudio)
        assertTrue(c.hasPhoto)
        assertTrue(c.hasAll)
        assertEquals(listOf(DownloadMode.All, DownloadMode.Video, DownloadMode.Audio, DownloadMode.Photo), DownloadOptionsLogic.modeOptions(c))
        // A video with its cover is never a photo.
        assertEquals(ModeChoices(true, true, false, false), DownloadOptionsLogic.modeChoices(rows))
    }

    @Test
    fun activeKind() {
        val videoAudio = ModeChoices(true, true, false, false)
        val photosOnly = ModeChoices(false, false, true, false)
        val mixed = ModeChoices(true, true, true, true)
        assertEquals(DownloadMode.Photo, DownloadOptionsLogic.activeModeOf(DownloadMode.Video, photosOnly))
        // A post with photos and videos opens on All until the switch is touched.
        assertEquals(DownloadMode.All, DownloadOptionsLogic.activeModeOf(DownloadMode.Video, mixed, picked = false))
        assertEquals(DownloadMode.Video, DownloadOptionsLogic.activeModeOf(DownloadMode.Video, mixed, picked = true))
        assertEquals(DownloadMode.All, DownloadOptionsLogic.activeModeOf(DownloadMode.All, mixed, picked = true))
        // A kind the read does not have falls to the one it does.
        assertEquals(DownloadMode.Video, DownloadOptionsLogic.activeModeOf(DownloadMode.Photo, videoAudio))
        assertEquals(DownloadMode.Audio, DownloadOptionsLogic.activeModeOf(DownloadMode.All, ModeChoices(false, true, false, false)))
        assertEquals(DownloadMode.Video, DownloadOptionsLogic.activeModeOf(DownloadMode.Audio, ModeChoices(true, false, false, false)))
    }

    @Test
    fun rowKeys() {
        assertEquals("audio", DownloadOptionsLogic.optionKey(option(null, audioOnly = true)))
        assertEquals("1080", DownloadOptionsLogic.optionKey(option(1080)))
        assertEquals("1080hdr", DownloadOptionsLogic.optionKey(option(1080, hdr = true)))
        // Row ids change with the sound track; the key does not.
        assertTrue(DownloadOptionsLogic.optionKey(option(720)) == DownloadOptionsLogic.optionKey(option(720)))
    }

    @Test
    fun videoDefault() {
        val rows = listOf(option(1080), option(720), option(480))
        assertEquals(720, DownloadOptionsLogic.defaultVideoOption(rows, "720")?.row?.height)
        assertEquals(480, DownloadOptionsLogic.defaultVideoOption(rows, "360")?.row?.height)
        assertEquals(1080, DownloadOptionsLogic.defaultVideoOption(rows, "ask")?.row?.height)
        // An HDR row is a choice, never a setting's start.
        assertEquals(1080, DownloadOptionsLogic.defaultVideoOption(listOf(option(1080), option(1080, hdr = true)), "2160")?.row?.height)
        // Nor is a row this phone cannot play, while another plays.
        assertEquals(1080, DownloadOptionsLogic.defaultVideoOption(listOf(option(2160, wontPlay = true), option(1080)), "2160")?.row?.height)
        assertNull(DownloadOptionsLogic.defaultVideoOption(listOf(option(null, audioOnly = true)), "1080"))
    }

    @Test
    fun soundDefault() {
        val small = DownloadAudioQuality(SoundQuality.Small, "Small", 1_000, true, part())
        val normal = DownloadAudioQuality(SoundQuality.Normal, "Normal", 2_000, true, part())
        assertEquals(SoundQuality.Small, DownloadOptionsLogic.defaultSoundQuality(option(240), listOf(small, normal)))
        assertEquals(SoundQuality.Normal, DownloadOptionsLogic.defaultSoundQuality(option(360), listOf(small, normal)))
        assertEquals(SoundQuality.Normal, DownloadOptionsLogic.defaultSoundQuality(option(144), listOf(normal)))
        assertEquals(SoundQuality.Normal, DownloadOptionsLogic.defaultSoundQuality(option(null, audioOnly = true), listOf(small)))
    }

    @Test
    fun soundAfterLanguage() {
        val track = DownloadTrack("de", "de", 0, false, false, 1, listOf(SoundQuality.Normal))
        // The new language has no Small, so Normal is kept.
        assertEquals(SoundQuality.Normal, DownloadOptionsLogic.soundAfterLanguageChange(track, SoundQuality.Small))
        // Nothing known about the new track: Small, as the RN's has() answers false for both.
        assertEquals(SoundQuality.Small, DownloadOptionsLogic.soundAfterLanguageChange(null, SoundQuality.Normal))
    }

    @Test
    fun phoneTrack() {
        val original = DownloadTrack("en", "en", 0, true, false, 10)
        val german = DownloadTrack("de", "de-DE", 1, false, false, 3)
        val described = DownloadTrack("de-d", "de", 2, false, true, 1)
        val tracks = listOf(original, german, described)
        assertEquals("de", DownloadOptionsLogic.phoneTrackKey(tracks, "de"))
        assertEquals("en", DownloadOptionsLogic.phoneTrackKey(tracks, "en"))
        assertNull(DownloadOptionsLogic.phoneTrackKey(listOf(original), "de"))
        // An audio description is never the phone's pick.
        assertEquals("de", DownloadOptionsLogic.phoneTrackKey(listOf(described, german), "de"))
    }

    @Test
    fun trackOrder() {
        val original = DownloadTrack("en", "en", 0, true, false, 10)
        val german = DownloadTrack("de", "de", 1, false, false, 3)
        val described = DownloadTrack("de-d", "de", 2, false, true, 1)
        val ordered = DownloadOptionsLogic.orderTracks(listOf(described, german, original), "de")
        assertEquals(listOf("en", "de", "de-d"), ordered.map { it.key })
    }

    @Test
    fun trackWords() {
        val original = DownloadTrack("en", "en", 0, true, false, 10)
        val dubbed = DownloadTrack("de", "de", 1, false, false, 3)
        val described = DownloadTrack("fr", "fr", 2, false, true, 1)
        val unnamed = DownloadTrack("x", null, 3, false, false, null)
        assertEquals("English", DownloadOptionsLogic.soundLanguageName(original))
        assertEquals("English (original)", DownloadOptionsLogic.soundLanguageLabel(original))
        assertEquals("Original", DownloadOptionsLogic.soundLanguageTag(original))
        assertEquals("German", DownloadOptionsLogic.soundLanguageLabel(dubbed))
        assertEquals("Dubbed", DownloadOptionsLogic.soundLanguageTag(dubbed))
        assertEquals("French · Audio description", DownloadOptionsLogic.soundLanguageLabel(described))
        assertEquals("Audio description", DownloadOptionsLogic.soundLanguageTag(described))
        assertEquals("Track 4", DownloadOptionsLogic.soundLanguageName(unnamed))
        assertNull(DownloadOptionsLogic.soundLanguageTag(unnamed))
    }

    @Test
    fun subtitlePicks() {
        val subtitles = listOf(DownloadSubtitle("en", false), DownloadSubtitle("en", true), DownloadSubtitle("de", false), DownloadSubtitle("fr", false))
        val (own, auto) = DownloadOptionsLogic.splitSubtitles(subtitles)
        assertEquals(3, own.size)
        assertEquals(1, auto.size)
        assertEquals("None", DownloadOptionsLogic.subtitleSummary(emptyList()))
        assertEquals("English, German", DownloadOptionsLogic.subtitleSummary(listOf("en", "de")))
        // A code with no name stays as it is.
        assertEquals("xx", DownloadOptionsLogic.subtitleSummary(listOf("xx")))
        val info =
            info(
                listOf(option(1080)),
                tracks = listOf(DownloadTrack("en", "en", 0, true, false, 10)),
                subtitles = subtitles,
            )
        assertEquals(listOf("en", "de"), DownloadOptionsLogic.defaultSubtitlePicks(info, listOf("de")))
        // An automatic track never becomes a default.
        assertEquals(listOf("en"), DownloadOptionsLogic.defaultSubtitlePicks(info, emptyList()))
    }

    @Test
    fun names() {
        assertNull(DownloadOptionsLogic.baseNameProblem("A video"))
        assertEquals("empty", DownloadOptionsLogic.baseNameProblem("   "))
        assertEquals("slash", DownloadOptionsLogic.baseNameProblem("a/b"))
        assertEquals("slash", DownloadOptionsLogic.baseNameProblem("a\\b"))
        assertEquals(DownloadOptionsCopy.nameEmpty, DownloadOptionsLogic.nameError("empty"))
        assertEquals(DownloadOptionsCopy.nameSlash, DownloadOptionsLogic.nameError("slash"))
        assertNull(DownloadOptionsLogic.nameError(null))
    }

    @Test
    fun titleCleaning() {
        assertEquals("A video", DownloadOptionsLogic.cleanTitle("A video"))
        // Web addresses are removed, not turned into underscores.
        assertEquals("clip", DownloadOptionsLogic.cleanTitle("clip https://t.co/abc"))
        // Characters a file name can't hold become one underscore.
        assertEquals("a_b", DownloadOptionsLogic.cleanTitle("a/b"))
        assertEquals("a_b", DownloadOptionsLogic.cleanTitle("a\\b"))
        // Runs of spaces or underscores collapse to one.
        assertEquals("a b", DownloadOptionsLogic.cleanTitle("a    b"))
        assertEquals("a_b", DownloadOptionsLogic.cleanTitle("a___b"))
        assertEquals("a b", DownloadOptionsLogic.cleanTitle("__a b__"))
        // Invisible marks go.
        assertEquals("ab", DownloadOptionsLogic.cleanTitle("a\u200Bb"))
    }

    @Test
    fun suggestedNames() {
        val info = info(listOf(option(1080), option(720)))
        assertEquals("A video 1080p", DownloadOptionsLogic.suggestedBaseName(info, option(1080)))
        assertEquals("A video", DownloadOptionsLogic.suggestedBaseName(info, option(null, audioOnly = true)))
        assertEquals("A video 1080p HDR", DownloadOptionsLogic.suggestedBaseName(info, option(1080, hdr = true)))
        // A title that can't be a file name falls back to the site and id.
        // A title that cleans to nothing falls back to the site and id; one with a slash cleans to "_" first.
        val blank = info(listOf(option(1080))).copy(base = info.base.copy(title = "   "))
        assertEquals("YouTube abc123 1080p", DownloadOptionsLogic.suggestedBaseName(blank, option(1080)))
        assertEquals("a_b 1080p", DownloadOptionsLogic.suggestedBaseName(info(listOf(option(1080))).copy(base = info.base.copy(title = "a/b")), option(1080)))
        assertEquals("A video", DownloadOptionsLogic.photoBaseName(info))
        assertEquals("Photo", DownloadOptionsLogic.photoBaseName(info.copy(base = info.base.copy(title = "", site = ""))))
    }

    @Test
    fun youllGetVideo() {
        val p = DownloadOptionsLogic.PickedSummary(1080, 252_000_000, true, hdr = false)
        assertEquals(
            "1080p video, English sound, 2 subtitles · 240 MB",
            DownloadOptionsLogic.youllGet(DownloadOptionsLogic.YoullGetInput(DownloadMode.Video, p, "English", subtitleCount = 2)),
        )
        assertEquals(
            "1080p HDR video · ~240 MB",
            DownloadOptionsLogic.youllGet(DownloadOptionsLogic.YoullGetInput(DownloadMode.Video, p.copy(hdr = true, sizeExact = false))),
        )
        assertEquals(
            "Video, 1 subtitle · size unknown",
            DownloadOptionsLogic.youllGet(DownloadOptionsLogic.YoullGetInput(DownloadMode.Video, DownloadOptionsLogic.PickedSummary(null, null, false), subtitleCount = 1)),
        )
    }

    @Test
    fun youllGetAudio() {
        val p = DownloadOptionsLogic.PickedSummary(null, 4_000_000, false, extractAudio = true)
        assertEquals(
            "M4A audio · downloads ~4.0 MB",
            DownloadOptionsLogic.youllGet(DownloadOptionsLogic.YoullGetInput(DownloadMode.Audio, p.copy(estBytes = 4_194_304))),
        )
        assertEquals(
            "Original audio (WebM), 160 kbps · downloads ~3.8 MB",
            DownloadOptionsLogic.youllGet(
                DownloadOptionsLogic.YoullGetInput(
                    DownloadMode.Audio,
                    p,
                    audio = DownloadOptionsLogic.AudioSummary("original", "160 kbps", "WebM"),
                ),
            ),
        )
        assertEquals(
            "MP3 audio, Variable · ~1.0 MB",
            DownloadOptionsLogic.youllGet(DownloadOptionsLogic.YoullGetInput(DownloadMode.Audio, p.copy(estBytes = 1_048_576), audio = DownloadOptionsLogic.AudioSummary("mp3", "Variable"))),
        )
        assertEquals(
            "MP3 audio, Small quality · ~1.0 MB",
            DownloadOptionsLogic.youllGet(DownloadOptionsLogic.YoullGetInput(DownloadMode.Audio, p.copy(estBytes = 1_048_576), mp3Small = true)),
        )
    }

    @Test
    fun containerNames() {
        assertEquals("WebM", DownloadOptionsLogic.containerName("webm"))
        assertEquals("M4A", DownloadOptionsLogic.containerName("mp4"))
        assertEquals("XYZ", DownloadOptionsLogic.containerName("xyz"))
    }

    @Test
    fun mp3Row() {
        assertEquals("Audio only · ~4.0 MB", DownloadOptionsLogic.mp3RowLabel(4_194_304))
        assertEquals("Audio only · —", DownloadOptionsLogic.mp3RowLabel(null))
    }

    @Test
    fun queueQuality() {
        assertEquals("720p", DownloadOptionsLogic.allQueueQuality("720"))
        assertEquals("1080p", DownloadOptionsLogic.allQueueQuality("1080"))
        assertEquals("best", DownloadOptionsLogic.allQueueQuality("ask"))
        assertEquals("best", DownloadOptionsLogic.allQueueQuality("2160"))
    }

    @Test
    fun clock() {
        assertEquals("0:42", DownloadOptionsLogic.clock(42.0))
        assertEquals("4:12", DownloadOptionsLogic.clock(252.0))
        assertEquals("1:02:03", DownloadOptionsLogic.clock(3723.0))
    }

    @Test
    fun mobileLine() {
        assertNull(DownloadOptionsLogic.mobileDataLine(false, false, 1_000))
        assertEquals("This waits for Wi-Fi.", DownloadOptionsLogic.mobileDataLine(true, true, 1_000))
        assertNull(DownloadOptionsLogic.mobileDataLine(true, false, null))
        assertEquals("You're on mobile data. This is 82.0 MB.", DownloadOptionsLogic.mobileDataLine(true, false, 82L * 1024 * 1024))
        assertEquals("You're on mobile data. This is ~82.0 MB.", DownloadOptionsLogic.mobileDataLine(true, false, 82L * 1024 * 1024, exact = false))
    }

    @Test
    fun rungSizes() {
        val rung = AudioLadder.Rung(160, false, listOf(source(160)), best = true, smallest = false)
        assertEquals(4_000_000L, DownloadOptionsLogic.rungEstimate(rung, "original", "variable", 212.0).bytes)
        assertTrue(DownloadOptionsLogic.rungEstimate(rung, "original", "variable", 212.0).exact)
        // An MP3 is always an estimate, from the fixed rate.
        val mp3 = DownloadOptionsLogic.rungEstimate(rung, "mp3", "320", 212.0)
        assertFalse(mp3.exact)
        assertEquals((320 * 1000.0 / 8 * 212).toLong(), mp3.bytes)
        // Above the source is a bigger file, not a better one.
        assertEquals(160, DownloadOptionsLogic.mp3AboveSource(rung, "320"))
        assertNull(DownloadOptionsLogic.mp3AboveSource(rung, "128"))
        assertNull(DownloadOptionsLogic.mp3AboveSource(rung.copy(lossless = true), "320"))
        assertEquals(1_045_000L, DownloadOptionsLogic.mp3EstBytes(small = false, durationSec = 44.0))
        assertEquals(715_000L, DownloadOptionsLogic.mp3EstBytes(small = true, durationSec = 44.0))
        assertNull(DownloadOptionsLogic.mp3EstBytes(small = false, durationSec = null))
    }

    @Test
    fun itemList() {
        val photos = (1..2).map { DownloadPhoto("https://x/p$it.jpg", 1080, 1920, "jpg", it, "https://x/p$it-s.jpg") }
        val videos = listOf(DownloadVideoItem(3, null, 12.0))
        val rows = DownloadOptionsLogic.itemRows(photos, videos, all = false)
        assertEquals(listOf(1, 2), rows.map { it.position })
        assertEquals(listOf(1, 2, 3), DownloadOptionsLogic.itemRows(photos, videos, all = true).map { it.position })
        val (pp, vp) = DownloadOptionsLogic.itemPicks(photos, videos, DownloadMode.All, listOf(1, 3))
        assertEquals(listOf(2), pp.map { it.position })
        assertTrue(vp.isEmpty())
        // A single photo on Photo is saved even when it was unticked on All.
        val single = listOf(photos[0])
        assertEquals(1, DownloadOptionsLogic.itemPicks(single, emptyList(), DownloadMode.Photo, listOf(1)).first.size)
        assertEquals("You'll get 2 photos", DownloadOptionsLogic.itemSummary(false, false, 2, 0, photos))
        assertEquals("You'll get 1 photo and 1 video", DownloadOptionsLogic.itemSummary(false, true, 1, 1, photos))
        assertEquals("Site · 2 photos, 1 video", DownloadOptionsLogic.itemMeta("Site", false, 2, 1))
        assertEquals("Site", DownloadOptionsLogic.itemMeta("Site", true, 1, 0))
    }

    @Test
    fun saveChoices() {
        assertEquals(SaveTarget(false), DownloadOptionsLogic.saveTarget(SaveChoice.Default, "video"))
        assertEquals(SaveTarget(true, "video"), DownloadOptionsLogic.saveTarget(SaveChoice.Auto, "video"))
        assertEquals(SaveTarget(true), DownloadOptionsLogic.saveTarget(SaveChoice.Auto, null))
        assertEquals(SaveTarget(true, "audio"), DownloadOptionsLogic.saveTarget(SaveChoice.Type("audio"), null))
        assertEquals(SaveTarget(false, folder = "/x"), DownloadOptionsLogic.saveTarget(SaveChoice.Folder("/x"), null))
        val folders = mapOf("video" to "Videos", "audio" to "Music")
        assertEquals("/root/Videos", DownloadOptionsLogic.savePreview(SaveChoice.Type("video"), "/root", folders, null, false).first)
        assertEquals("/root", DownloadOptionsLogic.savePreview(SaveChoice.Default, "/root/", folders, null, false).first)
        assertEquals("/pick", DownloadOptionsLogic.savePreview(SaveChoice.Folder("/pick"), "/root", folders, null, false).first)
        assertEquals("/root/Clips", DownloadOptionsLogic.savePreview(SaveChoice.Auto, "/root", folders, "Clips", false).first)
        assertEquals(listOf("a", "b", "c", "d"), DownloadOptionsLogic.chipsShown(listOf("a", "b", "c", "d"), SaveChoice.Folder("d")))
        assertEquals(listOf("a", "b", "c"), DownloadOptionsLogic.chipsShown(listOf("a", "b", "c", "d"), SaveChoice.Folder("b")))
    }
}
