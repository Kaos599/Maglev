package com.maglev.engine.ui.screens.settings.speed

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.BoostIntroStore
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.SpeedEngineStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.screens.settings.SettingsPage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Settings › Speed and sharing (app/settings/speed.tsx): the restart banner, then Speed
 * (download and upload limits, connections), Boost mode and Queue.
 *
 * It reads the one saved payload through [SettingsStore] (bandwidth, network rules, Boost) and
 * the engine's answers through [SpeedEngineStore]. The RN screen refreshes the network status on
 * focus and 700 ms after a change, and polls Boost usage every 2 s while the card is open and
 * Boost is on; the effects here do the same.
 */
@Composable
internal fun SpeedScreen(
    navigation: ComposeNavigation,
    settings: SettingsStore,
    boostIntro: BoostIntroStore,
    engine: SpeedEngineStore,
    showNotice: (String) -> Unit = {},
) {
    val bandwidth by settings.bandwidth.collectAsState()
    val network by settings.network.collectAsState()
    val boost by settings.boost.collectAsState()
    val restartPending by engine.restartPending.collectAsState()
    val busy by engine.busy.collectAsState()
    val boostUsed by engine.boostUsedBytes.collectAsState()
    val scope = rememberCoroutineScope()

    // The downloader's own word on the saved network settings, asked on entry...
    LaunchedEffect(Unit) { engine.refreshRestartPending() }
    // ...and once a change has settled (the RN waits 700 ms).
    LaunchedEffect(network, bandwidth.maxConnectionsPerTorrent) {
        delay(700)
        engine.refreshRestartPending()
    }
    // What Boost used, while the card can show it.
    LaunchedEffect(boost.enabled) {
        while (boost.enabled) {
            engine.refreshBoostUsed(enabled = true)
            delay(2000)
        }
    }

    SettingsPage(title = SpeedCopy.pageTitle, onBack = { navigation.back() }) {
        if (restartPending) {
            Banner(
                tone = BannerTone.Warning,
                title = SpeedCopy.restartTitle,
                actionLabel = if (busy) SpeedCopy.restarting else SpeedCopy.restartAction,
                onAction = {
                    if (!busy) {
                        scope.launch {
                            val ok = engine.restart()
                            showNotice(if (ok) SpeedCopy.restarted else SpeedCopy.restartFailed)
                        }
                    }
                },
                testID = "network-restart-banner",
            )
        }
        SectionHeader(SpeedCopy.sectionSpeed)
        SpeedSection(bandwidth, settings)
        SectionHeader(SpeedCopy.boostHeader)
        BoostCard(
            boost = boost,
            network = network,
            usedBytes = boostUsed,
            settings = settings,
            boostIntro = boostIntro,
            engine = engine,
        )
        SectionHeader(SpeedCopy.sectionQueue)
        QueueSection(bandwidth, settings)
    }
}
