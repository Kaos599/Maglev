package com.maglev.engine.platform.kv

import android.content.Context
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The key-value entries the TypeScript facade calls (platform/kv.ts). They are synchronous
 * `Function`s because the JS side reads them during render, and they live apart from
 * MaglevEngineModule.definition() for the same 64 KB reason as the other parts.
 */
internal fun ModuleDefinitionBuilder.kvStoreFunctions(context: () -> Context?) {
    Function("kvGet") { key: String ->
        context()?.let { KvStore.get(it, key) }
    }
    Function("kvSet") { key: String, value: String ->
        val c = context()
        if (c != null) KvStore.set(c, key, value)
    }
    Function("kvRemove") { key: String ->
        val c = context()
        if (c != null) KvStore.remove(c, key)
    }
}
