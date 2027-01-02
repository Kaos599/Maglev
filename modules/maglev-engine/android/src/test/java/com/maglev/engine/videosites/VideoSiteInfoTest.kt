package com.maglev.engine.videosites

import com.maglev.engine.Texts
import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.engineTexts
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Kotlin pick gives the rows scripts/test-video-sites.js expects from the TypeScript pick, on the same saved reads. */
class VideoSiteInfoTest : WithEnglishTexts() {
    @Test fun joinedSizeUsesBothRatesWhenLengthsAreMissing() {
        val read = JSONObject("""{"duration":80,"formats":[
          {"format_id":"v","url":"https://media.test/v.mp4","protocol":"https","ext":"mp4","height":720,"vcodec":"avc1.4d401f","acodec":"none","tbr":1000},
          {"format_id":"a","url":"https://media.test/a.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","abr":128}
        ]}""")
        val row = VideoSiteInfo.build(read).options.first()
        assertEquals(11_280_000L, row.estBytes)
        assertFalse(row.sizeExact)
        assertEquals(null, row.video.size)
        assertEquals(null, row.audio?.size)
        read.remove("duration")
        assertEquals(null, VideoSiteInfo.build(read).options.first().estBytes)
    }

    private fun fixture(name: String) = JSONObject(java.io.File("../../../scripts/fixtures/video-sites/$name.json").readText())

    @Test fun fallbackFileNamesAreTheSameInEveryLanguage() {
        val defaults = engineTexts
        engineTexts = object : Texts by defaults {
            override fun string(id: Int, args: Array<out Any>): String = "translated"
        }
        try {
            val video = VideoSiteInfo.build(fixture("youtube")).copy(title = "", site = "", id = "")
            val row = video.options.first { it.height == 720 }
            val photo = VideoSiteInfo.Photo("https://media.test/cover.jpg", null, null, "jpg", 1, null)
            val carousel = video.copy(photos = listOf(photo, photo.copy(position = 2)))
            assertEquals("Video 720p.${row.ext}", VideoSiteInfo.fileName(video, row))
            assertEquals("Photo 1.jpg", VideoSiteInfo.photoFileName(carousel, photo))
        } finally {
            engineTexts = defaults
        }
    }

    @Test fun formatSafetyMatchesTheApp() {
        val cases = fixture("format-safety")
        for (name in cases.keys()) {
            val row = cases.getJSONObject(name)
            val info = VideoSiteInfo.build(row.getJSONObject("read"), row.optString("phoneLanguage").ifBlank { null })
            fun expected(key: String): List<String> = row.getJSONArray(key).let { a -> (0 until a.length()).map(a::getString) }
            // An unlabelled picture cannot prove it carries the ranked sound track.
            val options = if (name in setOf("rankedFlac", "rankedMp3", "unrankedPictureWithRankedDub")) expected("options").filter { it != "audio-extract-picture" } else expected("options")
            assertEquals(name, options, info.options.map { it.id })
            assertEquals(name, expected("sounds"), info.audioSources.map { it.id })
            assertTrue(name, info.options.all { !it.video.url.contains("locked") && it.audio?.url?.contains("locked") != true })
        }
    }

    @Test fun phoneLanguageMatchingDefaultDoesNotUseUnknownOrWrongCombinedFiles() {
        val read = JSONObject("""{"formats":[
          {"format_id":"unknown","url":"https://media.test/u.mp4","protocol":"https","ext":"mp4","height":720,"vcodec":"avc1.4d401f","acodec":"mp4a.40.2"},
          {"format_id":"wrong","url":"https://media.test/de.m3u8","protocol":"m3u8_native","ext":"mp4","height":720,"vcodec":"avc1.4d401f","acodec":"mp4a.40.2","language":"de"},
          {"format_id":"en","url":"https://media.test/en.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10},
          {"format_id":"de","url":"https://media.test/de.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"de","language_preference":-1}
        ]}""")
        assertEquals(listOf("unknown", "audio-en"), VideoSiteInfo.build(read).options.map { it.id })
        assertEquals(listOf("audio-en"), VideoSiteInfo.build(read, "en").options.map { it.id })
        assertEquals(listOf("wrong", "audio-de"), VideoSiteInfo.build(read, "de").options.map { it.id })
    }

    @Test fun phoneLanguageFallsBackWhenOnlyItsOpusIsAvailable() {
        val read = JSONObject("""{"formats":[
          {"format_id":"picture","url":"https://media.test/picture.mp4","protocol":"https","ext":"mp4","height":720,"vcodec":"avc1.4d401f","acodec":"none"},
          {"format_id":"en","url":"https://media.test/en.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10},
          {"format_id":"de-opus","url":"https://media.test/de.opus","protocol":"https","ext":"opus","vcodec":"none","acodec":"opus","language":"de","language_preference":-1}
        ]}""")
        val fallback = VideoSiteInfo.build(read, "de")
        assertEquals(listOf("picture+en", "audio-en"), fallback.options.map { it.id })
        assertEquals(listOf("en"), fallback.audioSources.map { it.id })
        assertEquals("https://media.test/en.m4a", fallback.options.first().audio?.url)

        fun withSound(ext: String, codec: String, protocol: String = "https") = JSONObject(read.toString()).also {
            it.getJSONArray("formats").put(JSONObject("""{
              "format_id":"de-$ext","url":"https://media.test/de.$ext","protocol":"$protocol","ext":"$ext",
              "vcodec":"none","acodec":"$codec","language":"de","language_preference":-1
            }"""))
        }
        assertEquals(listOf("picture+de-m4a", "audio-de-m4a"), VideoSiteInfo.build(withSound("m4a", "mp4a.40.2"), "de").options.map { it.id })
        val opusStream = withSound("m3u8", "opus", "m3u8_native")
        opusStream.getJSONArray("formats").remove(0)
        assertEquals(listOf("audio-en"), VideoSiteInfo.build(opusStream, "de").options.map { it.id })

        val plain = withSound("flac", "flac")
        val stream = withSound("m3u8", "mp4a.40.2", "m3u8_native")
        for ((read, preferred) in listOf(plain to "audio-de-flac", stream to "audio-de-m3u8")) {
            assertEquals(listOf("picture+en", "audio-en"), VideoSiteInfo.build(read, "de").options.map { it.id })
            read.getJSONArray("formats").remove(0)
            assertEquals(listOf(preferred), VideoSiteInfo.build(read, "de").options.map { it.id })
        }
        val originalCombined = withSound("m4a", "mp4a.40.2")
        val picture = originalCombined.getJSONArray("formats").getJSONObject(0)
        picture.put("acodec", "mp4a.40.2").put("language", "en")
        assertEquals(listOf("picture", "audio-en"), VideoSiteInfo.build(originalCombined, "de").options.map { it.id })
        val locked = withSound("m4a", "mp4a.40.2")
        locked.getJSONArray("formats").getJSONObject(3).put("has_drm", true)
        assertEquals(listOf("picture+en", "audio-en"), VideoSiteInfo.build(locked, "de").options.map { it.id })

        val combined = JSONObject(read.toString())
        combined.getJSONArray("formats").put(JSONObject("""{
          "format_id":"combined-de","url":"https://media.test/de.mp4","protocol":"https","ext":"mp4",
          "height":720,"vcodec":"avc1.4d401f","acodec":"mp4a.40.2","language":"de"
        }"""))
        assertEquals(listOf("combined-de", "audio-extract-combined-de"), VideoSiteInfo.build(combined, "de").options.map { it.id })
    }

    @Test fun unrankedLabeledSoundsDoNotMix() {
        val read = JSONObject("""{"formats":[
          {"format_id":"en","url":"https://media.test/en.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","abr":128},
          {"format_id":"de","url":"https://media.test/de.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"de","abr":256}
        ]}""")
        assertEquals(listOf("audio-en"), VideoSiteInfo.build(read).options.map { it.id })
        assertEquals(listOf("en"), VideoSiteInfo.build(read).audioSources.map { it.id })
        assertEquals(listOf("audio-de"), VideoSiteInfo.build(read, "de").options.map { it.id })
    }

    @Test fun streamOnlySoundsStayInTheDefaultLanguage() {
        val read = JSONObject("""{"formats":[
          {"format_id":"en","url":"https://media.test/en.m3u8","protocol":"m3u8_native","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10,"abr":64},
          {"format_id":"de","url":"https://media.test/de.m3u8","protocol":"m3u8_native","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"de","language_preference":-1,"abr":256}
        ]}""")
        val info = VideoSiteInfo.build(read)
        assertEquals(listOf("audio-en"), info.options.map { it.id })
        assertEquals("en", VideoSiteInfo.addOptions(info, info.options.single(), "https://media.test/watch", null)["audioLanguage"])
        assertEquals(listOf("en"), info.audioSources.map { it.id })
    }

    @Test fun mixedPlainAndStreamKeepTheSelectedLanguageAndDescription() {
        val read = JSONObject("""{"formats":[
          {"format_id":"en-hls","url":"https://media.test/en.m3u8","protocol":"m3u8_native","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10,"abr":64},
          {"format_id":"de-aac","url":"https://media.test/de.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"de","language_preference":-1,"abr":128},
          {"format_id":"unknown","url":"https://media.test/u.opus","protocol":"https","ext":"opus","vcodec":"none","acodec":"opus","abr":256}
        ]}""")
        val original = VideoSiteInfo.build(read)
        assertEquals(listOf("audio-en-hls"), original.options.map { it.id })
        assertEquals(listOf("en-hls"), original.audioSources.map { it.id })
        assertEquals("en-hls", AudioLadder.plan(original, "best", "best", "variable")?.source?.id)
        val german = VideoSiteInfo.build(read, "de")
        assertEquals(listOf("audio-de-aac"), german.options.map { it.id })
        assertEquals(listOf("de-aac"), german.audioSources.map { it.id })
        // An unavailable phone language falls back to the known original, never the unlabelled file.
        assertEquals(listOf("en-hls"), VideoSiteInfo.build(read, "fr").audioSources.map { it.id })
        val unranked = JSONObject(read.toString())
        val formats = unranked.getJSONArray("formats")
        for (i in 0 until formats.length()) formats.getJSONObject(i).remove("language_preference")
        assertEquals(listOf("en-hls"), VideoSiteInfo.build(unranked).audioSources.map { it.id })
        val descriptions = JSONObject("""{"formats":[
          {"format_id":"en-hls","url":"https://media.test/en.m3u8","protocol":"m3u8_native","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10},
          {"format_id":"en-ad","url":"https://media.test/ad.flac","protocol":"https","ext":"flac","vcodec":"none","acodec":"flac","language":"en","language_preference":-10,"format_note":"audio description"}
        ]}""")
        assertEquals(listOf("en-hls"), VideoSiteInfo.build(descriptions).audioSources.map { it.id })
        val selectedDescription = JSONObject("""{"formats":[
          {"format_id":"ad-hls","url":"https://media.test/ad.m3u8","protocol":"m3u8_native","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10,"format_note":"audio description"},
          {"format_id":"normal","url":"https://media.test/normal.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":-1}
        ]}""")
        val selected = VideoSiteInfo.build(selectedDescription)
        assertEquals(listOf("audio-ad-hls"), selected.options.map { it.id })
        assertEquals(listOf("ad-hls"), selected.audioSources.map { it.id })
        assertEquals("ad-hls", AudioLadder.plan(selected, "best", "best", "variable")?.source?.id)
    }

    @Test fun stringMarkedLockedSoundIsNotOffered() {
        val read = JSONObject("""{"formats":[{"format_id":"locked","url":"https://media.test/locked.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","has_drm":"true"}]}""")
        val info = VideoSiteInfo.build(read)
        assertTrue(info.options.isEmpty())
        assertTrue(info.audioSources.isEmpty())
    }

    @Test fun unknownDefaultRemainsWhenItIsTheOnlyPlayablePicture() {
        val read = fixture("format-safety").getJSONObject("knownMatchWinsOverUnknown").getJSONObject("read")
        read.getJSONArray("formats").getJSONObject(1).put("vcodec", "vp09.00.41.08")
        val info = VideoSiteInfo.build(read, null, mapOf("avc" to "hardware", "vp9" to "none"))
        assertEquals(listOf("unknown", "audio-english"), info.options.map { it.id })
    }

    @Test fun cardLimitUsesTheSelectedUnchangedFileOnly() {
        val big = 5_000_000_000L
        val part = VideoSiteInfo.Part("https://example.org/v.mp4", emptyMap(), big)
        val video = VideoSiteInfo.Option("v", 1080, false, false, "mp4", big, part, null, sizeExact = true)
        val small = video.copy(id = "small", height = 360, estBytes = 100L, video = part.copy(size = 100L))
        val info = VideoSiteInfo.build(fixture("youtube")).copy(options = listOf(video, small))
        assertEquals(big, VideoSiteInfo.pick(info, "1080p")?.outputBytes)
        assertEquals(100L, VideoSiteInfo.pick(info, "360p")?.outputBytes)
        for (row in listOf(video.copy(sizeExact = false), video.copy(stream = "hls"),
            video.copy(audio = part), video.copy(audioOnly = true, extractAudio = true))) {
            assertEquals(big, row.estBytes)
            assertEquals(null, row.outputBytes)
        }
        val prefs = com.maglev.engine.share.QuickSharePrefs.AudioPrefs("mp3", "best", "192")
        val conversion = AudioAdd.Choice(prefs, null, video.copy(audioOnly = true))
        assertEquals(big, conversion.needBytes)
        assertEquals(null, conversion.outputBytes)
    }

    @Test fun joinedSoundKeepsItsOwnLanguage() {
        val read = fixture("youtube")
        val formats = read.getJSONArray("formats")
        for (i in 0 until formats.length()) {
            val f = formats.getJSONObject(i)
            f.put("language", if (f.optString("vcodec") == "none") "gu" else "en")
        }
        val info = VideoSiteInfo.build(read)
        val row = info.options.first { it.audio != null }
        assertEquals("gu", VideoSiteInfo.addOptions(info, row, "https://www.youtube.com/watch?v=x", null)["audioLanguage"])
    }

    @Test fun youTubeMatchesTheAppPick() {
        val info = VideoSiteInfo.build(fixture("youtube"))
        val videos = info.options.filter { !it.audioOnly }
        assertEquals("2160,1440,1080,720,480,360,240,144", videos.joinToString(",") { it.height.toString() })
        assertEquals("315+140,308+140", videos.take(2).joinToString(",") { it.id })
        val p1080 = videos.first { it.height == 1080 }
        assertEquals("299+140", p1080.id)
        assertEquals("audio-140", info.options.last().id)
        assertEquals(9, info.options.size)
        assertEquals("1080p · 255 MB", VideoSiteInfo.line(p1080))
        assertEquals("Audio only · 9.8 MB", VideoSiteInfo.line(info.options.last()))
        assertTrue(info.options.all { it.audioOnly || it.sizeExact })
        assertEquals(1080, VideoSiteInfo.pick(info, "1080p")?.height)
        assertEquals(2160, VideoSiteInfo.pick(info, "2160p")?.height)
        assertEquals(720, VideoSiteInfo.pick(info, "720p")?.height)
        assertTrue(VideoSiteInfo.pick(info, "audio")?.audioOnly == true)
        val opts = VideoSiteInfo.addOptions(info, p1080, "https://www.youtube.com/watch?v=x", null)
        assertTrue(opts["parts"] is Map<*, *> && (opts["name"] as String).endsWith(" 1080p.mp4"))
        // A joined video carries its tags inside the file; a sound save does not.
        assertTrue(opts["videoTags"] is Map<*, *>)
        assertEquals(null, VideoSiteInfo.addOptions(info, info.options.last(), "https://www.youtube.com/watch?v=x", null)["videoTags"])
        // The Stats tag says video, the quality saved and the run it belongs to.
        val tag = opts["stats"] as Map<*, *>
        assertEquals("video", tag["via"])
        assertEquals("1080p", tag["format"])
        assertEquals(null, tag["batch"])
        assertEquals("0123456789ab", (VideoSiteInfo.addOptions(info, p1080, "https://www.youtube.com/watch?v=x", null, "0123456789ab")["stats"] as Map<*, *>)["batch"])
        assertEquals("mp3", (VideoSiteInfo.addOptions(info, info.options.last(), "https://www.youtube.com/watch?v=x", null, null, "mp3")["stats"] as Map<*, *>)["format"])
    }

    /** The same photo pick scripts/test-video-sites.js checks for the TypeScript builder. */
    @Test fun photosPickTheLargestSizeAndAJpgOnATie() {
        fun c(u: String, w: Int? = null, h: Int? = null) = JSONObject().put("url", "https://scontent.cdninstagram.com/v/$u?stp=x&oe=1").apply {
            if (w != null) put("width", w)
            if (h != null) put("height", h)
        }
        val r = JSONObject().put("title", "Post by someone").put("extractor_key", "Instagram").put("formats", org.json.JSONArray())
            .put("images", org.json.JSONArray(listOf(
                JSONObject().put("position", 2).put("candidates", org.json.JSONArray(listOf(c("s150.jpg", 150, 150), c("p640.webp", 640, 800), c("p1080.webp", 1080, 1350), c("p1080.jpg", 1080, 1350)))),
                JSONObject().put("position", 3).put("candidates", org.json.JSONArray(listOf(c("n1.jpg"), c("n2.heic")))),
            )))
        val info = VideoSiteInfo.build(r)
        assertTrue(info.options.isEmpty())
        assertEquals(listOf(2, 3), info.photos.map { it.position })
        assertTrue(info.photos[0].url.contains("p1080.jpg"))
        assertEquals("jpg", info.photos[0].ext)
        assertTrue(info.photos[1].url.contains("n2.heic"))
        assertEquals("heic", info.photos[1].ext)
        assertEquals(null, info.photos[1].width)
        assertEquals("jpg", VideoSiteInfo.photoExtOf("https://a.test/x"))
        // A restored photo's name already ends in its extension, in any case.
        assertEquals("Post iOS!.jpg", VideoSiteInfo.withExt("Post iOS!.jpg", "jpg"))
        assertEquals("Post.JPG", VideoSiteInfo.withExt("Post.JPG", "jpg"))
        assertEquals("Post.jpg", VideoSiteInfo.withExt("Post", "jpg"))
    }

    /** The size a picture is shown whole at: its own shape, about 1080 pixels long, and never the file that is saved. */
    @Test fun theWholePictureIsALargerSizeOfTheSameShape() {
        fun photo(site: String, vararg sizes: Pair<Int, Int>): VideoSiteInfo.Photo {
            val candidates = org.json.JSONArray(sizes.map { (w, h) ->
                JSONObject().put("url", "https://scontent.cdninstagram.com/v/$w-$h.jpg").apply {
                    if (w > 0) put("width", w)
                    if (h > 0) put("height", h)
                }
            })
            val image = JSONObject().put("position", 1).put("candidates", candidates)
            return VideoSiteInfo.photosOf(JSONObject().put("extractor_key", site).put("images", org.json.JSONArray().put(image))).single()
        }
        fun check(whole: String, preview: String, site: String, vararg sizes: Pair<Int, Int>) {
            for (order in listOf(sizes.toList(), sizes.reversed())) {
                val p = photo(site, *order.toTypedArray())
                assertEquals("https://scontent.cdninstagram.com/v/$whole.jpg", p.whole)
                assertEquals("https://scontent.cdninstagram.com/v/$preview.jpg", p.preview)
                assertFalse(p.whole == p.url)
            }
        }
        // Instagram cuts squares out of a tall photo and lists them with its real sizes.
        check("640-800", "150-150", "Instagram", 150 to 150, 640 to 800, 1080 to 1350)
        check("1080-1350", "150-150", "Instagram", 150 to 150, 640 to 640, 1080 to 1080, 640 to 800, 1080 to 1350, 1440 to 1800)
        // Reddit's sizes are rounded to whole pixels. The first one long enough is taken, not the largest.
        check("1080-607", "216-121", "Reddit", 108 to 60, 216 to 121, 320 to 180, 640 to 360, 960 to 540, 1080 to 607, 4000 to 2250)
        check("640-1138", "216-384", "Reddit", 216 to 384, 640 to 1138, 960 to 1707, 1080 to 1920, 2160 to 3840)
        check("1024-683", "240-160", "Pinterest", 240 to 160, 1024 to 683, 1600 to 1067, 3000 to 2000)
        // Reddit cuts a tall picture at twice its width in every size, so a phone's screenshot has none of its own shape.
        check("960-1920", "216-432", "Reddit", 108 to 216, 216 to 432, 320 to 640, 640 to 1280, 960 to 1920, 1080 to 2340)
        // 1080 by 2160 would do as well, but as a PNG it can be heavier than the card loads.
        check("960-1920", "216-432", "Reddit", 216 to 432, 640 to 1280, 960 to 1920, 1080 to 2160, 1440 to 3120)
        // Only squares, or squares and something further off.
        check("1080-1080", "150-150", "Instagram", 150 to 150, 1080 to 1080, 1080 to 1350)
        check("640-640", "150-150", "Instagram", 150 to 150, 640 to 640, 800 to 200, 1080 to 1350)
        // With one size, or none that says its shape, the small one is all there is.
        check("640-640", "640-640", "Instagram", 640 to 640, 1080 to 1350)
        check("640-0", "640-0", "Instagram", 640 to 0, 1080 to 1350)
        check("240-300", "240-300", "Instagram", 240 to 300, 1600 to 0)
        assertEquals(null, photo("Instagram", 1080 to 1350).whole)
    }

    /** Later fresh reads may use your account only for a private save that already did, so every add of a queue has to say so. */
    @Test fun aPrivateSaveRemembersThatYourAccountReadIt() {
        val info = VideoSiteInfo.build(fixture("youtube"))
        val row = info.options.first()
        val page = "https://example.org/v"
        fun stats(o: Map<String, Any?>) = (o["stats"] as? Map<*, *>).orEmpty()
        val photo = VideoSiteInfo.Photo("https://example.test/1.jpg", null, null, "jpg", 1, null)
        val withAccount = listOf(
            VideoSiteInfo.addOptions(info, row, page, null, noSite = true, account = true),
            VideoSiteInfo.photoAddOptions(photo, page, "a.jpg", null, noSite = true, account = true),
        )
        for (o in withAccount) assertEquals(true, stats(o)["account"])
        val without = listOf(
            VideoSiteInfo.addOptions(info, row, page, null, noSite = true),
            VideoSiteInfo.addOptions(info, row, page, null),
            VideoSiteInfo.photoAddOptions(photo, page, "a.jpg", null, noSite = true),
        )
        for (o in without) assertFalse("account" in stats(o))
    }

    /** The choices match the post: a sound (SoundCloud) or a video (YouTube, X) never gets Photo or All, whatever its cover. */
    @Test fun aSoundOrAVideoHasNoPhotos() {
        for (name in listOf("soundcloud", "youtube", "x", "instagram")) {
            val info = VideoSiteInfo.build(fixture(name))
            assertTrue(name, info.photos.isEmpty())
            assertTrue(name, info.videoItems.isEmpty())
            assertFalse(name, info.mixed)
        }
        // Bad places are skipped, and a picture link must be https.
        val r = JSONObject().put("video_items", org.json.JSONArray(listOf(
            JSONObject().put("position", 0), JSONObject().put("position", 2).put("thumbnail", "http://a.test/x.jpg").put("duration", 4.0),
            JSONObject().put("position", 2), JSONObject().put("position", 1).put("thumbnail", "https://a.test/y.jpg"),
        )))
        val items = VideoSiteInfo.videoItemsOf(r)
        assertEquals(listOf(1, 2), items.map { it.position })
        assertEquals("https://a.test/y.jpg", items[0].thumbnail)
        assertEquals(null, items[1].thumbnail)
        assertEquals(4.0, items[1].durationSec)
    }

    /** A JioSaavn song: two plain m4a files with no codec named (128 and 320 kbps). It is Audio only, the 320 one. */
    @Test fun aJioSaavnSongIsAudioAtItsBestBitrate() {
        fun f(kbps: Int) = JSONObject().put("format_id", "$kbps").put("url", "https://aac.saavncdn.com/$kbps.mp4")
            .put("ext", "m4a").put("abr", kbps).put("vcodec", "none").put("protocol", "https")
        val info = VideoSiteInfo.build(
            JSONObject().put("title", "Leja Re").put("id", "OQsEfQFVUXk").put("extractor_key", "JioSaavnSong").put("duration", 224)
                .put("formats", org.json.JSONArray(listOf(f(128), f(320)))),
        )
        assertTrue(info.options.isNotEmpty() && info.options.all { it.audioOnly })
        assertEquals("audio-320", info.options.first().id)
        assertEquals(null, VideoSiteInfo.pick(info, "1080p"))
        assertEquals("audio-320", VideoSiteInfo.pick(info, "audio")?.id)
    }

    @Test fun streamOnlySiteGivesAnAudioRowForTheStreamPath() {
        val info = VideoSiteInfo.build(fixture("soundcloud"))
        assertEquals(1, info.options.size)
        val o = info.options.single()
        assertEquals("audio-hls_aac_160k", o.id)
        assertEquals("hls", o.stream)
        assertTrue(o.audioOnly)
        assertEquals(4_800_000L, o.estBytes)
        assertEquals("Audio only · ~4.6 MB", VideoSiteInfo.line(o))
        val opts = VideoSiteInfo.addOptions(info, o, "https://soundcloud.com/forss/flickermood", null)
        assertEquals("https://soundcloud.com/", (opts["headers"] as Map<*, *>)["Referer"])
        assertTrue(opts["parts"] == null && opts["extractAudio"] == null)
    }

    @Test fun aJobFollowsTheKindTheReadHas() {
        val prefs = com.maglev.engine.share.QuickSharePrefs.AudioPrefs("best", "best", "variable")
        // Save as Video on a sound-only read (a SoundCloud track) saves the sound, as the card does.
        val (sound, row) = VideoJobs.kindFor(VideoSiteInfo.build(fixture("soundcloud")), "1080p", prefs, "1080p")
        assertTrue(sound != null && row == null)
        // A read with both kinds keeps what Save as says.
        val yt = VideoSiteInfo.build(fixture("youtube"))
        val (a1, v1) = VideoJobs.kindFor(yt, "720p", prefs, "1080p")
        assertTrue(a1 == null && v1?.height == 720)
        val (a2, v2) = VideoJobs.kindFor(yt, "audio", prefs, "1080p")
        assertTrue(a2 != null && v2 == null)
        // Save as Audio on a read with no sound Maglev can save takes the picture at the Video quality setting.
        val noSound = yt.copy(options = yt.options.filter { !it.audioOnly }, audioSources = emptyList())
        val (a3, v3) = VideoJobs.kindFor(noSound, "audio", prefs, "480p")
        assertTrue(a3 == null && v3?.height == 480)
    }

    @Test fun oneAddressAndUnmarkedSoundMatchTheApp() {
        fun row(o: VideoSiteInfo.Option) = "${o.id} ${o.ext} ${if (o.audioOnly) "sound" else o.stream ?: "${o.height}p"}"
        for (set in listOf("one-address", "unmarked-sound")) {
            val all = fixture(set)
            for (site in all.keys()) {
                val c = all.getJSONObject(site)
                fun want(k: String) = c.getJSONArray(k).let { a -> (0 until a.length()).joinToString(",") { a.getString(it) } }
                val info = VideoSiteInfo.build(c.getJSONObject("read"))
                assertEquals(site, want("options"), info.options.joinToString(",") { row(it) })
                assertEquals(site, want("sounds"), info.audioSources.joinToString(",") { "${it.id} ${it.codec} ${it.ext}" })
            }
        }
    }

    @Test fun aPodcastEpisodeFollowsTheAudioSettings() {
        val info = VideoSiteInfo.build(fixture("one-address").getJSONObject("iheart").getJSONObject("read"))
        val asIs = AudioAdd.choose(info, com.maglev.engine.share.QuickSharePrefs.AudioPrefs("best", "best", "variable"))!!
        assertEquals("mp3", asIs.plan!!.save.ext)
        assertEquals(null, asIs.plan!!.save.audioFormat)
        val mp3 = AudioAdd.choose(info, com.maglev.engine.share.QuickSharePrefs.AudioPrefs("mp3", "best", "128"))!!
        assertEquals(128, mp3.plan!!.save.mp3Bitrate)
    }

    @Test fun anMp3PlaylistIsNotAnAudioRow() {
        // Only AAC is copied into an .m4a; an MP3 playlist would be saved as something no player opens.
        val raw = JSONObject("""{"title":"x","formats":[{"format_id":"m","url":"https://s.test/m.m3u8","ext":"mp3","vcodec":"none","acodec":"mp3","abr":128,"protocol":"m3u8_native"}]}""")
        assertEquals(0, VideoSiteInfo.build(raw).options.size)
    }

    @Test fun plainFilesWinOverPlaylists() {
        val f = org.json.JSONArray(
            listOf(
                JSONObject("{\"format_id\":\"hls-a\",\"url\":\"https://s.test/a.m3u8\",\"ext\":\"m4a\",\"vcodec\":\"none\",\"acodec\":\"mp4a.40.2\",\"abr\":256,\"tbr\":256,\"protocol\":\"m3u8_native\"}"),
                JSONObject("{\"format_id\":\"a\",\"url\":\"https://s.test/a.m4a\",\"ext\":\"m4a\",\"vcodec\":\"none\",\"acodec\":\"mp4a.40.2\",\"abr\":128,\"tbr\":128,\"filesize\":1600000,\"protocol\":\"https\"}"),
                JSONObject("{\"format_id\":\"hls-720\",\"url\":\"https://s.test/720.m3u8\",\"ext\":\"mp4\",\"vcodec\":\"avc1.4D401F\",\"acodec\":\"mp4a.40.2\",\"height\":720,\"tbr\":3000,\"protocol\":\"m3u8_native\"}"),
                JSONObject("{\"format_id\":\"p360\",\"url\":\"https://s.test/360.mp4\",\"ext\":\"mp4\",\"vcodec\":\"avc1.4D401E\",\"acodec\":\"mp4a.40.2\",\"height\":360,\"tbr\":500,\"filesize\":6000000,\"protocol\":\"https\"}"),
            ),
        )
        val info = VideoSiteInfo.build(JSONObject().put("title", "mixed").put("duration", 100).put("formats", f))
        assertEquals("p360,audio-a", info.options.joinToString(",") { it.id })
        assertTrue(info.options.all { it.stream == null })
    }

    @Test fun streamVariantChoiceMatchesTheApp() {
        fun v(id: String, h: Int?, bw: Int, codecs: String, audio: String) = mapOf("id" to id, "height" to h, "bandwidth" to bw, "codecs" to codecs, "audio" to audio)
        val master = mapOf(
            "kind" to "hls",
            "variants" to listOf(v("v1", 1080, 3000000, "avc1.640028,mp4a.40.2", "separate"), v("v2", 720, 1500000, "avc1.64001f,mp4a.40.2", "muxed"), v("v3", null, 128000, "mp4a.40.2", "muxed")),
            "audio_tracks" to listOf(mapOf("id" to "a0")),
        )
        assertEquals("v2", VideoStreams.selection(master, 720, false)?.get("variantId"))
        assertEquals("v1", VideoStreams.selection(master, 1440, false)?.get("variantId"))
        assertEquals("v2", VideoStreams.selection(master, 480, false)?.get("variantId"))
        assertEquals("v3", VideoStreams.selection(master, null, true)?.get("variantId"))
        assertEquals("a0", VideoStreams.selection(master, 1080, false)?.get("audioId"))
        val media = mapOf("kind" to "hls", "variants" to listOf(v("v0", null, 0, "", "muxed")))
        assertEquals("v0", VideoStreams.selection(media, null, true)?.get("variantId"))
        assertEquals("v0", VideoStreams.selection(media, 720, false)?.get("variantId"))
        assertEquals(null, VideoStreams.selection(mapOf("kind" to "hls", "variants" to emptyList<Any>()), null, true))
    }

    @Test fun lockedPicturesAndSoundNeverEnterThePair() {
        val read = fixture("youtube")
        val formats = read.getJSONArray("formats")
        for (i in 0 until formats.length()) {
            val f = formats.getJSONObject(i)
            if (f.optString("format_id") in setOf("299", "140")) f.put("has_drm", true)
        }
        val rows = VideoSiteInfo.build(read).options
        assertTrue(rows.any { it.height == 1080 && it.id.endsWith("+139") })
        assertTrue(rows.none { "299" in it.id || "140" in it.id })
    }

    @Test fun eachHeightTakesAPictureThePhonePlays() {
        fun phone(vararg o: Pair<String, String>): Map<String, Any?> =
            mapOf("avc" to "hardware", "hevc" to "hardware", "hevc10" to "none", "av1" to "none", "av1_10" to "none", "vp9" to "hardware", "vp9_10" to "none") + o
        fun ids(info: VideoSiteInfo.Info) = info.options.filter { !it.audioOnly }.joinToString(",") { "${it.height}:${it.id}${if (it.wontPlay) "!" else ""}" }
        // The same reads and answers as the "playable" checks in scripts/test-video-sites.js.
        val streams = fixture("stream-playback")
        val compatible = VideoSiteInfo.build(streams, null, phone())
        assertEquals("1080:high!,720:compatible", ids(compatible))
        assertEquals(720, VideoSiteInfo.pick(compatible, "1080p")?.height)
        assertEquals("1080:high,720:fast", ids(VideoSiteInfo.build(streams)))
        streams.getJSONArray("formats").getJSONObject(1).put("language", "en")
        streams.getJSONArray("formats").getJSONObject(2).put("language", "de")
        assertEquals("1080:high!,720:fast!", ids(VideoSiteInfo.build(streams, null, phone())))
        val old = VideoSiteInfo.build(fixture("youtube"), null, phone("vp9" to "none"))
        val languageStreams = JSONObject("""{"formats":[
            {"format_id":"en-audio","vcodec":"none","acodec":"mp4a.40.2","language":"en","language_preference":10,"tbr":64,"url":"https://s.test/en-audio.m3u8","protocol":"m3u8_native"},
            {"format_id":"en-fast","height":720,"vcodec":"av01.0.05M.08","acodec":"mp4a.40.2","language":"en","tbr":3000,"url":"https://s.test/en-fast.m3u8","protocol":"m3u8_native"},
            {"format_id":"en-compatible","height":720,"vcodec":"avc1.64001f","acodec":"mp4a.40.2","language":"en","tbr":1000,"url":"https://s.test/en-compatible.m3u8","protocol":"m3u8_native"},
            {"format_id":"unknown","height":720,"vcodec":"avc1.64001f","acodec":"mp4a.40.2","tbr":5000,"url":"https://s.test/unknown.m3u8","protocol":"m3u8_native"},
            {"format_id":"de","height":720,"vcodec":"avc1.64001f","acodec":"mp4a.40.2","language":"de","tbr":6000,"url":"https://s.test/de.m3u8","protocol":"m3u8_native"}
        ]}""")
        assertEquals("720:en-compatible", ids(VideoSiteInfo.build(languageStreams, null, phone())))
        assertEquals("720:en-fast", ids(VideoSiteInfo.build(languageStreams)))
        assertTrue(ids(old), ids(old).startsWith("2160:315+140!,1440:308+140!,1080:299+140,"))
        assertEquals(1080, VideoSiteInfo.pick(old, "2160p")?.height)
        assertTrue(ids(VideoSiteInfo.build(fixture("youtube"), null, phone("vp9" to "software", "av1" to "hardware"))).startsWith("2160:401+140,1440:400+140,1080:299+140,"))
        assertTrue(ids(VideoSiteInfo.build(fixture("youtube"), null, phone("avc" to "software"))).contains("1080:303+140,"))
        assertEquals(ids(VideoSiteInfo.build(fixture("youtube"))), ids(VideoSiteInfo.build(fixture("youtube"), null, null)))
        assertEquals("software", VideoSiteInfo.decodeLevel("vp9.2", phone("vp9_10" to "software")))
        assertEquals("software", VideoSiteInfo.decodeLevel("vp09.02.51.10", phone("vp9_10" to "software")))
        assertEquals("hardware", VideoSiteInfo.decodeLevel("vp09.00.51.08", phone("vp9_10" to "software")))
        assertEquals("unknown", VideoSiteInfo.decodeLevel("vp8", phone()))
    }

    @Test fun hdrPicturesAreNeverOffered() {
        assertTrue(VideoSiteInfo.pictureJoins("vp09.00.51.08", "SDR"))
        assertTrue(VideoSiteInfo.pictureJoins("av01.0.13M.08", null))
        assertTrue(!VideoSiteInfo.pictureJoins("vp09.02.51.10", "HDR10"))
        assertTrue(!VideoSiteInfo.pictureJoins("av01.0.13M.10", null))
        assertTrue(!VideoSiteInfo.pictureJoins("hvc1.2.4.L153", null))
        assertTrue(!VideoSiteInfo.pictureJoins("avc1.640028", "HDR10"))
    }

    @Test fun xAndInstagramMatchTheAppPick() {
        val x = VideoSiteInfo.build(fixture("x"))
        assertEquals("360:http-832,180:http-256,null:audio-extract-http-256", x.options.joinToString(",") { "${it.height}:${it.id}" })
        assertEquals(4843570L, x.options.first().estBytes)
        assertEquals("360p · ~4.6 MB", VideoSiteInfo.line(x.options.first()))
        // Taken out of a video: the number is the download, never plain.
        assertEquals("Audio only · downloads ~1.7 MB", VideoSiteInfo.line(x.options.last()))
        assertEquals(false, x.options.last().sizeExact)
        val ig = VideoSiteInfo.build(fixture("instagram"))
        // Unknown size is a dash, as the app shows it.
        assertEquals("Video · —", VideoSiteInfo.line(ig.options.first()))
        assertEquals("2,audio-extract-2", ig.options.joinToString(",") { it.id })
        assertEquals(true, VideoSiteInfo.addOptions(ig, ig.options.last(), "https://www.instagram.com/reel/a/", null)["extractAudio"])
        // One file saved as the site sent it is never rewritten, so it carries no tags to put in.
        assertEquals(null, VideoSiteInfo.addOptions(ig, ig.options.first(), "https://www.instagram.com/reel/a/", null)["videoTags"])
    }

    @Test fun aSizeFromAPageOffTheListIsAGuess() {
        val generic = fixture("youtube").put("extractor_key", "Generic").put("webpage_url", "https://blog.example.net/post")
        val info = VideoSiteInfo.build(generic)
        assertTrue(info.options.none { it.sizeExact })
        assertTrue(info.options.none { it.video.size != null })
        assertEquals("1080p · ~255 MB", VideoSiteInfo.line(info.options.first { it.height == 1080 }))
        val offList = VideoSiteInfo.build(fixture("youtube").put("webpage_url", "https://blog.example.net/post")) { false }
        assertTrue(offList.options.none { it.sizeExact })
        val listed = VideoSiteInfo.build(fixture("youtube").put("webpage_url", "https://www.youtube.com/watch?v=x")) { true }
        assertTrue(listed.options.last().sizeExact)
    }
}
