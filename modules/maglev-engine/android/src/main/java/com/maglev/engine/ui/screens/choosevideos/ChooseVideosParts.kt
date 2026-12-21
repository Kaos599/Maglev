package com.maglev.engine.ui.screens.choosevideos

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitMotion
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

/**
 * One page of a Choose Videos screen: the 56 dp header with Back and the title, then the body.
 * Port of the `Screen` the RN screen uses (components/ui/Screen.tsx), with the app's own chrome.
 * The body fills the rest: a list puts its bottom bar after its own scrolling part.
 */
@Composable
internal fun ChooseVideosPage(
    title: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    scroll: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(modifier.fillMaxSize().background(colors.bg).safeDrawing()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(icon = "back", accessibilityLabel = "Go back", onPress = onBack)
            KitText(
                title,
                type.heading,
                colors.text,
                Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (scroll) {
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()),
                content = content,
            )
        } else {
            Column(Modifier.weight(1f), content = content)
        }
    }
}

/** Safe-area padding on all four edges, the RN Screen's default (a pushed screen clears the navigation bar). */
private fun Modifier.safeDrawing(): Modifier = this.safeDrawingPadding()

/**
 * 44 dp target around a 20 dp box: a check glyph when on, a hairline box when off. Port of
 * components/detail/Checkbox.tsx (no mixed state: a playlist row is on or off).
 */
@Composable
internal fun Checkbox(
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    accessibilityLabel: String,
    modifier: Modifier = Modifier,
    disabled: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.sm)
    PressableScale(
        onPress = { onChange(!checked) },
        enabled = !disabled,
        role = Role.Checkbox,
        shape = shape,
        modifier =
            modifier
                .size(MaglevTouch.min)
                .semantics {
                    contentDescription = accessibilityLabel
                    toggleableState = ToggleableState(checked)
                    if (disabled) disabled()
                },
    ) {
        Box(
            Modifier
                .size(20.dp)
                .alpha(if (disabled) 0.4f else 1f)
                .clip(shape)
                .background(if (checked) colors.accent else androidx.compose.ui.graphics.Color.Transparent)
                .border(1.dp, if (checked) colors.accent else colors.borderStrong, shape),
            contentAlignment = Alignment.Center,
        ) {
            if (checked) PixelIcon("check", size = 16.dp, color = colors.onAccent)
        }
    }
}

/** A labelled row of radio chips, the ChipGroup from SettingsParts.tsx: the group names itself once. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ChooseVideosChipGroup(
    label: String,
    options: List<Pair<PlaylistQuality, String>>,
    value: PlaylistQuality,
    onChange: (PlaylistQuality) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        modifier
            .selectableGroup()
            .semantics { contentDescription = label },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        KitText(label, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.base)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            options.forEach { (quality, text) ->
                Chip(
                    label = text,
                    selected = quality == value,
                    onPress = { if (quality != value) onChange(quality) },
                    role = ChipRole.Radio,
                )
            }
        }
    }
}

/**
 * The big primary button that becomes the progress bar of the thing it started: it squeezes
 * into a 6 dp indeterminate bar over 220 ms. Port of components/ui/MorphButton.tsx without the
 * stepped pixel frames (one smooth run, reduce motion jumps).
 */
@Composable
internal fun MorphButton(
    label: String,
    morphed: Boolean,
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
    disabled: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val reduce = rememberReduceMotion()
    val k by animateFloatAsState(
        targetValue = if (morphed) 1f else 0f,
        animationSpec = tween(if (reduce) 0 else KitMotion.base),
        label = "morph",
    )
    val shape = RoundedCornerShape(lerp(MaglevRadius.md, MaglevRadius.sm, k))
    val height = lerp(52.dp, 6.dp, k)
    PressableScale(
        onPress = onPress,
        enabled = !disabled && !morphed,
        shape = shape,
        modifier =
            modifier
                .fillMaxWidth()
                .semantics {
                    contentDescription = label
                    if (morphed) stateDescription = "Starting"
                    if (disabled) disabled()
                },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(height)
                .clip(shape)
                .background(if (morphed) colors.surfaceRaised else colors.accent)
                .border(1.dp, if (morphed) colors.border else colors.accent, shape),
            contentAlignment = Alignment.Center,
        ) {
            if (morphed) {
                ProgressBar(indeterminate = true, decorative = true, modifier = Modifier.fillMaxWidth())
            } else {
                KitText(
                    label,
                    type.bodyStrong,
                    colors.onAccent,
                    Modifier.padding(horizontal = MaglevSpacing.xl).a11yHidden(),
                    MaglevTypeSize.lg,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * One row of an arriving list: it slides in from the left in 150 ms, 20 ms after the row above,
 * for the first rows only; not arriving (or past the cap) shows it at once. The RN's
 * ArrivalSlide, with one smooth run instead of three hard steps.
 */
@Composable
internal fun ArrivalSlide(arriving: Boolean, index: Int, content: @Composable () -> Unit) {
    if (!arriving || index >= ARRIVAL_CAP) {
        content()
        return
    }
    val reduce = rememberReduceMotion()
    val enter = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        if (reduce) enter.snapTo(1f) else enter.animateTo(1f, tween(150, delayMillis = index * 20))
    }
    Box(
        Modifier.graphicsLayer {
            alpha = enter.value
            translationX = -ARRIVAL_SHIFT * (1f - enter.value)
        },
    ) {
        content()
    }
}

/** Rows past this show at once, like fileStaggerDelay's cap. */
private const val ARRIVAL_CAP = 12
private const val ARRIVAL_SHIFT = 20f

/**
 * A row's picture: 96 x 54, cover, with the plain surface block while it loads, when there is no
 * link and after an error. Hidden from screen readers (the checkbox beside it carries the row).
 *
 * The RN screen shows an Image with resizeMethod="resize". Here a small loader decodes the
 * picture downsampled to the row and keeps the last 32 in memory; there is no disk cache.
 */
@Composable
internal fun RowThumb(uri: String?, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.sm)
    var failed by remember(uri) { mutableStateOf<String?>(null) }
    var bitmap by remember(uri) { mutableStateOf(uri?.let { thumbCache.get(it) }) }
    LaunchedEffect(uri) {
        if (uri == null || failed == uri || bitmap != null) return@LaunchedEffect
        val loaded = withContext(Dispatchers.IO) { loadThumbnail(uri) }
        if (loaded == null) {
            failed = uri
        } else {
            thumbCache.put(uri, loaded)
            bitmap = loaded
        }
    }
    Box(
        modifier
            .clip(shape)
            .background(colors.surface)
            .border(1.dp, colors.border, shape)
            .kitHidden(),
    ) {
        val shown = bitmap
        if (shown != null) {
            Image(shown.asImageBitmap(), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
    }
}

private val thumbCache = object : LruCache<String, Bitmap>(32) {}

/** The picture at 2x the row's 96 x 54, downsampled while decoding so a big source never fills memory. */
private fun loadThumbnail(uri: String): Bitmap? =
    try {
        fun open(): java.io.InputStream {
            val conn = URL(uri).openConnection() as HttpURLConnection
            conn.connectTimeout = 10_000
            conn.readTimeout = 10_000
            return conn.inputStream
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open().use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (bounds.outWidth > 0 && bounds.outWidth / (sample * 2) >= 192) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        open().use { BitmapFactory.decodeStream(it, null, options) }
    } catch (_: Throwable) {
        null
    }

/** Keeps a decoration out of the accessibility tree without clearing what the parent merges. */
private fun Modifier.kitHidden(): Modifier = this.clearAndSetSemantics { }
