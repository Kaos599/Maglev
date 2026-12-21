package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Full-row multi-select item: the checkbox, an optional leading icon, and a title with a
 * subtitle, all in one pressable, so a screen reader focuses the row once and a tap anywhere
 * toggles it. Port of components/ui/SelectionRow.tsx.
 *
 * The row is a checkbox with its checked and disabled state, and its label (the given one, or
 * title and subtitle). The checkbox itself is hidden from the tree; [hideCheckbox] keeps its
 * slot so untickable rows stay aligned. A [trailing] control would sit outside the pressable;
 * this screen has none yet, so only the body is ported.
 *
 * Known divergences: the title's middle ellipsis is Compose's end ellipsis (BasicText), and the
 * 0.99 press scale is the kit's shared press scale.
 */
@Composable
internal fun SelectionRow(
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    accessibilityLabel: String? = null,
    title: String? = null,
    subtitle: String? = null,
    titleMono: Boolean = false,
    titleLines: Int = Int.MAX_VALUE,
    leading: (@Composable () -> Unit)? = null,
    hideCheckbox: Boolean = false,
    disabled: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val label = accessibilityLabel ?: listOfNotNull(title, subtitle).joinToString(", ")
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = { onChange(!checked) },
        enabled = !disabled,
        shape = shape,
        haptic = MaglevHaptic.Select,
        role = Role.Checkbox,
        toggleable = checked,
        modifier = modifier
            .alpha(if (disabled) 0.6f else 1f)
            .semantics { contentDescription = label },
    ) { pressed ->
        Row(
            Modifier
                .heightIn(min = MaglevTouch.min)
                .background(if (checked) colors.accent.copy(alpha = 0.08f) else if (pressed) colors.surfaceRaised else Color.Transparent)
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CheckboxVisual(checked = checked, hidden = hideCheckbox)
            leading?.let {
                Box(contentAlignment = Alignment.Center) { it() }
            }
            Column(Modifier.weight(1f).a11yHidden()) {
                if (title != null) {
                    KitText(
                        title,
                        if (titleMono) type.mono else type.body,
                        colors.text,
                        fontSize = MaglevTypeSize.md,
                        maxLines = titleLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (subtitle != null) {
                    KitText(
                        subtitle,
                        type.body,
                        colors.textMuted,
                        Modifier.padding(top = MaglevSpacing.xs),
                        MaglevTypeSize.sm,
                    )
                }
            }
        }
    }
}

/** The 20 dp checkbox: a 1 dp outline, accent when checked, and a 16 dp check on it. */
@Composable
private fun CheckboxVisual(checked: Boolean, hidden: Boolean) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.sm)
    Box(
        Modifier
            .size(20.dp)
            .a11yHidden()
            .then(
                if (hidden) {
                    Modifier
                } else {
                    Modifier
                        .clip(shape)
                        .background(if (checked) colors.accent else Color.Transparent)
                        .border(1.dp, if (checked) colors.accent else colors.borderStrong, shape)
                },
            ),
        contentAlignment = Alignment.Center,
    ) {
        if (checked && !hidden) PixelIcon("check", size = 16.dp, color = colors.onAccent)
    }
}
