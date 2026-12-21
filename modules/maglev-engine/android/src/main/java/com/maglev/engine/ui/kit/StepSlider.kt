package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * One thumb on one track, snapping firmly to evenly spaced stops, the part up to the thumb in
 * the accent. Port of components/ui/StepSlider.tsx: the whole 44 dp strip is the grab area, a
 * light tick buzzes on every stop change (gated by Settings › Vibration), and with [stopLabels]
 * each stop is named under the track inside the same strip.
 *
 * [index] may be a fraction, for a saved value between two stops; [nearestIndex] is the stop
 * named as current (the lit label and the spoken value). Touching the thumb never snaps a
 * fractional value onto its nearest stop; a screen reader's increment, decrement or progress
 * change does.
 *
 * Compose has no adjustable role with a text value: the slider reports a range and its stop,
 * and [valueText] is the spoken state description.
 */
@Composable
internal fun StepSlider(
    steps: Int,
    index: Double,
    onChange: (Int) -> Unit,
    label: String,
    valueText: (Int) -> String,
    modifier: Modifier = Modifier,
    nearestIndex: Int? = null,
    stopLabels: List<String>? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    val density = LocalDensity.current
    val last = maxOf(steps - 1, 1)
    val nearest = nearestIndex ?: Math.round(index).toInt()
    val labelled = stopLabels != null && stopLabels.size == steps
    // The track sits high enough in the 44 dp strip that stop names fit under it.
    val trackCy = if (labelled) 16.dp else MaglevTouch.min / 2
    var widthPx by remember { mutableIntStateOf(0) }
    val inset = MaglevTouch.min / 2
    val insetPx = with(density) { inset.toPx() }
    val trackWidthPx = (widthPx - insetPx * 2).coerceAtLeast(0f)
    val trackWidthDp = with(density) { trackWidthPx.toDp() }
    val fraction = (index / last).toFloat().coerceIn(0f, 1f)
    val thumbCenterPx = insetPx + fraction * trackWidthPx
    val thumbTopPx = with(density) { (trackCy - MaglevTouch.min / 2).toPx() }

    fun move(next: Int, stepping: Boolean = false) {
        val clamped = next.coerceIn(0, last)
        if (clamped.toDouble() == index) return
        // A thumb resting between two stops stands for a saved value that is not a stop:
        // touching it must not snap the value onto the stop. A screen reader's step may.
        if (!stepping && index != Math.rint(index) && clamped == nearest) return
        if (hapticsEnabled) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        onChange(clamped)
    }

    fun indexAt(x: Float): Int {
        if (trackWidthPx <= 0f) return 0
        return (((x - insetPx) / trackWidthPx).coerceIn(0f, 1f) * last).roundToInt()
    }

    // Gesture callbacks read the latest values through these, so a drag never sees a stale index.
    val moveNow = rememberUpdatedState<(Int, Boolean) -> Unit> { next, stepping -> move(next, stepping) }
    val indexAtNow = rememberUpdatedState<(Float) -> Int> { x -> indexAt(x) }

    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .height(MaglevTouch.min)
                .onSizeChanged { widthPx = it.width }
                .semantics {
                    contentDescription = label
                    stateDescription = valueText(nearest)
                    progressBarRangeInfo = ProgressBarRangeInfo(nearest.toFloat(), 0f..last.toFloat())
                    // TalkBack's increment and decrement, the RN accessibility actions: from a
                    // fractional index, increment floors and decrement ceils, so both land on a
                    // stop instead of snapping the saved value onto its nearest one.
                    customActions =
                        listOf(
                            CustomAccessibilityAction("Increment") {
                                moveNow.value(floor(index).toInt() + 1, true)
                                true
                            },
                            CustomAccessibilityAction("Decrement") {
                                moveNow.value(ceil(index).toInt() - 1, true)
                                true
                            },
                        )
                    setProgress { target ->
                        val next = if (target >= nearest) floor(index).toInt() + 1 else ceil(index).toInt() - 1
                        moveNow.value(next, true)
                        true
                    }
                }
                .pointerInput(last, widthPx) {
                    detectTapGestures { offset -> moveNow.value(indexAtNow.value(offset.x), false) }
                }
                .pointerInput(last, widthPx) {
                    // Horizontal only: a vertical drag stays with the settings page's scroll.
                    detectHorizontalDragGestures(
                        onDragStart = { offset -> moveNow.value(indexAtNow.value(offset.x), false) },
                        onHorizontalDrag = { change, _ ->
                            change.consume()
                            moveNow.value(indexAtNow.value(change.position.x), false)
                        },
                    )
                },
    ) {
        Box(
            Modifier
                .offset(x = inset, y = trackCy - 2.dp)
                .width(trackWidthDp)
                .height(4.dp) // design-exception: the track is 4 dp, its radius half of that
                .background(colors.border, RoundedCornerShape(2.dp)),
        )
        Box(
            Modifier
                .offset(x = inset, y = trackCy - 2.dp)
                .width(trackWidthDp * fraction)
                .height(4.dp) // design-exception: the fill matches the 4 dp track
                .background(colors.accent, RoundedCornerShape(2.dp)),
        )
        Box(
            Modifier
                .offset { IntOffset((thumbCenterPx - insetPx).roundToInt(), thumbTopPx.roundToInt()) }
                .size(MaglevTouch.min),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier
                    .size(20.dp) // design-exception: thumb geometry, its radius is half of it
                    .background(colors.accent, CircleShape)
                    .border(2.dp, colors.bg, CircleShape),
            )
        }
        if (labelled && stopLabels != null) {
            val spacingDp = trackWidthDp / last.toFloat()
            val labelW = maxOf(minOf(spacingDp, 72.dp), MaglevTouch.min)
            val fullW = with(density) { widthPx.toDp() }
            stopLabels.forEachIndexed { i, text ->
                val x = inset + trackWidthDp * (i.toFloat() / last)
                val left = (x - labelW / 2).coerceIn(0.dp, (fullW - labelW).coerceAtLeast(0.dp))
                KitText(
                    text,
                    type.mono,
                    if (i == nearest) colors.text else colors.textMuted,
                    Modifier
                        .offset(x = left, y = trackCy + MaglevTouch.min / 2 - 10.dp)
                        .width(labelW)
                        .a11yHidden(),
                    MaglevTypeSize.xs,
                    maxLines = 1,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}
