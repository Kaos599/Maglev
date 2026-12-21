package com.maglev.engine.ui.screens.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hint
import androidx.compose.ui.semantics.semantics
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.StepSlider
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/** What a slider's typing sheet does: its words, how the value starts, and how it is read and parsed. */
internal data class SliderTyping(
    val title: String,
    val subtitle: String? = null,
    val unit: String? = null,
    val decimal: Boolean = false,
    val toText: (Int) -> String,
    val parse: (String) -> Int?,
    val error: String,
)

/** Up to this many stops, each is named under the track. More would crowd each other (SliderSetting.tsx). */
internal const val MAX_LABELLED_STOPS = 7

/**
 * A setting picked with a stepped slider: port of components/settings/SliderSetting.tsx. The
 * current value shows beside the label; with [typing] tapping it opens a field for any value the
 * rules allow. With few stops each stop is named under the track; [exactPosition] rests the
 * thumb where a saved value between two stops sits.
 */
@Composable
internal fun SliderSetting(
    label: String,
    stops: List<Int>,
    value: Int,
    format: (Int) -> String,
    onChange: (Int) -> Unit,
    modifier: Modifier = Modifier,
    caption: String? = null,
    typing: SliderTyping? = null,
    customLabel: String? = null,
    exactPosition: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var open by rememberSaveable { mutableStateOf(false) }
    val text = format(value)
    val at = nearestStop(stops, value)
    val labels = if (stops.size <= MAX_LABELLED_STOPS) stops.map(format) else null
    FocusAnchor(anchorKey = rowKey(label)) {
        Column(
            modifier
                .padding(horizontal = MaglevSpacing.lg)
                .padding(top = MaglevSpacing.md, bottom = MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                KitText(label, type.bodyStrong, colors.text, Modifier.weight(1f), MaglevTypeSize.base)
                if (typing != null && customLabel == null) {
                    PressableScale(
                        onPress = { open = true },
                        haptic = MaglevHaptic.Tap,
                        modifier =
                            Modifier.semantics {
                                contentDescription = "$label: $text"
                                hint = "Opens a field to type a value"
                            },
                    ) {
                        // RN widens the word with hitSlop; Compose has no slop, so the box is the target.
                        Box(Modifier.heightIn(min = MaglevTouch.min), contentAlignment = Alignment.Center) {
                            KitText(text, type.mono, colors.accentText, Modifier.a11yHidden(), MaglevTypeSize.base)
                        }
                    }
                } else {
                    // The slider itself speaks the value; the text beside the label would repeat it.
                    KitText(text, type.mono, colors.text, Modifier.a11yHidden(), MaglevTypeSize.base)
                }
                if (typing != null && customLabel != null) {
                    KitText("·", type.mono, colors.textMuted, Modifier.a11yHidden(), MaglevTypeSize.base)
                    PressableScale(
                        onPress = { open = true },
                        haptic = MaglevHaptic.Tap,
                        modifier =
                            Modifier.semantics {
                                contentDescription = "$customLabel ${label.lowercase()}"
                            },
                    ) {
                        Box(Modifier.heightIn(min = MaglevTouch.min), contentAlignment = Alignment.Center) {
                            KitText(customLabel, type.bodyStrong, colors.accentText, fontSize = MaglevTypeSize.base)
                        }
                    }
                }
            }
            StepSlider(
                steps = stops.size,
                index = if (exactPosition) stopPosition(stops, value) else at.toDouble(),
                nearestIndex = at,
                onChange = { i -> onChange(stops[i]) },
                label = label,
                // The thumb rests on the nearest stop, but a screen reader hears the saved value.
                valueText = { i -> if (i == at) text else format(stops[i]) },
                stopLabels = labels,
            )
            if (caption != null) SliderCaption(caption)
        }
    }
    if (typing != null) {
        SettingsInputSheet(
            visible = open,
            title = typing.title,
            subtitle = typing.subtitle,
            initial = typing.toText(value),
            unit = typing.unit,
            numeric = true,
            decimal = typing.decimal,
            validate = { raw -> if (typing.parse(raw) == null) typing.error else null },
            onClose = { open = false },
            onSubmit = { raw ->
                typing.parse(raw)?.let(onChange)
                open = false
            },
        )
    }
}

/** Small muted explanation under a control: port of `Caption` in SettingsParts.tsx. */
@Composable
internal fun SliderCaption(text: String, modifier: Modifier = Modifier) {
    KitText(text, MaglevTheme.type.body, MaglevTheme.colors.textMuted, modifier, MaglevTypeSize.sm)
}
