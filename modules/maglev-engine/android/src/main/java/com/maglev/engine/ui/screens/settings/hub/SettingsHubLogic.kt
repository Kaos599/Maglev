package com.maglev.engine.ui.screens.settings.hub

import com.maglev.engine.ui.data.HubData
import com.maglev.engine.ui.screens.settings.SettingEntry
import com.maglev.engine.ui.screens.settings.searchSettings

/**
 * The Settings hub's rows, banners and search results, decided in one place from [HubData].
 *
 * Pure: no Compose and no store, so the order, every value and the search result route are
 * checked by JUnit (SettingsHubLogicTest) and by scripts/test-compose-settings.js against
 * app/(tabs)/settings.tsx.
 */

/** What a hub row does when pressed. */
internal sealed interface HubRowAction {
    data class Open(val route: String) : HubRowAction

    data object Stop : HubRowAction
}

internal data class HubRow(
    val icon: String,
    val title: String,
    /** Null when nothing is known yet: the row shows no value rather than a guessed one. */
    val value: String? = null,
    val subtitle: String? = null,
    val action: HubRowAction,
)

/** A group under one header; [title] null is the card with no header (Stop Maglev). */
internal data class HubSection(val title: String?, val rows: List<HubRow>)

internal enum class HubBannerTone { Info, Warning, Danger }

/** What a banner's button asks the screen to do. */
internal enum class HubBannerAction { OpenNotifications, AllowBattery, GrantLegacyStorage, OpenStorage }

internal data class HubBanner(
    val tone: HubBannerTone,
    val title: String,
    val body: String? = null,
    val actionLabel: String? = null,
    val action: HubBannerAction? = null,
    val actionBeside: Boolean = false,
)

/** One search result: the row that opens the page at a named setting. */
internal data class HubSearchResult(
    val id: String,
    val title: String,
    val subtitle: String,
    val pathname: String,
    val params: Map<String, String>,
)

private fun open(route: String) = HubRowAction.Open(route)

/** Every section and row of the hub, in the RN screen's order. */
internal fun hubSections(d: HubData): List<HubSection> {
    val storageValue =
        d.downloadFolderName
            ?: d.storage?.path?.let(::friendlyPath)
    return listOf(
        HubSection(
            SettingsHubCopy.app,
            listOf(
                HubRow("about", SettingsHubCopy.about, d.appVersion.takeIf { it.isNotEmpty() }, action = open("/settings/about")),
                HubRow("download", SettingsHubCopy.updates, SettingsHubCopy.updatesValue(d.updateAutoCheck), action = open("/settings/updates")),
                HubRow("grid", SettingsHubCopy.stats, SettingsHubCopy.statsValue(d.keepStats), action = open("/stats")),
                HubRow("card-text", SettingsHubCopy.tips, SettingsHubCopy.tipsValue, action = open("/settings/tips")),
            ),
        ),
        HubSection(
            SettingsHubCopy.general,
            listOf(
                HubRow("interface", SettingsHubCopy.appearance, SettingsHubCopy.interfaceValue(d.mode, d.accent), action = open("/settings/interface")),
                HubRow("assistant", SettingsHubCopy.assistant, SettingsHubCopy.assistantValue(d.assistantOn), action = open("/settings/assistant")),
                HubRow("browser", SettingsHubCopy.browser, SettingsHubCopy.browserValue(d.browserAdBlock), action = open("/settings/browser")),
                HubRow("bell", SettingsHubCopy.notifications, SettingsHubCopy.alertsValue(d.permissions?.notificationsGranted), action = open("/settings/notifications")),
                HubRow("upload", SettingsHubCopy.backup, SettingsHubCopy.backupValue, action = open("/settings/backup")),
            ),
        ),
        HubSection(
            SettingsHubCopy.findingThings,
            listOf(
                HubRow("search", SettingsHubCopy.searchSources, d.searchEnabled?.let(SettingsHubCopy::providersValue), action = open("/settings/search-providers")),
                HubRow("feeds", SettingsHubCopy.autoDownload, SettingsHubCopy.feedAutomationSummary(d.feedEnabled, d.feedInterval, d.feedRules), action = open("/settings/feeds")),
                HubRow("subtitles", SettingsHubCopy.subtitles, SettingsHubCopy.subtitlesValue(d.subtitlesOn), action = open("/settings/subtitles")),
            ),
        ),
        HubSection(
            SettingsHubCopy.transfers,
            listOf(
                HubRow("arrow-down", SettingsHubCopy.addingAndFinishing, SettingsHubCopy.partsValue(d.downloadParts), action = open("/settings/downloads")),
                HubRow(
                    "file-video",
                    SettingsHubCopy.videoSites,
                    SettingsHubCopy.videoSitesValue(d.videoType, d.streamQuality, d.audioQuality, d.audioFormat),
                    action = open("/settings/video-sites"),
                ),
                HubRow(
                    "cloud",
                    SettingsHubCopy.debrid,
                    SettingsHubCopy.debridValue(d.debridEnabled, d.debridServices, d.debridSignIn),
                    action = open("/settings/debrid"),
                ),
                HubRow(
                    "bandwidth",
                    SettingsHubCopy.speedAndSharing,
                    "${SettingsHubCopy.limitsValue(d.downloadLimit, d.uploadLimit)} · ${SettingsHubCopy.queueValue(d.maxActiveDownloads)}",
                    action = open("/settings/speed"),
                ),
                HubRow("folder", SettingsHubCopy.storage, storageValue, action = open("/settings/storage")),
                HubRow("schedule", SettingsHubCopy.scheduling, SettingsHubCopy.scheduleSummary(d.scheduleEnabled, d.scheduleRules), action = open("/settings/scheduling")),
                HubRow("alarm", SettingsHubCopy.watches, SettingsHubCopy.watchValue(d.watchCount), action = open("/settings/watch")),
            ),
        ),
        HubSection(
            SettingsHubCopy.networkAndPower,
            listOf(
                HubRow("network", SettingsHubCopy.network, if (d.wifiOnly) SettingsHubCopy.wifiOnly else SettingsHubCopy.anyNetwork, action = open("/settings/network")),
                HubRow("power", SettingsHubCopy.power, SettingsHubCopy.powerValue(d.batteryCutoff, d.chargingOnly), action = open("/settings/power")),
            ),
        ),
        HubSection(
            null,
            listOf(HubRow("power-off", SettingsHubCopy.stopTitle, subtitle = SettingsHubCopy.stopBody, action = HubRowAction.Stop)),
        ),
    )
}

/** The warning banners above the list, in the RN order; empty when nothing needs attention. */
internal fun hubBanners(d: HubData): List<HubBanner> {
    val out = ArrayList<HubBanner>()
    d.configWarning?.let { out += HubBanner(HubBannerTone.Warning, it) }
    val p = d.permissions
    if (p?.notifications == "denied") {
        out +=
            HubBanner(
                HubBannerTone.Warning,
                "Notifications are off",
                "Downloads may stop in the background.",
                actionLabel = "Open settings",
                action = HubBannerAction.OpenNotifications,
                actionBeside = true,
            )
    }
    if (p != null && p.batteryUnrestricted == false) {
        out +=
            HubBanner(
                HubBannerTone.Warning,
                "Battery limits may stop downloads",
                actionLabel = "Allow",
                action = HubBannerAction.AllowBattery,
            )
    }
    if (p?.legacyStorage == "denied") {
        out +=
            HubBanner(
                HubBannerTone.Warning,
                "Storage access denied",
                "Files are saved in app storage instead.",
                actionLabel = "Grant access",
                action = HubBannerAction.GrantLegacyStorage,
                actionBeside = true,
            )
    }
    val storage = d.storage
    when {
        storage?.safLost == true ->
            out +=
                HubBanner(
                    HubBannerTone.Danger,
                    "Folder access lost",
                    "Maglev can no longer write to your chosen folder.",
                    actionLabel = "Pick again",
                    action = HubBannerAction.OpenStorage,
                    actionBeside = true,
                )
        storage?.fallback == true ->
            out +=
                HubBanner(
                    HubBannerTone.Info,
                    "Files are saved in app storage",
                    "Choose a folder to save them where your file manager can see them.",
                    actionLabel = "Choose folder",
                    action = HubBannerAction.OpenStorage,
                    actionBeside = true,
                )
    }
    return out
}

/** Search results for a non-empty query: one row per matching setting, opening its page at the row. */
internal fun hubSearchResults(query: String): List<HubSearchResult> =
    searchSettings(query).map { entry ->
        val subtitle = if (entry.section != null) "${entry.pageTitle} · ${entry.section}" else entry.pageTitle
        val (pathname, params) = settingRoute(entry)
        HubSearchResult(entry.id, entry.title, subtitle, pathname, params)
    }

/**
 * The pathname and params a result opens (components/settings/SettingsSearch.tsx): a route may
 * carry its own query (for example /stats?sheet=ticket), and the focus id is added to it.
 */
internal fun settingRoute(entry: SettingEntry): Pair<String, Map<String, String>> {
    val full = entry.route ?: "/settings/${entry.page}"
    val pathname = full.substringBefore('?')
    val params = LinkedHashMap<String, String>()
    val query = full.substringAfter('?', "")
    if (query.isNotEmpty()) {
        for (pair in query.split('&')) {
            val key = pair.substringBefore('=')
            if (key.isEmpty()) continue
            params[decode(key)] = decode(pair.substringAfter('=', ""))
        }
    }
    params["focus"] = entry.id
    return pathname to params
}

/** URLSearchParams' decoding: '+' is a space and %XX is a byte. Junk stays as written. */
private fun decode(text: String): String =
    try {
        java.net.URLDecoder.decode(text, "UTF-8")
    } catch (_: Exception) {
        text
    }

/** components/settings/SettingsParts.tsx friendlyPath: drops the storage root. */
internal fun friendlyPath(path: String): String {
    val stripped = path.replace(Regex("^/storage/emulated/0/?"), "").replace(Regex("^/sdcard/?"), "")
    return stripped.ifEmpty { path }
}

/** components/settings/MoreBelow.tsx nearEnd: within [slack] px of the end, or the content does not overflow. */
internal fun nearEnd(offsetY: Int, viewportH: Int, contentH: Int, slack: Int = 24): Boolean = contentH - viewportH - offsetY <= slack
