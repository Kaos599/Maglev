package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DownloadTreeTest {
    @Test fun queuedCopyAndRetryKeepTheOriginalTreeAfterRestart() {
        val a = "content://example/tree/a"
        val b = "content://example/tree/b"
        val key = DownloadTree.key(a)
        assertNotEquals(key, DownloadTree.key(b))
        val restored = mapOf(key to a)
        for (current in listOf(b, null, b)) {
            assertEquals(a, DownloadTree.resolve(key, current, restored::get))
        }
    }

    @Test fun explicitStagingUsesOnlyThePickedBinding() {
        val a = "content://example/tree/a"
        val folder = "/Staging/.picked/${DownloadTree.key(a)}/Videos"
        val bindings = mapOf(DownloadTree.key(a) to a)
        assertEquals(a, DownloadTree.selected("/Staging", folder, "B", bindings::get))
        assertNull(DownloadTree.selected("/Staging", folder, "B") { null })
        assertEquals("B", DownloadTree.selected("/Staging", "/Staging/Videos", "B", bindings::get))
    }

    @Test fun missingOrMismatchedBindingNeverUsesTheDefault() {
        val b = "content://example/tree/b"
        val key = DownloadTree.key("content://example/tree/a")
        assertNull(DownloadTree.resolve(key, b) { null })
        assertNull(DownloadTree.resolve(key, b) { b })
        assertEquals(b, DownloadTree.resolve(null, b) { error("Legacy transfer") })
    }
}
