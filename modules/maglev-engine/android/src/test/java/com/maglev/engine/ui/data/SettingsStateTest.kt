package com.maglev.engine.ui.data

import android.content.res.Configuration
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
        assertTrue(a.vibration)
        assertEquals("oled", a.savedMode)
    }

    @Test
    fun `system follows the phone`() {
        val settings = mapOf("appearance" to mapOf("mode" to "system"))
        val light = appearanceOf(settings, systemLight = true)
        assertEquals("light", light.mode)
        assertEquals("system", light.savedMode)
        assertEquals("oled", appearanceOf(settings, systemLight = false).mode)
    }

    @Test
    fun `the store re-resolves system when the phone theme changes`() {
        var light = false
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"system"}}}""")
        val store = SettingsStore(kv, systemLight = { light })
        store.reload()
        assertEquals("oled", store.appearance.value.mode)
        light = true
        store.onSystemThemeChanged()
        assertEquals("light", store.appearance.value.mode)
        assertEquals("system", store.appearance.value.savedMode)
        light = false
        store.reload()
        assertEquals("oled", store.appearance.value.mode)
    }

    @Test
    fun `the configuration night bit decides light`() {
        assertTrue(isSystemLightUiMode(Configuration.UI_MODE_NIGHT_NO))
        assertFalse(isSystemLightUiMode(Configuration.UI_MODE_NIGHT_YES))
        assertFalse(isSystemLightUiMode(Configuration.UI_MODE_NIGHT_UNDEFINED))
        assertTrue(isSystemLightUiMode(Configuration.UI_MODE_NIGHT_NO or Configuration.UI_MODE_TYPE_NORMAL))
    }

    @Test
    fun `a known mode is kept and an unknown one is oled`() {
        assertEquals("dim", appearanceOf(mapOf("appearance" to mapOf("mode" to "dim"))).mode)
        assertEquals("light", appearanceOf(mapOf("appearance" to mapOf("mode" to "light"))).mode)
        assertEquals("oled", appearanceOf(mapOf("appearance" to mapOf("mode" to "neon"))).mode)
        assertEquals("oled", appearanceOf(mapOf("appearance" to mapOf("mode" to "neon"))).savedMode)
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
    fun `vibration is on unless saved off`() {
        assertTrue(appearanceOf(emptyMap()).vibration)
        assertTrue(appearanceOf(mapOf("appearance" to mapOf("vibration" to true))).vibration)
        assertFalse(appearanceOf(mapOf("appearance" to mapOf("vibration" to false))).vibration)
        // migrateSettings only lets a real false turn it off.
        assertTrue(appearanceOf(mapOf("appearance" to mapOf("vibration" to "off"))).vibration)
    }

    @Test
    fun `the legacy pure black rule is not read`() {
        // migrateSettings fills a missing mode before ThemeContext, so its legacy branch is dead.
        val a = appearanceOf(mapOf("appearance" to mapOf("theme" to "PURE_OLED")))
        assertEquals("oled", a.mode)
        assertEquals("oled", a.savedMode)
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
        assertEquals("light", next.mode)
        assertEquals("cyan", next.accent)
        assertEquals("mono", next.fontStyle)
        assertEquals("light", next.savedMode)
        val written = settingsJson(saved, UiAppearance(mode = "light", accent = "cyan", fontStyle = "mono", modeChoice = "light"))
        assertTrue(written.contains("\"version\":3"))
        assertTrue(written.contains("\"onboarded\":true"))
        assertTrue(written.contains("\"listeningPort\":6881"))
    }

    @Test
    fun `a write overlays only the fields that changed`() {
        // Neither mode, fontStyle nor vibration is on disk: the read fills the defaults, but a
        // write of another field must not start saving them.
        val saved = """{"version":5,"settings":{"appearance":{"accent":"lime"}}}"""
        val current = appearanceOf(settingsBody(saved))
        val next = current.copy(accent = "cyan")
        val appearance = settingsBody(settingsJson(saved, next, current))["appearance"] as Map<*, *>
        assertEquals("cyan", appearance["accent"])
        assertFalse(appearance.containsKey("mode"))
        assertFalse(appearance.containsKey("fontStyle"))
        assertFalse(appearance.containsKey("vibration"))
        // A field that did change is written.
        val off = settingsBody(settingsJson(saved, current.copy(vibration = false), current))["appearance"] as Map<*, *>
        assertEquals(false, off["vibration"])
    }

    @Test
    fun `a system choice round-trips as system, never as the resolved mode`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"system","accent":"lime"}}}""")
        var light = true
        val store = SettingsStore(kv, systemLight = { light })
        store.reload()
        assertEquals("light", store.appearance.value.mode)
        store.updateAppearance { it.copy(accent = "pink") }
        assertTrue(kv.value!!.contains("\"mode\":\"system\""))
        assertFalse(kv.value!!.contains("\"mode\":\"light\""))
        light = false
        store.reload()
        assertEquals("oled", store.appearance.value.mode)
        // Picking a palette writes the palette.
        store.updateAppearance { it.withMode("dim", light) }
        assertTrue(kv.value!!.contains("\"mode\":\"dim\""))
    }

    @Test
    fun `a write keeps a change another store made since the last reload`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim","accent":"lime"}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertEquals("dim", store.appearance.value.mode)
        // The React Native store writes meanwhile (the cached copy in the holder is now stale).
        kv.value = """{"version":5,"settings":{"appearance":{"mode":"light","accent":"mint"}}}"""
        store.updateAppearance { it.copy(accent = "pink") }
        val written = appearanceOf(settingsBody(kv.value))
        assertEquals("light", written.mode)
        assertEquals("pink", written.accent)
    }

    @Test
    fun `a legacy payload keeps its shape`() {
        val legacy = """{"appearance":{"theme":"PURE_OLED","accent":"lime"}}"""
        val written = settingsJson(legacy, UiAppearance(accent = "cyan"))
        assertFalse(written.contains("\"settings\""))
        // The legacy theme is left as saved; migrateSettings ignores it once mode exists.
        assertTrue(written.contains("PURE_OLED"))
        assertTrue(written.contains("\"accent\":\"cyan\""))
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
        assertEquals("system", system.savedMode)
        val written = settingsJson("""{"version":5,"settings":{}}""", system)
        assertEquals("system", appearanceOf(settingsBody(written)).savedMode)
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
    fun `a legacy theme is left as saved and never read`() {
        val legacy = """{"appearance":{"theme":"PURE_OLED"}}"""
        val written = settingsJson(legacy, UiAppearance(accent = "cyan"))
        assertFalse(written.contains("\"settings\""))
        // The theme field keeps its value, but the appearance does not read it: migrateSettings fills mode first.
        assertTrue(written.contains("PURE_OLED"))
        assertFalse(appearanceOf(settingsBody(written)).pureBlack)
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
    fun `an unreadable kv keeps the last value and a failed write keeps the session's`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim"}}}""")
        val store = SettingsStore(kv)
        store.reload()
        store.updateAppearance { it.copy(accent = "cyan") }
        assertEquals("cyan", appearanceOf(settingsBody(kv.value)).accent)
        kv.failRead = true
        store.reload()
        assertEquals("dim", store.appearance.value.mode)
        store.updateAppearance { it.copy(accent = "violet") }
        assertEquals("violet", store.appearance.value.accent)
        kv.failRead = false
        kv.failWrite = true
        store.updateAppearance { it.copy(accent = "pink") }
        assertEquals("pink", store.appearance.value.accent)
        // Nothing was written: the payload still says cyan.
        assertEquals("cyan", appearanceOf(settingsBody(kv.value)).accent)
    }

    @Test
    @Test
    fun `notifications read the schema defaults and normalize like the store`() {
        assertEquals(UiNotifications("summary", false), notificationsOf(emptyMap()))
        assertEquals(
            UiNotifications("each", true),
            notificationsOf(mapOf("notifications" to mapOf("downloads" to "each", "bigOwn" to true))),
        )
        // MaglevSettingsStore: anything but 'each' is the summary, and bigOwn is on only when true.
        assertEquals("summary", notificationsOf(mapOf("notifications" to mapOf("downloads" to "many"))).downloads)
        assertEquals(false, notificationsOf(mapOf("notifications" to mapOf("bigOwn" to "yes"))).bigOwn)
    }

    @Test
    fun `a notifications write keeps the appearance and the rest of the payload`() {
        val saved =
            """{"version":5,"settings":{"appearance":{"mode":"dim"},"network":{"listeningPort":6881},"notifications":{"downloads":"summary","bigOwn":false,"extra":"kept"}}}"""
        val written = settingsJson(saved, notifications = UiNotifications(downloads = "each", bigOwn = true))
        val body = settingsBody(written)
        assertEquals(UiNotifications("each", true), notificationsOf(body))
        assertEquals("dim", appearanceOf(body).mode)
        assertEquals(6881, (body["network"] as Map<*, *>)["listeningPort"])
        assertEquals("kept", (body["notifications"] as Map<*, *>)["extra"])
        assertTrue(written.contains("\"version\":5"))
        // A write with no section changes nothing.
        assertEquals(written, settingsJson(written))
    }

    @Test
    fun `the store keeps notifications apart from appearance`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim"},"notifications":{"downloads":"each"}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertEquals("each", store.notifications.value.downloads)
        store.updateNotifications { it.copy(bigOwn = true) }
        assertEquals(UiNotifications("each", true), store.notifications.value)
        assertEquals("dim", store.appearance.value.mode)
        // The same value writes nothing.
        store.updateNotifications { it }
        assertEquals(1, kv.writes)
    }

    @Test
    fun `a notifications change reaches the service's copy`() {
        val seen = mutableListOf<UiNotifications>()
        val store = SettingsStore(MemoryKv(null)) { seen.add(it) }
        store.updateNotifications { it.copy(downloads = "each") }
        assertEquals(listOf(UiNotifications("each", false)), seen)
        // A no-op change writes nothing and reports nothing.
        store.updateNotifications { it }
        assertEquals(1, seen.size)
    }

    @Test
    fun `live updates are on only when granted`() {
        assertTrue(enginePermissionsOf(mapOf("liveUpdates" to "granted"))!!.liveUpdatesGranted)
        assertEquals(false, enginePermissionsOf(mapOf("liveUpdates" to "denied"))!!.liveUpdatesGranted)
        assertEquals(false, enginePermissionsOf(mapOf("liveUpdates" to "n/a"))!!.liveUpdatesGranted)
        // A failed answer is no answer, not a denial.
        assertEquals(null, enginePermissionsOf(mapOf("ok" to false)))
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

    @Test
    fun `a toggle transforms the payload on disk, not the cached copy`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim","accent":"lime","vibration":true}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertTrue(store.appearance.value.vibration)
        // Another writer flips it while this holder still has the old copy.
        kv.value = """{"version":5,"settings":{"appearance":{"mode":"dim","accent":"cyan","vibration":false}}}"""
        store.updateAppearance { it.copy(vibration = !it.vibration) }
        // The toggle read false from disk and turned it on; a stale read would have turned it off.
        assertTrue(appearanceOf(settingsBody(kv.value)).vibration)
        assertEquals("cyan", appearanceOf(settingsBody(kv.value)).accent)
    }

    @Test
    fun `picking system from a palette writes system, not the resolved mode`() {
        val kv = MemoryKv("""{"version":5,"settings":{"appearance":{"mode":"dim"}}}""")
        val store = SettingsStore(kv, systemLight = { true })
        store.reload()
        assertEquals("dim", store.appearance.value.savedMode)
        store.updateAppearance { it.withMode("system", true) }
        assertEquals("system", store.appearance.value.savedMode)
        assertEquals("light", store.appearance.value.mode)
        assertTrue(kv.value!!.contains("\"mode\":\"system\""))
        assertFalse(kv.value!!.contains("\"mode\":\"light\""))
    }

    @Test
    fun `two threads toggling never lose a change`() {
        val kv = ConcurrentKv("""{"version":5,"settings":{"appearance":{"vibration":true}}}""")
        val store = SettingsStore(kv)
        store.reload()
        val toggles = 25
        val threads = (1..2).map {
            Thread {
                repeat(toggles) {
                    store.updateAppearance {
                        // A gap between read and write: without the store's lock both threads
                        // read the same value and one toggle is lost.
                        Thread.sleep(1)
                        it.copy(vibration = !it.vibration)
                    }
                }
            }
        }
        threads.forEach { it.start() }
        threads.forEach { it.join(30_000) }
        // 50 toggles from true is true; a lost update flips the answer.
        assertTrue(store.appearance.value.vibration)
        assertTrue(appearanceOf(settingsBody(kv.value)).vibration)
    }

    private class MemoryKv(var value: String?) : SettingsKv {
        var writes = 0
            private set
        var failRead = false
        var failWrite = false

        override fun read(): String? {
            if (failRead) throw IllegalStateException("kv unavailable")
            return value
        }

        override fun write(value: String) {
            if (failWrite) throw IllegalStateException("disk full")
            this.value = value
            writes++
        }
    }

    /** A kv two threads can use: the store's lock, not this class, has to order the writes. */
    private class ConcurrentKv(private var stored: String?) : SettingsKv {
        val value: String?
            @Synchronized get() = stored

        @Synchronized
        override fun read(): String? = stored

        @Synchronized
        override fun write(value: String) {
            stored = value
        }
    }
}
