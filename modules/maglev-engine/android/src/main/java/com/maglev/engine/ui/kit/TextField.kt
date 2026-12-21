package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The one text input: surface fill, 1 dp hairline, accent border on focus, danger border and an
 * icon plus text on error, optional label, help, leading icon, trailing slot and clear button.
 * Port of components/ui/TextField.tsx.
 *
 * [bare] is only the styled input, for a caller that owns its container (an address bar); the
 * font, placeholder, selection and cursor colours still come from here. [onSurface] fills the
 * box with the page colour so a field inside a sheet stays visible. [enabled] is RN's `editable`.
 */
@Composable
internal fun TextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    help: String? = null,
    error: String? = null,
    leadingIcon: String? = null,
    clearable: Boolean = false,
    clearLabel: String = "Clear",
    mono: Boolean = false,
    size: FieldSize = FieldSize.Md,
    minLines: Int = 3,
    maxLines: Int = 8,
    trailing: (@Composable () -> Unit)? = null,
    bare: Boolean = false,
    onSurface: Boolean = false,
    multiline: Boolean = false,
    enabled: Boolean = true,
    placeholder: String? = null,
    accessibilityLabel: String? = null,
    accessibilityHint: String? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    /** A caller that owns focus (a sheet) focuses the field when it opens. RN does this by ref. */
    focusRequester: FocusRequester? = null,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var focused by remember { mutableStateOf(false) }
    val ownFocusRequester = remember { FocusRequester() }
    // The caller's requester when it has one (a sheet focuses the field when it opens), else the field's own.
    val effectiveRequester = focusRequester ?: ownFocusRequester
    val invalid = !error.isNullOrEmpty()
    val showClear = clearable && enabled && value.isNotEmpty()
    val fontSize = if (size == FieldSize.Lg) MaglevTypeSize.lg else MaglevTypeSize.base
    // RN's line height is 1.4 of the font size, in points for the text and dp for the box.
    val lineHeight = (fontSize.value * 1.4f).sp
    val lineHeightDp = (fontSize.value * 1.4f).dp
    val labelText = accessibilityLabel ?: label ?: placeholder
    val errorText = error
    val textStyle =
        (if (mono) type.mono else type.body).copy(
            color = if (enabled) colors.text else colors.textFaint,
            fontSize = fontSize,
            lineHeight = if (multiline) lineHeight else TextUnit.Unspecified,
        )
    val options = if (mono) keyboardOptions.copy(capitalization = KeyboardCapitalization.None) else keyboardOptions
    // The accent, see-through, so selected text stays readable in every theme and accent.
    val selection =
        TextSelectionColors(
            handleColor = colors.accent,
            backgroundColor =
                colors.accent.copy(
                    alpha =
                        selectionOpacity(
                            accent = colors.accent.toArgb() and 0xFFFFFF,
                            text = colors.text.toArgb() and 0xFFFFFF,
                            surface = colors.surface.toArgb() and 0xFFFFFF,
                            background = colors.bg.toArgb() and 0xFFFFFF,
                        ),
                ),
        )

    // The caller's requester when it has one (a sheet focuses the field when it opens), else the field's own.
    val requester = Modifier.focusRequester(effectiveRequester)

    @Composable
    fun Field(fieldModifier: Modifier) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier =
                fieldModifier
                    .then(requester)
                    .onFocusChanged { focused = it.isFocused }
                    .semantics {
                        // Compose 1.7 has no separate hint: it is spoken after the label.
                        listOfNotNull(labelText, accessibilityHint).joinToString(". ").takeIf { it.isNotEmpty() }?.let { contentDescription = it }
                        errorText?.let { error(it) }
                    }
                    .testTagIf(testID),
            enabled = enabled,
            textStyle = textStyle,
            keyboardOptions = options,
            keyboardActions = keyboardActions,
            singleLine = !multiline,
            maxLines = if (multiline) maxLines else 1,
            minLines = if (multiline) minLines else 1,
            visualTransformation = visualTransformation,
            cursorBrush = SolidColor(colors.accent),
            decorationBox = { inner ->
                Box {
                    if (value.isEmpty() && placeholder != null) {
                        KitText(placeholder, textStyle, colors.textFaint, maxLines = 1)
                    }
                    inner()
                }
            },
        )
    }

    CompositionLocalProvider(LocalTextSelectionColors provides selection) {
        if (bare) {
            Field(modifier)
            return@CompositionLocalProvider
        }

        val shape = RoundedCornerShape(MaglevRadius.md)
        val border =
            when {
                invalid -> colors.danger
                focused && enabled -> colors.accent
                else -> colors.borderStrong
            }
        val minHeight = if (size == FieldSize.Lg) MaglevTouch.min + MaglevSpacing.xs else MaglevTouch.min
        // BasicTextField is only as tall as its one line, so a tap in the box's padding would go
        // nowhere. This focuses the field from anywhere in the box; the input, the trailing slot and
        // the clear button consume their own taps first.
        val focusBox =
            if (enabled) {
                Modifier.pointerInput(effectiveRequester) {
                    detectTapGestures(onTap = { effectiveRequester.requestFocus() })
                }
            } else {
                Modifier
            }
        val boxHeight =
            if (multiline) {
                Modifier.heightIn(
                    min = maxOf(minHeight, lineHeightDp * minLines.toFloat() + MaglevSpacing.md * 2f),
                    max = lineHeightDp * maxLines.toFloat() + MaglevSpacing.md * 2f,
                )
            } else {
                Modifier.heightIn(min = minHeight)
            }
        Column(modifier, verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            if (label != null) {
                KitText(label, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.sm)
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .then(boxHeight)
                    .background(if (onSurface) colors.bg else colors.surface, shape)
                    .border(1.dp, border, shape)
                    .then(focusBox)
                    .padding(start = MaglevSpacing.md, end = MaglevSpacing.xs),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalAlignment = if (multiline) Alignment.Top else Alignment.CenterVertically,
            ) {
                if (leadingIcon != null) {
                    Box(Modifier.padding(top = if (multiline) MaglevSpacing.md else 0.dp)) {
                        PixelIcon(leadingIcon, size = 16.dp, color = colors.textMuted)
                    }
                }
                Field(
                    Modifier
                        .weight(1f)
                        .padding(
                            top = if (multiline) MaglevSpacing.md else 0.dp,
                            bottom = if (multiline) MaglevSpacing.md else 0.dp,
                        ),
                )
                if (trailing != null) {
                    Box(Modifier.padding(top = if (multiline) MaglevSpacing.md else 0.dp)) { trailing() }
                }
                if (showClear) {
                    IconButton(
                        icon = "close",
                        accessibilityLabel = clearLabel,
                        size = 16.dp,
                        onPress = {
                            onValueChange("")
                            effectiveRequester.requestFocus()
                        },
                        testID = testID?.let { "$it-clear" },
                    )
                }
            }
            when {
                invalid ->
                    Row(
                        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PixelIcon("warning", size = 16.dp, color = colors.danger)
                        KitText(error.orEmpty(), type.body, colors.danger, fontSize = MaglevTypeSize.sm)
                    }
                help != null -> KitText(help, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            }
        }
    }
}
