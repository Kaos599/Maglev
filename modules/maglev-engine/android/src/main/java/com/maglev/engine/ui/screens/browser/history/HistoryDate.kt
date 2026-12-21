package com.maglev.engine.ui.screens.browser.history

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * The device-language date and time of a history row, as the React Native screen got them
 * from `toLocaleDateString`/`toLocaleTimeString`. Android's own skeleton patterns pick the
 * field order for the locale, so "Mon 7 Dec" and "seg, 7 de dez" both come out right.
 *
 * Not part of the JVM suite: android.text.format.DateFormat is an Android API.
 */
internal object HistoryDate {
    /** "Mon 7 Dec", with the year only when the day is not this year (dateLabel). */
    fun date(
        day: Long,
        now: Long,
        zone: TimeZone = TimeZone.getDefault(),
        locale: Locale = Locale.getDefault(),
    ): String {
        val sameYear = yearOf(day, zone) == yearOf(now, zone)
        val pattern =
            skeleton(locale, if (sameYear) "EEEMMMd" else "yEEEMMMd")
                ?: if (sameYear) "EEE d MMM" else "d MMM yyyy"
        return format(day, pattern, zone, locale, fallback = if (sameYear) "EEE d MMM" else "d MMM yyyy")
    }

    /** "14:05" or "2:05 PM", by the device's 12/24-hour setting (toLocaleTimeString). */
    fun time(
        ms: Long,
        zone: TimeZone = TimeZone.getDefault(),
        locale: Locale = Locale.getDefault(),
    ): String = format(ms, skeleton(locale, "jm") ?: "HH:mm", zone, locale, fallback = "HH:mm")

    private fun yearOf(ms: Long, zone: TimeZone): Int =
        Calendar.getInstance(zone).run {
            timeInMillis = ms
            get(Calendar.YEAR)
        }

    private fun skeleton(locale: Locale, skeleton: String): String? =
        try {
            android.text.format.DateFormat.getBestDateTimePattern(locale, skeleton)
        } catch (_: Throwable) {
            null
        }

    private fun format(ms: Long, pattern: String, zone: TimeZone, locale: Locale, fallback: String): String =
        try {
            SimpleDateFormat(pattern, locale).apply { timeZone = zone }.format(Date(ms))
        } catch (_: Throwable) {
            // The RN fallbacks: a plain date string, and the first five characters of the time.
            SimpleDateFormat(fallback, Locale.US).apply { timeZone = zone }.format(Date(ms))
        }
}
