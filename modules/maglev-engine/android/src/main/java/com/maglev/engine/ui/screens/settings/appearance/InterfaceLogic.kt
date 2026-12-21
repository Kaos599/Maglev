package com.maglev.engine.ui.screens.settings.appearance

import com.maglev.engine.ui.data.TabId

/**
 * The pure decisions of Settings › Interface, kept out of the composable so JUnit can check
 * them: how the saved mode resolves, the labels for the density row, and the spoken text of
 * each control (the same words the React Native screen passes to accessibilityLabel).
 */

/**
 * The mode the theme draws with. `system` follows the phone: Light when the phone is light,
 * OLED otherwise (ThemeContext.tsx).
 */
internal fun resolveMode(choice: String, systemLight: Boolean): String =
    when {
        choice == "system" -> if (systemLight) "light" else "oled"
        choice in MODE_VALUES -> choice
        else -> "oled"
    }

private val MODE_VALUES = setOf("oled", "dim", "light")

/** The Download page look row's second line and spoken label for a density. */
internal fun densityRow(density: String): DensityRowCopy =
    if (density == "VERBOSE") InterfaceCopy.densityVerbose else InterfaceCopy.densityCompact

/** The option of a density, or null for an unknown saved value. */
internal fun densityOption(density: String): DensityOption? = InterfaceCopy.densityOptions.firstOrNull { it.value == density }

/** A density card's spoken label; the selected one says so, as the RN card does. */
internal fun densityCardLabel(option: DensityOption, selected: Boolean): String =
    if (selected) option.spoken + ", selected" else option.spoken

/** The chip label for a saved line count; an unknown value reads as the default, 2. */
internal fun nameLinesLabel(lines: Int): String =
    InterfaceCopy.nameLinesOptions.firstOrNull { it.value == lines }?.label ?: "2"

/** The sample line under a font option's description: "Big Buck Bunny 1080p · 691 MB". */
internal fun fontSample(): String = InterfaceCopy.sampleName + " · " + InterfaceCopy.sampleSize

/** The font card's spoken label: "Clean. Smooth and easy to read." (the sample is not read). */
internal fun fontCardLabel(option: FontOption): String = option.title + ". " + option.description

/** The icon of a font card: the same pixel icons the RN screen chose. */
internal fun fontIcon(style: String): String =
    when (style) {
        "retro" -> "grid"
        "mono" -> "file"
        else -> "interface"
    }

/** The tab name, or its wire id if a new tab ever arrives without copy. */
internal fun tabName(id: TabId): String = InterfaceCopy.tabNames[id] ?: id.wire
