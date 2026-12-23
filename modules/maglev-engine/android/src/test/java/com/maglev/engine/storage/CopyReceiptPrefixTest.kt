package com.maglev.engine.storage

import android.content.SharedPreferences
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CopyReceiptPrefixTest {
    private val id = "dl:7"
    private val folder = "/data/Staging/app"
    private val tree = "content://tree"
    private val uriKey = "copied_uri:$id"
    private val prefixKey = "copied_prefix:$id"
    private val pendingKey = "expanded_selection:$id"
    private val before = setOf("another|$folder|$tree")
    private val next = before + "$id|$folder|$tree"

    @Test fun oneCommitPublishesReceiptUriAndPrefix() {
        val prefs = Preferences()
        assertTrue(StorageManager.commitCopyReceipt(prefs.value, id, before, next, "new-uri", "provider/renamed"))
        assertEquals(listOf(mapOf(
            "copied_ids" to next, uriKey to "new-uri", prefixKey to "provider/renamed", pendingKey to null,
        )), prefs.commits)
    }

    @Test fun rootFallbackReplacesAnOldPrefixWithAnEmptyOne() {
        val prefs = Preferences(mapOf(prefixKey to "old"))
        assertTrue(StorageManager.commitCopyReceipt(prefs.value, id, before, next, "new-uri", ""))
        assertEquals("", prefs.current[prefixKey])
    }

    @Test fun aFailedCommitRestoresThePriorReceiptUriPrefixAndSelection() {
        val prior = mapOf("copied_ids" to before, uriKey to "old-uri", prefixKey to "old", pendingKey to folder)
        val prefs = Preferences(prior, failFirst = true)
        assertFalse(StorageManager.commitCopyReceipt(prefs.value, id, before, next, "new-uri", "new"))
        assertEquals(prior, prefs.current)
        assertEquals(2, prefs.commits.size)
    }

    @Test fun anOmittedPrefixPreservesTheTorrentPrefix() {
        val prefs = Preferences(mapOf(prefixKey to "existing"))
        assertTrue(StorageManager.commitCopyReceipt(prefs.value, id, before, next, null, null))
        assertEquals("existing", prefs.current[prefixKey])
        assertFalse(prefs.commits.single().containsKey(prefixKey))
    }

    private class Preferences(initial: Map<String, Any?> = emptyMap(), private val failFirst: Boolean = false) {
        val current = initial.toMutableMap()
        val commits = mutableListOf<Map<String, Any?>>()
        val value = proxy(SharedPreferences::class.java) { method, args ->
            when (method) {
                "getString" -> current[args[0]] ?: args[1]
                "edit" -> editor()
                else -> error("Unexpected preference operation $method")
            }
        }

        private fun editor(): SharedPreferences.Editor {
            val changes = mutableMapOf<String, Any?>()
            lateinit var edit: SharedPreferences.Editor
            edit = proxy(SharedPreferences.Editor::class.java) { method, args ->
                when (method) {
                    "putString", "putStringSet", "remove" -> {
                        changes[args[0] as String] = args.getOrNull(1)
                        edit
                    }
                    "commit" -> {
                        commits += changes.toMap()
                        for ((key, value) in changes) {
                            if (value == null) current.remove(key) else current[key] = value
                        }
                        !failFirst || commits.size > 1
                    }
                    else -> error("Unexpected editor operation $method")
                }
            }
            return edit
        }

        private fun <T : Any> proxy(type: Class<T>, invoke: (String, Array<out Any?>) -> Any?): T {
            val proxy = Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, method, args ->
                invoke(method.name, args ?: emptyArray())
            }
            return checkNotNull(type.cast(proxy))
        }
    }
}
