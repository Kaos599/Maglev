package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The Settings and menu row: an optional icon tile, a title (two lines), an optional value that
 * moves under the title when it would lose its end, a subtitle, and one trailing thing (a radio
 * check, an accessory such as Toggle, or a value with a chevron).
 *
 * Port of components/ui/ListRow.tsx. A pressable row is one accessibility element (a button, or
 * a radio when [selected] is given); a row with an [accessory] is not merged, so the accessory
 * stays reachable. That is the RN rule too: never a pressable row with an accessory.
 */
@Composable
internal fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    experimental: Boolean = false,
    subtitle: String? = null,
    subtitleTone: SubtitleTone? = null,
    icon: String? = null,
    iconTone: IconTone? = null,
    value: String? = null,
    accessory: (@Composable () -> Unit)? = null,
    onPress: (() -> Unit)? = null,
    destructive: Boolean = false,
    selected: Boolean? = null,
    disabled: Boolean = false,
    accessibilityLabel: String? = null,
    accessibilityHint: String? = null,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val fontScale = LocalDensity.current.fontScale
    val pressable = onPress != null
    val hasValue = !value.isNullOrEmpty() && accessory == null && selected == null
    // At a large font a value always moves below; otherwise it moves when its one line overflows.
    var overflowed by remember(value) { mutableStateOf(false) }
    val valueBelow = hasValue && (fontScale >= 1.29f || overflowed)
    val role = listRowRole(selected, pressable)
    val label =
        accessibilityLabel
            ?: listRowLabel(title, experimental, value = value, subtitle = subtitle, pressable = pressable)
    // Compose 1.7 has no separate hint in semantics: it is spoken as the label's last sentence.
    val spoken = if (accessibilityHint != null) "$label. $accessibilityHint" else label
    val tint = if (destructive) colors.danger else colors.text
    val shape = RoundedCornerShape(MaglevRadius.md)

    val body: @Composable RowScope.() -> Unit = {
        if (icon != null) {
            Box(
                Modifier
                    .size(32.dp)
                    .background(colors.surfaceRaised, RoundedCornerShape(MaglevRadius.md)),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(
                    icon,
                    size = 16.dp,
                    color = if (destructive) colors.danger else if (iconTone == IconTone.Accent) colors.accentText else colors.textMuted,
                )
            }
        }
        // The text column is hidden from screen readers when the row itself carries the label.
        val labelledByRow = pressable || (!pressable && accessory == null)
        Column(Modifier.weight(1f).then(if (labelledByRow) Modifier.a11yHidden() else Modifier)) {
            if (experimental) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    KitText(title, type.body, tint, Modifier.weight(1f, fill = false), MaglevTypeSize.lg, maxLines = 2)
                    ExperimentalTag()
                }
            } else {
                KitText(title, type.body, tint, fontSize = MaglevTypeSize.lg, maxLines = 2)
            }
            if (valueBelow) {
                KitText(
                    value.orEmpty(),
                    type.body,
                    colors.textMuted,
                    Modifier.padding(top = 2.dp),
                    MaglevTypeSize.md,
                    maxLines = 3,
                )
            }
            if (subtitle != null) {
                KitText(
                    subtitle,
                    type.body,
                    if (subtitleTone == SubtitleTone.Danger) colors.danger else colors.textMuted,
                    Modifier.padding(top = 2.dp),
                    MaglevTypeSize.sm,
                )
            }
        }
        when {
            selected != null ->
                Box(Modifier.size(20.dp)) {
                    if (selected == true) PixelIcon("check", size = 20.dp, color = colors.accentText)
                }
            accessory != null -> accessory()
            else -> {
                if (hasValue && !valueBelow) {
                    // A share of the row with the title: 0.82 / 1.82 is about 45%, RN's maxWidth.
                    // The row's label already carries the value, so the text itself stays out of the
                    // merged node: otherwise TalkBack reads it twice.
                    KitText(
                        value.orEmpty(),
                        type.body,
                        colors.textMuted,
                        Modifier.weight(0.82f, fill = false).a11yHidden(),
                        MaglevTypeSize.md,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        onTextLayout = { if (it.hasVisualOverflow) overflowed = true },
                    )
                }
                if (pressable) PixelIcon("chevron-right", size = 16.dp, color = colors.textFaint)
            }
        }
    }

    if (!pressable) {
        Row(
            modifier =
                modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm)
                    .then(
                        if (accessory == null) {
                            Modifier.semantics(mergeDescendants = true) { contentDescription = spoken }
                        } else {
                            Modifier
                        },
                    ),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
            content = body,
        )
        return
    }

    PressableScale(
        onPress = onPress ?: {},
        enabled = !disabled,
        shape = shape,
        selected = if (role == RowRole.Radio) selected else null,
        role = if (role == RowRole.Radio) Role.RadioButton else Role.Button,
        modifier =
            modifier
                .fillMaxWidth()
                .testTagIf(testID)
                .semantics { contentDescription = spoken },
    ) { pressed ->
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .clip(shape)
                // On the content, so a focused row keeps a solid ring (RN dims the inner view only).
                .alpha(if (disabled) 0.4f else 1f)
                .background(if (pressed) colors.surfaceRaised else Color.Transparent)
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
            content = body,
        )
    }
}

/** The small "Experimental" tag after a title. Spoken as part of the row's label, not as its own node. */
@Composable
private fun ExperimentalTag() {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Box(
        Modifier
            .background(colors.surface, RoundedCornerShape(MaglevRadius.pill))
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.pill))
            .padding(horizontal = MaglevSpacing.sm, vertical = 2.dp),
    ) {
        KitText("Experimental", type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.xs)
    }
}
