package com.maglev.engine.ui.screens.settings

/**
 * The pure decisions of a stepped slider: port of utils/sliderStops.ts and `parseIntIn` in
 * components/settings/SettingsParts.tsx. No Compose, so the JUnit suite runs them.
 */

/**
 * The stop nearest to a value. An exact match wins first (a value outside the stops, or one
 * between two, falls on the closest); a value past either end sits on that end.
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
 * Where the thumb rests for a value, as a stop number that may fall between two stops (7
 * between stops 5 and 15 sits a fifth of the way along). A value outside the stops sits on the
 * nearest stop.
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

/** A whole number in [min, max], or null: the typing sheet's rule (digits only, no sign). */
internal fun parseIntIn(raw: String, min: Int, max: Int): Int? {
    if (!Regex("^\\d+$").matches(raw)) return null
    val n = raw.toIntOrNull() ?: return null
    return if (n in min..max) n else null
}
