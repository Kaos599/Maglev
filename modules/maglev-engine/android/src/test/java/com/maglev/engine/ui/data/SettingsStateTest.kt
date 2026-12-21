package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The appearance rules against context/ThemeContext.tsx and the defaults against
 * MaglevSettings.types.ts, plus the read-modify-write of the one saved payload.
 */
class SettingsStateTest {
    @Test
    fun `an empty body reads every default`() {
        val a = appearanceOf(emptyMap())
        assertEquals("oled", a.mode)
        assertEquals("lime", a.accent)
        assertEquals("clean", a.fontStyle)
        assertFalse(a.pureBlack)
    }

    @Test
    fun `system follows the phone`() {
        val settings = mapOf("appearance" to mapOf("mode" to "system"))
        assertEquals("light", appearanceOf(settings, systemLight = true).mode)
        assertEquals("oled", appearanceOf(settings, systemLight = false).mode)
    }

    @Test
    fun `a known mode is kept and an unknown one is oled`() {
        assertEquals("dim", appearanceOf(mapOf("appearance" to mapOf("mode" to "dim"))).mode)
        assertEquals("light", appearanceOf(mapOf("appearance" to mapOf("mode" to "light"))).mode)
        assertEquals("oled", appearanceOf(mapOf("appearance" to mapOf("mode" to "neon"))).mode)
    }

    @Test
    fun `an unknown accent or font falls back`() {
        val a = appearanceOf(mapOf("appearance" to mapOf("accent" to "chartreuse", "fontStyle" to "serif")))
        assertEquals("lime", a.accent)
        assertEquals("clean", a.fontStyle)
        assertEquals("mint", appearanceOf(mapOf("appearance" to mapOf("accent" to "mint"))).accent)
        assertEquals("retro", appearanceOf(mapOf("appearance" to mapOf("fontStyle" to "retro"))).fontStyle)
    }

    @Test
    fun `pure black is only the legacy pair`() {
        assertTrue(appearanceOf(mapOf("appearance" to mapOf("theme" to "PURE_OLED"))).pureBlack)
        // A saved mode wins: the legacy theme is no longer read.
        assertFalse(appearanceOf(mapOf("appearance" to mapOf("theme" to "PURE_OLED", "mode" to "oled"))).pureBlack)
        assertFalse(appearanceOf(mapOf("appearance" to mapOf("theme" to "TACTICAL_DARK"))).pureBlack)
    }

    @Test
    fun `the body is read from the envelope or a legacy payload`() {
        assertEquals("dim", settingsBody("""{"version":5,"settings":{"appearance":{"mode":"dim"}}}""")["appearance"].let { (it as Map<*, *>)["mode"] })
        assertEquals("dim", settingsBody("""{"appearance":{"mode":"dim"}}""")["appearance"].let { (it as Map<*, *>)["mode"] })
        assertTrue(settingsBody(null).isEmpty())
        assertTrue(settingsBody("not json").isEmpty())
    }

    @Test
    fun `a write keeps every other field and the version`() {
        val saved = """{"version":3,"settings":{"onboarded":true,"appearance":{"mode":"oled","accent":"lime","fontStyle":"clean"},"network":{"listeningPort":6881}}}"""
        val next = appearanceOf(settingsBody(settingsJson(saved, UiAppearance(mode = "light", accent = "cyan", fontStyle = "mono", modeChoice = "light"))))
        assertEquals(UiAppearance(mode = "light", accent = "cyan", fontStyle = "mono", modeChoice = "light"), next)
        val written = settingsJson(saved, UiAppearance(mode = "light", accent = "cyan", fontStyle = "mono", modeChoice = "light"))
        assertTrue(written.contains("\"version\":3"))
        assertTrue(written.contains("\"onboarded\":true"))
        assertTrue(written.contains("\"listeningPort\":6881"))
    }

    @Test
    fun `the phone's scheme is read from uiMode`() {
        // Configuration.UI_MODE_NIGHT_NO = 0x10, UI_MODE_NIGHT_YES = 0x20, mask 0x30.
        assertTrue(isSystemLight(0x10))
        assertFalse(isSystemLight(0x20))
        // Other uiMode bits (the type of device) do not matter.
        assertTrue(isSystemLight(0x11))
        assertFalse(isSystemLight(0x21))
    }

    @Test
    fun `the mode is saved as chosen, not as it resolved`() {
        // System follows the phone for the theme, but the choice stays System for Settings.
        val system = appearanceOf(mapOf("appearance" to mapOf("mode" to "system")), systemLight = true)
        assertEquals("light", system.mode)
        assertEquals("system", system.modeChoice)
        val written = settingsJson("""{"version":5,"settings":{}}""", system)
        assertEquals("system", appearanceOf(settingsBody(written)).modeChoice)
    }

    @Test
    fun `the display switches read the schema defaults`() {
        val a = appearanceOf(emptyMap())
        assertEquals("COMPACT", a.telemetryDensity)
        assertFalse(a.showSpeedTotals)
        assertTrue(a.swipeActions)
        assertTrue(a.showFileIcons)
        assertTrue(a.vibration)
        val saved = appearanceOf(
            mapOf(
                "appearance" to
                    mapOf(
                        "telemetryDensity" to "VERBOSE",
                        "showSpeedTotals" to true,
                        "swipeActions" to false,
                        "showFileIcons" to false,
                        "vibration" to false,
                    ),
            ),
        )
        assertEquals("VERBOSE", saved.telemetryDensity)
        assertTrue(saved.showSpeedTotals)
        assertFalse(saved.swipeActions)
        assertFalse(saved.showFileIcons)
        assertFalse(saved.vibration)
        // An unknown density falls back; the booleans only accept a real boolean.
        val odd = appearanceOf(mapOf("appearance" to mapOf("telemetryDensity" to "TINY", "vibration" to "no")))
        assertEquals("COMPACT", odd.telemetryDensity)
        assertTrue(odd.vibration)
    }

    @Test
    fun `a legacy payload keeps its shape and its legacy theme until replaced`() {
        val legacy = """{"appearance":{"theme":"PURE_OLED"}}"""
        val written = settingsJson(legacy, UiAppearance(pureBlack = true))
        assertFalse(written.contains("\"settings\""))
        assertTrue(written.contains("PURE_OLED"))
        // Turning pure black off puts the legacy field back to the schema default.
        val off = settingsJson(legacy, UiAppearance(pureBlack = false))
        assertTrue(off.contains("TACTICAL_DARK"))
    }

    @Test
    fun `the store reloads and writes through its kv`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim","accent":"pink"}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertEquals("dim", store.appearance.value.mode)
        assertEquals("pink", store.appearance.value.accent)

        store.updateAppearance { it.copy(accent = "mint") }
        assertEquals("mint", store.appearance.value.accent)
        assertEquals(1, kv.writes)
        assertEquals("mint", appearanceOf(settingsBody(kv.value)).accent)
        // The mode it did not touch is still there.
        assertEquals("dim", appearanceOf(settingsBody(kv.value)).mode)

        // The same value writes nothing.
        store.updateAppearance { it }
        assertEquals(1, kv.writes)
    }

    @Test
    fun `power reads the schema defaults and the saved values`() {
        val defaults = powerOf(emptyMap())
        assertFalse(defaults.downloadOnlyWhileCharging)
        assertEquals(20, defaults.batteryCutoffThreshold)
        val saved = powerOf(mapOf("power" to mapOf("downloadOnlyWhileCharging" to true, "batteryCutoffThreshold" to 42)))
        assertTrue(saved.downloadOnlyWhileCharging)
        assertEquals(42, saved.batteryCutoffThreshold)
        // A mistyped field is the default, as the React Native read falls back.
        val odd = powerOf(mapOf("power" to mapOf("downloadOnlyWhileCharging" to "yes", "batteryCutoffThreshold" to "low")))
        assertFalse(odd.downloadOnlyWhileCharging)
        assertEquals(20, odd.batteryCutoffThreshold)
    }

    @Test
    fun `a power write keeps appearance and every other field`() {
        val saved = """{"version":5,"settings":{"appearance":{"mode":"dim","accent":"pink"},"network":{"listeningPort":6881}}}"""
        val written = powerJson(saved, UiPower(downloadOnlyWhileCharging = true, batteryCutoffThreshold = 0))
        val body = settingsBody(written)
        assertEquals("dim", appearanceOf(body).mode)
        assertEquals("pink", appearanceOf(body).accent)
        assertEquals(UiPower(downloadOnlyWhileCharging = true, batteryCutoffThreshold = 0), powerOf(body))
        assertTrue(written.contains("\"listeningPort\":6881"))
        // Power fields the screen does not know are kept.
        val extra = powerJson("""{"power":{"autoExitOnComplete":true,"batteryCutoffThreshold":20}}""", UiPower(batteryCutoffThreshold = 35))
        assertTrue(extra.contains("\"autoExitOnComplete\":true"))
        assertEquals(35, powerOf(settingsBody(extra)).batteryCutoffThreshold)
        // A legacy body keeps its shape: no envelope is invented.
        assertTrue(!powerJson("""{"appearance":{"theme":"PURE_OLED"}}""", UiPower()).contains("\"settings\""))
    }

    @Test
    fun `the store writes power once and reads it back`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim"},"power":{"batteryCutoffThreshold":20}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertEquals(20, store.power.value.batteryCutoffThreshold)
        store.updatePower { it.copy(batteryCutoffThreshold = 45) }
        assertEquals(45, store.power.value.batteryCutoffThreshold)
        assertEquals(1, kv.writes)
        assertEquals(45, powerOf(settingsBody(kv.value)).batteryCutoffThreshold)
        // The appearance it did not touch is still there.
        assertEquals("dim", appearanceOf(settingsBody(kv.value)).mode)
        // The same value writes nothing.
        store.updatePower { it }
        assertEquals(1, kv.writes)
    }

    private class MemoryKv(var value: String?) : SettingsKv {
        var writes = 0
            private set

        override fun read(): String? = value

        override fun write(value: String) {
            this.value = value
            writes++
        }
    }
}
