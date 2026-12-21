package com.maglev.engine.ui.screens.settings.updates

/**
 * Every string Settings › Updates shows, ported 1:1 from app/settings/updates.tsx and the
 * shared copies it reads: constants/copy.ts (updateCopy, listsCopy, highlightCopy).
 * scripts/test-compose-updates.js checks each one against the TypeScript source, both ways.
 */

/** One "When an update is found" choice (updateCopy.modes). */
internal data class UpdateModeOption(
    val value: String,
    val title: String,
    val description: String,
    /** The Pixelarticons name the React Native screen picked (MODE_ICONS). */
    val icon: String,
)

internal object UpdatesCopy {
    const val title = "Updates"

    // Section headers and the one caption.
    const val sectionApp = "App"
    const val appVersionRow = "App version"
    const val whenFound = "When an update is found"
    const val sectionLists = "Lists"
    const val listsCaption = "Ad block list, search sources and trackers."

    // The update card's version badge.
    const val versionBadge = "Update available"

    // The check row (updateCopy.check).
    const val checkTitle = "Check for updates"
    const val checkChecking = "Checking…"
    const val checkUpToDate = "You're up to date"
    const val checkFailed = "Couldn't check. Try again."
    const val checkUnverified = "Couldn't verify the update information"
    const val checkNoKey = "This build can't check for updates"
    fun checkBusy(time: String?): String =
        if (time != null) "GitHub is busy right now. Try again after $time." else "GitHub is busy right now. Try again later."

    /** The newest release needs a newer Android: which version this phone stays on. */
    fun newerAndroid(version: String, needs: String, stays: String, here: String): String =
        "Maglev $version needs Android $needs. This phone stays on $stays, the last version for Android $here."

    // Checking without the signature (updateCopy.unsigned).
    const val unsignedTitle = "Check for updates another way"
    const val unsignedSubtitle = "Use this only if the usual check fails. Maglev will ask first."
    const val unsignedDialogTitle = "Check without the signature?"
    const val unsignedDialogBody =
        "Maglev normally offers only releases whose update information is signed. This check reads GitHub's release list instead. Maglev and Android still check that the file is ours and newer before it installs. It won't install on its own, and nothing it finds is remembered."
    const val unsignedConfirm = "Check GitHub"
    const val unsignedCancel = "Cancel"

    // The one update row.
    fun available(version: String): String = "Maglev $version is available"

    fun managedBy(by: String): String =
        when (by) {
            "accrescent" -> "Updates come from Accrescent."
            "store" -> "Updates come from the app store you installed Maglev from."
            "fdroid" -> "Updates come from F-Droid."
            "obtainium" -> "Updates come from Obtainium."
            else -> "Updates come from Google Play."
        }

    // The Updates block (updateCopy.updatesRow).
    const val updatesTitle = "Updates"
    const val autoCheck = "Check automatically"
    const val autoCheckHint = "Once a day, Maglev asks GitHub for the latest version."

    val modes: List<UpdateModeOption> =
        listOf(
            UpdateModeOption("ask", "Tell me", "Get a notification when a new version is out.", "bell"),
            UpdateModeOption("download", "Download on Wi-Fi, then ask", "The file downloads on Wi-Fi. You choose when to install.", "download"),
            UpdateModeOption("auto", "Install automatically", "Downloads on Wi-Fi, then installs when nothing is transferring.", "retry"),
        )

    // The update card (updateCopy.card).
    fun cardTitle(version: String): String = "Maglev $version"
    const val whatsNew = "What's new"
    const val noNotes = "No release notes."
    const val download = "Download"
    fun downloadSize(size: String): String = "Download · $size"
    const val cardUnsigned =
        "Found without the update signature. Maglev still checks the file before it installs, and you'll confirm the install."
    const val later = "Later"
    const val openNetwork = "Open network settings"
    const val skip = "Skip this version"
    const val checkAgain = "Check again"
    const val stillNewest = "This is still the newest version."
    const val checkAgainFailed = "Couldn't check. Try again later."
    const val install = "Install"
    const val retry = "Try again"
    const val allowInstalls = "Allow installs"
    const val downloading = "Downloading"
    const val waitingForWifi = "Waiting for Wi-Fi"
    const val waitingForWifiRule = "Waiting for Wi-Fi. Wi-Fi only is on in Settings → Network."
    const val installing = "Installing"
    const val confirm = "Confirm on the screen Android shows."

    // Two-sentence lines that name the setting holding the download (updateCopy.blockedBy).
    const val blockedWifi = "Wi-Fi only is on, so this waits for Wi-Fi. Connect to Wi-Fi, or change it in Settings → Network."
    const val blockedVpn = "VPN only is on, so this waits for a VPN. Turn on your VPN, or change it in Settings → Network."

    /**
     * Why a file failed its checks, one short line under the notice (updateCopy.refusals).
     * The keys are the engine's reason strings; an unknown reason shows nothing.
     */
    val refusals: Map<String, String> =
        linkedMapOf(
            "missing file" to "The download was damaged.",
            "size mismatch" to "The download was damaged.",
            "sha256 mismatch" to "The download was damaged.",
            "unreadable package" to "The download was damaged.",
            "installed app unreadable" to "Maglev couldn't read the installed app.",
            "installed signer unreadable" to "Maglev couldn't read the installed app.",
            "not a release copy" to "This copy of Maglev can't update itself. Install the release from GitHub.",
            "wrong package" to "It isn't a Maglev update.",
            "different signer" to "It wasn't signed by Maglev.",
            "signer unreadable" to "It wasn't signed by Maglev.",
            "versionCode not the manifest's" to "It doesn't match the release that was announced.",
            "versionCode not the tag's" to "It doesn't match the release that was announced.",
            "pulled" to "This release was withdrawn.",
            "not newer" to "It isn't newer than this version.",
            "needs a newer Android" to "It needs a newer version of Android.",
            "no code for this phone's ABI" to "It isn't built for this phone.",
            "too large" to "It's too large.",
            "unexpected address" to "It came from an unexpected address.",
        )

    // Notice lines (updateCopy.notices).
    const val noticeInvalid = "This update didn't pass Maglev's checks, so it wasn't installed."
    const val noticeNeedsPermission = "To install updates, allow Maglev to install apps."
    const val noticeRestartWarning = "Maglev closes to install. Tap the notice to open it again."
    const val noticeDownloadFailed = "Couldn't download the update. Try again."
    const val noticeBlocked = "Can't download right now. Check your connection, then try again."
    const val noticeStorageFull = "There isn't enough space for the update."
    const val noticeInstallFailed = "Android didn't install the update. Try again."
    const val noticeCantInstallHere = "This update can't install on this phone."
    const val noticeNotOffered = "This update is no longer offered. Checking again."
    const val noticeAndroidBlocked = "Android blocked the update. Tap to try again."
    const val noticeCheckFirst = "Couldn't check the update again. Try again later."
    fun noticeCheckFirstAt(time: String): String = "Couldn't check the update again. Try again after $time."
    const val noticeInstallDidntFinish = "The install didn't finish. Tap Install to try again."

    const val firstUpdateHint = "Android asks you to confirm the first update. After that, updates can install on their own."

    /** Where a copy that can't update itself gets the release build (RELEASES_PAGE_URL in utils/update/index.ts). */
    const val releasesPageUrl = "https://github.com/Kaos599/Maglev/releases/latest"

    // A copy signed with another key than the releases (updateCopy.foreign).
    const val foreignBody =
        "This copy of Maglev was built by someone else, so it can't update itself. Install the version from GitHub once, and updates work from then on."
    const val foreignButton = "Open GitHub"
    const val foreignDevBuild = "This is a debug build, so it doesn't update itself."

    // Lists (listsCopy).
    const val listsAutoUpdate = "Update lists automatically"
    const val checkNow = "Check now"
    const val listsChecking = "Checking"
    const val adListTitle = "Filter lists"
    fun adListUpdated(at: String): String = "Updated $at"
    const val sourcesTitle = "Search sources and trackers"
    fun sourcesUpdated(at: String): String = "Updated $at"
    fun sourcesChecked(at: String): String = "Checked $at"
    const val sourcesBuiltIn = "Built in"
    const val valueUpToDate = "Up to date"
    const val valueUpdated = "Updated"
    fun valueUpdatedSources(n: Int): String = "Updated. $n sources changed"
    const val valueFailed = "Couldn't check. Try again."
    const val listsAutoUpdateSubtitle = "Filter lists, search sources and trackers, once a day."
    const val listsHintRejected = "The list didn't pass Maglev's checks, so it wasn't used."
    const val listsHintBlocked = "Your network settings block this download right now."
    const val listsHintNoBrowser = "The browser can't open on this phone, so the ad lists aren't used."

    // The new-feature highlight (highlightCopy).
    const val highlightTitle = "Show new features after updates"
    const val highlightSubtitle = "A short card after a big update."
}
