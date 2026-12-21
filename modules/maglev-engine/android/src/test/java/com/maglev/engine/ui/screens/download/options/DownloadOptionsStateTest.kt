package com.maglev.engine.ui.screens.download.options

import com.maglev.engine.ui.data.DownloadPrefs
import com.maglev.engine.videosites.AudioLadder
import com.maglev.engine.videosites.VideoSiteInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The screen's transitions and its derived view, one test per rule the RN screen's state has. */
class DownloadOptionsStateTest {
    private fun part(url: String = "https://cdn.example/v") = VideoSiteInfo.Part(url, emptyMap(), null)

    private fun option(
        height: Int?,
        audioOnly: Boolean = false,
        est: Long? = 100_000_000,
        exact: Boolean = true,
        extract: Boolean = false,
    ): DownloadOption {
        val row = VideoSiteInfo.Option("f-$height", height, audioOnly, extract, "mp4", est, part(), null, exact, null)
        return DownloadOption(row, VideoSiteInfo.line(row))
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
        return DownloadInfo(base, options, tracks, trackKey = tracks.firstOrNull()?.key, subtitles = subtitles, siteName = "YouTube")
    }

    private fun source(kbps: Int?, codec: String = "opus", est: Long? = 4_000_000) =
        AudioLadder.Source("s$kbps", codec, kbps, "opus", est, true, part(), null)

    private val prefs = DownloadPrefs()
    private val params = DownloadLinkParams(url = "https://youtube.com/watch?v=x")

    @Test
    fun opens() {
        val ask = DownloadOptionsState.initial(params, prefs)
        assertEquals(DownloadPhase.Ask, ask.phase)
        assertEquals(DownloadMode.Video, ask.mode)
        // A music site opens on Audio.
        assertEquals(DownloadMode.Audio, DownloadOptionsState.initial(params, prefs, musicLink = true).mode)
        // No link at all: the error screen, with the general code.
        val none = DownloadOptionsState.initial(DownloadLinkParams(), prefs)
        assertEquals(DownloadPhase.Error, none.phase)
        assertEquals("SITE_FAILED", none.errorCode)
    }

    @Test
    fun reading() {
        val ui = DownloadOptionsState.readStarted(DownloadOptionsState.initial(params, prefs))
        assertEquals(DownloadPhase.Reading, ui.phase)
        assertFalse(ui.refresh)
    }

    @Test
    fun readFailure() {
        val ui = DownloadOptionsState.readFailed(DownloadOptionsState.initial(params, prefs), "READ_TIMEOUT", "The site took too long", DownloadErrorDetails())
        assertEquals(DownloadPhase.Error, ui.phase)
        assertEquals("READ_TIMEOUT", ui.errorCode)
        assertEquals("The site took too long", ui.errorText)
        assertFalse(ui.startAfterRead)
    }

    @Test
    fun readLands() {
        val tracks = listOf(DownloadTrack("de", "de", 0, true, false, 10), DownloadTrack("en", "en", 1, false, false, 3))
        val read = info(listOf(option(1080), option(720)), tracks = tracks, subtitles = listOf(DownloadSubtitle("de", false)))
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), read, 5_000, prefs, phoneTrackKey = "en")
        assertEquals(DownloadPhase.Open, ui.phase)
        assertEquals("en", ui.trackKey)
        assertEquals("1080", ui.pickKey)
        assertEquals("A video 1080p", ui.baseName)
        assertEquals(listOf("de"), ui.subLangs)

        // A re-read keeps the row and name only when they still exist or were typed.
        val next = info(listOf(option(720)))
        val kept = DownloadOptionsState.readSucceeded(ui.copy(nameTouched = true), next, 6_000, prefs, null)
        assertEquals("720", kept.pickKey)
        assertEquals("A video 1080p", kept.baseName)
        val replaced = DownloadOptionsState.readSucceeded(ui.copy(trackKey = null), next, 6_000, prefs, null)
        assertEquals("A video 720p", replaced.baseName)
        assertTrue(replaced.subLangs.isEmpty())
    }

    @Test
    fun oneReadAtATime() {
        // A read that lands while Download waits sets the tick the start effect runs on.
        val waiting = DownloadOptionsState.waitsForRead(DownloadOptionsState.initial(params, prefs), queued = true)
        assertTrue(waiting.startAfterRead)
        assertTrue(waiting.queuedAfterRead)
        val landed = DownloadOptionsState.readSucceeded(waiting, info(listOf(option(1080))), 1, prefs, null)
        assertEquals(1, landed.startTick)
        val cleared = DownloadOptionsState.startCleared(landed)
        assertFalse(cleared.startAfterRead)
    }

    @Test
    fun picking() {
        val read = info(listOf(option(1080), option(720)))
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), read, 1, prefs, null)
        val picked = DownloadOptionsState.optionPicked(ui, read.options[1])
        assertEquals("720", picked.pickKey)
        assertEquals("A video 720p", picked.baseName)
        // A typed name is never replaced by a pick.
        val typed = DownloadOptionsState.optionPicked(ui.copy(nameTouched = true, baseName = "mine"), read.options[1])
        assertEquals("mine", typed.baseName)
    }

    @Test
    fun switchingKind() {
        val read = info(listOf(option(1080), option(null, audioOnly = true)), photos = 1)
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), read, 1, prefs, null)
        val photo = DownloadOptionsView.switchMode(ui, prefs, DownloadMode.Photo)
        assertEquals(DownloadMode.Photo, photo.mode)
        assertTrue(photo.modeTouched)
        assertEquals("A video", photo.baseName)
        val audio = DownloadOptionsView.switchMode(ui, prefs, DownloadMode.Audio)
        assertEquals("A video", audio.baseName)
        // The typed name stays on every switch.
        val typed = DownloadOptionsView.switchMode(ui.copy(nameTouched = true, baseName = "mine"), prefs, DownloadMode.Photo)
        assertEquals("mine", typed.baseName)
    }

    @Test
    fun languageAndTier() {
        val tracks = listOf(DownloadTrack("de", "de", 0, true, false, 10, listOf(SoundQuality.Normal)), DownloadTrack("en", "en", 1, false, false, 3, listOf(SoundQuality.Small)))
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), info(listOf(option(1080)), tracks = tracks), 1, prefs, null)
        val next = DownloadOptionsState.languagePicked(ui, "en", SoundQuality.Normal)
        assertEquals("en", next.trackKey)
        assertEquals(SoundQuality.Small, next.tier)
        assertFalse(next.langOpen)
        assertEquals(SoundQuality.Small, DownloadOptionsState.tierPicked(ui, SoundQuality.Small).tier)
    }

    @Test
    fun subtitlesAndItems() {
        var ui = DownloadOptionsUi()
        ui = DownloadOptionsState.subtitleToggled(ui, "en", true)
        ui = DownloadOptionsState.subtitleToggled(ui, "en", true)
        ui = DownloadOptionsState.subtitleToggled(ui, "de", true)
        assertEquals(listOf("en", "de"), ui.subLangs)
        ui = DownloadOptionsState.subtitleToggled(ui, "en", false)
        assertEquals(listOf("de"), ui.subLangs)
        ui = DownloadOptionsState.itemToggled(ui, 1, false)
        ui = DownloadOptionsState.itemToggled(ui, 2, false)
        assertEquals(listOf(1, 2), ui.itemOff)
        ui = DownloadOptionsState.itemToggled(ui, 1, true)
        assertEquals(listOf(2), ui.itemOff)
        // Clear all (every row is on) unticks every row; Pick all clears the list again.
        ui = DownloadOptionsState.allItemsToggled(ui, listOf(2, 3), allOn = true)
        assertEquals(listOf(2, 3), ui.itemOff)
        ui = DownloadOptionsState.allItemsToggled(ui, listOf(2, 3), allOn = false)
        assertTrue(ui.itemOff.isEmpty())
        val named = DownloadOptionsState.nameChanged(ui, "x")
        assertEquals("x", named.baseName)
        assertTrue(named.nameTouched)
    }

    @Test
    fun adding() {
        val ui = DownloadOptionsState.addStarted(DownloadOptionsUi(), queued = true)
        assertTrue(ui.adding)
        assertTrue(ui.queuedAdd)
        val failed = DownloadOptionsState.addFailed(ui, "Couldn't start this download.", stopped = false)
        assertFalse(failed.adding)
        assertEquals("Couldn't start this download.", failed.addError)
        assertTrue(DownloadOptionsState.addFinished(ui).let { !it.adding })
        assertEquals(DownloadOptionsUi(), DownloadOptionsUi().copy())
    }

    @Test
    fun sheets() {
        val open = DownloadOptionsState.languageSheet(DownloadOptionsUi(), true)
        assertTrue(open.langOpen)
        assertTrue(DownloadOptionsState.subtitleSheet(DownloadOptionsUi(), true).subsOpen)
        assertTrue(DownloadOptionsState.subtitlesOn(DownloadOptionsUi(), true).subsOn)
    }

    @Test
    fun itemView() {
        val read = info(listOf(option(1080), option(null, audioOnly = true)), photos = 2, videoItems = 1)
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), read, 1, prefs, null)
        val view = DownloadOptionsView.of(ui, prefs)
        // Untouched, a post with photos and videos opens on All.
        assertEquals(DownloadMode.All, view.activeMode)
        assertTrue(view.itemMode)
        assertEquals(3, view.itemRows.size)
        assertEquals(3, view.itemCount)
        assertTrue(view.allItemsOn)
        assertEquals("You'll get 2 photos and 1 video", view.itemSummary)
        assertEquals("YouTube · 2 photos, 1 video", view.itemMeta)
        // A photo-only post is Photo, and one photo is its own row.
        val onePhoto = DownloadOptionsView.of(DownloadOptionsState.readSucceeded(DownloadOptionsUi(mode = DownloadMode.Photo), info(listOf(option(1080)), photos = 1), 1, prefs, null), prefs)
        assertEquals(DownloadMode.Photo, onePhoto.activeMode)
        assertTrue(onePhoto.singlePhoto)
        assertEquals("You'll get the photo · 1080 × 1920", onePhoto.itemSummary)
    }

    @Test
    fun choicesView() {
        val read = info(listOf(option(1080), option(720), option(null, audioOnly = true)))
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), read, 1, prefs, null)
        val view = DownloadOptionsView.of(ui, prefs)
        assertEquals(DownloadMode.Video, view.activeMode)
        assertEquals(listOf(DownloadMode.Video, DownloadMode.Audio), view.switchKinds)
        assertEquals("1080p video · 95.4 MB", view.summary)
        assertEquals("1080p", view.picked?.row?.height?.let { "${it}p" })
        assertEquals(".mp4", ".${view.outExtShown}")
        // A name with a slash, or no name, blocks Download and says why.
        val bad = DownloadOptionsView.of(ui.copy(baseName = "a/b"), prefs)
        assertTrue(bad.blocked)
        assertEquals(DownloadOptionsCopy.nameSlash, bad.nameError)
        // Mobile data is named with the size.
        assertEquals("You're on mobile data. This is 95.4 MB.", DownloadOptionsView.of(ui, prefs, metered = true).mobileNote)
        // Wi-Fi only waits instead.
        assertEquals("This waits for Wi-Fi.", DownloadOptionsView.of(ui, prefs.copy(wifiOnly = true), metered = true).mobileNote)
    }

    @Test
    fun audioView() {
        val read = info(listOf(option(1080), option(null, audioOnly = true)), audioSources = listOf(source(160), source(96)))
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsUi(mode = DownloadMode.Audio, modeTouched = true), read, 1, prefs, null)
        val view = DownloadOptionsView.of(ui, prefs)
        assertEquals(DownloadMode.Audio, view.activeMode)
        assertTrue(view.ladderMode)
        assertEquals(listOf("best", "original", "opus", "mp3"), view.formats)
        assertEquals("160", view.rung?.kbps?.toString())
        assertEquals("opus", view.shownFormat)
        assertEquals("160 kbps", view.audioRate)
        assertEquals("Opus audio, 160 kbps · 3.8 MB", view.summary)
        // MP3: a fixed rate above the source is called a bigger file, not a better one.
        val mp3 = DownloadOptionsView.of(ui.copy(formatPick = "mp3", mp3Pick = "320"), prefs)
        assertEquals("mp3", mp3.audioFormat)
        assertEquals(160, mp3.aboveKbps)
        assertEquals("MP3 audio, 320 kbps", mp3.summary.substringBefore(" · "))
    }

    @Test
    fun subtitleGate() {
        val read = info(listOf(option(1080)), subtitles = listOf(DownloadSubtitle("en", false)))
        val ui = DownloadOptionsState.readSucceeded(DownloadOptionsState.initial(params, prefs), read, 1, prefs, null).copy(subsOn = true, subLangs = emptyList())
        val view = DownloadOptionsView.of(ui, prefs)
        assertTrue(view.needsLanguage)
        assertTrue(view.blocked)
        assertFalse(DownloadOptionsView.of(ui.copy(subLangs = listOf("en")), prefs).needsLanguage)
    }
}
