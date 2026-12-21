package com.maglev.engine.ui.screens.settings.downloads

/**
 * Every word Settings › Downloads shows: port of app/settings/downloads.tsx and the shared parts
 * it reads (components/settings/PartsSection.tsx, RetrySection.tsx, ClipboardSetting.tsx,
 * SliderSetting.tsx, constants/copy.ts quickShareCopy, constants/clipboardCopy.ts).
 *
 * The parity check compares each string with its React Native source, so neither side can drift.
 */
internal object DownloadsCopy {
    const val title = "Adding and finishing"

    // --- Adding downloads ----------------------------------------------------------------
    const val addingSection = "Adding downloads"

    /** quickShareCopy.setting.title. */
    const val shareTitle = "Start shared links right away"

    /** quickShareCopy.setting.subtitle. */
    const val shareSubtitle = "Magnets, torrent files and file links from other apps start at once, with all their files. With a default debrid service, magnets go there instead. Web pages still ask."

    /** clipboardCopy.settingTitle. */
    const val clipboardTitle = "Ask about copied links"

    /** clipboardCopy.settingSubtitle. */
    const val clipboardSubtitle = "Maglev reads the clipboard when you open it. Android 12+ shows a notice."

    // --- Link downloads ------------------------------------------------------------------
    const val linkSection = "Link downloads"
    const val partsLabel = "Parts per download"
    const val partsCaption = "More can be faster. Some servers allow only one."
    const val streamLabel = "Video stream parts at once"
    const val streamCaption = "For videos saved from sites. Faster on a fast connection. Uses more memory."

    // --- Retry (RetrySection's retryCopy) -------------------------------------------------
    const val retryTitle = "Retry failed downloads"
    const val retryKeepTitle = "Retry with no limit"
    const val retryKeepSubtitle = "Off: stops after 3 tries."
    const val retryCaption = "Only for downloads that failed on a bad connection or a busy server."
    const val custom = "Custom"
    const val retryTypeSubtitle = "Minutes to wait before trying again: 1 to 1440 (one day). 0 is Off."
    const val retryTypeError = "Pick 1 to 1440 minutes, or 0 for Off."
    const val retryUnit = "min"

    // --- When downloads finish -----------------------------------------------------------
    const val finishSection = "When downloads finish"
    const val closeTitle = "Close when done"
    const val closeSubtitle = "Exit Maglev after the last download finishes."
    const val resumeTitle = "Resume after restart"
    const val resumeSubtitle = "Continue downloads after the phone restarts or Maglev updates."
}
