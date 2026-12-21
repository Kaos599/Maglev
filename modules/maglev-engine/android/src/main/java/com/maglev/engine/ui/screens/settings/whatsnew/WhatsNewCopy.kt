package com.maglev.engine.ui.screens.settings.whatsnew

/**
 * Settings › What's New copy, from aboutExtrasCopy in constants/aboutCopy.ts. Keep the two in
 * step until the React Native screen is removed; scripts/test-whats-new-layout.js compares them.
 */
internal object WhatsNewCopy {
    const val noneTitle = "No release notes"
    const val none = "There are no notes for this version."

    /** The page title. A missing version shows a dash, as the React Native screen does. */
    fun releaseNotesFor(version: String): String = "Release notes for ${displayVersion(version)}"

    /** The installed version, or a dash when the package manager did not report one. */
    fun displayVersion(version: String): String = version.ifEmpty { "—" }
}
