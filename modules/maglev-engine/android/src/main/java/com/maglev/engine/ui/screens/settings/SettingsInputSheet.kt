package com.maglev.engine.ui.screens.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * A sheet with one text or numeric field and inline validation: port of `InputSheet` in
 * components/settings/SettingsParts.tsx. Save stays disabled while the value is not allowed,
 * and the error only shows after the first edit, as the RN one does.
 */
@Composable
internal fun SettingsInputSheet(
    visible: Boolean,
    title: String,
    initial: String,
    validate: (String) -> String?,
    onClose: () -> Unit,
    onSubmit: (String) -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    unit: String? = null,
    numeric: Boolean = false,
    decimal: Boolean = false,
    submitLabel: String = "Save",
    cancelLabel: String = "Cancel",
) {
    if (!visible) return
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var text by remember { mutableStateOf(initial) }
    var touched by remember { mutableStateOf(false) }
    val error = validate(text.trim())
    val submit = {
        touched = true
        if (error == null) onSubmit(text.trim())
    }
    val trailing: (@Composable () -> Unit)? =
        if (unit != null) {
            {
                KitText(unit, type.mono, colors.textMuted, Modifier.padding(horizontal = MaglevSpacing.md), MaglevTypeSize.md)
            }
        } else {
            null
        }
    Sheet(visible = true, onClose = onClose, title = title, subtitle = subtitle, modifier = modifier) {
        TextField(
            value = text,
            onValueChange = {
                text = it
                touched = true
            },
            onSurface = true,
            mono = numeric,
            keyboardOptions =
                KeyboardOptions(
                    keyboardType =
                        when {
                            numeric && decimal -> KeyboardType.Decimal
                            numeric -> KeyboardType.Number
                            else -> KeyboardType.Text
                        },
                    imeAction = ImeAction.Done,
                ),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            trailing = trailing,
            error = if (touched) error else null,
            accessibilityLabel = title,
        )
        Row(
            Modifier.fillMaxWidth().padding(top = MaglevSpacing.lg),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            Button(
                submitLabel,
                onPress = submit,
                disabled = error != null,
                fullWidth = true,
                modifier = Modifier.weight(1f),
            )
            Button(
                cancelLabel,
                onPress = onClose,
                variant = ButtonVariant.Ghost,
                fullWidth = true,
                modifier = Modifier.weight(1f),
            )
        }
    }
}
