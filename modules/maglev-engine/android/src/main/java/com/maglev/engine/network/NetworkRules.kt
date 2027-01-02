package com.maglev.engine.network

/** One default network reading. Android validation does not determine file server reachability. */
internal data class NetworkLink(
    val monitoring: Boolean = false,
    val connected: Boolean = false,
    val unmeteredLink: Boolean = false,
    val vpn: Boolean = false,
    val captivePortal: Boolean = false,
    val wifiOrEthernet: Boolean = false,
)

/** Engine holds and visible reasons derived from the same reading. */
internal class NetworkRules(n: NetworkLink, wifiOnly: Boolean, vpnOnly: Boolean, seedOnMobileData: Boolean) {
    private val known = n.monitoring && n.connected
    val metered = known && !n.unmeteredLink
    val offline = n.monitoring && !n.connected
    val portal = known && n.captivePortal
    val vpnBlocked = vpnOnly && !(known && n.vpn)
    val seedMeteredBlocked = !seedOnMobileData && metered
    val wifiBlocked = wifiOnly && metered
    // Rust ignores offline for torrents. Keep the Wi-Fi hold across loss until the next default is known.
    val wifiHeld = wifiOnly && (metered || offline)

    /**
     * Every send can run a Rust tick. Install every required hold before releasing any old one.
     * If a hold fails, try the remaining holds and leave releases for the next evaluation.
     */
    fun applyTo(
        batteryBlocked: Boolean = false,
        chargingBlocked: Boolean = false,
        storageBlocked: Boolean = false,
        scheduleBlocked: Boolean? = null,
        startupTag: String? = null,
        send: (String, Boolean) -> Boolean,
    ): Boolean {
        var installed = true
        for (allow in listOf(false, true)) {
            if (allow && !installed) return false
            if (vpnBlocked != allow && !send("vpn_required", allow)) installed = false
            if (portal != allow && !send("network_unvalidated", allow)) installed = false
            if (offline != allow && !send("offline", allow)) installed = false
            if (wifiHeld != allow && !send("wifi_only", allow)) installed = false
            if (seedMeteredBlocked != allow && !send("seed_metered", allow)) installed = false
            if (batteryBlocked != allow && !send("battery", allow)) installed = false
            if (chargingBlocked != allow && !send("charging_only", allow)) installed = false
            if (storageBlocked != allow && !send("storage_full", allow)) installed = false
            if (scheduleBlocked != null && scheduleBlocked != allow && !send("schedule", allow)) installed = false
        }
        return installed && (startupTag == null || send(startupTag, true))
    }

    companion object {
        /**
         * Whether a rule keeps link downloads from starting. [answers] has the engine's last answer to each rule: true when
         * it lets transfers go, null when it was not confirmed. Seeding on mobile data is a rule for finished torrents only,
         * and it is on by default on every metered network, so it must not hold back a link's own retry there.
         */
        fun holdsLinks(answers: Map<String, Boolean?>): Boolean =
            answers.any { (tag, allowed) -> tag != "seed_metered" && allowed != true }
    }
}
