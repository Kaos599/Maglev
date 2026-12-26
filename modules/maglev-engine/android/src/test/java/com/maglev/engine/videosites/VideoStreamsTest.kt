package com.maglev.engine.videosites

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VideoStreamsTest {
    private fun track(id: String) = mapOf("id" to id, "lang" to "en", "name" to "English")

    private fun variant(height: Int) = mapOf(
        "id" to "picture-$height", "height" to height, "bandwidth" to height * 1000, "audio" to "separate",
    )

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
