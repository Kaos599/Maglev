package com.maglev.engine.platform.kv

import android.content.Context

/**
 * The key-value entries the TypeScript facade calls (platform/kv.ts). They are synchronous
 * because the JS side reads them during render.
 *
 * The module declares one ReactMethod per function; this class holds the work.
 */
internal class KvStorePart(private val context: () -> Context?) {
    fun kvGet(key: String): String? = context()?.let { KvStore.get(it, key) }

    fun kvSet(key: String, value: String) {
        context()?.let { KvStore.set(it, key, value) }
    }

    fun kvRemove(key: String) {
        context()?.let { KvStore.remove(it, key) }
    }
}
