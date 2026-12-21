package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Settings hub's reads of the saved payloads: same keys, same tolerant defaults as the
 * React Native hooks (the utils prefs files, utils/watch/storeCore.ts, MaglevSettings.types.ts).
 */
class HubValuesTest {
    @Test
    fun `the settings payload fills every field the hub shows and keeps the rest`() {
        val body =
            mapOf(
                "appearance" to mapOf("mode" to "light", "accent" to "cyan"),
                "bandwidth" to mapOf("downloadLimitBytesPerSec" to 1_048_576, "uploadLimitBytesPerSec" to 0, "maxActiveDownloads" to 5),
                "power" to mapOf("batteryCutoffThreshold" to 0, "downloadOnlyWhileCharging" to true),
                "network" to mapOf("wifiOnly" to true),
                "subtitles" to mapOf("enabled" to false),
                "debrid" to mapOf("enabled" to true),
                "downloadFolder" to mapOf("uri" to "content://x", "displayName" to "Films", "mode" to "saf"),
            )
        val data = hubPayload(HubData(), body)
        assertEquals("light", data.mode)
        assertEquals("cyan", data.accent)
        assertEquals(1_048_576L, data.downloadLimit)
        assertEquals(0L, data.uploadLimit)
        assertEquals(5, data.maxActiveDownloads)
        assertEquals(0, data.batteryCutoff)
        assertTrue(data.chargingOnly)
        assertTrue(data.wifiOnly)
        assertEquals("Films", data.downloadFolderName)
        assertEquals(false, data.subtitlesOn)
        assertTrue(data.debridEnabled)
    }

    @Test
    fun `a missing payload keeps the schema defaults`() {
        val data = hubPayload(HubData(), emptyMap())
        assertEquals(DEFAULT_MODE, data.mode)
        assertEquals(DEFAULT_ACCENT, data.accent)
        assertEquals(3, data.maxActiveDownloads)
        assertEquals(20, data.batteryCutoff)
        assertEquals(true, data.subtitlesOn)
        assertEquals(false, data.debridEnabled)
    }

    @Test
    fun `browser prefs use the same defaults as normalize`() {
        assertEquals(true, hubBrowserPrefs(HubData(), null).browserAdBlock)
        assertEquals("video", hubBrowserPrefs(HubData(), null).videoType)
        val saved = hubBrowserPrefs(HubData(), """{"adBlock":false,"videoType":"audio","streamQuality":"720","audioQuality":"128","audioFormat":"m4a"}""")
        assertEquals(false, saved.browserAdBlock)
        assertEquals("audio", saved.videoType)
        assertEquals("720", saved.streamQuality)
        assertEquals("128", saved.audioQuality)
        assertEquals("m4a", saved.audioFormat)
        // Choose Videos' fields, with the browser hook's defaults.
        val videos = hubBrowserPrefs(HubData(), null)
        assertEquals("variable", videos.mp3Bitrate)
        assertEquals(true, videos.playlistFolders)
        assertEquals(true, videos.playlistNumbering)
        assertEquals(false, videos.privateBrowsing)
        val off = hubBrowserPrefs(HubData(), """{"mp3Bitrate":"192","playlistFolders":false,"playlistNumbering":false,"privateBrowsing":true}""")
        assertEquals("192", off.mp3Bitrate)
        assertEquals(false, off.playlistFolders)
        assertEquals(false, off.playlistNumbering)
        assertEquals(true, off.privateBrowsing)
    }

    @Test
    fun `search sources count only a saved list`() {
        assertNull(hubSearchPrefs(HubData(), null).searchEnabled)
        assertEquals(2, hubSearchPrefs(HubData(), """{"enabled":["a","b"]}""").searchEnabled)
        // A payload without the list says nothing about the default list.
        assertNull(hubSearchPrefs(HubData(), """{"adult":true}""").searchEnabled)
    }

    @Test
    fun `feed automation keeps interval 15, 30 or 60`() {
        assertEquals(HubData(feedEnabled = true, feedInterval = 15, feedRules = 2), hubFeedPrefs(HubData(), """{"enabled":true,"intervalMins":15,"rules":[{"id":"a"},{"id":"b"}]}"""))
        assertEquals(30, hubFeedPrefs(HubData(), """{"intervalMins":45}""").feedInterval)
    }

    @Test
    fun `schedule rules keep only the ones normalize keeps`() {
        val raw =
            """{"enabled":true,"rules":[
              {"id":"a","start":"01:00","end":"07:00","action":"pause"},
              {"id":"b","start":"8:00","end":"07:00","action":"limit"},
              {"id":"c","start":"01:00","end":"07:00","action":"limit"},
              {"start":"01:00","end":"07:00"}
            ]}"""
        val data = hubSchedulePrefs(HubData(), raw)
        assertTrue(data.scheduleEnabled)
        assertEquals(listOf(ScheduleRuleValue("pause", "01:00", "07:00"), ScheduleRuleValue("limit", "01:00", "07:00")), data.scheduleRules)
    }

    @Test
    fun `a watch list counts the entries normalize keeps`() {
        assertEquals(1, hubWatchPrefs(HubData(), """[{"id":"a","query":"x"},{"id":"b"},{"query":"y"}]""").watchCount)
        val many = (1..30).joinToString(",", "[", "]") { """{"id":"$it","query":"q$it"}""" }
        assertEquals(20, hubWatchPrefs(HubData(), many).watchCount)
        assertEquals(0, hubWatchPrefs(HubData(), "not json").watchCount)
    }

    @Test
    fun `update, stats and link download prefs keep their RN defaults`() {
        assertEquals(true, hubUpdatePrefs(HubData(), null).updateAutoCheck)
        assertEquals(false, hubUpdatePrefs(HubData(), """{"updateAutoCheck":false}""").updateAutoCheck)
        assertEquals(true, hubStatsPrefs(HubData(), null).keepStats)
        assertEquals(false, hubStatsPrefs(HubData(), """{"keepStats":false}""").keepStats)
        assertEquals(8, hubLinkPrefs(HubData(), null).downloadParts)
        assertEquals(4, hubLinkPrefs(HubData(), """{"downloadParts":4}""").downloadParts)
        assertEquals(8, hubLinkPrefs(HubData(), """{"downloadParts":7}""").downloadParts)
        assertEquals(8, hubLinkPrefs(HubData(), """{"downloadParts":0}""").downloadParts)
    }

    @Test
    fun `the debrid row names the connected services and flags a sign-in`() {
        val accounts =
            listOf(
                mapOf("service" to "torbox", "connected" to true, "state" to "ok"),
                mapOf("service" to "alldebrid", "connected" to false, "state" to "ok"),
                mapOf("service" to "realdebrid", "connected" to true, "state" to "sign_in"),
            )
        assertEquals(listOf("TorBox", "Real-Debrid") to true, debridRowOf(accounts))
        assertEquals(emptyList<String>() to false, debridRowOf(emptyList()))
    }

    @Test
    fun `an unreadable payload is no payload`() {
        assertNull(prefsObject(null))
        assertNull(prefsObject(""))
        assertNull(prefsObject("{"))
    }
}
