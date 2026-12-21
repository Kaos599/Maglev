package com.maglev.engine.ui.screens.debrid

import java.util.Locale

/**
 * The three formatters the debrid screen reads, ported from constants/format.ts (`formatBytes`,
 * `formatSpeed`) and utils/rates.ts (`formatEta` with no previous label, so no hysteresis).
 * Pure, no Compose, and tested against the TypeScript outputs by the JVM suite.
 */

private val BYTE_UNITS = listOf("B", "KB", "MB", "GB", "TB")

private fun fixed(
    value: Double,
    decimals: Int,
): String = String.format(Locale.US, if (decimals == 0) "%.0f" else "%.${decimals}f", value)

/**
 * A size in 1024s: "3.2 MB", "412 MB", "1.0 GB". Anything that is not a positive finite number
 * reads "0 B"; a value that would print as 1024 of a unit moves to the next one.
 */
internal fun formatBytes(bytes: Long): String = formatBytes(bytes.toDouble())

internal fun formatBytes(bytes: Double): String {
    if (!bytes.isFinite() || bytes < 1) return "0 B"
    var i = (Math.floor(Math.log(bytes) / Math.log(1024.0)).toInt()).coerceIn(0, BYTE_UNITS.size - 1)
    var value = bytes / Math.pow(1024.0, i.toDouble())
    if (value >= 1023.5 && i < BYTE_UNITS.size - 1) {
        i += 1
        value /= 1024
    }
    // One decimal below 100; whole numbers from 100 up, where a decimal is noise.
    return "${fixed(value, if (i == 0 || value >= 99.95) 0 else 1)} ${BYTE_UNITS[i]}"
}

/**
 * A speed in 7-9 characters: 3 significant digits ("2.00 MB/s", "62.5 MB/s"), the unit moving
 * up at 1000 rather than 1024 ("0.98 MB/s", never "1000 KB/s"). Bytes per second stay whole.
 */
internal fun formatSpeed(bytesPerSec: Long): String {
    val b = if (bytesPerSec >= 1) bytesPerSec.toDouble() else 0.0
    var i = 0
    var value = b
    while (i < BYTE_UNITS.size - 1 && fixed(value, 0).toDouble() >= 1000) {
        i += 1
        value /= 1024
    }
    if (i == 0) return "${Math.round(value)} B/s"
    // Round first, then pick the decimals from the rounded value, so 9.996 reads "10.0".
    val two = fixed(value, 2)
    val one = fixed(value, 1)
    val shown = if (two.toDouble() < 10) two else if (one.toDouble() < 100) one else fixed(value, 0)
    return "$shown ${BYTE_UNITS[i]}/s"
}

private const val UNKNOWN = "—"
private const val UNDER_MINUTE = "<1 min"
private const val OVER_DAY = "over a day"
private const val DAY = 86_400.0

private enum class EtaBand { Under, Min, Hour, Day }

private fun bandOf(secs: Double): EtaBand =
    when {
        secs < 60 -> EtaBand.Under
        secs < 59.5 * 60 -> EtaBand.Min
        secs < DAY -> EtaBand.Hour
        else -> EtaBand.Day
    }

private fun etaLabelFor(secs: Double): String =
    when (bandOf(secs)) {
        EtaBand.Under -> UNDER_MINUTE
        EtaBand.Min -> "${maxOf(1L, Math.round(secs / 60))} min"
        EtaBand.Hour -> {
            val total = minOf(24 * 60 - 5L, (Math.round(secs / 300) * 5).toLong())
            val h = total / 60
            val m = total % 60
            if (m == 0L) "$h h" else "$h h $m min"
        }
        EtaBand.Day -> OVER_DAY
    }

/** Time left in coarse steps; the unknown dash for a negative or non-finite number. */
internal fun formatEta(secs: Double): String {
    if (!secs.isFinite() || secs < 0) return UNKNOWN
    return etaLabelFor(secs)
}

internal fun formatEta(secs: Long): String = formatEta(secs.toDouble())
