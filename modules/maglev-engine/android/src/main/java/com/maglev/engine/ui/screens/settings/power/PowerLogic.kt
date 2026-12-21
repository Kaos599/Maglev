package com.maglev.engine.ui.screens.settings.power

/**
 * The pure decisions of Settings › Power, ported from app/settings/power.tsx,
 * components/settings/SliderSetting.tsx and utils/sliderStops.ts.
 *
 * Nothing here imports Compose: the slider composable draws what these functions decide, and
 * PowerLogicTest proves the same answers the TypeScript helpers give.
 */

/**
 * Every 5%; a typed value can be any whole percent and the thumb rests on the nearest stop
 * (CUTOFF_STOPS in power.tsx).
 */
internal val CUTOFF_STOPS: List<Int> = (0..100 step 5).toList()

/** Up to this many stops, each is named under the track. More would crowd each other. */
internal const val MAX_LABELLED_STOPS: Int = 7

/** The lowest and highest cutoff the typing field accepts (the schema's 0 to 100). */
internal const val CUTOFF_MIN: Int = 0
internal const val CUTOFF_MAX: Int = 100

/** What the row and the slider show: Off at 0, else the percent. */
internal fun cutoffLabel(value: Int): String = if (value == 0) PowerCopy.off else "$value${PowerCopy.percentSymbol}"

/**
 * The stop nearest to a value. An exact match wins first (a value past the last stop sits on the
 * last stop); a tie keeps the lower stop, because only a strictly nearer stop replaces the best.
 * Port of nearestStop in utils/sliderStops.ts.
 */
internal fun nearestStop(stops: List<Int>, value: Int): Int {
    val exact = stops.indexOf(value)
    if (exact >= 0) return exact
    var best = 0
    for (i in 1 until stops.size) {
        if (Math.abs(stops[i].toLong() - value) < Math.abs(stops[best].toLong() - value)) best = i
    }
    return best
}

/**
 * Where the thumb rests for a value, as a stop number that may fall between two stops (42 is
 * 8.4 on the 5% track). A value outside the stops sits on the nearest stop. Port of stopPosition.
 */
internal fun stopPosition(stops: List<Int>, value: Int): Double {
    val at = nearestStop(stops, value)
    if (stops[at] == value) return at.toDouble()
    val other = if (value > stops[at]) at + 1 else at - 1
    if (other < 0 || other >= stops.size) return at.toDouble()
    val lo = minOf(at, other)
    val a = stops[lo]
    val b = stops[lo + 1]
    if (value < a || value > b) return at.toDouble()
    return lo + (value - a).toDouble() / (b - a)
}

/** The stop index the Power slider rests on for a saved cutoff. */
internal fun cutoffIndex(value: Int): Int = nearestStop(CUTOFF_STOPS, value)

/** Names under the track, or null when there are too many stops to name (SliderSetting.tsx). */
internal fun stopLabels(stops: List<Int>): List<String>? =
    if (stops.size <= MAX_LABELLED_STOPS) stops.map(::cutoffLabel) else null

/**
 * A typed battery level: a whole number from 0 to 100, else null. Port of parseIntIn(raw, 0, 100)
 * in SettingsParts.tsx (the caller trims the text first, as InputSheet does).
 */
internal fun parsePercent(raw: String): Int? {
    if (!Regex("^\\d+$").matches(raw)) return null
    // toIntOrNull is also the overflow guard parseInt+range is in TypeScript.
    val n = raw.toIntOrNull() ?: return null
    return if (n in CUTOFF_MIN..CUTOFF_MAX) n else null
}
