package com.maglev.engine.storage

/**
 * The running config with only Sort by type replaced.
 *
 * The Compose host has no full `toNativeConfig` yet, so it starts from the config the engine is
 * running and changes the one field the Storage screen owns; every other setting stays as it is.
 * The envelope keys (`ok`, `restart_pending`, `blocklist`) are not config and are dropped. The
 * running port is part of the config, so a saved random port (0) would be pinned by this write;
 * until the config builder moves to Kotlin, the JS bridge is the path that keeps it exact.
 */
internal fun mergeSortByType(effective: Map<String, Any?>, enabled: Boolean, folders: Map<String, String>): Map<String, Any?> {
    val out = LinkedHashMap(effective)
    out.remove("ok")
    out.remove("restart_pending")
    out.remove("blocklist")
    out["sort_by_type"] = linkedMapOf("enabled" to enabled, "folders" to LinkedHashMap(folders))
    return out
}
