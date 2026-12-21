package com.maglev.engine.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The rest of the theme bridge: spacing, radius, touch target and the type slots from
 * constants/theme.ts, plus the CompositionLocal that hands colours and type to a screen.
 *
 * Screens read `MaglevTheme.colors` and `MaglevTheme.type`, exactly like the React Native
 * `useTheme()` and `type` spread.
 */

/** Spacing scale, in dp. Use these, not numbers. */
internal object MaglevSpacing {
    val xs: Dp = 4.dp
    val sm: Dp = 8.dp
    val md: Dp = 12.dp
    val lg: Dp = 16.dp
    val xl: Dp = 20.dp
    val xxl: Dp = 24.dp
    val xxxl: Dp = 32.dp
    val huge: Dp = 40.dp
}

/** Corner radii, in dp. */
internal object MaglevRadius {
    val sm: Dp = 6.dp
    val md: Dp = 10.dp
    val lg: Dp = 14.dp
    val xl: Dp = 20.dp
    val pill: Dp = 999.dp
}

/** The minimum interactive target. */
internal object MaglevTouch {
    val min: Dp = 44.dp
}

/** The font style from Settings › Interface. Applies live, to the UI only. */
internal enum class MaglevFontStyle {
    CLEAN,
    RETRO,
    MONO,
    ;

    /**
     * Advance of one telemetry glyph as a share of the font size, for fixed-width value slots
     * (`monoSlotWidth` in theme.ts). Inter's tabular digits average 0.6 em; Space Mono is 0.612.
     */
    val slotAdvance: Float
        get() = if (this == CLEAN) 0.6f else 0.612f
}

/** The only font sizes. `base` is body copy in sheets and dialogs; `display` is a hero number. */
internal object MaglevTypeSize {
    val xs: TextUnit = 11.sp
    val sm: TextUnit = 12.sp
    val md: TextUnit = 13.sp
    val base: TextUnit = 14.sp
    val lg: TextUnit = 15.sp
    val xl: TextUnit = 17.sp
    val xxl: TextUnit = 22.sp
    val display: TextUnit = 32.sp
}

/** The six semantic font slots. Screens spread a slot; they never name a font file. */
@Immutable
internal data class MaglevType(
    val heading: TextStyle,
    val body: TextStyle,
    val bodyStrong: TextStyle,
    val mono: TextStyle,
    val monoBold: TextStyle,
    val brand: TextStyle,
)

/**
 * The type slots for one font style.
 *
 * The real faces (Inter, Silkscreen, Space Mono) are not in the Android tree yet; the shared
 * Compose kit (U0.4) loads them from `res/font` and swaps these generic families for them. Until
 * then the sans/mono split and the weights keep a screen's layout honest, and the slots are the
 * only thing a screen reads, so the swap is one file.
 */
internal fun maglevType(style: MaglevFontStyle): MaglevType {
    val sans = FontFamily.SansSerif
    val mono = FontFamily.Monospace
    fun slot(family: FontFamily, weight: FontWeight = FontWeight.Normal, tabular: Boolean = false) =
        TextStyle(
            fontFamily = family,
            fontWeight = weight,
            fontFeatureSettings = if (tabular) "tnum" else null,
        )
    return when (style) {
        MaglevFontStyle.CLEAN ->
            MaglevType(
                heading = slot(sans, FontWeight.Bold),
                body = slot(sans),
                bodyStrong = slot(sans, FontWeight.SemiBold),
                mono = slot(sans, FontWeight.Medium, tabular = true),
                monoBold = slot(sans, FontWeight.SemiBold, tabular = true),
                brand = slot(mono),
            )
        MaglevFontStyle.RETRO ->
            MaglevType(
                heading = slot(mono),
                body = slot(sans),
                bodyStrong = slot(sans, FontWeight.SemiBold),
                mono = slot(mono, tabular = true),
                monoBold = slot(mono, FontWeight.Bold, tabular = true),
                brand = slot(mono),
            )
        MaglevFontStyle.MONO ->
            MaglevType(
                heading = slot(mono, FontWeight.Bold),
                body = slot(sans),
                bodyStrong = slot(sans, FontWeight.SemiBold),
                mono = slot(mono, tabular = true),
                monoBold = slot(mono, FontWeight.Bold, tabular = true),
                brand = slot(mono),
            )
    }
}

private val LocalMaglevColors =
    staticCompositionLocalOf { buildMaglevColors(DEFAULT_MODE, DEFAULT_ACCENT, false) }
private val LocalMaglevType = staticCompositionLocalOf { maglevType(MaglevFontStyle.CLEAN) }

/**
 * Whether a control may buzz. Settings › Vibration is the one preference behind it, and the
 * theme provides it so the kit never reads the settings itself.
 */
internal val LocalHapticsEnabled = staticCompositionLocalOf { true }

/** The theme's values inside a composition: `MaglevTheme.colors`, `MaglevTheme.type`. */
internal object MaglevTheme {
    val colors: MaglevColors
        @Composable @ReadOnlyComposable get() = LocalMaglevColors.current

    val type: MaglevType
        @Composable @ReadOnlyComposable get() = LocalMaglevType.current
}

/**
 * Provides one theme to the Compose layer. The host calls it around the current screen; the
 * settings bridge (U0.3) supplies the mode, accent and font style a person saved.
 */
@Composable
internal fun MaglevTheme(
    mode: MaglevMode = DEFAULT_MODE,
    accent: MaglevAccent = DEFAULT_ACCENT,
    fontStyle: MaglevFontStyle = MaglevFontStyle.CLEAN,
    pureBlack: Boolean = false,
    hapticsEnabled: Boolean = true,
    content: @Composable () -> Unit,
) {
    val colors = remember(mode, accent, pureBlack) { buildMaglevColors(mode, accent, pureBlack) }
    val type = remember(fontStyle) { maglevType(fontStyle) }
    CompositionLocalProvider(
        LocalMaglevColors provides colors,
        LocalMaglevType provides type,
        LocalHapticsEnabled provides hapticsEnabled,
        content = content,
    )
}
