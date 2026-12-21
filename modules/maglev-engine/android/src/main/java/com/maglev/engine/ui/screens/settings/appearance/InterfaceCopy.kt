package com.maglev.engine.ui.screens.settings.appearance

import com.maglev.engine.ui.data.TabId

/**
 * Every string Settings › Interface shows, ported 1:1 from app/settings/interface.tsx and the
 * shared copies it reads (constants/copy.ts: fontStyleCopy, tabsCopy, appIconCopy; and
 * components/settings/DensitySheet.tsx). scripts/test-compose-interface.js checks each one
 * against the TypeScript source.
 */

internal data class ModeOption(val value: String, val label: String)

internal data class AccentOption(val name: String, val label: String)

internal data class FontOption(val value: String, val title: String, val description: String)

internal data class DensityOption(
    val value: String,
    val name: String,
    val text: String,
    /** What a screen reader says, before ", selected". */
    val spoken: String,
    val icon: String,
)

internal data class DensityRowCopy(
    /** The row's second line. */
    val line: String,
    /** The row's spoken label. */
    val spoken: String,
)

internal data class NameLinesOption(val value: Int, val label: String)

internal object InterfaceCopy {
    const val title = "Appearance"
    const val back = "Go back"

    const val modeLabel = "Mode"
    const val modeCaption = "System follows your phone."
    const val accentLabel = "Accent"
    const val fontLabel = "Font"

    const val sampleName = "Big Buck Bunny 1080p"
    const val sampleSize = "691 MB"

    const val transfersHeading = "Transfers"
    const val downloadPageLook = "Download page look"
    const val downloadPageHint = "Opens the choice with previews"
    const val transferNameLines = "Transfer name lines"
    const val transferNameCaption = "For long names in Transfers."
    const val fileNameLines = "File name lines"
    const val fileNameCaption = "For long names in a torrent's file list."
    const val speedTotals = "Speed totals"
    const val speedTotalsCaption = "Total speed and Pause all, above Transfers."
    const val swipeActions = "Swipe to pause or remove"
    const val swipeActionsCaption = "In Transfers. Files are kept."
    const val vibration = "Vibration"
    const val fileIcons = "Show file type icons in Transfers"

    // The density sheet (components/settings/DensitySheet.tsx).
    const val densitySubtitle = "How much a download's page shows."
    const val previewLabel = "Preview"
    const val densityNote = "Detailed torrents also show upload and ratio."

    // Tabs (constants/copy.ts tabsCopy).
    const val tabsLabel = "Tabs"
    const val tabsHint = "Choose which tabs show and their order."
    const val tabsReorderHint = "Hold a tab and drag to reorder."
    const val tabsAlwaysShown = "Always shown"
    const val tabsAssistantNote = "Turn the Assistant on in Settings to add its tab here."
    const val reorderTitle = "Reorder tabs"

    // App icon (constants/copy.ts appIconCopy).
    const val appIconLabel = "App icon"
    const val appIconHint = "Changes when you leave Maglev."

    val modeOptions: List<ModeOption> =
        listOf(
            ModeOption("oled", "OLED"),
            ModeOption("dim", "Dim"),
            ModeOption("light", "Light"),
            ModeOption("system", "System"),
        )

    val accentOptions: List<AccentOption> =
        listOf(
            AccentOption("lime", "Lime"),
            AccentOption("cyan", "Cyan"),
            AccentOption("pink", "Pink"),
            AccentOption("orange", "Orange"),
            AccentOption("violet", "Violet"),
            AccentOption("blue", "Blue"),
            AccentOption("amber", "Amber"),
            AccentOption("mint", "Mint"),
        )

    val fontOptions: List<FontOption> =
        listOf(
            FontOption("clean", "Clean", "Smooth and easy to read."),
            FontOption("retro", "Retro", "Pixel titles, like an old terminal."),
            FontOption("mono", "Mono", "Fixed-width titles, names and numbers."),
        )

    val densityOptions: List<DensityOption> =
        listOf(
            DensityOption("COMPACT", "Compact", "Speed and time left", "Compact, speed and time left", "card-text"),
            DensityOption("VERBOSE", "Detailed", "Adds amounts, connections and timing", "Detailed, adds amounts, connections and timing", "grid-3x2"),
        )

    val densityCompact = DensityRowCopy("Compact: speed and time left", "Download page look, Compact, speed and time left")
    val densityVerbose = DensityRowCopy("Detailed: adds amounts, connections and timing", "Download page look, Detailed, adds amounts, connections and timing")

    val nameLinesOptions: List<NameLinesOption> =
        listOf(
            NameLinesOption(1, "1"),
            NameLinesOption(2, "2"),
            NameLinesOption(3, "3"),
            NameLinesOption(0, "Full name"),
        )

    val previewKinds: List<ModeOption> = listOf(ModeOption("link", "Link"), ModeOption("torrent", "Torrent"))

    /** The tab names, in the same words as tabsCopy.names. */
    val tabNames: Map<TabId, String> =
        mapOf(
            TabId.INDEX to "Transfers",
            TabId.SEARCH to "Search",
            TabId.FEEDS to "Feeds",
            TabId.ASSISTANT to "Assistant",
            TabId.BROWSE to "Browser",
            TabId.SETTINGS to "Settings",
        )

    /** The launcher icons, in picker order, with the names constants/appIcons.ts gives them. */
    val appIconNames: Map<String, String> =
        linkedMapOf(
            "teal" to "Teal",
            "all-dark" to "All Dark",
            "lime" to "Lime",
            "cyan" to "Cyan",
            "mono" to "Mono",
            "mono-black" to "Mono Black",
            "mono-white" to "Mono White",
            "mono-gray" to "Mono Gray",
            "m-keycap-teal" to "M Keycap Teal",
            "m-keycap-lime" to "M Keycap Lime",
            "m-keycap-light" to "M Keycap Light",
            "m-keycap-mono" to "M Keycap Mono",
            "m-keycap-cyan" to "M Keycap Cyan",
            "m-bare-lime" to "M Lime",
            "m-bare-teal" to "M Teal",
            "m-bare-mono" to "M Mono",
            "nose" to "Nose",
            "dash" to "Dash",
            "crt" to "CRT",
            "amber" to "Amber",
        )

    fun appIconName(id: String): String = appIconNames[id] ?: id

    /** "Teal app icon, selected". */
    fun appIconA11y(name: String, selected: Boolean): String = "$name app icon" + if (selected) ", selected" else ""

    fun tabPosition(n: Int, total: Int): String = "Position $n of $total"

    fun moveUp(name: String): String = "Move $name up"

    fun moveDown(name: String): String = "Move $name down"

    /** The grip's spoken label: "Reorder Transfers, position 1 of 6". */
    fun reorderGrip(name: String, index: Int, count: Int): String = "Reorder $name, position ${index + 1} of $count"

    /** Announced after a move: "Transfers moved to position 1 of 6". */
    fun movedAnnouncement(name: String, to: Int, count: Int): String = "$name moved to position ${to + 1} of $count"

    fun showTab(name: String): String = "Show $name tab"
}
