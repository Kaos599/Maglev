package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The storage half of the one saved payload against MaglevSettings.types.ts and
 * MaglevSettingsStore.ts: the same defaults, the same sanitizers, and a write that keeps every
 * other field.
 */
class StorageSettingsTest {
    @Test
    fun `an empty body reads the schema defaults`() {
        val s = storageOf(emptyMap())
        assertNull(s.downloadFolder)
        assertFalse(s.sortByTypeEnabled)
        assertEquals(DEFAULT_SORT_FOLDERS, s.sortFolders)
        assertTrue(s.savedFolders.isEmpty())
        assertFalse(s.hideFromGallery)
        assertEquals("/storage/emulated/0/Download/Maglev", s.defaultPath)
    }

    @Test
    fun `a saved folder is read, and a broken one is none`() {
        val s =
            storageOf(
                mapOf(
                    "downloadFolder" to mapOf("uri" to "content://tree/x", "displayName" to "Family", "mode" to "staging"),
                ),
            )
        assertEquals(UiDownloadFolder("content://tree/x", "Family", "staging"), s.downloadFolder)
        // The display name falls back to the uri, the mode to direct.
        assertEquals(
            UiDownloadFolder("content://tree/y", "content://tree/y", "direct"),
            storageOf(mapOf("downloadFolder" to mapOf("uri" to "content://tree/y"))).downloadFolder,
        )
        assertNull(storageOf(mapOf("downloadFolder" to mapOf("uri" to ""))).downloadFolder)
        assertNull(storageOf(mapOf("downloadFolder" to "nope")).downloadFolder)
    }

    @Test
    fun `sort by type is on only when saved true, with distinct cleaned names`() {
        val saved =
            storageOf(
                mapOf(
                    "storage" to
                        mapOf(
                            "sortByType" to
                                mapOf(
                                    "enabled" to true,
                                    "folders" to mapOf("videos" to "Films", "music" to "films", "apps" to "a/b"),
                                ),
                        ),
                ),
            )
        assertTrue(saved.sortByTypeEnabled)
        assertEquals("Films", saved.sortFolders["videos"])
        // A name that repeats another (ignoring case) goes back to its default.
        assertEquals("Music", saved.sortFolders["music"])
        // Reserved characters are stripped.
        assertEquals("ab", saved.sortFolders["apps"])
        assertEquals("Other", saved.sortFolders["other"])
        assertFalse(storageOf(mapOf("storage" to mapOf("sortByType" to mapOf("enabled" to "yes")))).sortByTypeEnabled)
    }

    @Test
    fun `saved folders are filtered and capped`() {
        assertEquals(listOf("/a/b", "/c"), sanitizeSavedFolders(listOf("/a/b", "/a/b/", "relative", "/c", 4, "/a/../x")))
        assertEquals(emptyList<String>(), sanitizeSavedFolders("nope"))
        val many = (0 until 30).map { "/d/$it" }
        assertEquals(SAVED_FOLDERS_MAX, sanitizeSavedFolders(many).size)
        assertEquals("/d/0", sanitizeSavedFolders(many).first())
    }

    @Test
    fun `hide from gallery is a boolean default false`() {
        assertTrue(storageOf(mapOf("storage" to mapOf("hideFromGallery" to true))).hideFromGallery)
        assertFalse(storageOf(mapOf("storage" to mapOf("hideFromGallery" to "yes"))).hideFromGallery)
    }

    @Test
    fun `a storage write keeps every other field and the version`() {
        val saved = """{"version":3,"settings":{"onboarded":true,"appearance":{"accent":"cyan"},"storage":{"preAllocateDisk":false,"sortByType":{"enabled":false,"folders":{"videos":"Videos"}}},"network":{"listeningPort":6881}}}"""
        val next = UiStorage(downloadFolder = UiDownloadFolder("content://tree/x", "Family", "direct"), sortByTypeEnabled = true, sortFolders = DEFAULT_SORT_FOLDERS, savedFolders = listOf("/a"), hideFromGallery = true)
        val written = settingsJson(saved, UiAppearance(accent = "cyan"), next)
        assertTrue(written.contains("\"version\":3"))
        assertTrue(written.contains("\"onboarded\":true"))
        assertTrue(written.contains("\"listeningPort\":6881"))
        // A storage key the screen does not own is kept too.
        assertTrue(written.contains("\"preAllocateDisk\":false"))
        val read = storageOf(settingsBody(written))
        assertEquals(next, read)
    }

    @Test
    fun `clearing the folder removes it from the payload`() {
        val saved = """{"downloadFolder":{"uri":"content://tree/x","displayName":"Family","mode":"direct"},"storage":{}}"""
        val written = settingsJson(saved, UiAppearance(), UiStorage())
        assertFalse(written.contains("downloadFolder"))
        assertNull(storageOf(settingsBody(written)).downloadFolder)
    }

    @Test
    fun `the store reloads and writes storage through its kv`() {
        val kv = MemoryKv("""{"version":5,"settings":{"storage":{"sortByType":{"enabled":false,"folders":{"videos":"Films"}},"hideFromGallery":true}}}""")
        val store = SettingsStore(kv)
        store.reload()
        assertFalse(store.storage.value.sortByTypeEnabled)
        assertEquals("Films", store.storage.value.sortFolders["videos"])
        assertTrue(store.storage.value.hideFromGallery)

        store.updateStorage { it.copy(sortByTypeEnabled = true) }
        assertEquals(1, kv.writes)
        assertTrue(storageOf(settingsBody(kv.value)).sortByTypeEnabled)
        // The fields it did not touch are still there.
        assertEquals("Films", storageOf(settingsBody(kv.value)).sortFolders["videos"])
        assertTrue(storageOf(settingsBody(kv.value)).hideFromGallery)

        store.updateStorage { it }
        assertEquals(1, kv.writes)
    }

    @Test
    fun `a storage write keeps an appearance another writer just changed`() {
        val kv = MemoryKv("""{"appearance":{"accent":"lime"},"storage":{}}""")
        val store = SettingsStore(kv)
        store.reload()
        // Another writer (the React Native store, a backup) changes the payload after this store read it.
        kv.value = """{"appearance":{"accent":"pink"},"storage":{}}"""
        store.updateStorage { it.copy(hideFromGallery = true) }
        assertEquals("pink", appearanceOf(settingsBody(kv.value)).accent)
        assertTrue(storageOf(settingsBody(kv.value)).hideFromGallery)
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
