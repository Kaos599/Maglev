package com.maglev.engine.ui.kit

import android.animation.ValueAnimator
import android.content.ContentResolver
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext

/**
 * The app's reduce-motion answer, kept live: the system's animator duration scale, read again
 * whenever it changes. Compose already skips animations under it, but a control that also
 * chooses *what* to draw (no scale at all, a still bar) needs the answer as a value.
 */
@Composable
internal fun rememberReduceMotion(): Boolean {
    val context = LocalContext.current
    var reduce by remember(context) { mutableStateOf(animatorsDisabled(context.contentResolver)) }
    DisposableEffect(context) {
        val resolver = context.contentResolver
        val observer =
            object : ContentObserver(Handler(Looper.getMainLooper())) {
                override fun onChange(selfChange: Boolean) {
                    reduce = animatorsDisabled(resolver)
                }
            }
        resolver.registerContentObserver(
            Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE),
            false,
            observer,
        )
        onDispose { resolver.unregisterContentObserver(observer) }
    }
    return reduce
}

/** True when the system asks for no animations. Pure Android, so it is checked off-device. */
internal fun animatorsDisabled(resolver: ContentResolver): Boolean {
    val scale = Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
    if (scale == 0f) return true
    // areAnimatorsEnabled also covers "animations off" on builds that keep the scale at 1.
    return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ValueAnimator.areAnimatorsEnabled()
}

/**
 * A short press animation: 120 ms both ways (PressableScale.tsx uses `motion.press` in and out),
 * ease-out, and nothing at all with reduce motion. Returns the press amount as state, 0 at rest
 * and 1 fully pressed, so a caller can read it in a draw layer instead of recomposing each frame.
 */
@Composable
internal fun pressAmount(pressed: Boolean, enabled: Boolean): State<Float> {
    val reduce = rememberReduceMotion()
    val amount =
        animateFloatAsState(
            targetValue = if (pressed && enabled) 1f else 0f,
            animationSpec = tween(durationMillis = KitMotion.press, easing = FastOutSlowInEasing),
            label = "press",
        )
    return remember(reduce, amount) { derivedStateOf { if (reduce) 0f else amount.value } }
}
