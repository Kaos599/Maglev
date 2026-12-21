package com.maglev.engine.ui.screens.settings.about

/**
 * Everything Settings › About says, copied from the React Native sources: constants/aboutCopy.ts,
 * app/settings/about.tsx, constants/copy.ts (errorScreenCopy and updateCopy), and the URLs held by
 * components/settings/StarTicket.tsx and constants/aboutCopy.ts.
 *
 * The screen reads only this object for English text. scripts/test-compose-about.js compares it
 * with the React Native sources, both ways, until the React Native screen is removed.
 */
internal object AboutCopy {
    const val pageTitle = "About"
    const val brandLabel = "Maglev"
    const val tagline = "Downloads almost any link: videos, files, magnets and torrents."

    // The addresses, from constants/aboutCopy.ts and StarTicket.tsx.
    const val repoUrl = "https://github.com/Kaos599/Maglev"
    const val redditUrl = "https://www.reddit.com/r/MaglevDownloader/"
    const val licenceUrl = "$repoUrl/blob/main/LICENSE"
    const val upiId = "dayal.28@superyes"

    // Section titles, in the order the page draws them.
    const val help = "Help"
    const val community = "Community"
    const val legal = "Legal"

    // Community and Legal rows.
    const val websiteTitle = "Website"
    const val websiteHint = "Opens the Maglev website in your browser"
    const val privacyTitle = "Privacy policy"
    const val privacyHint = "Opens the privacy policy in your browser"
    const val redditTitle = "Reddit community"
    const val redditSubtitle = "r/MaglevDownloader"
    const val redditHint = "Opens the Maglev community on Reddit"
    const val builtByTitle = "Built by Kaos"
    const val builtBySubtitle = "Source code on GitHub"
    const val builtByHint = "Opens the Maglev source code on GitHub"
    const val licenceTitle = "Open-source license"
    const val licenceValue = "GPL-3.0"
    const val licenceHint = "Opens the license page"

    // Help rows.
    const val releaseNotes = "Release notes"
    const val reportTitle = "Report a bug"
    const val reportSubtitle = "Opens GitHub"
    const val issuesUrl = "https://github.com/Kaos599/Maglev/issues/new"
    const val openFailed = "Couldn't open that link. Try again in a browser."

    // The crash log rows, from errorScreenCopy.
    const val crashCopy = "Copy crash report"
    const val crashCopySlow = "Copy slow start report"
    const val crashSubtitle = "Saved on this phone only. Nothing is sent."
    const val crashClear = "Clear crash log"
    const val crashClearSlow = "Clear slow start notes"

    // The debug log dialog.
    const val debugLogTitle = "Export debug log"
    const val debugLogSubtitle = "For bug reports"
    const val debugLogDialogTitle = "Share debug log?"
    const val debugLogDialogBody = "The log can include file names and website addresses. Send it only to someone you trust."
    const val debugLogShare = "Share"
    const val debugLogCancel = "Cancel"
    const val debugLogFailed = "Couldn't make the debug log."

    // The support row and sheet.
    const val supportTitle = "Support Maglev"
    const val supportSubtitle = "Help keep it free and ad-free"
    const val supportHint = "Opens the ways to support Maglev"
    const val supportSheetTitle = "Support Maglev"
    const val supportIntro =
        "Maglev is free and open source, with no ads and no paid version. Support pays for the time that goes into fixing bugs, testing on real phones and building what people ask for."
    const val sponsorsTitle = "GitHub Sponsors"
    const val sponsorsSubtitle = "Monthly or one-time"
    const val sponsorsHint = "Opens GitHub Sponsors"
    const val sponsorsUrl = "https://github.com/sponsors/Kaos599"
    const val kofiTitle = "Ko-fi"
    const val kofiSubtitle = "One-time tips"
    const val kofiHint = "Opens Ko-fi"
    const val kofiUrl = "https://ko-fi.com/kaos599"
    const val supportLinkCopied = "Couldn't open the link. Link copied."
    const val upiTitle = "UPI"
    const val upiSubtitle = "Scan the code or copy the ID"
    const val upiHint = "Shows the UPI code and ID"
    const val upiBack = "Back"
    const val upiBackHint = "Returns to the support options"
    const val upiCopied = "ID copied"
    const val upiCopy = "Copy ID"
    const val upiNote = "Scan this code or copy the ID into your payment app."

    fun supportLinkFailed(url: String) = "Couldn't open the link. $url"

    fun upiCopyFailed() = "UPI ID: $upiId"

    // The version line, from about.tsx and useHasUpdate.
    const val engineUnknown = "Unavailable"
    const val engineDash = "—"

    fun updateAvailable(version: String) = "Maglev $version is available"

    fun versionLine(appVersion: String, engine: String) = "Version $appVersion · $engine"

    fun versionA11y(appVersion: String) = "Version $appVersion. Opens Updates"

    // The crash report, from formatReport in utils/crashLog.ts.
    const val crashReportTitle = "Maglev crash report"
    const val crashReportSlowTitle = "Maglev slow start report"

    fun reportAppVersion(version: String) = "App version: $version"

    fun reportAndroid(android: String) = "Android: $android"

    fun reportDevice(device: String) = "Device: $device"

    fun reportCrashes(count: Int) = "Crashes: $count"

    fun reportSlowStarts(count: Int) = "Slow starts: $count"

    fun reportEntryHead(index: Int, slowStart: Boolean, time: String, fatal: Boolean) =
        "#$index ${if (slowStart) "Slow start " else ""}$time${if (fatal) " (fatal)" else ""}"

    fun reportVersion(version: String) = "Version: $version"

    fun reportScreen(route: String, source: String) = "Screen: ${route.ifEmpty { "unknown" }}  Caught by: $source"
}
