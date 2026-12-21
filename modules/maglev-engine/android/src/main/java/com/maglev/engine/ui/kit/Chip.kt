package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * A filter or choice pill: label, optional count, selected tint. Port of components/ui/Chip.tsx.
 * `radio` reports a checked state for a single-choice group, `tab` for a bar that switches
 * sections, `button` for a plain toggle.
 */
@Composable
internal fun Chip(
    label: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    onPress: (() -> Unit)? = null,
    count: Int? = null,
    disabled: Boolean = false,
    testID: String? = null,
    role: ChipRole = ChipRole.Button,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.pill)
    val selectableRole =
        when (role) {
            ChipRole.Radio -> Role.RadioButton
            ChipRole.Tab -> Role.Tab
            ChipRole.Button -> Role.Button
        }
    PressableScale(
        onPress = onPress ?: {},
        enabled = !disabled,
        haptic = MaglevHaptic.Select,
        shape = shape,
        role = selectableRole,
        selected = if (role == ChipRole.Button) null else selected,
        modifier =
            modifier
                .heightIn(min = MaglevTouch.min)
                .widthIn(min = MaglevTouch.min)
                .testTagIf(testID)
                .semantics {
                    contentDescription = chipLabel(label, count)
                    if (role == ChipRole.Button) this.selected = selected
                },
    ) { pressed ->
        val fill =
            when {
                selected -> colors.accent.copy(alpha = 0.15f)
                pressed -> colors.surfaceRaised
                else -> colors.surface
            }
        val border = if (selected) colors.accent else colors.border
        Row(
            Modifier
                .heightIn(min = MaglevTouch.min)
                // On the content, so a focused chip keeps a solid ring (RN dims the inner view only).
                .alpha(if (disabled) 0.4f else 1f)
                .background(fill, shape)
                .border(1.dp, border, shape)
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(
                label,
                type.bodyStrong,
                colors.text,
                Modifier.a11yHidden(),
                MaglevTypeSize.md,
            )
            if (count != null) {
                Box(
                    Modifier
                        .widthIn(min = 20.dp)
                        .heightIn(min = 20.dp)
                        .background(colors.surfaceRaised, RoundedCornerShape(4.dp))
                        .padding(horizontal = 5.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    KitText(
                        count.toString(),
                        type.mono,
                        if (selected) colors.text else colors.textMuted,
                        Modifier.a11yHidden(),
                        MaglevTypeSize.xs,
                    )
                }
            }
        }
    }
}
