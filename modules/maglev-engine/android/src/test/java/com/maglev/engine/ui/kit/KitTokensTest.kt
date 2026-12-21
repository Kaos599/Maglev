package com.maglev.engine.ui.kit

import androidx.compose.ui.graphics.toArgb
import com.maglev.engine.ui.theme.MaglevAccent
import com.maglev.engine.ui.theme.MaglevMode
import com.maglev.engine.ui.theme.buildMaglevColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure decisions of the shared Compose kit, against the rules of components/ui/*.tsx.
 * The geometry, labels and roles are exact; the selection opacity is checked by the property
 * theme.ts states (4.5:1 on both surfaces, at the strongest step that keeps it), not by a
 * copied number, so a theme change cannot silently make the highlight unreadable.
 */
class KitTokensTest {
    private fun rgb(color: Int): Int = color and 0xFFFFFF

    @Test
    fun `button foreground follows the variant`() {
        assertEquals(ForegroundRole.OnAccent, buttonForeground(ButtonVariant.Primary))
        assertEquals(ForegroundRole.OnAccent, buttonForeground(ButtonVariant.DangerFilled))
        assertEquals(ForegroundRole.Danger, buttonForeground(ButtonVariant.Danger))
        assertEquals(ForegroundRole.AccentText, buttonForeground(ButtonVariant.Ghost))
        assertEquals(ForegroundRole.Text, buttonForeground(ButtonVariant.Secondary))
    }

    @Test
    fun `a loading button is inactive`() {
        assertTrue(buttonInactive(disabled = true, loading = false))
        assertTrue(buttonInactive(disabled = false, loading = true))
        assertFalse(buttonInactive(disabled = false, loading = false))
    }

    @Test
    fun `button sizes and label lines`() {
        assertEquals(44, buttonMinHeight(ButtonSize.Md))
        assertEquals(52, buttonMinHeight(ButtonSize.Lg))
        assertEquals(1, buttonLabelLines(stacked = true))
        assertNull(buttonLabelLines(stacked = false))
    }

    @Test
    fun `icon button only grows a selected 20 dp icon`() {
        assertEquals(24, iconButtonSize(selected = true, size = 20))
        assertEquals(16, iconButtonSize(selected = true, size = 16))
        assertEquals(20, iconButtonSize(selected = false, size = 20))
    }

    @Test
    fun `badges cap at 99 plus`() {
        assertEquals("7", badgeText(7))
        assertEquals("99", badgeText(99))
        assertEquals("99+", badgeText(100))
    }

    @Test
    fun `list row label includes the value only when pressable`() {
        assertEquals("Wi-Fi, On", listRowLabel("Wi-Fi", experimental = false, value = "On", pressable = true))
        assertEquals("Wi-Fi", listRowLabel("Wi-Fi", experimental = false, value = "On", pressable = false))
        assertEquals("Labs, Experimental, May change", listRowLabel("Labs", experimental = true, subtitle = "May change"))
    }

    @Test
    fun `list row role`() {
        assertEquals(RowRole.None, listRowRole(selected = null, pressable = false))
        assertEquals(RowRole.Button, listRowRole(selected = null, pressable = true))
        assertEquals(RowRole.Radio, listRowRole(selected = true, pressable = true))
        assertEquals(RowRole.Radio, listRowRole(selected = false, pressable = true))
    }

    @Test
    fun `chip label carries the count`() {
        assertEquals("Videos, 12", chipLabel("Videos", 12))
        assertEquals("Videos", chipLabel("Videos", null))
    }

    @Test
    fun `banner icon per tone`() {
        assertEquals("about", bannerIcon(BannerTone.Info))
        assertEquals("warning", bannerIcon(BannerTone.Warning))
        assertEquals("warning", bannerIcon(BannerTone.Danger))
        assertEquals("check", bannerIcon(BannerTone.Success))
        assertEquals("about", bannerIcon(BannerTone.Neutral))
    }

    @Test
    fun `banner one-row layout`() {
        assertTrue(bannerInline(hasAction = true, hasBody = false, actionBeside = false, hasExtraAction = false, titleLength = 20, stacked = false))
        assertFalse(bannerInline(hasAction = true, hasBody = true, actionBeside = false, hasExtraAction = false, titleLength = 20, stacked = false))
        assertTrue(bannerInline(hasAction = true, hasBody = true, actionBeside = true, hasExtraAction = false, titleLength = 20, stacked = false))
        assertFalse(bannerInline(hasAction = true, hasBody = false, actionBeside = false, hasExtraAction = true, titleLength = 20, stacked = false))
        assertFalse(bannerInline(hasAction = true, hasBody = false, actionBeside = false, hasExtraAction = false, titleLength = 91, stacked = false))
        assertFalse(bannerInline(hasAction = true, hasBody = false, actionBeside = false, hasExtraAction = false, titleLength = 20, stacked = true))
    }

    @Test
    fun `progress is clamped and translated`() {
        assertEquals(0f, progressClamp(-1f), 0f)
        assertEquals(1f, progressClamp(2f), 0f)
        assertEquals(0f, progressClamp(Float.NaN), 0f)
        assertEquals(0.42f, progressClamp(0.42f), 0f)
        assertEquals(0f, fillTranslateX(1f, 100f), 0f)
        assertEquals(-100f, fillTranslateX(0f, 100f), 0f)
        assertEquals(-50f, fillTranslateX(0.5f, 100f), 0f)
    }

    @Test
    fun `piecewise and phase`() {
        assertEquals(30f, piecewise(0.3f, listOf(0f, 0.6f, 1f), listOf(-40f, 100f, 100f)), 0f)
        assertEquals(5f, piecewise(-1f, listOf(0f, 1f), listOf(5f, 9f)), 0f)
        assertEquals(9f, piecewise(2f, listOf(0f, 1f), listOf(5f, 9f)), 0f)
        assertEquals(0.625f, phase(0.5f, 0f, 0.8f), 0f)
        assertEquals(0f, phase(0.1f, 0.2f, 1f), 0f)
        assertEquals(1f, phase(2f, 0.2f, 1f), 0f)
    }

    @Test
    fun `toggle knob travel`() {
        assertEquals(44, ToggleGeometry.width)
        assertEquals(26, ToggleGeometry.height)
        assertEquals(18, ToggleGeometry.knob)
        assertEquals(16, ToggleGeometry.knobOffset)
    }

    @Test
    fun `selection highlight keeps text readable at the strongest step`() {
        for (mode in MaglevMode.values()) {
            for (accent in MaglevAccent.values()) {
                val c = buildMaglevColors(mode, accent)
                val accentRgb = rgb(c.accent.toArgb())
                val text = rgb(c.text.toArgb())
                val surface = rgb(c.surface.toArgb())
                val bg = rgb(c.bg.toArgb())
                val alpha = selectionOpacity(accentRgb, text, surface, bg)
                val name = "$mode/$accent"
                assertTrue("$name: alpha in 0.2..0.55", alpha in 0.2f..0.55f)
                assertTrue("$name: text on surface", contrast(text, blend(accentRgb, surface, alpha)) >= 4.5)
                assertTrue("$name: text on page", contrast(text, blend(accentRgb, bg, alpha)) >= 4.5)
                // One step stronger must break the rule (or already be the ceiling).
                if (alpha < 0.55f) {
                    val stronger = alpha + 0.05f
                    val breaks =
                        contrast(text, blend(accentRgb, surface, stronger)) < 4.5 ||
                            contrast(text, blend(accentRgb, bg, stronger)) < 4.5
                    assertTrue("$name: $alpha is the strongest safe step", breaks)
                }
            }
        }
    }
}
