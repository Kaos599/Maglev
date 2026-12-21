package com.maglev.engine.ui.screens.settings.network

/**
 * Every string Settings › Network shows, ported 1:1 from app/settings/network.tsx and the
 * shared copies it reads (constants/copy.ts: networkAdvancedCopy; and
 * components/settings/NetworkRestartBanner.tsx).
 * scripts/test-compose-network.js checks each one against the TypeScript source.
 */
internal object NetworkCopy {
    const val title = "Network"

    const val wifiOnly = "Wi-Fi only"
    const val wifiOnlySubtitle = "Pause downloads on mobile data."
    const val shareMobileData = "Share on mobile data"
    const val shareMobileDataSubtitle = "Off: finished torrents stop uploading until you're on Wi-Fi."
    const val vpnOnly = "Only download over a VPN"
    const val vpnOnlySubtitle = "Pauses when no VPN is connected."

    // The Advanced row (constants/copy.ts networkAdvancedCopy).
    const val advancedTitle = "Advanced"
    const val advancedSubtitle = "Port, encryption, proxy, peer finding and blocked addresses."

    // The restart banner and its notices (networkAdvancedCopy, NetworkRestartBanner.tsx).
    const val restartTitle = "Restart the downloader to apply these changes"
    const val restartAction = "Restart"
    const val restarting = "Restarting…"
    const val restarted = "The downloader restarted."
    const val restartFailed = "Couldn't restart the downloader. Try again."
}
