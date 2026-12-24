package com.maglev.engine.browser

import kotlin.math.pow
import kotlin.math.roundToInt

/** How dark and how light a site icon is, so the screen can tell when it would vanish into the page behind it. */
object SiteIconTone {
    /** Pixels more transparent than this are mostly the page showing through, so they say nothing about the icon. */
    private const val MIN_ALPHA = 128

    /**
     * A shape smaller than this share of the visible pixels is too little to recognise a site by, so it doesn't count
     * as either end.
     */
    private const val SHARE = 0.15

    /**
     * "<lo>-<hi>": relative luminance (WCAG), in thousandths, below which and above which [SHARE] of the visible ARGB
     * [pixels] lie. Null when nothing is visible.
     */
    fun measure(pixels: IntArray): String? {
        val seen = pixels.filter { it ushr 24 >= MIN_ALPHA }.map { luminance(it) }.sorted()
        if (seen.isEmpty()) return null
        val edge = ((seen.size - 1) * SHARE).toInt()
        return "${thousandths(seen[edge])}-${thousandths(seen[seen.size - 1 - edge])}"
    }

    private fun thousandths(value: Double) = (value * 1000).roundToInt()

    private fun luminance(argb: Int): Double {
        fun channel(shift: Int): Double {
            val v = ((argb ushr shift) and 0xFF) / 255.0
            return if (v <= 0.03928) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
        }
        return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
    }
}
