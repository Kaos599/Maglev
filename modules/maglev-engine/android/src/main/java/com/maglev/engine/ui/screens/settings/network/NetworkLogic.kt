package com.maglev.engine.ui.screens.settings.network

import com.maglev.engine.ui.data.NetworkStatus
import com.maglev.engine.ui.data.UiNetwork

/**
 * The pure decisions of Settings › Network, kept out of the composable so JUnit can check
 * them: the three switch rows in the React Native order, what a switch changes, and when the
 * restart banner shows.
 */

/** The three switches of the page, in the order app/settings/network.tsx draws them. */
internal enum class NetworkToggle { WifiOnly, ShareMobileData, VpnOnly }

/** One switch row: its copy, the saved value and which field it writes. */
internal data class NetworkRow(
    val toggle: NetworkToggle,
    val title: String,
    val subtitle: String,
    val value: Boolean,
)

internal fun networkRows(network: UiNetwork): List<NetworkRow> =
    listOf(
        NetworkRow(NetworkToggle.WifiOnly, NetworkCopy.wifiOnly, NetworkCopy.wifiOnlySubtitle, network.wifiOnly),
        NetworkRow(NetworkToggle.ShareMobileData, NetworkCopy.shareMobileData, NetworkCopy.shareMobileDataSubtitle, network.seedOnMobileData),
        NetworkRow(NetworkToggle.VpnOnly, NetworkCopy.vpnOnly, NetworkCopy.vpnOnlySubtitle, network.vpnOnly),
    )

/** How long the hook waits after a change before asking the downloader again (useNetworkStatus). */
internal const val APPLY_SETTLE_MS: Long = 700

/** How long a restart notice stays: the app-wide notice host's 4 s (context/EngineContext.tsx ERROR_NOTICE_MS). */
internal const val NOTICE_MS: Long = 4000

/** The network values with one switch changed; every other field is kept. */
internal fun networkChange(toggle: NetworkToggle, on: Boolean, network: UiNetwork): UiNetwork =
    when (toggle) {
        NetworkToggle.WifiOnly -> network.copy(wifiOnly = on)
        NetworkToggle.ShareMobileData -> network.copy(seedOnMobileData = on)
        NetworkToggle.VpnOnly -> network.copy(vpnOnly = on)
    }

/** What the restart banner says: its title and its button label. */
internal data class RestartBanner(val title: String, val action: String)

/**
 * The banner, or null when nothing waits. Only a true answer shows it: an unknown answer
 * (the downloader did not say) shows nothing, as the React Native banner rendered nothing
 * without a pending restart. While a restart runs the button reads "Restarting…".
 */
internal fun restartBanner(status: NetworkStatus, busy: Boolean): RestartBanner? =
    if (status.restartPending != true) {
        null
    } else {
        RestartBanner(NetworkCopy.restartTitle, if (busy) NetworkCopy.restarting else NetworkCopy.restartAction)
    }
