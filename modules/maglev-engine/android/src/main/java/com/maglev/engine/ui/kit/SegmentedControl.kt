package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/** One choice in a [SegmentedControl]. [trailing] is a second target at the end of the segment. */
@Immutable
internal data class SegmentOption<T>(
    val value: T,
    val label: String,
    val accessibilityLabel: String? = null,
    /** A 20 dp Pixelarticons icon before the label. */
    val icon: String? = null,
    val trailing: SegmentTrailing? = null,
)

/** A chevron target that runs [onPress] without changing the segment's value (e.g. open a list). */
@Immutable
internal data class SegmentTrailing(
    val onPress: () -> Unit,
    val accessibilityLabel: String,
)

/**
 * Pick one of 2 to 5 options. Side by side while every label fits; when a label would wrap, the
 * options stack in full-width rows. Port of components/ui/SegmentedControl.tsx.
 */
@Composable
internal fun <T> SegmentedControl(
    options: List<SegmentOption<T>>,
    value: T,
    onChange: (T) -> Unit,
    modifier: Modifier = Modifier,
    accessibilityLabel: String? = null,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    // The font scale is part of the key: a report made at one scale goes stale at another.
    val fontScale = LocalDensity.current.fontScale
    val labelsKey = "$fontScale|" + options.joinToString("|") { it.label }
    // A wrapped label is the cue to stack; a new width lets the row try again.
    var wrappedAt by remember { mutableStateOf<String?>(null) }
    var width by remember { mutableStateOf(0) }
    val stack = wrappedAt == labelsKey
    val trackShape = RoundedCornerShape(MaglevRadius.md)
    val onWrap = { wrappedAt = labelsKey }
    val container =
        modifier
            .fillMaxWidth()
            .heightIn(min = MaglevTouch.min)
            .clip(trackShape)
            .background(colors.surface, trackShape)
            .border(1.dp, colors.border, trackShape)
            .padding(3.dp) // design-exception: track inset 3 gives the active segment an even optical border
            .onSizeChanged {
                val next = it.width
                if (stack && width != 0 && next != width) wrappedAt = null
                width = next
            }
            .selectableGroup()
            .testTagIf(testID)
            .semantics { accessibilityLabel?.let { contentDescription = it } }

    if (stack) {
        Column(container, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            options.forEach { option ->
                Segment(option, option.value == value, onChange, stack = true, onWrap = onWrap, modifier = Modifier.fillMaxWidth())
            }
        }
    } else {
        Row(container, horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
            options.forEach { option ->
                Segment(option, option.value == value, onChange, stack = false, onWrap = onWrap, modifier = Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun <T> Segment(
    option: SegmentOption<T>,
    active: Boolean,
    onChange: (T) -> Unit,
    stack: Boolean,
    onWrap: () -> Unit,
    modifier: Modifier,
) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.sm + 1.dp)
    val trailing = option.trailing
    // With a trailing target the segment is clipped, so the focus ring is inset to stay visible.
    val ringOffset = if (trailing != null) (-2).dp else 0.dp
    val main: @Composable (Modifier) -> Unit = { mainModifier ->
        PressableScale(
            onPress = { if (!active) onChange(option.value) },
            haptic = if (active) null else MaglevHaptic.Select,
            selected = active,
            role = Role.RadioButton,
            shape = shape,
            focusRingOffset = ringOffset,
            modifier =
                mainModifier
                    .then(if (stack) Modifier.heightIn(min = MaglevTouch.min) else Modifier)
                    .semantics { contentDescription = option.accessibilityLabel ?: option.label },
        ) { pressed ->
            Row(
                Modifier
                    .heightIn(min = if (stack) MaglevTouch.min else MaglevTouch.min - 6.dp)
                    .then(
                        if (trailing == null) {
                            Modifier.background(
                                when {
                                    active -> colors.accent
                                    pressed -> colors.surfaceRaised
                                    else -> Color.Transparent
                                },
                                shape,
                            )
                        } else {
                            Modifier
                        },
                    )
                    .padding(horizontal = 6.dp), // design-exception: tighter than spacing.sm so a long segment fits a narrow phone
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val color = if (active) colors.onAccent else colors.textMuted
                if (option.icon != null) PixelIcon(option.icon, size = 20.dp, color = color)
                KitText(
                    option.label,
                    MaglevTheme.type.bodyStrong,
                    color,
                    Modifier.a11yHidden(),
                    MaglevTypeSize.md,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    onTextLayout = { if (!stack && it.hasVisualOverflow) onWrap() },
                )
            }
        }
    }
    if (trailing == null) {
        main(modifier)
        return
    }
    Row(
        modifier
            .then(if (stack) Modifier.heightIn(min = MaglevTouch.min) else Modifier)
            .clip(shape)
            .background(if (active) colors.accent else Color.Transparent),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.weight(1f)) { main(Modifier.fillMaxWidth()) }
        PressableScale(
            onPress = trailing.onPress,
            haptic = MaglevHaptic.Select,
            shape = shape,
            focusRingOffset = ringOffset,
            modifier =
                Modifier
                    .width(MaglevTouch.min)
                    .semantics { contentDescription = trailing.accessibilityLabel },
        ) {
            Box(Modifier.heightIn(min = if (stack) MaglevTouch.min else MaglevTouch.min - 6.dp), contentAlignment = Alignment.Center) {
                PixelIcon("chevron-down", size = 24.dp, color = if (active) colors.onAccent else colors.textMuted)
            }
        }
    }
}
