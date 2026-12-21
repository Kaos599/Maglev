package com.maglev.engine.ui.kit

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevTheme

/**
 * On/off switch: a 44 x 26 track with an 18 dp knob, sliding 150 ms. Port of
 * components/ui/Toggle.tsx. The whole 44 dp square is the target (RN widens the 26 dp track with
 * hitSlop; Compose has no slop, so the layout is the target), and the track sits centred in it.
 *
 * [silent] skips the built-in selection tick for a switch that decides itself whether to buzz.
 */
@Composable
internal fun Toggle(
    value: Boolean,
    onValueChange: (Boolean) -> Unit,
    accessibilityLabel: String,
    modifier: Modifier = Modifier,
    disabled: Boolean = false,
    silent: Boolean = false,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    val reduce = rememberReduceMotion()
    val interaction = remember { MutableInteractionSource() }
    // The ring follows the 26 dp track, but the track is not the focus target: the 44 dp box is.
    var focused by remember { mutableStateOf(false) }
    val knob by animateFloatAsState(
        targetValue = if (value) 1f else 0f,
        animationSpec = tween(KitMotion.fast),
        label = "toggle-knob",
    )
    val knobX = if (reduce) (if (value) ToggleGeometry.knobOffset.toFloat() else 0f) else (ToggleGeometry.knobOffset * knob)
    val shape = RoundedCornerShape(MaglevRadius.sm)
    Box(
        modifier =
            modifier
                .size(MIN_TOUCH_DP.dp)
                .alpha(if (disabled) 0.4f else 1f)
                .onFocusChanged { focused = it.isFocused }
                .testTagIf(testID)
                .toggleable(
                    value = value,
                    interactionSource = interaction,
                    indication = null,
                    enabled = !disabled,
                    role = Role.Switch,
                ) {
                    if (!silent && hapticsEnabled) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    onValueChange(!value)
                }
                .semantics { contentDescription = accessibilityLabel },
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier
                .width(ToggleGeometry.width.dp)
                .height(ToggleGeometry.height.dp)
                .focusRing(shape = shape, enabled = !disabled, focused = focused)
                .background(
                    if (value) colors.accent else colors.surfaceRaised,
                    RoundedCornerShape(MaglevRadius.sm),
                )
                .border(
                    1.dp,
                    if (value) colors.accent else colors.borderStrong,
                    RoundedCornerShape(MaglevRadius.sm),
                )
                .padding(horizontal = (ToggleGeometry.pad - 1).dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .offset(x = knobX.dp)
                    .size(ToggleGeometry.knob.dp)
                    .background(
                        if (value) colors.onAccent else colors.textMuted,
                        RoundedCornerShape(4.dp), // design-exception: knob radius under half its 18 dp height
                    ),
            )
        }
    }
}
