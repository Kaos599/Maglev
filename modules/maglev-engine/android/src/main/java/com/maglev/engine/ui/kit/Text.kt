package com.maglev.engine.ui.kit

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit

/**
 * The kit's one text: a theme slot, a colour role, and nothing else. Screens spread a slot from
 * MaglevTheme.type; they never name a font family or a raw size. [lineHeight] is for a slot a
 * screen must set tighter or looser than the theme's default.
 */
@Composable
internal fun KitText(
    text: String,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
    fontSize: TextUnit = TextUnit.Unspecified,
    maxLines: Int = Int.MAX_VALUE,
    overflow: TextOverflow = TextOverflow.Clip,
    textAlign: TextAlign? = null,
    lineHeight: TextUnit = TextUnit.Unspecified,
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
) {
    var merged = style.copy(color = color)
    if (fontSize != TextUnit.Unspecified) merged = merged.copy(fontSize = fontSize)
    if (textAlign != null) merged = merged.copy(textAlign = textAlign)
    if (lineHeight != TextUnit.Unspecified) merged = merged.copy(lineHeight = lineHeight)
    BasicText(
        text = text,
        modifier = modifier,
        style = merged,
        onTextLayout = { result -> onTextLayout?.invoke(result) },
        overflow = overflow,
        maxLines = maxLines,
    )
}
