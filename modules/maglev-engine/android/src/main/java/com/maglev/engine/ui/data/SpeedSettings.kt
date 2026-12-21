package com.maglev.engine.ui.data

/**
 * The speed, queue and Boost settings a Compose screen shows: the Kotlin side of
 * `BandwidthSettings`, `NetworkSettings.boost` and the three network rules Boost reads in
 * MaglevSettings.types.ts (with MaglevSettingsStore.ts's sanitizeBoost).
 *
 * They are read from, and written into, the one payload `maglev_settings` that
 * [SettingsStore] owns, exactly like [UiAppearance]: a write is a read-modify-write that keeps
 * every other field and the schema version as they were. Nothing here invents a second schema.
 */

/** Which saved speed limit a slider changes (SettingsContext.tsx setSpeedPreset). */
internal enum class SpeedDirection { DOWNLOAD, UPLOAD }

/** The bandwidth fields Settings › Speed and sharing reads and writes. */
internal data class UiBandwidth(
    val downloadLimitBytesPerSec: Int = 0,
    val uploadLimitBytesPerSec: Int = 0,
    val downloadPreset: String = "UNLIMITED",
    val uploadPreset: String = "UNLIMITED",
    val maxActiveDownloads: Int = 3,
    val maxActiveUploads: Int = 3,
    val maxConnectionsPerTorrent: Int = 60,
    val seedingRatioLimit: Double = 1.5,
    val seedingDurationLimitSeconds: Int = 21600,
    val stopWhenDone: Boolean = false,
    val peerTimeoutMins: Int = 10,
)

/** One Boost card's saved settings (BoostSettings, DEFAULT_BOOST). */
internal data class UiBoost(
    val enabled: Boolean = false,
    /** 0 means No limit. */
    val limitMb: Int = DEFAULT_BOOST_LIMIT_MB,
    val period: String = "day",
    val monthStartDay: Int = 1,
    val chargingOnly: Boolean = false,
)

/** The network rules the Boost card checks before it can be turned on. */
internal data class UiNetwork(
    val wifiOnly: Boolean = false,
    val vpnOnly: Boolean = false,
    val proxyEnabled: Boolean = false,
)

internal const val DEFAULT_BOOST_LIMIT_MB = 1000
internal const val BOOST_LIMIT_MIN_MB = 50
internal const val BOOST_LIMIT_MAX_MB = 1_000_000

/** Every `SpeedPreset` the schema has. An unknown saved preset reads as UNLIMITED. */
internal val SPEED_PRESETS: Set<String> = setOf("UNLIMITED", "1MB", "2MB", "5MB", "10MB", "CUSTOM")

/** The one-offer "stop waiting for peers" values, PEER_TIMEOUT_OPTIONS in MaglevSettings.types.ts. */
internal val PEER_TIMEOUT_MINS: Set<Int> = setOf(10, 30, 60, 360, 0)

/** A stored JSON number as an int, only when it is a whole number (the schema's Number.isInteger). */
private fun Number.wholeIntOrNull(): Int? {
    val d = toDouble()
    return if (d == Math.rint(d) && d >= Int.MIN_VALUE && d <= Int.MAX_VALUE) d.toInt() else null
}

/** A valid Boost limit: 0 (No limit) or a whole number of MB from 50 to 1,000,000 (isValidBoostLimitMb). */
internal fun isValidBoostLimitMb(value: Int): Boolean =
    value == 0 || (value >= BOOST_LIMIT_MIN_MB && value <= BOOST_LIMIT_MAX_MB)

/** A saved Boost limit, or the default when the stored one is not valid. */
internal fun boostLimitOr(value: Int?): Int = if (value != null && isValidBoostLimitMb(value)) value else DEFAULT_BOOST_LIMIT_MB

/** The bandwidth section of a settings body, with the schema defaults for anything missing. */
internal fun bandwidthOf(settings: Map<String, Any?>): UiBandwidth {
    val b = settings["bandwidth"] as? Map<*, *> ?: emptyMap<Any, Any>()
    return UiBandwidth(
        downloadLimitBytesPerSec = (b["downloadLimitBytesPerSec"] as? Number)?.toInt() ?: 0,
        uploadLimitBytesPerSec = (b["uploadLimitBytesPerSec"] as? Number)?.toInt() ?: 0,
        downloadPreset = (b["downloadPreset"] as? String)?.takeIf { it in SPEED_PRESETS } ?: "UNLIMITED",
        uploadPreset = (b["uploadPreset"] as? String)?.takeIf { it in SPEED_PRESETS } ?: "UNLIMITED",
        maxActiveDownloads = (b["maxActiveDownloads"] as? Number)?.toInt() ?: 3,
        maxActiveUploads = (b["maxActiveUploads"] as? Number)?.toInt() ?: 3,
        maxConnectionsPerTorrent = (b["maxConnectionsPerTorrent"] as? Number)?.toInt() ?: 60,
        seedingRatioLimit = (b["seedingRatioLimit"] as? Number)?.toDouble() ?: 1.5,
        seedingDurationLimitSeconds = (b["seedingDurationLimitSeconds"] as? Number)?.toInt() ?: 21600,
        // Only a real true turns it on, as MaglevSettingsStore does.
        stopWhenDone = b["stopWhenDone"] == true,
        peerTimeoutMins = (b["peerTimeoutMins"] as? Number)?.wholeIntOrNull()?.takeIf { it in PEER_TIMEOUT_MINS } ?: 10,
    )
}

/** The Boost section of a settings body, sanitized as MaglevSettingsStore.sanitizeBoost does. */
internal fun boostOf(settings: Map<String, Any?>): UiBoost {
    val network = settings["network"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val o = network["boost"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val day = (o["monthStartDay"] as? Number)?.wholeIntOrNull() ?: 1
    return UiBoost(
        enabled = o["enabled"] == true,
        limitMb = boostLimitOr((o["limitMb"] as? Number)?.wholeIntOrNull()),
        period = if (o["period"] == "month") "month" else "day",
        monthStartDay = if (day in 1..31) day else 1,
        chargingOnly = o["chargingOnly"] == true,
    )
}

/** The network rules Boost reads; every other network setting stays in the payload. */
internal fun networkOf(settings: Map<String, Any?>): UiNetwork {
    val n = settings["network"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val proxy = n["proxy"] as? Map<*, *> ?: emptyMap<Any, Any>()
    return UiNetwork(
        wifiOnly = n["wifiOnly"] == true,
        vpnOnly = n["vpnOnly"] == true,
        proxyEnabled = proxy["enabled"] == true,
    )
}

/** The stored payload with every bandwidth field of [bandwidth] written; the rest is kept. */
internal fun bandwidthJson(raw: String?, bandwidth: UiBandwidth): String =
    settingsSectionJson(raw, "bandwidth") { map ->
        map["downloadLimitBytesPerSec"] = bandwidth.downloadLimitBytesPerSec
        map["uploadLimitBytesPerSec"] = bandwidth.uploadLimitBytesPerSec
        map["downloadPreset"] = bandwidth.downloadPreset
        map["uploadPreset"] = bandwidth.uploadPreset
        map["maxActiveDownloads"] = bandwidth.maxActiveDownloads
        map["maxActiveUploads"] = bandwidth.maxActiveUploads
        map["maxConnectionsPerTorrent"] = bandwidth.maxConnectionsPerTorrent
        map["seedingRatioLimit"] = bandwidth.seedingRatioLimit
        map["seedingDurationLimitSeconds"] = bandwidth.seedingDurationLimitSeconds
        map["stopWhenDone"] = bandwidth.stopWhenDone
        map["peerTimeoutMins"] = bandwidth.peerTimeoutMins
    }

/**
 * The stored payload with the three network rules and every Boost field written. Other network
 * settings (the port, encryption, the proxy's address) and unknown Boost fields are kept.
 */
internal fun networkJson(raw: String?, network: UiNetwork, boost: UiBoost): String =
    settingsSectionJson(raw, "network") { map ->
        map["wifiOnly"] = network.wifiOnly
        map["vpnOnly"] = network.vpnOnly
        val proxy = LinkedHashMap<String, Any?>()
        (map["proxy"] as? Map<*, *>)?.forEach { (key, value) -> proxy[key.toString()] = value }
        proxy["enabled"] = network.proxyEnabled
        map["proxy"] = proxy
        val savedBoost = LinkedHashMap<String, Any?>()
        (map["boost"] as? Map<*, *>)?.forEach { (key, value) -> savedBoost[key.toString()] = value }
        savedBoost["enabled"] = boost.enabled
        savedBoost["limitMb"] = boost.limitMb
        savedBoost["period"] = boost.period
        savedBoost["monthStartDay"] = boost.monthStartDay
        savedBoost["chargingOnly"] = boost.chargingOnly
        map["boost"] = savedBoost
    }
