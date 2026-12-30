package com.maglev.engine.videosites

import com.maglev.engine.util.Json
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VideoStreamsTest {
    private fun track(id: String) = mapOf("id" to id, "lang" to "en", "name" to "English")

    private fun variant(height: Int) = mapOf(
        "id" to "picture-$height", "height" to height, "bandwidth" to height * 1000, "audio" to "separate",
    )

    @Test fun sharedManifestKeepsTheChosenPictureAndPhoneLanguage() {
        for (kind in listOf("dash", "hls")) {
            val protocol = if (kind == "dash") "http_dash_segments" else "m3u8_native"
            val read = JSONObject("""{"formats":[
              {"format_id":"en","url":"https://media.test/en.m4a","protocol":"https","ext":"m4a","vcodec":"none","language":"en","language_preference":10},
              {"format_id":"de","url":"https://media.test/de.m4a","protocol":"https","ext":"m4a","vcodec":"none","language":"de-DE"},
              {"format_id":"original","url":"https://media.test/en","manifest_url":"https://media.test/en","protocol":"$protocol","height":720,"vcodec":"avc1","language":"en"},
              {"format_id":"fast","url":"https://media.test/master","manifest_url":"https://media.test/master","protocol":"$protocol","height":720,"vcodec":"av01","language":"de_DE","tbr":3000},
              {"format_id":"compatible","url":"https://media.test/master","manifest_url":"https://media.test/master","protocol":"$protocol","height":720,"vcodec":"avc1.64001f","language":"de-DE","tbr":1500}
            ]}""")
            val info = VideoSiteInfo.build(read, "de", mapOf("av1" to "none", "avc" to "hardware"))
            val row = requireNotNull(VideoSiteInfo.pick(info, "720"))
            assertEquals("compatible", row.id)
            val avc = variant(720) + mapOf("id" to "avc", "codecs" to "mp4a.40.2, AVC1.64001F", "audio_track_ids" to listOf("en", "de"))
            val av1 = avc + mapOf("id" to "av1", "codecs" to "av01", "bandwidth" to 3000000)
            fun choose(vararg variants: Map<String, Any?>) = VideoStreams.selection(
                mapOf("kind" to kind, "variants" to variants.toList(), "audio_tracks" to listOf(track("en"), mapOf("id" to "de", "lang" to "de_DE"))),
                row.height, row.audioOnly, part = row.video,
            )
            assertEquals("avc", choose(av1, avc)?.get("variantId"))
            assertEquals("de", choose(avc, av1)?.get("audioId"))
            if (kind == "hls") {
                val english = avc + mapOf("id" to "english", "audio_track_ids" to listOf("en"), "bandwidth" to 1500000)
                assertEquals("avc", choose(english, avc)?.get("variantId"))
            }
            assertNull(choose(av1))
            assertNull(choose(avc + ("audio" to "none")))
            assertNull(choose(avc + ("codecs" to "avc1.4d401f")))
            fun codecChoice(reader: String, probe: String): String? {
                val picture = requireNotNull(row.video.streamPicture).copy(codec = reader)
                val answer = mapOf("kind" to kind, "variants" to listOf(avc + mapOf("audio" to "muxed", "codecs" to probe)))
                return VideoStreams.selection(answer, 720, false, row.video.copy(streamPicture = picture))?.get("variantId") as? String
            }
            assertEquals("avc", codecChoice("h264", "avc1.64001f"))
            assertNull(codecChoice("av01.0.05m.08", "av01.0.05M.10"))
            assertNull(codecChoice("av1", "av01.0.05M.10"))
            assertNull(choose(avc, avc + ("id" to "another")))
        }
    }

    @Test fun sharedHlsMasterUsesOnlyAnExactLanguageInThePickedVariantsAudioGroup() {
        val read = JSONObject("""{"formats":[
          {"format_id":"sound","url":"https://media.test/audio.m3u8","protocol":"m3u8_native","vcodec":"none","acodec":"mp4a.40.2","language":"en-US","language_preference":10},
          {"format_id":"english","url":"https://media.test/master.m3u8","protocol":"m3u8_native","height":720,"width":1280,"vcodec":"avc1","acodec":"mp4a.40.2","language":"en-US"},
          {"format_id":"german","url":"https://media.test/master.m3u8","protocol":"m3u8_native","height":720,"width":640,"vcodec":"hvc1","acodec":"ac3","language":"de"}
        ]}""")
        val info = VideoSiteInfo.build(read)
        val variant = mapOf("id" to "picture", "height" to 720, "audio" to "separate", "codecs" to "avc1")
        val tracks = listOf(
            mapOf("id" to "de", "lang" to "de"),
            mapOf("id" to "en", "lang" to " EN_us "),
            mapOf("id" to "gb", "lang" to "en-GB"),
        )
        fun probe(vararg ids: String) = mapOf(
            "kind" to "hls",
            "variants" to listOf(variant + ("audio_track_ids" to ids.toList())),
            "audio_tracks" to tracks,
        )
        for (quality in listOf("best", "720")) {
            val row = requireNotNull(VideoSiteInfo.pick(info, quality))
            assertEquals("english", row.id)
            fun select(answer: Map<String, Any?>) =
                VideoStreams.selection(answer, row.height, row.audioOnly, row.video)
            assertNull(select(probe("de", "gb")))
            assertNull(select(probe("de", "en", "en")))
            assertEquals("en", select(probe("de", "en", "gb"))?.get("audioId"))
        }
    }

    @Test fun unattendedMixedAudioKeepsTheEngineDefaultOrDeclines() {
        for (camel in listOf(false, true)) {
            fun choose(hint: Any?, ids: List<String>? = listOf("fr", "hi"), pool: List<String> = listOf("fr", "hi")): Map<String, Any?>? {
                val mixed = if (camel) "mixedAudio" else "mixed_audio"
                val scoped = if (camel) "audioTrackIds" else "audio_track_ids"
                val tracks = if (camel) "audioTracks" else "audio_tracks"
                val picture = variant(720) + (mixed to hint) + (scoped to ids)
                val probe = mapOf("kind" to "hls", "variants" to listOf(picture), tracks to pool.map(::track))
                return VideoStreams.selection(probe, 720, false)
            }
            val key = if (camel) "defaultId" else "default_id"
            val hint = mapOf(key to "hi")
            val automatic = mapOf("kind" to "hls", "variantId" to "picture-720")
            assertEquals(automatic, choose(hint))
            assertEquals(automatic, choose(hint, pool = listOf("hi", "fr")))
            assertNull(choose(mapOf(key to null)))
            assertNull(choose(null))
            assertNull(choose(emptyMap<String, String>()))
            assertNull(choose(hint, ids = null))
            assertNull(choose(hint, ids = listOf("fr")))
            assertNull(choose(hint, pool = listOf("fr")))
            assertNull(choose(hint, ids = listOf("hi", "hi")))
            assertNull(choose(hint, pool = listOf("hi", "hi")))
        }
    }

    @Test fun jniOptionsDistinguishAnAutomaticDefaultFromALanguagePress() {
        fun wire(stream: Map<String, Any?>): Any? {
            val options = Json.snakeify(mapOf("stream" to stream))
            return Json.parseObject(Json.toJson(options))["stream"]
        }
        val picture = variant(720) + mapOf(
            "audio_track_ids" to listOf("fr", "hi"),
            "mixed_audio" to mapOf("default_id" to "hi"),
        )
        val probe = mapOf("kind" to "hls", "variants" to listOf(picture), "audio_tracks" to listOf(track("fr"), track("hi")))
        val automatic = requireNotNull(VideoStreams.selection(probe, 720, false))
        val expected = mapOf("kind" to "hls", "variant_id" to "picture-720")
        assertEquals(expected, wire(automatic))
        assertEquals(expected + ("audio_id" to "fr"), wire(automatic + ("audioId" to "fr")))
    }

    @Test fun backgroundHlsUsesTheChosenAudioGroupInEitherProbeOrder() {
        val low = variant(360) + ("audio_track_ids" to listOf("low-en"))
        val high = variant(1080) + ("audio_track_ids" to listOf("high-en"))
        val tracks = listOf(track("low-en"), track("high-en"))
        for (order in listOf(tracks, tracks.reversed())) {
            val probe = mapOf("kind" to "hls", "variants" to listOf(high, low), "audio_tracks" to order)
            assertEquals(
                mapOf("kind" to "hls", "variantId" to "picture-1080", "audioId" to "high-en"),
                VideoStreams.selection(probe, 1080, false),
            )
            assertEquals(
                mapOf("kind" to "hls", "variantId" to "picture-360", "audioId" to "low-en"),
                VideoStreams.selection(probe, 480, false),
            )
        }
    }

    @Test fun implicitVideoPrefersPlayableSoundWithoutReplacingPicturesWithAudioOnly() {
        val audible = variant(720) + ("audio" to "muxed")
        val silent = variant(720) + mapOf("id" to "silent", "audio" to "none", "bandwidth" to 4000000)
        val broken = silent + mapOf("id" to "broken", "audio" to "separate", "audio_track_ids" to listOf("missing"))
        val sound = mapOf("id" to "sound", "codecs" to "mp4a.40.2", "audio" to "muxed")
        fun choose(vararg variants: Map<String, Any?>) = VideoStreams.selection(
            mapOf("kind" to "hls", "variants" to variants.toList(), "audio_tracks" to listOf(track("other"))), 720, false,
        )
        for (v in listOf(silent, broken)) {
            assertEquals("picture-720", choose(v, audible)?.get("variantId"))
            assertEquals("picture-720", choose(audible, v)?.get("variantId"))
        }
        assertEquals("silent", choose(silent, sound)?.get("variantId"))
        assertNull(choose(broken, sound))
        assertEquals("silent", choose(silent, variant(1080) + ("audio" to "muxed"))?.get("variantId"))
    }

    @Test fun audioExtractionSkipsSilentPicturesAndMissingAudioGroups() {
        val low = variant(360) + ("audio" to "muxed")
        val silent = variant(1080) + ("audio" to "none")
        val absent = variant(1080) + ("audio_track_ids" to listOf("missing"))
        fun choose(vararg variants: Map<String, Any?>) = VideoStreams.selection(
            mapOf("kind" to "hls", "variants" to variants.toList(), "audio_tracks" to listOf(track("other"))), null, true,
        )
        for (v in listOf(silent, absent)) {
            assertNull(choose(v))
            assertEquals("picture-360", choose(v, low)?.get("variantId"))
        }
    }

    @Test fun audioExtractionUsesFirstEligibleTrackInProbeOrder() {
        val high = variant(1080) + ("audioTrackIds" to listOf("second", "first"))
        val probe = mapOf(
            "kind" to "hls", "variants" to listOf(variant(360), high),
            "audioTracks" to listOf(track("foreign"), track("first"), track("second")),
        )
        assertEquals(
            mapOf("kind" to "hls", "variantId" to "picture-1080", "audioId" to "first"),
            VideoStreams.selection(probe, null, true),
        )
    }

    @Test fun separateHlsAudioWithoutAMatchingTrackRefusesTheAdd() {
        for (ids in listOf(emptyList(), listOf("missing"))) {
            val high = variant(1080) + ("audio_track_ids" to ids)
            val probe = mapOf("kind" to "hls", "variants" to listOf(high), "audio_tracks" to listOf(track("foreign")))
            assertNull(VideoStreams.selection(probe, null, false))
        }
    }

    @Test fun dashAudioExtractionNeedsAnIdentifiableTrack() {
        val probe = mapOf("kind" to "dash", "variants" to listOf(variant(720)), "audio_tracks" to emptyList<Any>())
        assertNull(VideoStreams.selection(probe, null, true))
    }

    @Test fun dashAndOlderHlsWithoutGroupsKeepTheFirstSharedTrack() {
        for (kind in listOf("dash", "hls")) {
            val probe = mapOf(
                "kind" to kind, "variants" to listOf(variant(720)),
                "audio_tracks" to listOf(track("one"), track("two")),
            )
            assertEquals(
                mapOf("kind" to kind, "variantId" to "picture-720", "audioId" to "one"),
                VideoStreams.selection(probe, 720, false),
            )
        }
    }
}
