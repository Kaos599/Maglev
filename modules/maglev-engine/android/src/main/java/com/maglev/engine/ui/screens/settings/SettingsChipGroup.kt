package com.maglev.engine.ui.screens.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * A labelled group of chips for picking one value: port of `ChipGroup` in
 * components/settings/SettingsParts.tsx. It is a radio group with its label as the group's
 * name, every chip is at least 44 dp wide (a one-character label would be narrower), and an
 * optional caption explains the choice under it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun <T> SettingsChipGroup(
    label: String,
    options: List<SettingsOption<T>>,
    value: T,
    onChange: (T) -> Unit,
    modifier: Modifier = Modifier,
    caption: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        modifier
            .padding(MaglevSpacing.lg)
            .selectableGroup()
            .semantics { contentDescription = label },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        KitText(label, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.base)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            options.forEach { option ->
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
        if (caption != null) SettingsCaption(caption)
    }
}

/** Small muted explanation under a control: port of `Caption` in SettingsParts.tsx. */
@Composable
internal fun SettingsCaption(text: String, modifier: Modifier = Modifier) {
    KitText(text, MaglevTheme.type.body, MaglevTheme.colors.textMuted, modifier, MaglevTypeSize.sm)
}
