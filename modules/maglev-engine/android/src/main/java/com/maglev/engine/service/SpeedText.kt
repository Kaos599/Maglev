package com.maglev.engine.service

import com.maglev.engine.R
import com.maglev.engine.text
import com.maglev.engine.textLocale
import java.math.BigDecimal
import java.math.RoundingMode

/**
 * The app's speed format, the twin of `formatSpeed` in constants/format.ts: 3 significant digits ("2.00 MB/s",
 * "62.5 MB/s", "125 MB/s") and the unit moves up at 1000, not 1024 ("0.98 MB/s", never "1000 KB/s"). Bytes per second
 * stay whole. The notification and the app always show the same text.
 */
object SpeedText {
    private val UNITS = intArrayOf(
        R.string.maglev_notice_speed_bytes,
        R.string.maglev_notice_speed_kilobytes,
        R.string.maglev_notice_speed_megabytes,
        R.string.maglev_notice_speed_gigabytes,
        R.string.maglev_notice_speed_terabytes,
    )

    fun format(bps: Long): String {
        var v = if (bps > 0) bps.toDouble() else 0.0
        var i = 0
        while (i < UNITS.size - 1 && Math.round(v) >= 1000) {
            i++
            v /= 1024.0
        }
        if (i == 0) return text(UNITS[i], Math.round(v))
        // Check the rounded value so a number near a power of ten never gains a digit.
        val value = BigDecimal.valueOf(v)
        val format = when {
            value.setScale(2, RoundingMode.HALF_UP) < BigDecimal.TEN -> "%.2f"
            value.setScale(1, RoundingMode.HALF_UP) < BigDecimal.valueOf(100) -> "%.1f"
            else -> "%.0f"
        }
        return text(UNITS[i], String.format(textLocale(), format, v))
    }
}
