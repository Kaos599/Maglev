package com.maglev.engine.ui.screens.settings.about

/**
 * The decisions Settings › About makes, as plain Kotlin with no Android type: the version line,
 * whether the update row shows, which crash rows a saved log gets, and the text of the crash
 * report. The composable reads them; AboutLogicTest proves them.
 *
 * Each rule is a 1:1 port of its React Native source (app/settings/about.tsx,
 * components/settings/updates/useHasUpdate.ts, utils/crashLog.ts, utils/update/check.ts).
 */

/** The engine line under the version: `<engine> <version>`, or Unavailable. */
internal fun engineLabel(engine: String?, version: String?): String =
    if (engine.isNullOrBlank() || engine == "unavailable" || version.isNullOrBlank()) {
        AboutCopy.engineUnknown
    } else {
        "$engine $version"
    }

/** The version a waiting update names, or null when there is no update row to draw. */
internal fun updateVersion(hasUpdate: Boolean, version: String?): String? =
    version?.takeIf { hasUpdate && it.isNotBlank() }

/** How a crash log splits: a start-up note is a slow start, anything else is a crash. */
internal data class CrashCounts(val crashes: Int, val slowStarts: Int) {
    val total: Int get() = crashes + slowStarts
}

/** A start-up note is a slow start the splash check cleared, not a crash; a stuck splash is a crash. */
internal fun isCrash(source: String): Boolean = source != "startup"

internal fun crashCounts(sources: List<String>): CrashCounts {
    val crashes = sources.count { isCrash(it) }
    return CrashCounts(crashes = crashes, slowStarts = sources.size - crashes)
}

/** The copy row's title: the crash wording only when there is at least one crash. */
internal fun crashCopyTitle(counts: CrashCounts): String =
    if (counts.crashes > 0) AboutCopy.crashCopy else AboutCopy.crashCopySlow

/** The clear row's title, the same split as [crashCopyTitle]. */
internal fun crashClearTitle(counts: CrashCounts): String =
    if (counts.crashes > 0) AboutCopy.crashClear else AboutCopy.crashClearSlow

/**
 * The sections, in the page's order: Help, Community, Legal.
 */
internal fun aboutSections(): List<String> = listOf(AboutCopy.help, AboutCopy.community, AboutCopy.legal)

// ---------------------------------------------------------------------------------------------
// The crash report (formatReport in utils/crashLog.ts)
// ---------------------------------------------------------------------------------------------

/** One saved crash log entry, the fields the report reads. */
internal data class CrashEntry(
    val time: String = "",
    val appVersion: String = "",
    val route: String = "",
    val name: String = "",
    val message: String = "",
    val stack: String = "",
    val isFatal: Boolean = false,
    val source: String = "global",
)

/** What the report says about the phone. */
internal data class CrashEnv(val appVersion: String, val androidVersion: String, val deviceModel: String)

/**
 * Strips anything that could identify the user: keys, magnet links, URLs and storage paths.
 * 1:1 with `redact` in utils/crashLog.ts; the order of the four passes matters.
 */
internal fun redact(text: String): String {
    var out = Regex("""\bsk-[A-Za-z0-9_-]{8,}""").replace(text, "<key>")
    out = Regex("""magnet:\?\S*""", RegexOption.IGNORE_CASE).replace(out, "<link>")
    out = Regex("""\b[a-z][a-z0-9+.-]*://\S*""", RegexOption.IGNORE_CASE).replace(out) { match ->
        val link = match.value
        if (link.startsWith("content://", ignoreCase = true) || link.startsWith("file://", ignoreCase = true)) "<path>" else "<link>"
    }
    out = Regex("""/(?:storage|sdcard|data/(?:user|data)|mnt/(?:sdcard|media_rw))\b[^\s)'",;]*""").replace(out, "<path>")
    return out
}

/** The plain-text report a person can paste into an issue, redacted once more to be safe. */
internal fun formatCrashReport(entries: List<CrashEntry>, env: CrashEnv): String {
    val crashes = entries.count { isCrash(it.source) }
    val slow = entries.size - crashes
    val head = mutableListOf(
        if (crashes == 0 && slow > 0) AboutCopy.crashReportSlowTitle else AboutCopy.crashReportTitle,
        AboutCopy.reportAppVersion(env.appVersion),
        AboutCopy.reportAndroid(env.androidVersion),
        AboutCopy.reportDevice(env.deviceModel),
    )
    if (crashes > 0 || slow == 0) head += AboutCopy.reportCrashes(crashes)
    if (slow > 0) head += AboutCopy.reportSlowStarts(slow)
    val body = entries.mapIndexed { index, entry ->
        val crash = isCrash(entry.source)
        listOf(
            "",
            AboutCopy.reportEntryHead(index + 1, slowStart = !crash, time = entry.time, fatal = entry.isFatal),
            if (crash) {
                AboutCopy.reportVersion(entry.appVersion) + "  " + AboutCopy.reportScreen(entry.route, entry.source)
            } else {
                AboutCopy.reportVersion(entry.appVersion)
            },
            "${entry.name}: ${entry.message}",
            entry.stack,
        ).joinToString("\n")
    }
    return redact((head + body).joinToString("\n"))
}

// ---------------------------------------------------------------------------------------------
// The bug report (deviceLabel and buildIssueUrl in utils/update/check.ts)
// ---------------------------------------------------------------------------------------------

/** Maker and model, without repeating the maker when the model already starts with it. */
internal fun deviceLabel(manufacturer: String?, model: String?): String {
    val make = manufacturer?.trim().orEmpty()
    val name = model?.trim().orEmpty()
    if (make.isNotEmpty() && name.startsWith(make, ignoreCase = true)) return name
    return listOf(make, name).filter { it.isNotEmpty() }.joinToString(" ")
}

private const val HEX = "0123456789ABCDEF"

/** JavaScript's encodeURIComponent: the unreserved set stays, every other UTF-8 byte is %XX. */
internal fun encodeUriComponent(value: String): String {
    val unreserved = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
    val out = StringBuilder()
    for (byte in value.toByteArray(Charsets.UTF_8)) {
        val code = byte.toInt() and 0xFF
        val char = code.toChar()
        if (char in unreserved) {
            out.append(char)
        } else {
            out.append('%').append(HEX[code shr 4]).append(HEX[code and 0x0F])
        }
    }
    return out.toString()
}

/** The bug form with version and phone filled in, as buildIssueUrl builds it. */
internal fun issueUrl(version: String, android: String, device: String): String {
    val query = listOf(
        "template" to "bug.yml",
        "version" to version,
        "android" to android,
        "device" to device,
    ).joinToString("&") { (key, value) -> "$key=${encodeUriComponent(value)}" }
    return "${AboutCopy.issuesUrl}?$query"
}
