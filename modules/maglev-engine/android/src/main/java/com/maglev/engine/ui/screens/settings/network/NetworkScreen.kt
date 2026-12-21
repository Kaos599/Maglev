package com.maglev.engine.ui.screens.settings.network

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.NetworkNotice
import com.maglev.engine.ui.data.NetworkStatusStore
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.rowKey
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Settings › Network (app/settings/network.tsx): the restart banner, the three switches
 * (Wi-Fi only, sharing on mobile data, VPN only) and the Advanced row.
 *
 * A switch writes the one saved payload through [SettingsStore], which hands the change to the
 * engine's governance rules; the banner reads the downloader's own restart answer from
 * [NetworkStatusStore]. Nothing here keeps its own copy of a setting.
 */
@Composable
internal fun NetworkScreen(
    navigation: ComposeNavigation,
    settings: SettingsStore,
    status: NetworkStatusStore,
) {
    val network by settings.network.collectAsState()
    val downloader by status.status.collectAsState()
    val busy by status.busy.collectAsState()
    val notice by status.notice.collectAsState()
    val scope = rememberCoroutineScope()

    // On entry, and again once a change has settled: the hook waits 700 ms before asking.
    LaunchedEffect(Unit) { status.refresh() }
    LaunchedEffect(network) {
        delay(APPLY_SETTLE_MS)
        status.refresh()
    }
    // The notice goes after 4 s, like the app-wide notice host; it is a live region, so it is also read out.
    LaunchedEffect(notice) {
        if (notice != null) {
            delay(NOTICE_MS)
            status.clearNotice()
        }
    }

    SettingsPage(title = NetworkCopy.title, onBack = { navigation.back() }) {
        restartBanner(downloader, busy)?.let { banner ->
            Banner(
                title = banner.title,
                tone = BannerTone.Warning,
                actionLabel = banner.action,
                // While a restart runs the button stays drawn but does nothing, as in the RN banner.
                onAction = { if (!busy) scope.launch { status.restart() } },
                testID = "network-restart-banner",
            )
        }
        notice?.let { NoticeBanner(it) }
        SettingsCard {
            for (row in networkRows(network)) {
                FocusAnchor(rowKey(row.title)) {
                    ListRow(
                        title = row.title,
                        subtitle = row.subtitle,
                        accessory = {
                            Toggle(
                                value = row.value,
                                onValueChange = { on -> settings.updateNetwork { networkChange(row.toggle, on, it) } },
                                accessibilityLabel = row.title,
                            )
                        },
                    )
                }
            }
        }
        SettingsCard {
            FocusAnchor(rowKey(NetworkCopy.advancedTitle)) {
                ListRow(
                    title = NetworkCopy.advancedTitle,
                    subtitle = NetworkCopy.advancedSubtitle,
                    onPress = { navigation.push(Href.Path("/settings/network-advanced")) },
                )
            }
        }
    }
}

/** The restart's outcome in the page's own words: a success or a plain-English failure. */
@Composable
private fun NoticeBanner(notice: NetworkNotice) {
    val restarted = notice == NetworkNotice.Restarted
    Banner(
        title = if (restarted) NetworkCopy.restarted else NetworkCopy.restartFailed,
        tone = if (restarted) BannerTone.Success else BannerTone.Danger,
    )
}
