package com.maglev.engine.ui.screens.settings.power

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hint
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.StepSlider
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.SettingsCaption
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.rowKey
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Settings › Power (app/settings/power.tsx): wait for the charger, and pause downloads under a
 * battery level.
 *
 * Every change goes through [SettingsStore], the one saved payload the engine's configuration is
 * built from; the rows are anchored so a Settings search result can scroll to them.
 */
@Composable
internal fun PowerScreen(navigation: ComposeNavigation, settings: SettingsStore) {
    val power by settings.power.collectAsState()
    SettingsPage(title = PowerCopy.title, onBack = { navigation.back() }) {
        SettingsCard {
            FocusAnchor(anchorKey = rowKey(PowerCopy.chargingOnly)) {
                ListRow(
                    title = PowerCopy.chargingOnly,
                    subtitle = PowerCopy.chargingOnlyCaption,
                    accessory = {
                        Toggle(
                            value = power.downloadOnlyWhileCharging,
                            onValueChange = { on -> settings.updatePower { it.copy(downloadOnlyWhileCharging = on) } },
                            accessibilityLabel = PowerCopy.chargingOnly,
                        )
                    },
                )
            }
        }
        SettingsCard {
            PowerCutoff(value = power.batteryCutoffThreshold, onChange = { v -> settings.updatePower { it.copy(batteryCutoffThreshold = v) } })
        }
    }
}

/**
 * The cutoff slider and its typing sheet: port of `SliderSetting` with `typing` in
 * components/settings/SliderSetting.tsx. The value beside the label is the one control that
 * opens the field; the slider itself is adjustable.
 */
@Composable
private fun PowerCutoff(value: Int, onChange: (Int) -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var typingOpen by rememberSaveable { mutableStateOf(false) }
    val text = cutoffLabel(value)
    val at = cutoffIndex(value)
    Column {
        FocusAnchor(anchorKey = rowKey(PowerCopy.pauseBelow)) {
            Column(
                Modifier
                    .padding(horizontal = MaglevSpacing.lg)
                    .padding(top = MaglevSpacing.md, bottom = MaglevSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    KitText(PowerCopy.pauseBelow, type.bodyStrong, colors.text, Modifier.weight(1f), MaglevTypeSize.base)
                    PressableScale(
                        onPress = { typingOpen = true },
                        haptic = MaglevHaptic.Tap,
                        // RN widens the text with hitSlop; Compose has no slop, so the layout is the 44 dp target.
                        modifier =
                            Modifier
                                .sizeIn(minWidth = MaglevTouch.min, minHeight = MaglevTouch.min)
                                .semantics {
                                    contentDescription = "${PowerCopy.pauseBelow}: $text"
                                    hint = PowerCopy.typingHint
                                },
                    ) {
                        KitText(text, type.mono, colors.accentText, Modifier.a11yHidden(), MaglevTypeSize.base)
                    }
                }
                StepSlider(
                    steps = CUTOFF_STOPS.size,
                    index = at.toDouble(),
                    nearestIndex = at,
                    onChange = { i -> onChange(CUTOFF_STOPS[i]) },
                    label = PowerCopy.pauseBelow,
                    // The thumb rests on the nearest stop, but a screen reader hears the saved value.
                    valueText = { i -> if (i == at) text else cutoffLabel(CUTOFF_STOPS[i]) },
                    stopLabels = stopLabels(CUTOFF_STOPS),
                )
                SettingsCaption(PowerCopy.pauseBelowCaption)
            }
        }
        CutoffTypingSheet(
            visible = typingOpen,
            value = value,
            onClose = { typingOpen = false },
            onSubmit = { typed ->
                onChange(typed)
                typingOpen = false
            },
        )
    }
}

/**
 * The typing field: port of `InputSheet` in SettingsParts.tsx. It is composed only while open,
 * so every opening starts from the saved value with no error shown.
 */
@Composable
private fun CutoffTypingSheet(visible: Boolean, value: Int, onClose: () -> Unit, onSubmit: (Int) -> Unit) {
    if (!visible) return
    var text by remember { mutableStateOf(value.toString()) }
    var touched by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val parsed = parsePercent(text.trim())

    fun submit() {
        touched = true
        // Parsed here, not from the last composition: Done can arrive before a recomposition.
        val next = parsePercent(text.trim()) ?: return
        onSubmit(next)
    }

    Sheet(
        visible = visible,
        onClose = onClose,
        title = PowerCopy.pauseBelow,
        subtitle = PowerCopy.typingSubtitle,
        onOpened = {
            focus.requestFocus()
            keyboard?.show()
        },
        actions = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    label = PowerCopy.save,
                    onPress = { submit() },
                    disabled = parsed == null,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    label = PowerCopy.cancel,
                    onPress = onClose,
                    variant = ButtonVariant.Ghost,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
            }
        },
    ) {
        TextField(
            value = text,
            onValueChange = {
                text = it
                touched = true
            },
            onSurface = true,
            mono = true,
            error = if (touched && parsed == null) PowerCopy.typingError else null,
            trailing = {
                KitText(PowerCopy.typingUnit, MaglevTheme.type.mono, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.base)
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            accessibilityLabel = PowerCopy.pauseBelow,
            focusRequester = focus,
        )
    }
}
