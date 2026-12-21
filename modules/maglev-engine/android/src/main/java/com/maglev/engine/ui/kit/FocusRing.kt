package com.maglev.engine.ui.kit

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevTheme

/** Ring width and the default gap, both from useFocusRing.ts. */
internal const val FOCUS_RING_WIDTH_DP: Int = 2
internal const val FOCUS_RING_OFFSET_DP: Int = 2

/**
 * The keyboard and switch focus ring: a 2 dp solid outline in `colors.focus`, separated from the
 * control by [offset]. It matches [shape]'s corners and never changes the layout (it is drawn, not
 * a border), so focus cannot shift a row. [offset] 0 or negative insets it inside clipped
 * containers (a segmented control, a sheet).
 *
 * Place it before the control's clickable in the chain: it listens to the focus target inside it.
 * When the ring is drawn on something smaller than the focus target (a toggle's track inside its
 * 44 dp box), pass [focused] from the owner's interaction source instead.
 */
@Composable
internal fun Modifier.focusRing(
    shape: Shape = RoundedCornerShape(MaglevRadius.md),
    offset: Dp = FOCUS_RING_OFFSET_DP.dp,
    color: Color? = null,
    enabled: Boolean = true,
    focused: Boolean? = null,
): Modifier {
    val ringColor = color ?: MaglevTheme.colors.focus
    var observed by remember { mutableStateOf(false) }
    val show = focused ?: observed
    return this
        .then(if (focused == null) Modifier.onFocusChanged { state -> observed = state.isFocused } else Modifier)
        .drawWithContent {
            drawContent()
            if (!show || !enabled) return@drawWithContent
            val stroke = FOCUS_RING_WIDTH_DP.dp.toPx()
            val gap = offset.toPx()
            // Positive offset grows the ring outward; the stroke sits centred on that line.
            val pad = -(gap + stroke / 2)
            val ringSize = Size(size.width - 2 * pad, size.height - 2 * pad)
            val style = Stroke(width = stroke)
            when (val outline = shape.createOutline(size, layoutDirection, this)) {
                is Outline.Rectangle ->
                    drawRect(ringColor, topLeft = Offset(pad, pad), size = ringSize, style = style)
                is Outline.Rounded -> {
                    val radius = outline.roundRect.topLeftCornerRadius
                    drawRoundRect(
                        ringColor,
                        topLeft = Offset(pad, pad),
                        size = ringSize,
                        cornerRadius = CornerRadius(radius.x - pad, radius.y - pad),
                        style = style,
                    )
                }
                is Outline.Generic ->
                    translate(left = pad, top = pad) { drawPath(outline.path, ringColor, style = style) }
            }
        }
}
