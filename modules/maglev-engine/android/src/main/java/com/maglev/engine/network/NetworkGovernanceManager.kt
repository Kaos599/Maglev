package com.maglev.engine.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities

/**
 * Which network is the default one, kept apart from Android so it can be unit tested.
 *
 * A running transfer holds a socket on the network that was the default when it connected. When the default network
 * changes straight to another live one (Wi-Fi switched off with mobile data up, or the other way round), that socket
 * is dead but nothing tells the transfer until a read timeout. [available] reports that change so the engine can
 * reconnect.
 */
internal class DefaultNetworkTracker<N : Any> {
    private var current: N? = null

    /** The default network is [network]. Returns true when it replaced another live default network. */
    @Synchronized
    fun available(network: N): Boolean {
        val switched = current != null && current != network
        current = network
        return switched
    }

    /**
     * [network] was lost. Returns false for a network that is no longer the default: Android may report the old
     * network's loss after the new default is already up, and that must not mark the new one as gone.
     */
    @Synchronized
    fun lost(network: N): Boolean {
        val cur = current
        if (cur != null && cur != network) return false
        current = null
        return true
    }

    @Synchronized
    fun reset() {
        current = null
    }
}

/** Serialize one registration's initial query with the callbacks that can overtake it. */
internal class NetworkUpdates {
    private var notified = false

    @Synchronized
    fun initial(publish: () -> Unit) {
        if (!notified) publish()
    }

    @Synchronized
    fun changed(publish: () -> Unit) {
        notified = true
        publish()
    }
}

/**
 * Watches the default network and reports whether it is Wi-Fi or Ethernet, whether Android validated its internet
 * access (captive portal check), and whether it is a VPN.
 *
 * [onGained] fires when a validated network becomes the default network, or the default network changes to another
 * validated one. It does not fire for the network that is already up when watching starts.
 */
class NetworkGovernanceManager(
    context: Context,
    private val onChanged: () -> Unit,
    private val onGained: () -> Unit = {},
    private val onSwitched: () -> Unit = {},
) {
    private val appContext = context.applicationContext
    private val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    @Volatile private var callback: Listener? = null
    private val tracker = DefaultNetworkTracker<Network>()

    // Publish capabilities together so a governance pass cannot combine two different defaults.
    private val unmonitored = NetworkLink()
    @Volatile private var current = NetworkLink(monitoring = true)
    internal val snapshot: NetworkLink get() = if (callback == null) unmonitored else current

    /** The network last reported as validated, so a repeat capability update is not a new gain. */
    @Volatile
    private var gainedFor: Network? = null

    private inner class Listener(private val manager: ConnectivityManager) : ConnectivityManager.NetworkCallback() {
        val updates = NetworkUpdates()

        private fun publish(action: () -> Unit) = updates.changed {
            if (callback === this) action()
        }

        override fun onAvailable(network: Network) = publish {
            refresh(network, manager.getNetworkCapabilities(network), announce = true)
        }
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = publish {
            update(network, caps, announce = true)
        }
        override fun onLost(network: Network) = publish {
            if (!tracker.lost(network)) return@publish
            publishSnapshot(NetworkLink(monitoring = true))
            gainedFor = null
            onChanged()
        }
    }

    @Synchronized
    fun start() {
        val manager = cm ?: return
        if (callback != null) return
        val cb = Listener(manager)
        callback = cb
        try {
            manager.registerDefaultNetworkCallback(cb)
        } catch (_: Exception) {
            // Missing ACCESS_NETWORK_STATE or too many callbacks. Governance then treats the link as unknown.
            callback = null
            onChanged()
            return
        }
        val network = manager.activeNetwork
        val caps = network?.let { manager.getNetworkCapabilities(it) }
        cb.updates.initial { refresh(network, caps, announce = false) }
    }

    @Synchronized
    fun stop() {
        val cb = callback ?: return
        // A callback already publishing must finish before the next registration starts.
        synchronized(cb.updates) {
            callback = null
        }
        try {
            cm?.unregisterNetworkCallback(cb)
        } catch (_: Exception) {
        }
        tracker.reset()
        gainedFor = null
        current = NetworkLink(monitoring = true)
    }

    private fun refresh(network: Network?, caps: NetworkCapabilities?, announce: Boolean) {
        if (network == null || caps == null) {
            if (network == null) tracker.reset()
            publishSnapshot(NetworkLink(monitoring = true))
            onChanged()
        } else {
            update(network, caps, announce)
        }
    }

    private fun update(network: Network, caps: NetworkCapabilities, announce: Boolean) {
        val switched = if (announce) {
            tracker.available(network)
        } else {
            tracker.reset()
            tracker.available(network)
            false
        }
        val validated = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        val wifiOrEthernet = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        val link = NetworkLink(
            monitoring = true,
            connected = true,
            unmeteredLink = wifiOrEthernet && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED),
            vpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN),
            captivePortal = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL),
            wifiOrEthernet = wifiOrEthernet,
        )
        val gained = validated && gainedFor != network
        gainedFor = if (validated) network else null
        publishSnapshot(link, switched || gained)
        onChanged()
        if (gained && announce) onGained()
        if (switched) onSwitched()
    }

    /** A new default or regained validation can matter even when the rule flags match. */
    private fun publishSnapshot(link: NetworkLink, newObservation: Boolean = false) {
        if (newObservation || current != link) current = link
    }

}
