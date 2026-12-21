package com.maglev.engine.ui.kit

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.StartOffset
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlin.math.roundToInt

/**
 * The one button: primary (one per screen), secondary, ghost, danger and dangerFilled, in two
 * sizes, with an optional icon, loading dots and a stacked icon-over-label form.
 * Port of components/ui/Button.tsx with the same copy and states.
 */
@Composable
internal fun Button(
    label: String,
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
    variant: ButtonVariant = ButtonVariant.Primary,
    size: ButtonSize = ButtonSize.Md,
    icon: String? = null,
    loading: Boolean = false,
    disabled: Boolean = false,
    fullWidth: Boolean = false,
    stacked: Boolean = false,
    compact: Boolean = false,
    onLabelWrap: (() -> Unit)? = null,
    accessibilityLabel: String? = null,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val inactive = buttonInactive(disabled, loading)
    val foreground =
        when (buttonForeground(variant)) {
            ForegroundRole.OnAccent -> colors.onAccent
            ForegroundRole.Danger -> colors.danger
            ForegroundRole.AccentText -> colors.accentText
            ForegroundRole.Text -> colors.text
        }
    val shape = RoundedCornerShape(MaglevRadius.md)
    val labelLines = buttonLabelLines(stacked)
    PressableScale(
        onPress = onPress,
        enabled = !inactive,
        shape = shape,
        modifier =
            modifier
                .testTagIf(testID)
                .semantics {
                    contentDescription = accessibilityLabel ?: label
                    if (loading) stateDescription = "Loading"
                },
    ) { pressed ->
        val fill: Color
        val border: Color
        when (variant) {
            ButtonVariant.Primary -> {
                fill = colors.accent
                border = colors.accent
            }
            ButtonVariant.Secondary -> {
                fill = if (pressed) colors.surfaceRaised else colors.surface
                border = colors.border
            }
            ButtonVariant.Ghost -> {
                fill = if (pressed) colors.surfaceRaised else Color.Transparent
                border = Color.Transparent
            }
            ButtonVariant.Danger -> {
                fill = if (pressed) colors.surfaceRaised else Color.Transparent
                border = colors.danger
            }
            ButtonVariant.DangerFilled -> {
                fill = colors.danger
                border = colors.danger
            }
        }
        // primary and dangerFilled dim the whole control while pressed; the others swap their fill.
        val pressedAlpha =
            if (pressed && !inactive && (variant == ButtonVariant.Primary || variant == ButtonVariant.DangerFilled)) 0.88f else 1f
        val horizontal =
            when {
                stacked -> MaglevSpacing.sm
                compact -> MaglevSpacing.md
                else -> MaglevSpacing.xl
            }
        val iconContent: @Composable () -> Unit = {
            when {
                loading -> LoadingDots(foreground)
                icon != null -> PixelIcon(icon, size = 20.dp, color = foreground)
            }
        }
        val labelText: @Composable () -> Unit = {
            KitText(
                text = label,
                style = type.bodyStrong,
                color = foreground,
                modifier = Modifier.a11yHidden(),
                fontSize = if (stacked) MaglevTypeSize.base else MaglevTypeSize.lg,
                maxLines = labelLines ?: Int.MAX_VALUE,
                overflow = TextOverflow.Clip,
                textAlign = TextAlign.Center,
                onTextLayout = { result -> if (compact && onLabelWrap != null && result.lineCount > 1) onLabelWrap() },
            )
        }
        val look =
            Modifier
                .then(if (fullWidth) Modifier.fillMaxWidth() else Modifier)
                .heightIn(min = buttonMinHeight(size).dp)
                .clip(shape)
                .alpha(if (disabled) 0.4f else pressedAlpha)
                .background(fill, shape)
                .border(1.dp, border, shape)
        if (stacked) {
            Column(
                modifier = look.padding(horizontal = horizontal, vertical = MaglevSpacing.sm),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
            ) {
                if (loading || icon != null) {
                    Box(Modifier.height(20.dp), contentAlignment = Alignment.Center) { iconContent() }
                }
                labelText()
            }
        } else {
            Row(
                modifier = look.padding(horizontal = horizontal, vertical = MaglevSpacing.xs),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                iconContent()
                labelText()
            }
        }
    }
}

/**
 * Three square dots blinking in sequence; subtle, no pulsing of the whole control. With reduce
 * motion they hold still. Port of LoadingDots in Button.tsx.
 */
@Composable
internal fun LoadingDots(color: Color) {
    val reduce = rememberReduceMotion()
    val transition = rememberInfiniteTransition(label = "loading-dots")
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) { // design-exception: 4 dp dots on a 3 dp gap match the pixel grid
        repeat(3) { index ->
            val dotAlpha by
                transition.animateFloat(
                    initialValue = 0.3f,
                    targetValue = 1f,
                    animationSpec =
                        infiniteRepeatable(
                            animation = tween(KitMotion.base, easing = LinearEasing),
                            repeatMode = RepeatMode.Reverse,
                            initialStartOffset = StartOffset(index * KitMotion.dotStep),
                        ),
                    label = "dot-$index",
                )
            Box(
                Modifier
                    .size(4.dp) // design-exception: loading dots are 4 px squares
                    .background(color.copy(alpha = if (reduce) 1f else dotAlpha)),
            )
        }
    }
}

/**
 * A bare pixel icon button: no background box, the icon itself turns accent on press.
 * Port of components/ui/IconButton.tsx. [badge] (0 hides) and [dot] mark something that needs a
 * look; [selected] turns the icon accent and grows a 20 dp icon to 24.
 */
@Composable
internal fun IconButton(
    icon: String,
    accessibilityLabel: String,
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
    color: Color? = null,
    badge: Int? = null,
    dot: Boolean = false,
    disabled: Boolean = false,
    selected: Boolean? = null,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val on = selected == true
    val iconSize = iconButtonSize(on, size.value.roundToInt()).dp
    val rest = color ?: colors.text
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = onPress,
        enabled = !disabled,
        feedback = PressFeedback.Sink,
        shape = shape,
        modifier =
            modifier
                .size(MaglevTouch.min, MaglevTouch.min)
                .alpha(if (disabled) 0.4f else 1f)
                .testTagIf(testID)
                .semantics {
                    contentDescription = accessibilityLabel
                    if (selected != null) this.selected = on
                },
    ) { pressed ->
        Box(contentAlignment = Alignment.Center) {
            val fade by
                animateFloatAsState(
                    targetValue = if (pressed || on) 1f else 0f,
                    animationSpec = tween(if (pressed) KitMotion.press else KitMotion.release),
                    label = "icon-accent",
                )
            if (!on) PixelIcon(icon, size = iconSize, color = rest, modifier = Modifier.alpha(1f - fade))
            PixelIcon(icon, size = iconSize, color = colors.accentText, modifier = Modifier.alpha(fade))
        }
        badge?.takeIf { it > 0 }?.let { count ->
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .a11yHidden()
                    .offset(x = (-2).dp, y = 4.dp)
                    .height(16.dp)
                    .background(colors.accent, RoundedCornerShape(4.dp))
                    .padding(horizontal = MaglevSpacing.xs),
                contentAlignment = Alignment.Center,
            ) {
                KitText(
                    text = badgeText(count),
                    style = type.monoBold,
                    color = colors.onAccent,
                    fontSize = 10.sp, // design-exception: badge digit in a fixed 16 dp badge
                )
            }
        }
        if (dot) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = (-8).dp, y = 8.dp)
                    .size(8.dp) // design-exception: the dot is an 8 dp circle, radius half its size
                    .background(colors.accent, RoundedCornerShape(4.dp)),
            )
        }
    }
}
