package com.maglev.engine.platform.network

import android.content.Context
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The streaming fetch functions the TypeScript facade calls (`platform/fetch.ts`).
 *
 * They live apart from `MaglevEngineModule.definition()`, which is at the JVM's 64 KB method
 * limit, in the same way as the filesystem and clipboard groups. The host module must declare
 * `Events(StreamingFetch.EVENT)` and call this once from `definition()`. Every event carries the
 * request id, so the facade can keep two requests apart.
 */
@Suppress("UNUSED_PARAMETER")
internal fun ModuleDefinitionBuilder.streamingFetchFunctions(
    context: () -> Context?,
    emit: (String, Map<String, Any?>) -> Unit,
) {
    AsyncFunction("streamFetchStart") { id: String, url: String, method: String, headers: Map<String, String>, body: String? ->
        StreamingFetch.start(id, url, method, headers, body, emit)
        true
    }

    AsyncFunction("streamFetchAbort") { id: String ->
        StreamingFetch.abort(id)
        true
    }
}
