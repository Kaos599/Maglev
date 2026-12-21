package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The saved defaults Download options reads from the one kv payloads, with the RN hooks' tolerant rules. */
class DownloadOptionsPrefsTest {
    @Test
    fun defaults() {
        val p = downloadPrefs(emptyMap(), null, null)
        assertEquals("video", p.videoType)
        assertEquals("1080", p.streamQuality)
        assertEquals("original", p.soundLanguage)
        assertEquals("best", p.audioQuality)
        assertEquals("best", p.audioFormat)
        assertEquals("variable", p.mp3Bitrate)
        assertTrue(p.embedInVideo)
        assertTrue(p.sortByType)
        assertEquals(8, p.downloadParts)
        assertEquals("Videos", p.typeFolders["videos"])
        assertEquals("Music", p.typeFolders["music"])
        assertEquals("Images", p.typeFolders["images"])
        assertNull(p.downloadFolder)
    }

    @Test
    fun readsTheSavedValues() {
        val settings =
            mapOf(
                "network" to mapOf("wifiOnly" to true),
                "subtitles" to mapOf("languages" to listOf("de", "en")),
                "storage" to mapOf("sortByType" to mapOf("enabled" to false, "folders" to mapOf("videos" to "Clips"))),
                "downloadFolder" to mapOf("displayName" to "Maglev"),
            )
        val browser = """{"videoType":"audio","streamQuality":"720","soundLanguage":"phone","audioQuality":"160","audioFormat":"mp3","mp3Bitrate":"320","embedInVideo":false}"""
        val link = """{"downloadParts":16}"""
        val p = downloadPrefs(settings, browser, link, phoneLanguage = "de")
        assertEquals("audio", p.videoType)
        assertEquals("720", p.streamQuality)
        assertEquals("phone", p.soundLanguage)
        assertEquals("160", p.audioQuality)
        assertEquals("mp3", p.audioFormat)
        assertEquals("320", p.mp3Bitrate)
        assertFalse(p.embedInVideo)
        assertTrue(p.wifiOnly)
        assertFalse(p.sortByType)
        assertEquals(listOf("de", "en"), p.subtitleLanguages)
        assertEquals("Clips", p.typeFolders["videos"])
        // A folder the payload does not name keeps its default.
        assertEquals("Music", p.typeFolders["music"])
        assertEquals("Maglev", p.downloadFolder)
        assertEquals(16, p.downloadParts)
        assertEquals("de", p.phoneLanguage)
    }

    @Test
    fun unknownValuesFallBack() {
        val settings = mapOf("network" to mapOf("wifiOnly" to "yes"), "storage" to emptyMap<String, Any?>())
        val browser = """{"videoType":"poster","streamQuality":"9000","audioFormat":"wav","mp3Bitrate":"999"}"""
        val link = """{"downloadParts":7}"""
        val p = downloadPrefs(settings, browser, link)
        assertEquals("video", p.videoType)
        assertEquals("1080", p.streamQuality)
        assertEquals("best", p.audioFormat)
        assertEquals("variable", p.mp3Bitrate)
        assertEquals(8, p.downloadParts)
        assertFalse(p.wifiOnly)
        // An older payload without `enabled` loads sorting off, as sanitizeSortByType does.
        assertFalse(p.sortByType)
    }

    @Test
    fun unreadablePayloadKeepsDefaults() {
        val p = downloadPrefs(emptyMap(), "{not json", "[]")
        assertEquals(DownloadPrefs(), p)
    }
}
