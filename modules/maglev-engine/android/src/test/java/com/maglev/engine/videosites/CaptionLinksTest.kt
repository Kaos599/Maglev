package com.maglev.engine.videosites

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files
import java.util.concurrent.TimeUnit

class CaptionLinksTest {
    private val sample = JSONObject("""{
        "subtitles":{"en":[{"ext":"srt","url":"https://captions.example/alternate"},
                           {"ext":"vtt","url":"https://captions.example/manual"}],
                     "es":[{"ext":"vtt","url":"https://127.0.0.1/file"}],
                     "it":[{"ext":"vtt","url":"http://captions.example/file"}]},
        "automatic_captions":{"en":[{"ext":"vtt","url":"https://captions.example/automatic"}],
                              "fr":[{"ext":"srt","url":"https://captions.example/french"}]}
    }""")
    private val vtt = "WEBVTT\n\n00:00.100 --> 00:01.000\nHello".toByteArray()

    @Test fun publicSelectionUsesFreshLinksAndPreservesStagingNames() {
        val dir = Files.createTempDirectory("subs").toFile()
        try {
            var now = 0L
            val links = CaptionLinks { now }
            val publish = links.stage("page", sample)
            assertNull(links.save("page", listOf("en"), dir) { throw AssertionError() })
            publish()
            val urls = mutableListOf<String>()
            val saved = links.save("page", listOf("en", "fr"), dir) {
                urls += it.encodedPath
                if (it.encodedPath == "/manual") vtt else "1\n00:00:01,000 --> 00:00:02,000\nBonjour".toByteArray()
            }
            assertEquals(listOf("/manual", "/french"), urls)
            assertEquals(listOf("sub.en.vtt", "sub.fr.srt"), saved?.map { it.name })
            assertArrayEquals(vtt, saved!!.first().readBytes())
            now += TimeUnit.MINUTES.toNanos(5)
            assertNull(links.save("page", listOf("en"), dir) { throw AssertionError() })
        } finally { dir.deleteRecursively() }
    }

    @Test fun unsafeMissingOrInvalidAnswersFallBackWithoutLeavingPartialFiles() {
        val dir = Files.createTempDirectory("subs").toFile()
        try {
            val links = CaptionLinks()
            links.stage("page", sample).invoke()
            for (lang in listOf("es", "it", "../en", "xx")) {
                assertNull(links.save("page", listOf("en", lang), dir) { throw AssertionError() })
            }
            assertNull(links.save("other", listOf("en"), dir) { throw AssertionError() })
            assertNull(links.save("page", listOf("en", "fr"), dir) {
                if (it.encodedPath == "/manual") vtt else "<html>Refused</html>".toByteArray()
            })
            assertTrue(dir.listFiles()!!.isEmpty())
            assertNull(links.save("page", listOf("en"), dir) { throw AssertionError() })
        } finally { dir.deleteRecursively() }
    }
}
