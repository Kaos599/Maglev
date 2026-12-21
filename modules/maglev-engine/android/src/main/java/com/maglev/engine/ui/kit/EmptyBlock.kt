package com.maglev.engine.ui.kit

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/** One action under an [EmptyBlock]. */
@Immutable
internal data class EmptyBlockAction(
    val label: String,
    val onPress: () -> Unit,
    val icon: String? = null,
)

/** Whole dp the tile and copy rise through on entrance. */
private const val RISE = 6

/**
 * Empty or error state: an icon tile, a title, an optional body, and up to two actions. On mount
 * the tile settles in first and the copy follows a beat later (one 220 ms run, split into two
 * overlapping phases); it plays once per mount and is skipped with reduce motion.
 * Port of components/ui/EmptyBlock.tsx.
 */
@Composable
internal fun EmptyBlock(
    icon: String,
    title: String,
    modifier: Modifier = Modifier,
    body: String? = null,
    primary: EmptyBlockAction? = null,
    secondary: EmptyBlockAction? = null,
    error: Boolean = false,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val reduce = rememberReduceMotion()
    val enter = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        if (reduce) enter.snapTo(1f) else enter.animateTo(1f, tween(KitMotion.base, easing = FastOutSlowInEasing))
    }
    Column(
        modifier =
            modifier
                .padding(horizontal = MaglevSpacing.xxl, vertical = MaglevSpacing.xxxl)
                .testTagIf(testID),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .graphicsLayer {
                    // Two overlapping phases of the one run, read here so a frame redraws only:
                    // the tile first, the copy a beat later.
                    val tilePhase = phase(enter.value, 0f, 0.8f)
                    alpha = tilePhase
                    translationY = RISE * (1f - tilePhase)
                }
                .size(56.dp)
                .background(colors.surfaceRaised, RoundedCornerShape(MaglevRadius.lg))
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg)),
            contentAlignment = Alignment.Center,
        ) {
            PixelIcon(icon, size = 24.dp, color = if (error) colors.danger else colors.textMuted)
        }
        Column(
            Modifier
                .graphicsLayer {
                    val copyPhase = phase(enter.value, 0.2f, 1f)
                    alpha = copyPhase
                    translationY = RISE * (1f - copyPhase)
                },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            KitText(
                title,
                type.bodyStrong,
                colors.text,
                Modifier.padding(top = MaglevSpacing.lg).semantics { heading() },
                MaglevTypeSize.xl,
                textAlign = TextAlign.Center,
            )
            if (body != null) {
                KitText(
                    body,
                    type.body,
                    colors.textMuted,
                    Modifier.padding(top = MaglevSpacing.sm).widthIn(max = 300.dp),
                    MaglevTypeSize.md,
                    textAlign = TextAlign.Center,
                )
            }
            if (primary != null || secondary != null) {
                Column(
                    Modifier.padding(top = MaglevSpacing.xl),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    primary?.let { Button(it.label, it.onPress, icon = it.icon) }
                    secondary?.let { Button(it.label, it.onPress, icon = it.icon, variant = ButtonVariant.Ghost) }
                }
            }
        }
    }
}
