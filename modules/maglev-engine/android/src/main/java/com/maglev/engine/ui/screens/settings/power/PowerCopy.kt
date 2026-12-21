package com.maglev.engine.ui.screens.settings.power

/**
 * Every string Settings › Power shows, ported 1:1 from app/settings/power.tsx and the shared
 * parts it reads (SliderSetting.tsx, SettingsParts.tsx). The parity check compares each one
 * with the React Native source.
 */
internal object PowerCopy {
    const val title = "Power"
    const val chargingOnly = "Charging only"
    const val chargingOnlyCaption = "Download only while plugged in."
    const val pauseBelow = "Pause below"
    const val pauseBelowCaption = "Downloads pause when the battery drops under this level."
    const val off = "Off"
    const val percentSymbol = "%"

    /** The typing sheet: the same title, its explanation, its unit and its error. */
    const val typingSubtitle = "Enter a battery level from 0 to 100. 0 turns it off."
    const val typingUnit = "%"
    const val typingError = "Enter a whole number from 0 to 100."
    const val typingHint = "Opens a field to type a value"

    /** InputSheet's buttons. */
    const val save = "Save"
    const val cancel = "Cancel"
}
