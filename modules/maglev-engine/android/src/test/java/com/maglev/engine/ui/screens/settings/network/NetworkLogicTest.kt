package com.maglev.engine.ui.screens.settings.network

import com.maglev.engine.ui.data.NetworkStatus
import com.maglev.engine.ui.data.UiNetwork
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The Network page's pure decisions against app/settings/network.tsx and its restart banner. */
class NetworkLogicTest {
    @Test
    fun `the three switches are the RN rows in the RN order`() {
        val rows = networkRows(UiNetwork())
        assertEquals(listOf(NetworkToggle.WifiOnly, NetworkToggle.ShareMobileData, NetworkToggle.VpnOnly), rows.map { it.toggle })
        assertEquals(listOf("Wi-Fi only", "Share on mobile data", "Only download over a VPN"), rows.map { it.title })
        assertEquals(
            listOf("Pause downloads on mobile data.", "Off: finished torrents stop uploading until you're on Wi-Fi.", "Pauses when no VPN is connected."),
            rows.map { it.subtitle },
        )
    }

    @Test
    fun `a row shows its saved value`() {
        val rows = networkRows(UiNetwork(wifiOnly = true, seedOnMobileData = false, vpnOnly = true))
        assertEquals(listOf(true, false, true), rows.map { it.value })
    }

    @Test
    fun `a switch changes only its field`() {
        val start = UiNetwork(wifiOnly = true, seedOnMobileData = true, vpnOnly = true)
        assertEquals(UiNetwork(wifiOnly = false, seedOnMobileData = true, vpnOnly = true), networkChange(NetworkToggle.WifiOnly, false, start))
        assertEquals(UiNetwork(wifiOnly = true, seedOnMobileData = false, vpnOnly = true), networkChange(NetworkToggle.ShareMobileData, false, start))
        assertEquals(UiNetwork(wifiOnly = true, seedOnMobileData = true, vpnOnly = false), networkChange(NetworkToggle.VpnOnly, false, start))
    }

    @Test
    fun `the banner shows only when a restart is pending`() {
        assertNull(restartBanner(NetworkStatus(), busy = false))
        assertNull(restartBanner(NetworkStatus(restartPending = false), busy = false))
        val banner = restartBanner(NetworkStatus(restartPending = true), busy = false)
        assertEquals("Restart the downloader to apply these changes", banner?.title)
        assertEquals("Restart", banner?.action)
    }

    @Test
    fun `the button says restarting while busy`() {
        assertEquals("Restarting…", restartBanner(NetworkStatus(restartPending = true), busy = true)?.action)
    }

    @Test
    fun `the timings are the RN ones`() {
        assertEquals(700, APPLY_SETTLE_MS)
        assertEquals(4000, NOTICE_MS)
    }
}
