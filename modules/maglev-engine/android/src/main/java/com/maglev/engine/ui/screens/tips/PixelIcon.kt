package com.maglev.engine.ui.screens.tips

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevTheme

/** Pixelarticons are drawn on a 24 by 24 grid. */
private const val GRID = 24f

/**
 * One Pixelarticons glyph, filled from [TIP_ICON_PATHS]. The pilot carries only the icons
 * Settings › Tips draws; the shared Compose kit (U0.4) will own the full generated set.
 *
 * [label] is for an icon that stands alone. An icon next to text needs none.
 */
@Composable
internal fun PixelIcon(
    name: String,
    modifier: Modifier = Modifier,
    size: Dp = 24.dp,
    color: Color = MaglevTheme.colors.accentText,
    label: String? = null,
) {
    val d = TIP_ICON_PATHS[name] ?: return
    val path = remember(d) { pixelPath(d) }
    val semantics = if (label != null) Modifier.semantics { contentDescription = label } else Modifier
    Canvas(modifier.size(size).then(semantics)) {
        scale(this.size.minDimension / GRID, pivot = Offset.Zero) {
            drawPath(path, color)
        }
    }
}

private val PATH_TOKEN = Regex("[MmLlHhVvZz]|-?\\d+(?:\\.\\d+)?")

/**
 * The subset of SVG path syntax the icon set uses (M/m, L/l, H/h, V/v, Z/z) as a Compose [Path].
 * Pixelarticons are rectangles, so no curves or arcs are needed; anything else is a bug and throws.
 */
private fun pixelPath(d: String): Path {
    val path = Path()
    val tokens = PATH_TOKEN.findAll(d).map { it.value }.toList()
    var index = 0
    var command = 'M'
    var x = 0f
    var y = 0f
    var startX = 0f
    var startY = 0f
    fun number(): Float = tokens[index++].toFloat()
    while (index < tokens.size) {
        val token = tokens[index]
        if (token[0].isLetter()) {
            command = token[0]
            index++
            if (command == 'Z' || command == 'z') {
                path.close()
                x = startX
                y = startY
            }
            continue
        }
        when (command) {
            'M' -> {
                x = number()
                y = number()
                startX = x
                startY = y
                path.moveTo(x, y)
                // A second coordinate pair after M is a line, per SVG.
                command = 'L'
            }
            'm' -> {
                x += number()
                y += number()
                startX = x
                startY = y
                path.moveTo(x, y)
                command = 'l'
            }
            'L' -> {
                x = number()
                y = number()
                path.lineTo(x, y)
            }
            'l' -> {
                x += number()
                y += number()
                path.lineTo(x, y)
            }
            'H' -> {
                x = number()
                path.lineTo(x, y)
            }
            'h' -> {
                x += number()
                path.lineTo(x, y)
            }
            'V' -> {
                y = number()
                path.lineTo(x, y)
            }
            'v' -> {
                y += number()
                path.lineTo(x, y)
            }
            else -> error("Unsupported path command: $command")
        }
    }
    return path
}
