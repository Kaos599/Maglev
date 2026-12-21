package com.maglev.engine.ui.screens.settings.speed

import com.maglev.engine.ui.data.BOOST_LIMIT_MAX_MB
import com.maglev.engine.ui.data.BOOST_LIMIT_MIN_MB
import java.util.Locale

/**
 * The pure decisions of Settings › Speed and sharing, kept out of the composables so JUnit can
 * check them against the React Native sources: utils/speedLimits.ts, utils/sliderStops.ts,
 * utils/boost.ts, components/settings/SpeedSection.tsx, QueueSection.tsx, BoostCard.tsx,
 * BoostLimitPicker.tsx and SettingsParts.tsx (parseIntIn).
 */

/** Bytes in one MB as speed limits count it (1024 × 1024), utils/speedLimits.ts. */
internal const val BYTES_PER_MB = 1_048_576

internal const val MIN_SPEED_MB = 0.1
internal const val MAX_SPEED_MB = 1000.0

/** Slider stops in MB/s; Infinity is the last stop, No limit (SPEED_STOPS). */
internal val SPEED_STOPS: List<Double> =
    listOf(0.25, 0.5, 1.0, 2.0, 3.0, 5.0, 7.5, 10.0, 15.0, 20.0, 30.0, 50.0, 75.0, 100.0, Double.POSITIVE_INFINITY)

/** A named preset's bytes per second (SPEED_PRESET_MAP); CUSTOM stores its own number. */
internal val SPEED_PRESET_MAP: Map<String, Int> =
    mapOf(
        "UNLIMITED" to 0,
        "1MB" to 1_048_576,
        "2MB" to 2_097_152,
        "5MB" to 5_242_880,
        "10MB" to 10_485_760,
        "CUSTOM" to 0,
    )

/** Slider stops for the two queue sizes (QueueSection.tsx COUNT_STOPS). */
internal val COUNT_STOPS: List<Double> =
    listOf(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 12.0, 15.0, 20.0, 25.0, 30.0, 40.0, 50.0, 75.0, 100.0)

internal const val COUNT_MAX = 100

/** Up to this many stops, each is named under the track (SliderSetting.tsx MAX_LABELLED). */
internal const val MAX_LABELLED_STOPS = 7

/** A JS number as JS prints it: 5.0 is "5", 7.5 is "7.5" (parseFloat on a toFixed string). */
internal fun jsNumber(value: Double): String =
    if (value.isFinite() && value == Math.rint(value) && Math.abs(value) < 9.0e15) value.toLong().toString() else value.toString()

/** Two decimals, as JS reads them back: `parseFloat(n.toFixed(2))` and `jsNumber`. */
internal fun toFixed2(value: Double): String = jsNumber(String.format(Locale.US, "%.2f", value).toDouble())

/** "512 KB/s" below 1 MB/s, "5 MB/s", "7.5 MB/s"; "Unlimited" for 0 (formatLimit). */
internal fun formatLimit(bytesPerSec: Int): String {
    if (bytesPerSec <= 0) return "Unlimited"
    val mb = bytesPerSec.toDouble() / BYTES_PER_MB
    return if (mb >= 1) {
        "${toFixed2(mb)} MB/s"
    } else {
        "${Math.round(bytesPerSec.toDouble() / 1024)} KB/s"
    }
}

/** A slider value in MB/s as Settings shows it: "512 KB/s", "No limit" (formatMb). */
internal fun formatMb(mb: Double): String = formatLimitMb(mb)

/** Typed MB/s in [0.1, 1000], or null. A comma works as the decimal mark (parseMb). */
internal fun parseMb(raw: String): Double? {
    val t = raw.trim().replace(',', '.')
    if (!Regex("""^(\d+\.?\d*|\.\d+)$""").matches(t)) return null
    val n = t.toDoubleOrNull() ?: return null
    return if (n.isFinite() && n >= MIN_SPEED_MB && n <= MAX_SPEED_MB) n else null
}

/** A saved limit (bytes per second, 0 = none) as a slider value in MB/s, Infinity for none (bpsToMb). */
internal fun bpsToMb(bps: Int): Double = if (bps > 0) bps.toDouble() / BYTES_PER_MB else Double.POSITIVE_INFINITY

/** A slider value in MB/s as the saved limit: bytes per second, 0 for No limit (mbToBps). */
internal fun mbToBps(mb: Double): Int =
    if (mb == Double.POSITIVE_INFINITY || !(mb > 0)) 0 else Math.round(mb * BYTES_PER_MB).toInt()

/** "512 KB/s", "5 MB/s", "No limit" (formatLimitMb). */
internal fun formatLimitMb(mb: Double): String =
    if (mb == Double.POSITIVE_INFINITY) "No limit" else formatLimit(mbToBps(mb))

/** The slider value of a saved preset (SpeedSection.tsx toMb): a preset maps, Custom keeps its bytes. */
internal fun sliderMbOf(preset: String, customBps: Int): Double {
    val bps = if (preset == "CUSTOM") customBps else SPEED_PRESET_MAP[preset] ?: 0
    return if (bps > 0) bps.toDouble() / BYTES_PER_MB else Double.POSITIVE_INFINITY
}

/** What a slider saves: No limit is the UNLIMITED preset, anything else CUSTOM with its bytes. */
internal fun presetForSave(mb: Double): Pair<String, Int> =
    if (mb == Double.POSITIVE_INFINITY) "UNLIMITED" to 0 else "CUSTOM" to Math.round(mb * BYTES_PER_MB).toInt()

/**
 * The stop nearest to a value. A value past the last stop sits on the last finite stop. An exact
 * match wins first, so Infinity (the No limit stop) is found (nearestStop).
 */
internal fun nearestStop(stops: List<Double>, value: Double): Int {
    val exact = stops.indexOf(value)
    if (exact >= 0) return exact
    var best = 0
    for (i in 1 until stops.size) {
        if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i
    }
    return best
}

/**
 * Where the thumb rests for a value, as a stop number that may fall between two stops. A value
 * outside the stops, or Infinity, sits on the nearest stop (stopPosition).
 */
internal fun stopPosition(stops: List<Double>, value: Double): Double {
    val at = nearestStop(stops, value)
    if (stops[at] == value || !value.isFinite()) return at.toDouble()
    val other = if (value > stops[at]) at + 1 else at - 1
    if (other < 0 || other >= stops.size || !stops[other].isFinite()) return at.toDouble()
    val lo = minOf(at, other)
    val a = stops[lo]
    val b = stops[lo + 1]
    if (value < a || value > b) return at.toDouble()
    return lo + (value - a) / (b - a)
}

/** An integer in [min, max], or null (SettingsParts.tsx parseIntIn). */
internal fun parseIntIn(raw: String, min: Int, max: Int): Int? {
    if (!Regex("""^\d+$""").matches(raw)) return null
    val n = raw.toIntOrNull() ?: return null
    return if (n in min..max) n else null
}

/** "1st", "2nd", "3rd", "11th", "22nd": the day a month starts on (utils/boost.ts ordinalDay). */
internal fun ordinalDay(n: Int): String {
    val tens = n % 100
    if (tens in 11..13) return "${n}th"
    return when (n % 10) {
        1 -> "${n}st"
        2 -> "${n}nd"
        3 -> "${n}rd"
        else -> "${n}th"
    }
}

/**
 * Why Boost can't be turned on right now, in the order the rules win: Wi-Fi only, VPN only,
 * proxy. Null when it can (boostBlockedReason).
 */
internal fun boostBlockedReason(wifiOnly: Boolean, vpnOnly: Boolean, proxyEnabled: Boolean): String? =
    when {
        wifiOnly -> SpeedCopy.boostDisabledWifiOnly
        vpnOnly -> SpeedCopy.boostDisabledVpnOnly
        proxyEnabled -> SpeedCopy.boostDisabledProxy
        else -> null
    }

private val DECIMAL_UNITS = listOf("B", "KB", "MB", "GB", "TB")

/**
 * Bytes in decimal units (1 GB = 1000 MB), the way a mobile data plan counts. Port of
 * constants/format.ts formatDecimalBytes, used by the Boost card.
 */
internal fun formatDecimalBytes(bytes: Long): String {
    if (bytes < 1) return "0 B"
    var i = minOf((Math.log10(bytes.toDouble()) / 3).toInt(), DECIMAL_UNITS.size - 1)
    var value = bytes / Math.pow(1000.0, i.toDouble())
    if (value >= 999.5 && i < DECIMAL_UNITS.size - 1) {
        i += 1
        value /= 1000
    }
    val digits = if (i == 0 || value >= 99.95) 0 else 1
    val text = String.format(Locale.US, "%.${digits}f", value).replace(Regex("""\.0$"""), "")
    return "$text ${DECIMAL_UNITS[i]}"
}

/** The percentage Boost used of its limit, 0 to 100; 0 when there is no limit (BoostCard.tsx pct). */
internal fun boostPercent(capped: Boolean, usedBytes: Long, limitMb: Int): Double {
    if (!capped) return 0.0
    val limit = limitMb.toDouble() * 1_000_000
    return minOf(100.0, maxOf(0.0, usedBytes / limit * 100))
}

/** "312 MB of 1 GB" with a limit, "312 MB" without (BoostCard.tsx usedLine). */
internal fun boostUsedLine(capped: Boolean, usedBytes: Long, limitMb: Int): String {
    val used = formatDecimalBytes(usedBytes)
    if (!capped) return used
    val limit = formatDecimalBytes(limitMb.toLong() * 1_000_000L)
    return "$used of $limit"
}

/** A Boost limit as the picker edits it: the number as text and the unit it reads in. */
internal data class BoostLimitValue(val text: String, val unit: String)

/** MB, GB, TB in decimal steps; KB is left out because the smallest limit is 50 MB (BoostLimitPicker.tsx). */
internal val BOOST_LIMIT_UNITS: List<String> = listOf("MB", "GB", "TB")

private val BOOST_UNIT_FACTOR: Map<String, Double> = mapOf("MB" to 1.0, "GB" to 1000.0, "TB" to 1_000_000.0)

/** The largest unit that keeps the number at 1 or more: 1000 MB reads 1 GB, 50 stays 50 MB (tidy). */
internal fun tidyBoostLimit(mb: Int): BoostLimitValue {
    val unit = when {
        mb >= BOOST_UNIT_FACTOR.getValue("TB") -> "TB"
        mb >= BOOST_UNIT_FACTOR.getValue("GB") -> "GB"
        else -> "MB"
    }
    val value = mb / BOOST_UNIT_FACTOR.getValue(unit)
    return BoostLimitValue(jsNumber(String.format(Locale.US, "%.6f", value).toDouble()), unit)
}

/** Whole MB for what was typed, or null outside 50 MB to 1 TB (toMb). */
internal fun boostMbFrom(text: String, unit: String): Int? {
    val t = text.trim().replace(',', '.')
    if (!Regex("""^(\d+\.?\d*|\.\d+)$""").matches(t)) return null
    val n = t.toDoubleOrNull() ?: return null
    val mb = Math.round(n * BOOST_UNIT_FACTOR.getValue(unit))
    return if (mb >= BOOST_LIMIT_MIN_MB.toLong() && mb <= BOOST_LIMIT_MAX_MB.toLong()) mb.toInt() else null
}

/** The unit the picker's button moves to: MB → GB → TB → MB (NEXT). */
internal fun nextBoostUnit(unit: String): String =
    when (unit) {
        "MB" -> "GB"
        "GB" -> "TB"
        else -> "MB"
    }
