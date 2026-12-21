package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The downloads screen's fields against MaglevSettings.types.ts and the React Native hooks
 * (utils/prefs/linkDownloads.ts, utils/prefs/clipboard.ts), plus the read-modify-write of the
 * one saved payload and the auxiliary prefs store.
 */
class DownloadsStateTest {
    @Test
    fun `an empty body reads every default`() {
        val d = downloadsOf(emptyMap())
        assertEquals(UiDownloads(), d)
        assertFalse(d.addWithoutAsking)
        assertFalse(d.autoExitOnComplete)
        assertTrue(d.resumeAfterRestart)
        assertEquals("after", d.autoRetry)
        assertEquals(5, d.autoRetryDelayMin)
        assertFalse(d.autoRetryAlways)
    }

    @Test
    fun `the three sections fill the screen's fields`() {
        val body =
            mapOf(
                "storage" to mapOf("addWithoutAsking" to true),
                "power" to mapOf("autoExitOnComplete" to true, "resumeAfterRestart" to false),
                "bandwidth" to mapOf("autoRetry" to "off", "autoRetryDelayMin" to 90, "autoRetryAlways" to true),
            )
        assertEquals(
            UiDownloads(addWithoutAsking = true, autoExitOnComplete = true, resumeAfterRestart = false, autoRetry = "off", autoRetryDelayMin = 90, autoRetryAlways = true),
            downloadsOf(body),
        )
    }

    @Test
    fun `an unknown retry mode or wait falls back as the store normalizes`() {
        val odd = mapOf("bandwidth" to mapOf("autoRetry" to "sometimes", "autoRetryDelayMin" to 1441))
        assertEquals("after", downloadsOf(odd).autoRetry)
        assertEquals(5, downloadsOf(odd).autoRetryDelayMin)
        // A saved 1440 (one day) is valid; 0 is not a wait, it is Off.
        assertEquals(1440, downloadsOf(mapOf("bandwidth" to mapOf("autoRetryDelayMin" to 1440))).autoRetryDelayMin)
        assertEquals(5, downloadsOf(mapOf("bandwidth" to mapOf("autoRetryDelayMin" to 0))).autoRetryDelayMin)
        // A non-boolean switch keeps its default (Resume after restart is on by default).
        assertTrue(downloadsOf(mapOf("power" to mapOf("resumeAfterRestart" to "no"))).resumeAfterRestart)
    }

    @Test
    fun `a write keeps every other field and the version`() {
        val saved = """{"version":4,"settings":{"onboarded":true,"power":{"batteryCutoffThreshold":15},"bandwidth":{"downloadLimitBytesPerSec":2048},"network":{"wifiOnly":true}}}"""
        val written = downloadsJson(saved, UiDownloads(addWithoutAsking = true, autoRetry = "off", autoRetryDelayMin = 30))
        assertTrue(written.contains("\"version\":4"))
        assertTrue(written.contains("\"onboarded\":true"))
        assertTrue(written.contains("\"batteryCutoffThreshold\":15"))
        assertTrue(written.contains("\"downloadLimitBytesPerSec\":2048"))
        assertTrue(written.contains("\"wifiOnly\":true"))
        val read = downloadsOf(settingsBody(written))
        assertTrue(read.addWithoutAsking)
        assertEquals("off", read.autoRetry)
        assertEquals(30, read.autoRetryDelayMin)
    }

    @Test
    fun `a legacy body keeps its shape`() {
        val written = downloadsJson("""{"power":{"autoExitOnComplete":false}}""", UiDownloads(autoExitOnComplete = true))
        assertFalse(written.contains("\"settings\""))
        assertFalse(written.contains("\"version\""))
        assertTrue(downloadsOf(settingsBody(written)).autoExitOnComplete)
    }

    @Test
    fun `link counts accept only the offered values`() {
        assertEquals(LinkDownloadPrefs(), linkPrefsOf(null))
        assertEquals(LinkDownloadPrefs(downloadParts = 4, streamChunks = 12), linkPrefsOf("""{"downloadParts":4,"streamChunks":12}"""))
        // An unknown count or a missing field is the default, as normalize() reads it.
        assertEquals(LinkDownloadPrefs(downloadParts = 8, streamChunks = 6), linkPrefsOf("""{"downloadParts":5,"streamChunks":"9"}"""))
        assertEquals(8, normalizeDownloadParts(null))
        assertEquals(32, normalizeDownloadParts(32))
        assertEquals(6, normalizeStreamChunks(null))
        assertEquals(3, normalizeStreamChunks(3))
        assertEquals("""{"downloadParts":16,"streamChunks":9}""", linkPrefsJson(LinkDownloadPrefs(16, 9)))
    }

    @Test
    fun `the copied-link prompt is on unless saved off`() {
        assertTrue(catchCopiedLinksOf(null))
        assertTrue(catchCopiedLinksOf("1"))
        assertFalse(catchCopiedLinksOf("0"))
    }

    @Test
    fun `the prefs store reloads, writes and keeps the other field`() {
        val kv = mutableMapOf(LINK_DOWNLOADS_KEY to """{"downloadParts":4,"streamChunks":3}""", CLIPBOARD_CATCH_KEY to "0")
        val store = DownloadsPrefsStore({ kv[it] }, { key, value -> kv[key] = value })
        store.reload()
        assertEquals(4, store.link.value.downloadParts)
        assertEquals(3, store.link.value.streamChunks)
        assertFalse(store.catchCopiedLinks.value)

        store.updateLink { it.copy(downloadParts = 16) }
        assertEquals(16, store.link.value.downloadParts)
        assertEquals(3, store.link.value.streamChunks)
        assertEquals(3, linkPrefsOf(kv[LINK_DOWNLOADS_KEY]).streamChunks)

        store.setCatchCopiedLinks(true)
        assertTrue(store.catchCopiedLinks.value)
        assertEquals("1", kv[CLIPBOARD_CATCH_KEY])
        // The same value writes nothing.
        store.setCatchCopiedLinks(true)
        assertEquals("1", kv[CLIPBOARD_CATCH_KEY])
    }

    @Test
    fun `the settings store reloads and writes the downloads section`() {
        val kv = MemoryKv("""{"version":5,"settings":{"power":{"autoExitOnComplete":true},"appearance":{"accent":"mint"}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertTrue(store.downloads.value.autoExitOnComplete)
        assertEquals("mint", store.appearance.value.accent)

        store.updateDownloads { it.copy(resumeAfterRestart = false) }
        assertEquals(1, kv.writes)
        assertFalse(downloadsOf(settingsBody(kv.value)).resumeAfterRestart)
        // The other section, and the mode it did not touch, are still there.
        assertEquals("mint", appearanceOf(settingsBody(kv.value)).accent)
        assertTrue(downloadsOf(settingsBody(kv.value)).autoExitOnComplete)

        // The same value writes nothing.
        store.updateDownloads { it }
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
