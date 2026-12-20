package com.maglev.engine.platform.network

/**
 * The streaming fetch functions the TypeScript facade calls (`platform/fetch.ts`).
 *
 * The module declares one ReactMethod per function. Every event carries the request id, so
 * the facade can keep two requests apart.
 */
internal class StreamingFetchPart(private val emit: (String, Map<String, Any?>) -> Unit) {
    fun streamFetchStart(id: String, url: String, method: String, headers: Map<String, String>, body: String?): Boolean {
        StreamingFetch.start(id, url, method, headers, body, emit)
        return true
    }

    fun streamFetchAbort(id: String): Boolean {
        StreamingFetch.abort(id)
        return true
    }
}
