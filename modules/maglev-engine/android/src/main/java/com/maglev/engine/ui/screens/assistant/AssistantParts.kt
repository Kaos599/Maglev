package com.maglev.engine.ui.screens.assistant

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.ui.kit.KitMotion
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The small pieces the Assistant screen shares: the fading shimmer, the collapsible row, text
 * with tappable glossary terms, the light formatter's renderer and "What's inside".
 */

/** Motion the Assistant shares with the loop tokens of constants/theme.ts. */
internal object AssistantMotion {
    /** One fade of the Assistant shimmer, there and back (motion.loop.shimmer). */
    const val SHIMMER = 900

    /** One step of the working squares (motion.loop.step). */
    const val STEP = 320
}

/** Text that slowly brightens and dims while something is happening. A text effect, not a spinner. */
@Composable
internal fun ShimmerText(
    text: String,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
    active: Boolean = true,
) {
    val reduce = rememberReduceMotion()
    val alpha =
        if (!active || reduce) {
            1f
        } else {
            val transition = rememberInfiniteTransition(label = "shimmer")
            val value by
                transition.animateFloat(
                    initialValue = 1f,
                    targetValue = 0.35f,
                    animationSpec =
                        infiniteRepeatable(
                            tween(AssistantMotion.SHIMMER, easing = LinearEasing),
                            repeatMode = RepeatMode.Reverse,
                        ),
                    label = "shimmer-alpha",
                )
            value
        }
    KitText(text, style, color.copy(alpha = alpha), modifier)
}

/**
 * A 44 dp header row with a chevron that turns, and a body shown only while open.
 * Port of components/assistant/Collapsible.tsx.
 */
@Composable
internal fun Collapsible(
    open: Boolean,
    onToggle: () -> Unit,
    accessibilityLabel: String,
    header: @Composable RowScope.() -> Unit,
    content: @Composable () -> Unit,
) {
    val colors = MaglevTheme.colors
    Column {
        PressableScale(
            onPress = onToggle,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = MaglevTouch.min)
                    .semantics {
                        contentDescription = accessibilityLabel
                        stateDescription = if (open) "Expanded" else "Collapsed"
                    },
        ) { pressed ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .then(if (pressed) Modifier.background(colors.surfaceRaised) else Modifier),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                Row(
                    Modifier.weight(1f).a11yHidden(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    content = header,
                )
                PixelIcon(
                    "chevron-down",
                    Modifier.rotate(if (open) 180f else 0f),
                    size = 16.dp,
                    color = colors.textMuted,
                )
            }
        }
        if (open) content()
    }
}

// ---------------------------------------------------------------- text with glossary terms

private data class TermRange(val start: Int, val end: Int, val key: String)

/**
 * Assistant text with known glossary terms underlined and tappable: the port of
 * components/assistant/JargonText.tsx. The app scans (JargonScan), so the model cannot invent a
 * term. TalkBack cannot reliably focus a span inside a paragraph, so the whole message is one
 * focus stop and each distinct term is a custom action; a sighted tap still hits the term.
 */
@Composable
internal fun JargonText(
    spans: List<Span>,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
    onTerm: (String) -> Unit,
) {
    val colors = MaglevTheme.colors
    val termColor = colors.accentText
    val boldWeight = MaglevTheme.type.bodyStrong.fontWeight ?: FontWeight.SemiBold
    val built =
        remember(spans, termColor, boldWeight) {
            val ranges = mutableListOf<TermRange>()
            val text =
                buildAnnotatedString {
                    for (span in spans) {
                        if (span.bold) pushStyle(SpanStyle(fontWeight = boldWeight))
                        for (segment in scanJargon(span.text)) {
                            val key = segment.key
                            if (key != null) {
                                val start = length
                                pushStyle(SpanStyle(color = termColor, textDecoration = TextDecoration.Underline))
                                append(segment.text)
                                pop()
                                ranges.add(TermRange(start, start + segment.text.length, key))
                            } else {
                                append(segment.text)
                            }
                        }
                        if (span.bold) pop()
                    }
                }
            text to ranges
        }
    val annotated: AnnotatedString = built.first
    val ranges = built.second
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val actions =
        remember(spans) {
            jargonTerms(spans.joinToString("") { it.text }).map { segment ->
                CustomAccessibilityAction("${segment.text}, what is this?") {
                    segment.key?.let(onTerm)
                    true
                }
            }
        }
    BasicText(
        text = annotated,
        modifier =
            modifier
                .pointerInput(ranges) {
                    detectTapGestures { position: Offset ->
                        val result = layout ?: return@detectTapGestures
                        val offset = result.getOffsetForPosition(position)
                        ranges.firstOrNull { offset >= it.start && offset < it.end }?.let { onTerm(it.key) }
                    }
                }
                .semantics(mergeDescendants = true) {
                    if (actions.isNotEmpty()) customActions = actions
                },
        style = style.copy(color = color),
        onTextLayout = { layout = it },
    )
}

/** The light formatter's output: paragraphs and lists of spans, each span rendered as tappable text. */
@Composable
internal fun LightText(text: String, onTerm: (String) -> Unit) {
    val type = MaglevTheme.type
    val colors = MaglevTheme.colors
    val style = type.body.copy(fontSize = MaglevTypeSize.lg, lineHeight = 21.sp)
    val blocks = remember(text) { parseLight(text) }
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        for (block in blocks) {
            when (block) {
                is Block.Paragraph -> JargonText(block.spans, style, colors.text, onTerm = onTerm)
                is Block.BulletList -> ListBlock(block.items, numbered = false, style = style, onTerm = onTerm)
                is Block.NumberList -> ListBlock(block.items, numbered = true, style = style, onTerm = onTerm)
            }
        }
    }
}

@Composable
private fun ListBlock(
    items: List<List<Span>>,
    numbered: Boolean,
    style: TextStyle,
    onTerm: (String) -> Unit,
) {
    val colors = MaglevTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        items.forEachIndexed { index, spans ->
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                KitText(
                    if (numbered) "${index + 1}." else "\u2022",
                    style,
                    colors.textMuted,
                    Modifier.width(16.dp),
                )
                JargonText(spans, style, colors.text, Modifier.weight(1f), onTerm)
            }
        }
    }
}

// ---------------------------------------------------------------- What's inside

/** "What's inside": one summary line, then small file rows. Collapsed by default so nobody is shown it unasked. */
@Composable
internal fun WhatsInside(details: ResultDetailsView) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var open by remember { mutableStateOf(false) }
    val summary = remember(details) { kindsSummary(details) }
    Collapsible(
        open = open,
        onToggle = { open = !open },
        accessibilityLabel = "${AssistantCopy.WHATS_INSIDE}. $summary",
        header = {
            KitText(AssistantCopy.WHATS_INSIDE, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.md)
            KitText(summary, type.body, colors.textMuted, Modifier.weight(1f), MaglevTypeSize.md)
        },
    ) {
        Column(
            Modifier.padding(bottom = MaglevSpacing.xs),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            details.files.forEach { file ->
                val tint =
                    when (file.flag) {
                        FileFlag.DANGER -> colors.danger
                        FileFlag.WARN -> colors.warning
                        null -> colors.textMuted
                    }
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    PixelIcon(kindIcon(file.kind), size = 16.dp, color = tint)
                    KitText(
                        file.name,
                        type.mono,
                        if (file.flag != null) tint else colors.text,
                        Modifier.weight(1f),
                        MaglevTypeSize.sm,
                    )
                    KitText(file.sizeText, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                }
            }
            if (details.moreText.isNotEmpty()) {
                KitText(
                    details.moreText,
                    type.body,
                    colors.textMuted,
                    Modifier.padding(start = MaglevSpacing.xxl),
                    MaglevTypeSize.sm,
                )
            }
        }
    }
}
