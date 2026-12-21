package com.maglev.engine.ui.screens.onboarding

/**
 * Every string the onboarding flow shows, ported 1:1 from app/onboarding.tsx, the step copy in
 * constants/copy.ts (`onboarding`) and the storage notice in `notices.inline`.
 * scripts/test-compose-onboarding.js checks each one against the TypeScript source.
 */
internal object OnboardingCopy {
    // constants/copy.ts `onboarding`.
    const val welcomeTitle = "Download almost any link"
    const val welcomeBody = "Share it to Maglev, or paste it here. Torrents work too."
    const val welcomeDetail = "Search many sources at once, find videos in the browser, and follow feeds for new releases."
    const val notificationsTitle = "Know when it is done"
    const val notificationsBody = "Maglev tells you when a download finishes, and shows progress while it runs in the background."
    const val folderTitle = "Download folder"
    const val folderBody = "Finished files are saved here. You can change it later in Settings."
    const val backgroundTitle = "Keep running"
    const val backgroundBody = "Android may stop downloads to save battery. Allow Maglev to keep running?"
    const val mobileDataTitle = "Download on mobile data?"
    const val mobileDataBody = "Large downloads can use a lot of your data plan."

    // Button labels, in the order their steps show them (app/onboarding.tsx).
    const val getStarted = "Get started"
    const val skipSetup = "Skip setup"
    const val allow = "Allow"
    const val notNow = "Not now"
    const val useThisFolder = "Use this folder"
    const val chooseAnother = "Choose another…"
    const val skip = "Skip"
    const val continueLabel = "Continue"

    // The folder step.
    const val defaultFolder = "Download/Maglev"
    const val appStorage = "App storage"
    fun currentFolder(label: String): String = "Current folder $label"
    const val stagingCaption = "Files are copied there when they finish."

    // notices.inline.storageRefused, shown as a warning banner under the folder row.
    const val storageRefused = "Storage access was refused. Files are saved in app storage instead."

    // The mobile data step's two rows.
    const val wifiOnly = "Wi-Fi only"
    const val wifiOnlySubtitle = "Downloads wait until you are on Wi-Fi"
    const val mobileData = "Wi-Fi and mobile data"
    const val mobileDataSubtitle = "Downloads also run on mobile data"

    // The brand mark is an image to a screen reader, not a control (MaglevMark.tsx).
    const val brandLabel = "Maglev"

    // ProgressSquares.tsx: `Step ${index + 1} of ${total}`.
    fun progress(step: Int, total: Int): String = "Step $step of $total"
}
