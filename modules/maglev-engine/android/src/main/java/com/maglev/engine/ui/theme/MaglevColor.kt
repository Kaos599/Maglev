package com.maglev.engine.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

/**
 * The colour half of the theme bridge: a 1:1 port of `ThemeColors`, `palettes`, `accents` and
 * `buildColors` from constants/theme.ts. Every value is copied from there; when the two disagree,
 * the TypeScript file is the source and this one has a bug.
 *
 * Screens use roles ([MaglevColors]) and never a hex literal, the same rule the React Native side has.
 */

/** Settings › Appearance › Mode. OLED and Dim are dark, Light is not. */
internal enum class MaglevMode { OLED, DIM, LIGHT }

/** Settings › Appearance › Accent. */
internal enum class MaglevAccent { LIME, CYAN, PINK, ORANGE, VIOLET, BLUE, AMBER, MINT }

/** Browser tab group dots, in Chrome's picker order. Only ever a dot next to the group's name or count. */
internal enum class MaglevGroupColor { BLUE, PURPLE, PINK, RED, ORANGE, YELLOW, GREEN, CYAN, GREY }

/** Every colour role a screen may use. Port of `ThemeColors`. */
@Immutable
internal data class MaglevColors(
    /** Whether this palette is a dark one (OLED and Dim are; Light is not), for art that picks a shade. */
    val dark: Boolean,
    val bg: Color,
    val surface: Color,
    val surfaceRaised: Color,
    val border: Color,
    val borderStrong: Color,
    /** Image edge: white 10% on dark themes, black 10% on light. */
    val outline: Color,
    val text: Color,
    val textMuted: Color,
    val textFaint: Color,
    val accent: Color,
    val onAccent: Color,
    val accentText: Color,
    val download: Color,
    val upload: Color,
    val paused: Color,
    val success: Color,
    val warning: Color,
    val danger: Color,
    val onDanger: Color,
    val overlay: Color,
    val focus: Color,
    val firstBg: Color,
    val firstFg: Color,
    val firstBorder: Color,
    val selBg: Color,
    val selBorder: Color,
    val groups: Map<MaglevGroupColor, Color>,
)

/**
 * Parses the colour strings constants/theme.ts produces: `#RRGGBB` or `rgba(r, g, b, a)`.
 * A malformed value throws at theme build time rather than drawing an invisible colour.
 */
internal fun maglevColor(value: String): Color {
    if (value.startsWith("#")) {
        val rgb = value.substring(1).toLong(16)
        return Color(0xFF000000L or rgb)
    }
    val parts = value.substringAfter('(').substringBefore(')').split(',').map { it.trim() }
    require(parts.size == 4) { "Unsupported colour: $value" }
    val alpha = parts[3].toFloat()
    return Color(parts[0].toInt(), parts[1].toInt(), parts[2].toInt()).copy(alpha = alpha)
}

/** The theme bases: page, surfaces and the colours that do not come from the accent. */
private data class Palette(
    val bg: String,
    val surface: String,
    val surfaceRaised: String,
    val border: String,
    val borderStrong: String,
    val outline: String,
    val text: String,
    val textMuted: String,
    val textFaint: String,
    val download: String,
    val upload: String,
    val paused: String,
    val success: String,
    val warning: String,
    val danger: String,
    val onDanger: String,
    val overlay: String,
    val dark: Boolean,
)

private val palettes: Map<MaglevMode, Palette> =
    mapOf(
        MaglevMode.OLED to
            Palette(
                bg = "#05070A", surface = "#0D1117", surfaceRaised = "#161B22",
                border = "#1F2937", borderStrong = "#6B7280", outline = "rgba(255, 255, 255, 0.1)",
                text = "#F3F4F6", textMuted = "#9CA3AF", textFaint = "#7D8590",
                download = "#00E5FF", upload = "#CCFF00", paused = "#8B949E",
                success = "#3DDC84", warning = "#FFB020", danger = "#FF4D79", onDanger = "#05070A",
                overlay = "rgba(0, 0, 0, 0.85)", dark = true,
            ),
        MaglevMode.DIM to
            Palette(
                bg = "#111317", surface = "#181B21", surfaceRaised = "#1F232A",
                border = "#2A2F38", borderStrong = "#6B7380", outline = "rgba(255, 255, 255, 0.1)",
                text = "#ECEEF1", textMuted = "#A3AAB5", textFaint = "#7F8793",
                download = "#00E5FF", upload = "#CCFF00", paused = "#9AA2AD",
                success = "#3DDC84", warning = "#FFB020", danger = "#FF4D79", onDanger = "#111317",
                overlay = "rgba(8, 9, 11, 0.85)", dark = true,
            ),
        MaglevMode.LIGHT to
            Palette(
                bg = "#F5F5F0", surface = "#FFFFFF", surfaceRaised = "#ECECE4",
                border = "#DAD9CF", borderStrong = "#85837A", outline = "rgba(0, 0, 0, 0.1)",
                text = "#15171A", textMuted = "#52555C", textFaint = "#6F7178",
                download = "#0369A1", upload = "#3F6212", paused = "#5F636B",
                success = "#15803D", warning = "#8A5200", danger = "#C71F4B", onDanger = "#FFFFFF",
                overlay = "rgba(21, 23, 26, 0.55)", dark = false,
            ),
    )

/** One accent: the bright brand value (dark modes) and the AA-safe darker one (light mode). */
private data class Accent(val bright: String, val deep: String, val deepText: String)

private val accents: Map<MaglevAccent, Accent> =
    mapOf(
        MaglevAccent.LIME to Accent(bright = "#CCFF00", deep = "#4D7C0F", deepText = "#3F6212"),
        MaglevAccent.CYAN to Accent(bright = "#00E5FF", deep = "#00697A", deepText = "#00697A"),
        MaglevAccent.PINK to Accent(bright = "#F864C8", deep = "#A8137F", deepText = "#A8137F"),
        MaglevAccent.ORANGE to Accent(bright = "#FF9F1C", deep = "#9A4F00", deepText = "#9A4F00"),
        MaglevAccent.VIOLET to Accent(bright = "#A78BFA", deep = "#6D28D9", deepText = "#6D28D9"),
        MaglevAccent.BLUE to Accent(bright = "#5B8CFF", deep = "#1D4ED8", deepText = "#1D4ED8"),
        MaglevAccent.AMBER to Accent(bright = "#FFC83D", deep = "#8A6100", deepText = "#8A6100"),
        MaglevAccent.MINT to Accent(bright = "#52F0B8", deep = "#0A7452", deepText = "#0A7452"),
    )

/** Dark and light value of each tab group dot. Grey is the theme's own textMuted. */
private val groupColors: Map<MaglevGroupColor, Pair<String, String>> =
    mapOf(
        MaglevGroupColor.BLUE to ("#5B8CFF" to "#1D4ED8"),
        MaglevGroupColor.PURPLE to ("#A78BFA" to "#6D28D9"),
        MaglevGroupColor.PINK to ("#F864C8" to "#A8137F"),
        MaglevGroupColor.RED to ("#FF6B57" to "#B42A12"),
        MaglevGroupColor.ORANGE to ("#FF9F1C" to "#9A4F00"),
        MaglevGroupColor.YELLOW to ("#FFC83D" to "#8A6100"),
        MaglevGroupColor.GREEN to ("#52F0B8" to "#0A7452"),
        MaglevGroupColor.CYAN to ("#22D3EE" to "#0E7490"),
    )

internal val DEFAULT_MODE: MaglevMode = MaglevMode.OLED
internal val DEFAULT_ACCENT: MaglevAccent = MaglevAccent.LIME

/**
 * The fill of one accent's swatch in Settings › Accent: the bright brand value on a dark
 * palette, the AA-safe deeper one on Light. Port of `accents[name].bright/deep`.
 */
internal fun accentSwatch(accent: MaglevAccent, dark: Boolean): Color {
    val a = accents.getValue(accent)
    return maglevColor(if (dark) a.bright else a.deep)
}

/** Builds the roles for one mode and accent. Port of `buildColors`. */
internal fun buildMaglevColors(
    mode: MaglevMode,
    accent: MaglevAccent,
    pureBlack: Boolean = false,
): MaglevColors {
    val p = palettes.getValue(mode)
    val a = accents.getValue(accent)
    val dark = p.dark
    val accentFill = maglevColor(if (dark) a.bright else a.deep)
    val lime = accent == MaglevAccent.LIME
    return MaglevColors(
        dark = dark,
        bg = maglevColor(if (pureBlack && mode == MaglevMode.OLED) "#000000" else p.bg),
        surface = maglevColor(if (pureBlack && mode == MaglevMode.OLED) "#07090D" else p.surface),
        surfaceRaised = maglevColor(p.surfaceRaised),
        border = maglevColor(p.border),
        borderStrong = maglevColor(p.borderStrong),
        outline = maglevColor(p.outline),
        text = maglevColor(p.text),
        textMuted = maglevColor(p.textMuted),
        textFaint = maglevColor(p.textFaint),
        accent = accentFill,
        onAccent = maglevColor(if (dark) "#05070A" else "#FFFFFF"),
        accentText = maglevColor(if (dark) a.bright else a.deepText),
        // A cyan accent would make "downloading" indistinguishable from the active state.
        download = maglevColor(
            if (accent == MaglevAccent.CYAN) (if (dark) "#5AA9FF" else "#1F5FBF") else p.download,
        ),
        upload = maglevColor(p.upload),
        paused = maglevColor(p.paused),
        success = maglevColor(p.success),
        warning = maglevColor(p.warning),
        danger = maglevColor(p.danger),
        onDanger = maglevColor(p.onDanger),
        overlay = maglevColor(p.overlay),
        focus = maglevColor(if (dark) "#00E5FF" else "#00697A"),
        // The "First" chip and the selected option card. Light mode uses a lime highlighter for lime only.
        firstBg = if (dark || !lime) accentFill.copy(alpha = 0.1f) else maglevColor("#D9F99D"),
        firstFg = if (dark || !lime) maglevColor(if (dark) a.bright else a.deepText) else maglevColor("#1A2E05"),
        firstBorder = accentFill,
        selBg = if (dark || !lime) accentFill.copy(alpha = 0.08f) else maglevColor("#F4FCE3"),
        selBorder = accentFill,
        groups = buildMap {
            for ((name, shades) in groupColors) put(name, maglevColor(if (dark) shades.first else shades.second))
            put(MaglevGroupColor.GREY, maglevColor(p.textMuted))
        },
    )
}
