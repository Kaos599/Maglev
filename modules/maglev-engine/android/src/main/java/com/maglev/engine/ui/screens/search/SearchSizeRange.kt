package com.maglev.engine.ui.screens.search

import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The size filter's pure rules, ported from components/search/sizeRange.ts: the slider stops,
 * the label a filter reads as, and what a typed field means. The Search screen's chip, its size
 * section and the custom size sheet all read these, so none of them decides bytes twice.
 */

private const val KB: Long = 1024
private const val MB: Long = KB * KB
private const val GB: Long = MB * 1024
private const val TB: Long = GB * 1024

/** The largest size a field takes: 1024 TB. */
internal const val MAX_FIELD_BYTES: Long = 1024 * TB

/** The units a size field offers, smallest first. */
internal val SIZE_UNITS: List<String> = listOf("KB", "MB", "GB", "TB")

internal fun sizeUnitBytes(unit: String): Long =
    when (unit) {
        "KB" -> KB
        "MB" -> MB
        "GB" -> GB
        "TB" -> TB
        else -> KB
    }

/** Slider stops in binary bytes. Index 0 is "no minimum", the last index is "no maximum" (Long.MAX). */
internal val SIZE_STOPS: List<Long> =
    listOf(0, 50 * MB, 100 * MB, 250 * MB, 500 * MB, GB, 2 * GB, 4 * GB, 8 * GB, 16 * GB, 32 * GB, 64 * GB, Long.MAX_VALUE)

private val LAST = SIZE_STOPS.size - 1

/** "Any" at both ends, otherwise "50 MB", "1 GB", "64 GB". */
internal fun stopLabel(idx: Int): String {
    if (idx <= 0 || idx >= LAST) return "Any"
    val b = SIZE_STOPS[idx]
    return if (b >= GB) "${b / GB} GB" else "${b / MB} MB"
}

/** Keeps both indices inside the stops and at least one stop apart. */
internal fun clampRange(minIdx: Int, maxIdx: Int): Pair<Int, Int> {
    var low = min(max(Math.round(minIdx.toFloat()), 0), LAST - 1)
    var high = min(max(Math.round(maxIdx.toFloat()), 1), LAST)
    if (high <= low) high = min(low + 1, LAST)
    if (high <= low) low = high - 1
    return low to high
}

/** The filter for two stops. Index 0 has no minimum and the last index has no maximum. */
internal fun toFilter(minIdx: Int, maxIdx: Int): SizeFilter {
    var out = SizeFilter()
    if (minIdx > 0) out = out.copy(minBytes = SIZE_STOPS[minIdx])
    if (maxIdx < LAST) out = out.copy(maxBytes = SIZE_STOPS[maxIdx])
    return out
}

/** True when either side has a limit. */
internal fun hasSizeFilter(f: SizeFilter): Boolean = (f.minBytes != null && f.minBytes > 0) || f.maxBytes != null

private fun nearestStop(bytes: Long, from: Int, to: Int): Int {
    var best = from
    for (i in from..to) {
        if (abs(SIZE_STOPS[i] - bytes) < abs(SIZE_STOPS[best] - bytes)) best = i
    }
    return best
}

/** Where the slider thumbs sit for a filter: the nearest stop to each side. */
internal fun stopsFor(f: SizeFilter): Pair<Int, Int> {
    val min = f.minBytes
    val max = f.maxBytes
    val low = if (min != null && min > 0) nearestStop(min, 0, LAST - 1) else 0
    val high = if (max != null) nearestStop(max, 1, LAST - 1) else LAST
    return clampRange(low, high)
}

/** The biggest unit that keeps the number at 1 or more, or KB for anything smaller. */
internal fun unitFor(bytes: Long): String {
    for (i in SIZE_UNITS.indices.reversed()) if (i > 0 && bytes >= sizeUnitBytes(SIZE_UNITS[i])) return SIZE_UNITS[i]
    return "KB"
}

/** JS String(Number(n.toFixed(decimals))): trimmed, and "2" not "2.0". */
private fun trimmed(n: Double, decimals: Int): String =
    BigDecimal(n)
        .setScale(decimals, RoundingMode.HALF_UP)
        .stripTrailingZeros()
        .toPlainString()

private fun amount(bytes: Long, unit: String): String {
    val n = bytes.toDouble() / sizeUnitBytes(unit)
    val s = trimmed(n, 2)
    return if (s == "0") trimmed(n, 4) else s
}

/** "Any size", "Over 700 MB", "Under 2 GB", "1.5–4 GB" or "700 MB–1.5 TB". */
internal fun sizeLabel(f: SizeFilter): String {
    val min = f.minBytes?.takeIf { it > 0 }
    val max = f.maxBytes
    fun part(b: Long): String {
        val u = unitFor(b)
        return "${amount(b, u)} $u"
    }
    if (min == null && max == null) return SearchCopy.anySize
    if (max == null) return "Over ${part(min!!)}"
    if (min == null) return "Under ${part(max)}"
    val u = unitFor(min)
    if (u == unitFor(max)) return "${amount(min, u)}–${amount(max, u)} $u"
    return "${part(min)}–${part(max)}"
}

/** What one size field holds: nothing, a size in bytes, text that is not a number, or more than the cap. */
internal sealed interface FieldRead {
    data object Empty : FieldRead

    data class Bytes(val bytes: Long) : FieldRead

    data object Bad : FieldRead

    data object Over : FieldRead
}

private val SIZE_TEXT = Regex("^[0-9]*[.,]?[0-9]*$")

/** Reads field text in a unit. A comma counts as the decimal point; a second separator, a sign or a letter is bad. */
internal fun readSize(text: String, unit: String): FieldRead {
    val t = text.trim()
    if (t.isEmpty()) return FieldRead.Empty
    if (!SIZE_TEXT.matches(t) || t.none { it.isDigit() }) return FieldRead.Bad
    val number = t.replace(',', '.').toDoubleOrNull() ?: return FieldRead.Bad
    val bytes = Math.round(number * sizeUnitBytes(unit))
    if (bytes > MAX_FIELD_BYTES) return FieldRead.Over
    return FieldRead.Bytes(bytes)
}

internal enum class SizeFieldError { BAD, OVER, ZERO, ORDER }

internal data class CustomSizeCheck(val minError: SizeFieldError? = null, val maxError: SizeFieldError? = null, val filter: SizeFilter? = null)

/**
 * Checks the two fields. An empty field is no limit, a smallest of 0 is no minimum, a largest of
 * 0 is an error, and the order is checked on the final whole bytes, after rounding.
 */
internal fun checkCustomSize(min: FieldRead, max: FieldRead): CustomSizeCheck {
    var minError: SizeFieldError? = null
    var maxError: SizeFieldError? = null
    if (min is FieldRead.Bad) minError = SizeFieldError.BAD
    if (min is FieldRead.Over) minError = SizeFieldError.OVER
    when (max) {
        is FieldRead.Bad -> maxError = SizeFieldError.BAD
        is FieldRead.Over -> maxError = SizeFieldError.OVER
        is FieldRead.Bytes -> if (max.bytes < 1) maxError = SizeFieldError.ZERO
        FieldRead.Empty -> {}
    }
    if (minError != null || maxError != null) return CustomSizeCheck(minError, maxError)
    val minBytes = (min as? FieldRead.Bytes)?.bytes?.takeIf { it > 0 }
    val maxBytes = (max as? FieldRead.Bytes)?.bytes
    if (minBytes != null && maxBytes != null && minBytes >= maxBytes) return CustomSizeCheck(maxError = SizeFieldError.ORDER)
    return CustomSizeCheck(filter = SizeFilter(minBytes, maxBytes))
}

/** Field text and unit for a size: the biggest unit, with enough decimals to read back as the same bytes. */
internal fun fieldFor(bytes: Long?, emptyUnit: String): Pair<String, String> {
    if (bytes == null || bytes <= 0) return "" to emptyUnit
    val unit = unitFor(bytes)
    val per = sizeUnitBytes(unit)
    for (d in 0..12) {
        val s = trimmed(bytes.toDouble() / per, d)
        if (Math.round(s.toDouble() * per) == bytes) return s to unit
    }
    return (bytes.toDouble() / per).toString() to unit
}
