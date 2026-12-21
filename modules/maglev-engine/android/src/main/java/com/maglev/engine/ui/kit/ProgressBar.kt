package com.maglev.engine.ui.kit

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevTheme
import kotlinx.coroutines.flow.collect
import kotlin.math.roundToInt

/**
 * Lets a screen calm its indeterminate bars: `active` false stops them (the screen is not
 * focused), `sweeps` ends the sweep after that many passes (null sweeps for as long as the bar is
 * shown, which is what a screen should use: a bar that stops moving reads as a frozen app).
 */
@Immutable
internal data class ProgressMotion(val active: Boolean = true, val sweeps: Int? = null)

internal val LocalProgressMotion = staticCompositionLocalOf { ProgressMotion() }

/**
 * A 6 dp progress bar. Determinate fills glide for 220 ms (or jump on a new [resetKey], so a
 * recycled row never animates from the previous download); indeterminate sweeps a long and a
 * short segment across the track for 2 s. Port of components/ui/ProgressBar.tsx.
 *
 * The RN bar's `flow` (racing chevrons and a bolt on the fill's edge) is not ported: FlowChevrons
 * is its own primitive and not part of U0.4.
 */
@Composable
internal fun ProgressBar(
    modifier: Modifier = Modifier,
    progress: Float = 0f,
    tone: ProgressTone = ProgressTone.Download,
    indeterminate: Boolean = false,
    accessibilityLabel: String? = null,
    decorative: Boolean = false,
    testID: String? = null,
    resetKey: String? = null,
) {
    val colors = MaglevTheme.colors
    val density = LocalDensity.current
    val reduce = rememberReduceMotion()
    val motion = LocalProgressMotion.current
    val fill =
        when (tone) {
            ProgressTone.Download -> colors.download
            ProgressTone.Seed -> colors.upload
            ProgressTone.Paused -> colors.paused
            ProgressTone.Error -> colors.danger
            // A plain share of something, such as Boost's mobile data against its limit.
            ProgressTone.Accent -> colors.accent
        }
    val p = progressClamp(progress)
    var width by remember { mutableStateOf(0) }
    var settled by remember { mutableStateOf(false) }
    LaunchedEffect(indeterminate, motion.active) {
        if (!indeterminate || !motion.active) settled = false
    }
    val sweeping = indeterminate && motion.active && !reduce && !settled

    val a11y =
        if (decorative) {
            Modifier.clearAndSetSemantics {}
        } else {
            Modifier.semantics {
                accessibilityLabel?.let { contentDescription = it }
                if (!indeterminate) progressBarRangeInfo = ProgressBarRangeInfo(p, 0f..1f)
            }
        }

    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .height(6.dp) // design-exception: bar geometry, radius stays half the height
                .clip(RoundedCornerShape(3.dp))
                .background(colors.surfaceRaised)
                .onSizeChanged { width = it.width }
                .testTagIf(testID)
                .then(a11y),
    ) {
        when {
            indeterminate && sweeping -> {
                val transition = rememberInfiniteTransition(label = "progress-sweep")
                val raw by
                    transition.animateFloat(
                        initialValue = 0f,
                        targetValue = 1f,
                        animationSpec = infiniteRepeatable(tween(KitMotion.sweep, easing = LinearEasing)),
                        label = "sweep",
                    )
                val easing = remember { CubicBezierEasing(0.4f, 0f, 0.2f, 1f) }
                val eased = easing.transform(raw)
                val track = width.toFloat()
                val primary = track * 0.4f
                val secondary = track * 0.25f
                val primaryX = piecewise(eased, listOf(0f, 0.6f, 1f), listOf(-primary, track, track))
                val secondaryX = piecewise(eased, listOf(0f, 0.25f, 0.85f, 1f), listOf(-secondary, -secondary, track, track))
                Box(
                    Modifier
                        .offset { IntOffset(primaryX.roundToInt(), 0) }
                        .width(with(density) { primary.toDp() })
                        .fillMaxHeight()
                        .background(fill),
                )
                Box(
                    Modifier
                        .offset { IntOffset(secondaryX.roundToInt(), 0) }
                        .width(with(density) { secondary.toDp() })
                        .fillMaxHeight()
                        .background(fill),
                )
                motion.sweeps?.let { limit ->
                    var passes by remember { mutableIntStateOf(0) }
                    var previous by remember { mutableFloatStateOf(0f) }
                    LaunchedEffect(limit) {
                        snapshotFlow { raw }.collect { value ->
                            if (value < previous) passes++
                            previous = value
                            if (passes >= limit) settled = true
                        }
                    }
                }
            }
            indeterminate -> Box(Modifier.fillMaxWidth().fillMaxHeight().background(fill.copy(alpha = 0.35f)))
            else -> {
                val amount = remember { Animatable(p) }
                var lastKey by remember { mutableStateOf(resetKey) }
                LaunchedEffect(p, resetKey, reduce) {
                    val recycled = lastKey != resetKey
                    lastKey = resetKey
                    if (recycled || reduce) {
                        amount.snapTo(p)
                    } else {
                        amount.animateTo(p, tween(KitMotion.base, easing = FastOutSlowInEasing))
                    }
                }
                Box(
                    Modifier
                        .fillMaxWidth()
                        .fillMaxHeight()
                        .graphicsLayer { translationX = fillTranslateX(amount.value, width.toFloat()) }
                        .background(fill),
                )
            }
        }
    }
}
