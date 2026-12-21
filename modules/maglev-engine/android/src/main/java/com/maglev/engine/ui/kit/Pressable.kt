package com.maglev.engine.ui.kit

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevRadius
import kotlin.math.roundToInt

/**
 * The shared pressable: a short press response (scale or sink), no ripple, an optional haptic
 * after the press. The Pressable owns the hit area, the content owns the look, and [content]
 * receives `pressed` so a component can swap its background the way the RN style callback does.
 *
 * 120 ms in and 160 ms out, ease-out; with reduce motion there is no scale or sink at all, but a
 * pressed background still shows the press.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun PressableScale(
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    feedback: PressFeedback = PressFeedback.Scale,
    scaleTo: Float = KitMotion.pressScale,
    haptic: MaglevHaptic? = null,
    shape: Shape = RoundedCornerShape(MaglevRadius.md),
    role: Role = Role.Button,
    focusRingOffset: Dp = FOCUS_RING_OFFSET_DP.dp,
    selected: Boolean? = null,
    /** When given, the press toggles this checkbox state (Role.Checkbox) instead of clicking. */
    toggleable: Boolean? = null,
    onLongPress: (() -> Unit)? = null,
    content: @Composable BoxScope.(pressed: Boolean) -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val amount = pressAmount(pressed, enabled)
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    val chosen = selected
    val press: () -> Unit = {
        onPress()
        // Settings › Vibration turns every buzz off; the theme provides the flag.
        if (haptic != null && hapticsEnabled) haptics.performHapticFeedback(haptic.platformType())
    }
    Box(
        modifier =
            modifier
                .focusRing(shape = shape, offset = focusRingOffset, enabled = enabled)
                .graphicsLayer {
                    // Read here, not in composition: a press frame updates the layer only.
                    val progress = amount.value
                    if (feedback == PressFeedback.Scale) {
                        scaleX = 1f + (scaleTo - 1f) * progress
                        scaleY = 1f + (scaleTo - 1f) * progress
                    } else {
                        translationY = (KitMotion.sinkDp * progress).roundToInt().dp.toPx()
                    }
                }
                .then(
                    when {
                        toggleable != null ->
                            Modifier.toggleable(
                                value = toggleable,
                                interactionSource = interaction,
                                indication = null,
                                enabled = enabled,
                                role = role,
                                onValueChange = { press() },
                            )
                        chosen != null -> Modifier.selectable(
                            selected = chosen,
                            interactionSource = interaction,
                            indication = null,
                            enabled = enabled,
                            role = role,
                            onClick = press,
                        )
                        onLongPress != null -> Modifier.combinedClickable(
                            interactionSource = interaction,
                            indication = null,
                            enabled = enabled,
                            role = role,
                            onClick = press,
                            onLongClick = onLongPress,
                        )
                        else -> Modifier.clickable(
                            interactionSource = interaction,
                            indication = null,
                            enabled = enabled,
                            role = role,
                            onClick = press,
                        )
                    },
                ),
        contentAlignment = Alignment.Center,
    ) {
        content(pressed)
    }
}

/**
 * The platform haptic closest to a Maglev verb (constants/haptics.ts). Compose UI 1.7 only has
 * two public types, so a choice ticks and every other verb is a long press; richer types
 * (Confirm, Reject, Toggle) arrive with 1.8. A screen's own handler buzzes with the same mapping.
 */
internal fun MaglevHaptic.platformType(): HapticFeedbackType =
    when (this) {
        MaglevHaptic.Select -> HapticFeedbackType.TextHandleMove
        MaglevHaptic.Tap,
        MaglevHaptic.Commit,
        MaglevHaptic.Done,
        MaglevHaptic.Warn,
        MaglevHaptic.Fail,
        -> HapticFeedbackType.LongPress
    }
