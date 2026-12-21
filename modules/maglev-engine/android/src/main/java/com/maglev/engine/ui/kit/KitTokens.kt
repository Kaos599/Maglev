package com.maglev.engine.ui.kit

/**
 * The shared Compose kit's vocabulary and its pure decisions, ported from components/ui/.
 *
 * Nothing here imports Compose, so the whole file compiles and runs on a plain JVM (and the
 * decisions are checked by KitTokensTest against the React Native source's rules). The
 * composables in the other kit files read these values and never decide them again.
 */

/** How a press looks: `scale` shrinks the whole surface, `sink` moves it down 2 dp (bare pixel icons). */
internal enum class PressFeedback { Scale, Sink }

/** The haptic vocabulary of constants/haptics.ts. */
internal enum class MaglevHaptic { Select, Tap, Commit, Done, Warn, Fail }

internal enum class ButtonVariant { Primary, Secondary, Ghost, Danger, DangerFilled }

internal enum class ButtonSize { Md, Lg }

/** Text field sizes: `md` is 44 dp tall, `lg` is 48 dp (search boxes). */
internal enum class FieldSize { Md, Lg }

/** Which colour role a button's label and icon take. */
internal enum class ForegroundRole { OnAccent, Danger, AccentText, Text }

internal enum class BannerTone { Info, Warning, Danger, Success, Neutral }

internal enum class ProgressTone { Download, Seed, Paused, Error, Accent }

internal enum class ChipRole { Button, Radio, Tab }

internal enum class SubtitleTone { Danger }

internal enum class IconTone { Accent }

/** The role a list row's pressable takes. `None` is a row that cannot be pressed. */
internal enum class RowRole { None, Button, Radio }

/** Motion tokens from constants/theme.ts and components/motion/tokens.ts. */
internal object KitMotion {
    /** Pressed scale for rows and buttons. */
    const val pressScale: Float = 0.97f

    /** Finger down. */
    const val press: Int = 120

    /** Small fades (toggle knob). */
    const val fast: Int = 150

    /** Finger up. */
    const val release: Int = 160

    /** Focus or selection change. */
    const val focus: Int = 180

    /** One-shot entrance, bar fill. */
    const val base: Int = 220

    /** Anything leaving. */
    const val exit: Int = 120

    /** Whole dp a bare pixel icon moves on press, so it stays crisp. */
    const val sinkDp: Int = 2

    /** One cycle of an indeterminate bar. */
    const val sweep: Int = 2000

    /** The stagger between loading dots. */
    const val dotStep: Int = 160
}

/** Geometry of the toggle track (Toggle.tsx: W 44, H 26, KNOB 18, PAD 4). */
internal object ToggleGeometry {
    const val width: Int = 44
    const val height: Int = 26
    const val knob: Int = 18
    const val pad: Int = 4

    /** Where the knob sits when on: W - KNOB - PAD * 2 - 2. */
    const val knobOffset: Int = width - knob - pad * 2 - 2
}

/** The shortest gap between two presses, in dp, before a control's own layout gives it 44. */
internal const val MIN_TOUCH_DP: Int = 44

/**
 * The foreground role per variant, from Button.tsx:
 * primary and dangerFilled take onAccent, danger takes danger, ghost accentText, the rest text.
 */
internal fun buttonForeground(variant: ButtonVariant): ForegroundRole =
    when (variant) {
        ButtonVariant.Primary, ButtonVariant.DangerFilled -> ForegroundRole.OnAccent
        ButtonVariant.Danger -> ForegroundRole.Danger
        ButtonVariant.Ghost -> ForegroundRole.AccentText
        ButtonVariant.Secondary -> ForegroundRole.Text
    }

/** A loading button is inactive too: it cannot be pressed while it spins. */
internal fun buttonInactive(disabled: Boolean, loading: Boolean): Boolean = disabled || loading

/** `md` is the 44 dp touch target, `lg` is 52 (Button.tsx). */
internal fun buttonMinHeight(size: ButtonSize): Int = if (size == ButtonSize.Lg) 52 else MIN_TOUCH_DP

/** A stacked button keeps its label on one line. */
internal fun buttonLabelLines(stacked: Boolean): Int? = if (stacked) 1 else null

/** IconButton grows a 20 dp icon to 24 when it is selected, and leaves every other size alone. */
internal fun iconButtonSize(selected: Boolean, size: Int): Int = if (selected && size == 20) 24 else size

/** A badge over 99 reads 99+. */
internal fun badgeText(count: Int): String = if (count > 99) "99+" else count.toString()

/**
 * What a ListRow says to a screen reader. A pressable row adds its trailing value; a plain row
 * does not (it has none to show). The Experimental tag is spoken, not just drawn.
 */
internal fun listRowLabel(
    title: String,
    experimental: Boolean,
    value: String? = null,
    subtitle: String? = null,
    pressable: Boolean = false,
): String =
    listOfNotNull(title, if (experimental) "Experimental" else null, if (pressable) value else null, subtitle)
        .joinToString(", ")

/** A row with a selected flag is a radio; a pressable row without one is a button. */
internal fun listRowRole(selected: Boolean?, pressable: Boolean): RowRole =
    when {
        !pressable -> RowRole.None
        selected != null -> RowRole.Radio
        else -> RowRole.Button
    }

/** The count is part of the name, so TalkBack says "Videos, 12", not "Videos" then 12. */
internal fun chipLabel(label: String, count: Int?): String = if (count != null) "$label, $count" else label

/** Banner tone to the Pixelarticons name it draws (Banner.tsx ICONS). */
internal fun bannerIcon(tone: BannerTone): String =
    when (tone) {
        BannerTone.Info -> "about"
        BannerTone.Warning, BannerTone.Danger -> "warning"
        BannerTone.Success -> "check"
        BannerTone.Neutral -> "about"
    }

/** A title longer than this starts with its button under it, never flashing the one-row layout first. */
internal const val BANNER_INLINE_MAX_CHARS: Int = 90

/** In the one-row layout the title may take two lines next to the button. */
internal const val BANNER_INLINE_MAX_LINES: Int = 2

/** With `actionBeside`, the body may take three lines next to the button. */
internal const val BANNER_BESIDE_MAX_BODY_LINES: Int = 3

/**
 * The one-row layout: a short title with one button and no body, or a body that stays beside it.
 * A long title, an extra action or a title that already wrapped keeps the button under the text.
 */
internal fun bannerInline(
    hasAction: Boolean,
    hasBody: Boolean,
    actionBeside: Boolean,
    hasExtraAction: Boolean,
    titleLength: Int,
    stacked: Boolean,
): Boolean = hasAction && (!hasBody || actionBeside) && !hasExtraAction && titleLength <= BANNER_INLINE_MAX_CHARS && !stacked

/** 0..1, and an unknown (NaN, infinite) amount reads as 0, never as a full bar. */
internal fun progressClamp(progress: Float): Float = if (!progress.isFinite()) 0f else progress.coerceIn(0f, 1f)

/** translateX for a full-width fill clipped by its track: 0 is full, -width is empty (theme.ts). */
internal fun fillTranslateX(progress: Float, width: Float): Float {
    val missing = 1f - progressClamp(progress)
    // A full bar translates by 0, not -0, so an equality check on the value reads true.
    return if (missing == 0f) 0f else -missing * maxOf(0f, width)
}

/**
 * A value along a keyframe track, like React Native's interpolate: xs ascending, ys the output at
 * each stop, clamped at both ends. The indeterminate bar and the empty-block entrance use it.
 */
internal fun piecewise(value: Float, xs: List<Float>, ys: List<Float>): Float {
    require(xs.size == ys.size && xs.size >= 2) { "piecewise needs matching stops" }
    if (value <= xs.first()) return ys.first()
    for (i in 1 until xs.size) {
        if (value <= xs[i]) {
            val span = xs[i] - xs[i - 1]
            val t = if (span == 0f) 0f else (value - xs[i - 1]) / span
            return ys[i - 1] + (ys[i] - ys[i - 1]) * t
        }
    }
    return ys.last()
}

/** How far [value] is through the [from]..[to] stretch, 0..1: one phase of a staged entrance. */
internal fun phase(value: Float, from: Float, to: Float): Float =
    if (to == from) 0f else ((value - from) / (to - from)).coerceIn(0f, 1f)

// ---------------------------------------------------------------------------------------------
// Text selection: the accent, see-through, at the strongest step that keeps selected text at
// 4.5:1 (selectionOpacity in constants/theme.ts). Plain RGB ints, so this runs off-device.
// ---------------------------------------------------------------------------------------------

/** WCAG relative luminance of an 0xRRGGBB colour. */
internal fun luminance(rgb: Int): Double {
    fun channel(shift: Int): Double {
        val v = ((rgb shr shift) and 0xFF) / 255.0
        return if (v <= 0.03928) v / 12.92 else Math.pow((v + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
}

/** WCAG contrast ratio between two 0xRRGGBB colours. */
internal fun contrast(a: Int, b: Int): Double {
    val x = luminance(a)
    val y = luminance(b)
    return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05)
}

/** [foreground] laid over [background] at [alpha], as 0xRRGGBB (what the screen shows). */
internal fun blend(foreground: Int, background: Int, alpha: Float): Int {
    fun channel(shift: Int): Int =
        Math.round(((foreground shr shift) and 0xFF) * alpha + ((background shr shift) and 0xFF) * (1 - alpha))
    return (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
}

/**
 * How opaque the text-selection highlight is: the strongest step, up to 55%, that keeps selected
 * text at 4.5:1 on both the page and the surface. Port of selectionOpacity from theme.ts.
 */
internal fun selectionOpacity(accent: Int, text: Int, surface: Int, background: Int): Float {
    var alpha = 0.55f
    while (alpha > 0.2f) {
        val onSurface = contrast(text, blend(accent, surface, alpha)) >= 4.5
        val onBackground = contrast(text, blend(accent, background, alpha)) >= 4.5
        if (onSurface && onBackground) return alpha
        alpha = Math.round((alpha - 0.05f) * 100) / 100f
    }
    return 0.2f
}
