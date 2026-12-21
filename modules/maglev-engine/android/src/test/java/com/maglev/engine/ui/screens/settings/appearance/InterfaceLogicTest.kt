package com.maglev.engine.ui.screens.settings.appearance

import com.maglev.engine.ui.data.TabId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The pure decisions of Settings › Interface: the same words and the same fallbacks as
 * app/settings/interface.tsx, constants/copy.ts and DensitySheet.tsx.
 */
class InterfaceLogicTest {
    @Test
    fun `system follows the phone and an unknown mode is oled`() {
        assertEquals("light", resolveMode("system", systemLight = true))
        assertEquals("oled", resolveMode("system", systemLight = false))
        assertEquals("dim", resolveMode("dim", systemLight = true))
        assertEquals("oled", resolveMode("neon", systemLight = false))
    }

    @Test
    fun `the download page row says what each density adds`() {
        assertEquals("Compact: speed and time left", densityRow("COMPACT").line)
        assertEquals("Download page look, Compact, speed and time left", densityRow("COMPACT").spoken)
        assertEquals("Detailed: adds amounts, connections and timing", densityRow("VERBOSE").line)
        assertEquals("Download page look, Detailed, adds amounts, connections and timing", densityRow("VERBOSE").spoken)
        // An unknown saved value reads as Compact.
        assertEquals(densityRow("COMPACT"), densityRow("TINY"))
    }

    @Test
    fun `a density card is found and the chosen one says selected`() {
        val compact = densityOption("COMPACT")!!
        assertEquals("Compact", compact.name)
        assertEquals("Compact, speed and time left", densityCardLabel(compact, selected = false))
        assertEquals("Compact, speed and time left, selected", densityCardLabel(compact, selected = true))
        assertNull(densityOption("TINY"))
    }

    @Test
    fun `a line count reads as its chip`() {
        assertEquals("1", nameLinesLabel(1))
        assertEquals("2", nameLinesLabel(2))
        assertEquals("3", nameLinesLabel(3))
        assertEquals("Full name", nameLinesLabel(0))
        // An unknown count reads as the default.
        assertEquals("2", nameLinesLabel(9))
    }

    @Test
    fun `the font cards use the RN icons, sample and spoken text`() {
        assertEquals("interface", fontIcon("clean"))
        assertEquals("grid", fontIcon("retro"))
        assertEquals("file", fontIcon("mono"))
        assertEquals("Big Buck Bunny 1080p · 691 MB", fontSample())
        val clean = InterfaceCopy.fontOptions.first { it.value == "clean" }
        assertEquals("Clean. Smooth and easy to read.", fontCardLabel(clean))
    }

    @Test
    fun `every tab has its copy`() {
        for (id in TabId.entries) assertEquals(InterfaceCopy.tabNames[id], tabName(id))
        assertEquals("Transfers moved to position 1 of 6", InterfaceCopy.movedAnnouncement("Transfers", 0, 6))
        assertEquals("Position 2 of 6", InterfaceCopy.tabPosition(2, 6))
        assertEquals("Reorder Transfers, position 1 of 6", InterfaceCopy.reorderGrip("Transfers", 0, 6))
        assertEquals("Teal app icon, selected", InterfaceCopy.appIconA11y("Teal", true))
        assertEquals("Teal app icon", InterfaceCopy.appIconA11y("Teal", false))
    }
}
