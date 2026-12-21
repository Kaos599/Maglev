package com.maglev.engine.ui.screens.settings.appearance

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.NameLinesStore
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.TabPrefsStore
import com.maglev.engine.ui.data.UiAppearance
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.theme.MaglevAccent
import com.maglev.engine.ui.theme.MaglevFontStyle
import com.maglev.engine.ui.theme.MaglevMode
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import com.maglev.engine.ui.theme.accentSwatch
import com.maglev.engine.ui.theme.maglevType

/**
 * Settings › Appearance (app/settings/interface.tsx): the theme mode, the accent, the font
 * style, the Transfers display rows, the Tabs card and the App icon card.
 *
 * Every change goes through [SettingsStore] (the one saved payload); the two auxiliary
 * preferences (name lines, tab prefs) go through their own stores over the same kv file the
 * React Native hooks use. The screen re-provides [MaglevTheme] from the collected appearance,
 * so a pick applies live, as it did on the RN side.
 */
@Composable
internal fun InterfaceScreen(
    navigation: ComposeNavigation,
    settings: SettingsStore,
    nameLines: NameLinesStore,
    tabPrefs: TabPrefsStore,
) {
    val appearance by settings.appearance.collectAsState()
    val transferLines by nameLines.transfer.collectAsState()
    val fileLines by nameLines.file.collectAsState()
    val systemLight = !isSystemInDarkTheme()
    MaglevTheme(
        // System is resolved here, from the phone's current scheme, so it follows a change live.
        mode = themeMode(resolveMode(appearance.modeChoice, systemLight)),
        accent = themeAccent(appearance.accent),
        fontStyle = themeFontStyle(appearance.fontStyle),
        pureBlack = appearance.pureBlack,
        hapticsEnabled = appearance.vibration,
    ) {
        var densityOpen by rememberSaveable { mutableStateOf(false) }
        SettingsPage(title = InterfaceCopy.title, onBack = { navigation.back() }) {
            SettingsCard {
                ModeBlock(appearance, onMode = { choice ->
                    settings.updateAppearance {
                        it.copy(modeChoice = choice, mode = resolveMode(choice, systemLight), pureBlack = false)
                    }
                })
                AccentBlock(appearance.accent, onAccent = { accent -> settings.updateAppearance { it.copy(accent = accent) } })
                FontBlock(appearance.fontStyle, onFont = { style -> settings.updateAppearance { it.copy(fontStyle = style) } })
                TransfersHeading()
                ListRow(
                    title = InterfaceCopy.downloadPageLook,
                    subtitle = densityRow(appearance.telemetryDensity).line,
                    accessory = {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DensityThumb(appearance.telemetryDensity)
                            PixelIcon("chevron-right", size = 16.dp, color = MaglevTheme.colors.textFaint)
                        }
                    },
                    onPress = { densityOpen = true },
                    accessibilityLabel = densityRow(appearance.telemetryDensity).spoken,
                    accessibilityHint = InterfaceCopy.downloadPageHint,
                    testID = "download-page-row",
                )
                NameLinesRow(
                    label = InterfaceCopy.transferNameLines,
                    caption = InterfaceCopy.transferNameCaption,
                    value = transferLines,
                    onChange = nameLines::setTransfer,
                )
                NameLinesRow(
                    label = InterfaceCopy.fileNameLines,
                    caption = InterfaceCopy.fileNameCaption,
                    value = fileLines,
                    onChange = nameLines::setFile,
                )
                ToggleRow(
                    title = InterfaceCopy.speedTotals,
                    subtitle = InterfaceCopy.speedTotalsCaption,
                    value = appearance.showSpeedTotals,
                    onChange = { on -> settings.updateAppearance { it.copy(showSpeedTotals = on) } },
                )
                ToggleRow(
                    title = InterfaceCopy.swipeActions,
                    subtitle = InterfaceCopy.swipeActionsCaption,
                    value = appearance.swipeActions,
                    onChange = { on -> settings.updateAppearance { it.copy(swipeActions = on) } },
                )
                VibrationRow(
                    value = appearance.vibration,
                    onChange = { on -> settings.updateAppearance { it.copy(vibration = on) } },
                )
                ToggleRow(
                    title = InterfaceCopy.fileIcons,
                    value = appearance.showFileIcons,
                    onChange = { on -> settings.updateAppearance { it.copy(showFileIcons = on) } },
                )
            }
            DensitySheet(
                visible = densityOpen,
                onClose = { densityOpen = false },
                value = appearance.telemetryDensity,
                onChange = { density -> settings.updateAppearance { it.copy(telemetryDensity = density) } },
            )
            SettingsCard {
                Box(Modifier.padding(MaglevSpacing.lg)) { GroupLabel(InterfaceCopy.tabsLabel) }
                TabsSection(tabPrefs)
            }
            SettingsCard {
                AppIconSection()
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The appearance card
// ---------------------------------------------------------------------------------------------

@Composable
private fun ModeBlock(appearance: UiAppearance, onMode: (String) -> Unit) {
    Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        GroupLabel(InterfaceCopy.modeLabel)
        SegmentedControl(
            options = InterfaceCopy.modeOptions.map { SegmentOption(value = it.value, label = it.label) },
            value = appearance.modeChoice,
            onChange = onMode,
            accessibilityLabel = InterfaceCopy.modeLabel,
        )
        Caption(InterfaceCopy.modeCaption)
    }
}

/** Two rows of four: each item is a quarter of the row, so 8 swatches fit a 360 dp screen. */
@Composable
private fun AccentBlock(accent: String, onAccent: (String) -> Unit) {
    Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        GroupLabel(InterfaceCopy.accentLabel)
        Column(
            Modifier.selectableGroup().semantics { contentDescription = InterfaceCopy.accentLabel },
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            InterfaceCopy.accentOptions.chunked(4).forEach { row ->
                Row(Modifier.fillMaxWidth()) {
                    row.forEach { option ->
                        AccentSwatch(
                            option = option,
                            selected = accent == option.name,
                            onPress = { onAccent(option.name) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AccentSwatch(option: AccentOption, selected: Boolean, onPress: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    PressableScale(
        onPress = { if (!selected) onPress() },
        selected = selected,
        role = Role.RadioButton,
        modifier = modifier.semantics { contentDescription = option.label },
    ) {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            // 44 dp outer target; the ring sits inside it so the swatch itself is 34 dp.
            Box(
                Modifier
                    .size(MaglevTouch.min)
                    .border(
                        2.dp,
                        if (selected) colors.text else Color.Transparent,
                        RoundedCornerShape(MaglevRadius.md + 2.dp),
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(MaglevRadius.md - 2.dp))
                        .background(accentSwatch(accentOf(option.name), colors.dark)),
                    contentAlignment = Alignment.Center,
                ) {
                    if (selected) PixelIcon("check", size = 16.dp, color = colors.onAccent)
                }
            }
            KitText(
                option.label,
                type.body,
                if (selected) colors.text else colors.textMuted,
                Modifier.a11yHidden(),
                MaglevTypeSize.sm,
            )
        }
    }
}

@Composable
private fun FontBlock(fontStyle: String, onFont: (String) -> Unit) {
    Column(
        Modifier
            .padding(MaglevSpacing.lg)
            .selectableGroup()
            .semantics { contentDescription = InterfaceCopy.fontLabel },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        GroupLabel(InterfaceCopy.fontLabel)
        InterfaceCopy.fontOptions.forEach { option ->
            FontCard(option = option, selected = fontStyle == option.value, onPress = { onFont(option.value) })
        }
    }
}

@Composable
private fun FontCard(option: FontOption, selected: Boolean, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = { if (!selected) onPress() },
        haptic = MaglevHaptic.Select,
        selected = selected,
        role = Role.RadioButton,
        shape = shape,
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = fontCardLabel(option) },
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(if (selected) colors.selBg else colors.bg)
                .border(1.dp, if (selected) colors.selBorder else colors.border, shape)
                .padding(MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(32.dp)
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(fontIcon(option.value), size = 20.dp, color = colors.textMuted)
            }
            Column(Modifier.weight(1f).a11yHidden()) {
                KitText(option.title, type.monoBold, colors.text, fontSize = MaglevTypeSize.md)
                KitText(
                    option.description,
                    type.body,
                    colors.textMuted,
                    Modifier.padding(top = MaglevSpacing.xs),
                    MaglevTypeSize.sm,
                )
                KitText(
                    fontSample(),
                    maglevType(fontStyleOf(option.value)).mono,
                    colors.text,
                    Modifier.padding(top = MaglevSpacing.xs),
                    MaglevTypeSize.sm,
                )
            }
            RadioDot(selected)
        }
    }
}

/** The 18 dp square pixel radio: a 2 dp outline and an 8 dp accent dot when chosen. */
@Composable
private fun RadioDot(selected: Boolean) {
    val colors = MaglevTheme.colors
    Box(
        Modifier
            .size(18.dp)
            .border(2.dp, if (selected) colors.accent else colors.borderStrong),
        contentAlignment = Alignment.Center,
    ) {
        if (selected) Box(Modifier.size(8.dp).background(colors.accent))
    }
}

@Composable
private fun TransfersHeading() {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    KitText(
        InterfaceCopy.transfersHeading,
        type.bodyStrong,
        colors.textMuted,
        Modifier
            .padding(horizontal = MaglevSpacing.lg)
            .padding(top = MaglevSpacing.lg, bottom = MaglevSpacing.xs)
            .semantics { heading() },
        MaglevTypeSize.base,
    )
}

/** A labelled row of chips for picking one line count. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NameLinesRow(label: String, caption: String, value: Int, onChange: (Int) -> Unit) {
    Column(
        Modifier
            .padding(MaglevSpacing.lg)
            .selectableGroup()
            .semantics { contentDescription = label },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        GroupLabel(label)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            InterfaceCopy.nameLinesOptions.forEach { option ->
                // A one-character label would leave a chip narrower than the 44 dp target.
                Box(Modifier.widthIn(min = MaglevTouch.min)) {
                    Chip(
                        label = option.label,
                        selected = option.value == value,
                        onPress = { if (option.value != value) onChange(option.value) },
                        role = ChipRole.Radio,
                    )
                }
            }
        }
        Caption(caption)
    }
}

@Composable
private fun ToggleRow(title: String, value: Boolean, onChange: (Boolean) -> Unit, subtitle: String? = null) {
    ListRow(
        title = title,
        subtitle = subtitle,
        accessory = {
            Toggle(value = value, onValueChange = onChange, accessibilityLabel = title)
        },
    )
}

/**
 * Vibration. The switch is silent itself so the flag is set first: turning it off never
 * buzzes, turning it on confirms.
 */
@Composable
private fun VibrationRow(value: Boolean, onChange: (Boolean) -> Unit) {
    val haptics = LocalHapticFeedback.current
    ListRow(
        title = InterfaceCopy.vibration,
        accessory = {
            Toggle(
                value = value,
                silent = true,
                onValueChange = { on ->
                    onChange(on)
                    if (on) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                },
                accessibilityLabel = InterfaceCopy.vibration,
            )
        },
    )
}

// ---------------------------------------------------------------------------------------------
// Small shared pieces
// ---------------------------------------------------------------------------------------------

@Composable
internal fun Caption(text: String, modifier: Modifier = Modifier) {
    KitText(text, MaglevTheme.type.body, MaglevTheme.colors.textMuted, modifier, MaglevTypeSize.sm)
}

@Composable
internal fun GroupLabel(text: String) {
    KitText(text, MaglevTheme.type.bodyStrong, MaglevTheme.colors.text, fontSize = MaglevTypeSize.base)
}

/** The saved accent name as the theme's enum; an unknown name is Lime, as in the theme. */
internal fun accentOf(name: String): MaglevAccent =
    MaglevAccent.entries.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: MaglevAccent.LIME

/** The saved font style as the theme's enum; an unknown style is Clean. */
internal fun fontStyleOf(style: String): MaglevFontStyle =
    when (style) {
        "retro" -> MaglevFontStyle.RETRO
        "mono" -> MaglevFontStyle.MONO
        else -> MaglevFontStyle.CLEAN
    }

internal fun themeMode(mode: String): MaglevMode =
    when (mode) {
        "dim" -> MaglevMode.DIM
        "light" -> MaglevMode.LIGHT
        else -> MaglevMode.OLED
    }

internal fun themeAccent(accent: String): MaglevAccent = accentOf(accent)

internal fun themeFontStyle(style: String): MaglevFontStyle = fontStyleOf(style)
