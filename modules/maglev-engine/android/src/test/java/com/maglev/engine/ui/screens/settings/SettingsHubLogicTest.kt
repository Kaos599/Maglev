package com.maglev.engine.ui.screens.settings

import com.maglev.engine.ui.data.EnginePermissions
import com.maglev.engine.ui.data.EngineStorage
import com.maglev.engine.ui.data.HubData
import com.maglev.engine.ui.data.ScheduleRuleValue
import com.maglev.engine.ui.screens.settings.hub.HubBannerAction
import com.maglev.engine.ui.screens.settings.hub.HubBannerTone
import com.maglev.engine.ui.screens.settings.hub.HubRowAction
import com.maglev.engine.ui.screens.settings.hub.SettingsHubCopy
import com.maglev.engine.ui.screens.settings.hub.friendlyPath
import com.maglev.engine.ui.screens.settings.hub.hubBanners
import com.maglev.engine.ui.screens.settings.hub.hubSearchResults
import com.maglev.engine.ui.screens.settings.hub.hubSections
import com.maglev.engine.ui.screens.settings.hub.settingRoute
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Settings hub's rows, values, banners and search routes: the same strings and the same
 * order as app/(tabs)/settings.tsx, checked without a composition.
 */
class SettingsHubLogicTest {
    private fun routes(sections: List<com.maglev.engine.ui.screens.settings.hub.HubSection>): List<String> =
        sections.flatMap { s -> s.rows.map { r -> (r.action as? HubRowAction.Open)?.route ?: "stop" } }

    @Test
    fun `every section and row is there in the RN order`() {
        val sections = hubSections(HubData())
        assertEquals(
            listOf("App", "General", "Finding things", "Transfers", "Network and power", null),
            sections.map { it.title },
        )
        assertEquals(
            listOf(
                "/settings/about", "/settings/updates", "/stats", "/settings/tips",
                "/settings/interface", "/settings/assistant", "/settings/browser", "/settings/notifications", "/settings/backup",
                "/settings/search-providers", "/settings/feeds", "/settings/subtitles",
                "/settings/downloads", "/settings/video-sites", "/settings/debrid", "/settings/speed", "/settings/storage", "/settings/scheduling", "/settings/watch",
                "/settings/network", "/settings/power",
                "stop",
            ),
            routes(sections),
        )
        assertEquals(4, sections[0].rows.size)
        assertEquals(5, sections[1].rows.size)
        assertEquals(3, sections[2].rows.size)
        assertEquals(7, sections[3].rows.size)
        assertEquals(2, sections[4].rows.size)
        assertEquals(HubRowAction.Stop, sections[5].rows[0].action)
        assertEquals("Stops every download and closes Maglev.", sections[5].rows[0].subtitle)
    }

    @Test
    fun `the icons are the RN ones`() {
        val icons = hubSections(HubData()).flatMap { s -> s.rows.map { it.icon } }
        assertEquals(
            listOf(
                "about", "download", "grid", "card-text",
                "interface", "assistant", "browser", "bell", "upload",
                "search", "feeds", "subtitles",
                "arrow-down", "file-video", "cloud", "bandwidth", "folder", "schedule", "alarm",
                "network", "power",
                "power-off",
            ),
            icons,
        )
    }

    @Test
    fun `a default install shows the schema's values, not made-up ones`() {
        val rows = hubSections(HubData()).flatMap { it.rows }.associateBy { it.title }
        assertEquals("OLED · Lime", rows["Appearance"]!!.value)
        assertEquals("Experimental · Off", rows["Assistant"]!!.value)
        assertEquals("Ad blocking on", rows["Browser"]!!.value)
        assertNull("no permission answer, no value", rows["Notifications"]!!.value)
        assertEquals("Settings and downloads", rows["Backup and restore"]!!.value)
        assertNull("no saved search prefs, no count", rows["Search sources"]!!.value)
        assertEquals("Off", rows["Auto-download"]!!.value)
        assertEquals("On", rows["Subtitles"]!!.value)
        assertEquals("8 parts", rows["Adding and finishing"]!!.value)
        assertEquals("Video · 1080p", rows["Video sites"]!!.value)
        assertEquals("Off", rows["Debrid services"]!!.value)
        assertEquals("Unlimited · 3 at a time", rows["Speed and sharing"]!!.value)
        assertNull("no storage answer, no folder", rows["Storage"]!!.value)
        assertEquals("Off", rows["Scheduling"]!!.value)
        assertEquals("None", rows["Watches"]!!.value)
        assertEquals("Any network", rows["Network"]!!.value)
        assertEquals("Pause below 20%", rows["Power"]!!.value)
        assertEquals("Checks daily", rows["Updates"]!!.value)
        assertEquals("Your downloads, by day", rows["Stats"]!!.value)
        assertNull("no version answer, no value", rows["About"]!!.value)
    }

    @Test
    fun `the row values follow the saved data`() {
        val data =
            HubData(
                mode = "light",
                accent = "cyan",
                downloadLimit = 1_048_576,
                uploadLimit = 512_000,
                maxActiveDownloads = 5,
                batteryCutoff = 0,
                chargingOnly = true,
                wifiOnly = true,
                downloadFolderName = "My films",
                subtitlesOn = false,
                debridEnabled = true,
                debridServices = listOf("TorBox", "AllDebrid"),
                videoType = "audio",
                audioQuality = "128",
                audioFormat = "m4a",
                searchEnabled = 12,
                feedEnabled = true,
                feedInterval = 15,
                feedRules = 2,
                downloadParts = 1,
                scheduleEnabled = true,
                scheduleRules = listOf(ScheduleRuleValue("pause", "01:00", "07:00")),
                watchCount = 3,
                updateAutoCheck = false,
                keepStats = false,
                appVersion = "1.5",
                permissions = EnginePermissions(notifications = "granted", batteryUnrestricted = true),
            )
        val rows = hubSections(data).flatMap { it.rows }.associateBy { it.title }
        assertEquals("Light · Cyan", rows["Appearance"]!!.value)
        assertEquals("↓ 1 MB/s · ↑ 500 KB/s · 5 at a time", rows["Speed and sharing"]!!.value)
        assertEquals("5 at a time", SettingsHubCopy.queueValue(5))
        assertEquals("My films", rows["Storage"]!!.value)
        assertEquals("Off", rows["Subtitles"]!!.value)
        assertEquals("TorBox, AllDebrid", rows["Debrid services"]!!.value)
        assertEquals("Audio · Up to 128 kbps · M4A", rows["Video sites"]!!.value)
        assertEquals("12 on", rows["Search sources"]!!.value)
        assertEquals("Every 15 min · 2 rules", rows["Auto-download"]!!.value)
        assertEquals("1 part", rows["Adding and finishing"]!!.value)
        assertEquals("Pause 01:00–07:00", rows["Scheduling"]!!.value)
        assertEquals("3 titles", rows["Watches"]!!.value)
        assertEquals("Manual", rows["Updates"]!!.value)
        assertEquals("Off", rows["Stats"]!!.value)
        assertEquals("1.5", rows["About"]!!.value)
        assertEquals("Wi-Fi only", rows["Network"]!!.value)
        assertEquals("Charging only", rows["Power"]!!.value)
        assertEquals("On", rows["Notifications"]!!.value)
    }

    @Test
    fun `the small value rules match the RN ones`() {
        assertEquals("Unlimited", SettingsHubCopy.limitsValue(0, 0))
        assertEquals("↓ 512 KB/s · ↑ Unlimited", SettingsHubCopy.limitsValue(512 * 1024, 0))
        assertEquals("2 MB/s", SettingsHubCopy.formatLimit(2 * 1_048_576L))
        assertEquals("1.5 MB/s", SettingsHubCopy.formatLimit((1.5 * 1_048_576).toLong()))
        assertEquals("Pause below 5%", SettingsHubCopy.powerValue(5, true))
        assertEquals("Charging only", SettingsHubCopy.powerValue(0, true))
        assertEquals("Off", SettingsHubCopy.powerValue(0, false))
        assertEquals("Video · Ask for quality", SettingsHubCopy.videoSitesValue("video", "ask", "best", "best"))
        assertEquals("None", SettingsHubCopy.watchValue(0))
        assertEquals("1 title", SettingsHubCopy.watchValue(1))
        assertEquals("Sign in again", SettingsHubCopy.debridValue(true, emptyList(), signIn = true))
        assertEquals("Every 30 min · 1 rule", SettingsHubCopy.feedAutomationSummary(true, 30, 1))
        assertEquals("3 rules", SettingsHubCopy.scheduleSummary(true, List(3) { ScheduleRuleValue("limit", "01:00", "02:00") }))
        assertEquals("No rules", SettingsHubCopy.scheduleSummary(true, emptyList()))
        assertEquals("FilmLibrary", friendlyPath("/storage/emulated/0/FilmLibrary"))
        assertEquals("FilmLibrary", friendlyPath("/sdcard/FilmLibrary"))
        assertEquals("/data/local/FilmLibrary", friendlyPath("/data/local/FilmLibrary"))
        // More below: within 24 px of the end counts as the end.
        assertTrue(com.maglev.engine.ui.screens.settings.hub.nearEnd(offsetY = 900, viewportH = 100, contentH = 1024))
        assertTrue(!com.maglev.engine.ui.screens.settings.hub.nearEnd(offsetY = 100, viewportH = 100, contentH = 1024))
    }

    @Test
    fun `no banner when nothing needs attention`() {
        assertTrue(hubBanners(HubData()).isEmpty())
        // A known permission answer that is fine shows nothing.
        assertTrue(hubBanners(HubData(permissions = EnginePermissions(notifications = "granted", batteryUnrestricted = true))).isEmpty())
    }

    @Test
    fun `the banners are the RN ones, in order`() {
        val data =
            HubData(
                configWarning = "Some setting was ignored",
                permissions = EnginePermissions(notifications = "denied", batteryUnrestricted = false, legacyStorage = "denied"),
                storage = EngineStorage(path = "/x", safLost = true, fallback = true),
            )
        val banners = hubBanners(data)
        assertEquals(listOf("Some setting was ignored", "Notifications are off", "Battery limits may stop downloads", "Storage access denied", "Folder access lost"), banners.map { it.title })
        assertEquals(
            listOf(null, HubBannerAction.OpenNotifications, HubBannerAction.AllowBattery, HubBannerAction.GrantLegacyStorage, HubBannerAction.OpenStorage),
            banners.map { it.action },
        )
        assertEquals(listOf(HubBannerTone.Warning, HubBannerTone.Warning, HubBannerTone.Warning, HubBannerTone.Warning, HubBannerTone.Danger), banners.map { it.tone })
    }

    @Test
    fun `the fallback banner shows only when the folder is not lost`() {
        val fallback = hubBanners(HubData(storage = EngineStorage(fallback = true)))
        assertEquals(1, fallback.size)
        assertEquals("Files are saved in app storage", fallback[0].title)
        assertEquals(HubBannerTone.Info, fallback[0].tone)
        assertEquals("Choose folder", fallback[0].actionLabel)
        val lost = hubBanners(HubData(storage = EngineStorage(fallback = true, safLost = true)))
        assertEquals(listOf("Folder access lost"), lost.map { it.title })
    }

    @Test
    fun `a search result opens its page with the focus id`() {
        val results = hubSearchResults("wifi")
        assertEquals("Wi-Fi only", results.first().title)
        assertEquals("/settings/network", results.first().pathname)
        assertEquals("network-wifi-only", results.first().params["focus"])
        assertEquals("Network", results.first().subtitle)
        assertTrue(hubSearchResults("zzzz").isEmpty())
    }

    @Test
    fun `a route's own query is kept beside the focus id`() {
        val entry =
            SettingEntry(
                id = "stats-ticket",
                title = "Ticket",
                page = "stats",
                pageTitle = "Stats",
                section = null,
                keywords = emptyList(),
                route = "/stats?sheet=ticket&name=Big%20Buck",
            )
        val (pathname, params) = settingRoute(entry)
        assertEquals("/stats", pathname)
        assertEquals(mapOf("sheet" to "ticket", "name" to "Big Buck", "focus" to "stats-ticket"), params)
    }
}
