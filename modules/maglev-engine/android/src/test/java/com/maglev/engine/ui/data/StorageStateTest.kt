package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The engine's storage answer against the `StorageStatus` type (MaglevEngine.types.ts) and the
 * `onStorageStatus` body EngineHost.storageStatus sends.
 */
class StorageStateTest {
    @Test
    fun `a full answer is read into the screen's status`() {
        val status =
            storageStatusOf(
                mapOf(
                    "ok" to true,
                    "path" to "/storage/emulated/0/Download/Maglev",
                    "fallback" to false,
                    "safLost" to true,
                    "copyError" to "Can't save to your folder.",
                    "typeFolders" to
                        listOf(
                            mapOf("id" to "videos", "name" to "Videos", "usable" to true),
                            mapOf("id" to "music", "name" to "Music", "usable" to false),
                        ),
                ),
            )!!
        assertEquals("/storage/emulated/0/Download/Maglev", status.path)
        assertEquals(false, status.fallback)
        assertTrue(status.safLost)
        assertEquals("Can't save to your folder.", status.copyError)
        assertEquals(listOf(UiTypeFolder("videos", "Videos", true), UiTypeFolder("music", "Music", false)), status.typeFolders)
    }

    @Test
    fun `a short answer takes the safe defaults`() {
        val status = storageStatusOf(mapOf("ok" to true))!!
        assertEquals("", status.path)
        assertEquals(false, status.fallback)
        assertEquals(false, status.safLost)
        assertNull(status.copyError)
        assertTrue(status.typeFolders.isEmpty())
        // A row without a usability answer is usable; a row without an id is dropped.
        val rows = storageStatusOf(mapOf("typeFolders" to listOf(mapOf("id" to "apps"), mapOf("name" to "No id"))))!!
        assertEquals(listOf(UiTypeFolder("apps", "apps", true)), rows.typeFolders)
    }

    @Test
    fun `a failure answer is no status`() {
        assertNull(storageStatusOf(mapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE")))
    }

    @Test
    fun `the store keeps the last good answer`() {
        val store = StorageStatusStore()
        assertNull(store.status.value)
        store.onStatus(mapOf("ok" to true, "path" to "/a"))
        assertEquals("/a", store.status.value?.path)
        // A failure or an empty event does not erase it.
        store.onStatus(mapOf("ok" to false))
        assertEquals("/a", store.status.value?.path)
        store.set(null)
        assertNull(store.status.value)
    }
}
