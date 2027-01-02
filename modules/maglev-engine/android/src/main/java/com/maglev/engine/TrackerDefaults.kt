package com.maglev.engine

internal object TrackerDefaults {
    // Quick Share can run before JS has saved its first tracker snapshot.
    // test-trackers.js checks parity with the bundled list in search/magnet.ts.
    private val bundled = listOf(
        "udp://tracker.opentrackr.org:1337/announce",
        "udp://open.demonii.com:1337/announce",
        "udp://tracker.torrent.eu.org:451/announce",
        "udp://open.stealth.si:80/announce",
        "udp://exodus.desync.com:6969/announce",
        "udp://tracker.tiny-vps.com:6969/announce",
    )

    fun forAdd(saved: Map<String, Any?>?): List<String> {
        if (saved == null) return bundled
        val selection = saved["effective"] as? List<*> ?: return emptyList()
        return selection.map { it as? String ?: return emptyList() }
    }
}
