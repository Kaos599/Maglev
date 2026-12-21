package com.maglev.engine.util

import java.util.Locale
import kotlin.math.ln
import kotlin.math.pow

/**
 * Byte sizes as people read them: `formatBytes` and `sizeLabel` from constants/format.ts.
 * One Kotlin copy, shared by the video-site lines and the Add a link screen.
 *
 * 1024-based, one decimal below 100 ("3.2 MB") and none from 100 up ("412 MB"); a value that
 * would print as 1024 of a unit reads as 1.0 of the next one.
 */
object Bytes {
    private val UNITS = arrayOf("B", "KB", "MB", "GB", "TB")

    /** As `formatBytes`: "0 B" for nothing, then the largest unit that keeps the number under 1024. */
    fun format(n: Long): String {
        if (n < 1) return "0 B"
        var i = (ln(n.toDouble()) / ln(1024.0)).toInt().coerceIn(0, UNITS.size - 1)
        var v = n / 1024.0.pow(i)
        if (v >= 1023.5 && i < UNITS.size - 1) {
            i += 1
            v /= 1024
        }
        val text = if (i == 0 || v >= 99.95) String.format(Locale.US, "%.0f", v) else String.format(Locale.US, "%.1f", v)
        return "$text ${UNITS[i]}"
    }

    /** As `sizeLabel`: an estimate reads with a tilde ("~82 MB"), an exact size without. */
    fun sizeLabel(n: Long, exact: Boolean): String = (if (exact) "" else "~") + format(n)
}
